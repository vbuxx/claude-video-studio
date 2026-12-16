#!/usr/bin/env node
// Written as Code Studio — local review studio for videos of any kind. Node 22+, ffmpeg; no packages.
//   node studio/server.js            → http://127.0.0.1:7800
// Config: studio/config.json { "port": 7800, "workspace": "..", "roots": [{ "path": "videos", "type": "folder" }] }
import { watchProjects } from './lib/watch.js';
import {assets,missing,fileFor,importAsset,mapStyle,createProject,assign,storyboard} from './lib/collection.js';
import {record,summary} from './lib/metrics.js';
import {inspect,voice,soundFile,soundtrack} from './lib/voice.js';
import {freeze,frozen,input,jobView,persist,recover,failure} from './lib/queue.js';
import {registry, store} from './lib/drift.js';
import { manager } from './lib/agents/manager.js';
import { detect } from './lib/agents/providers.js';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { isInside, readJSON, writeJSON, serveFile, run } from './lib/util.js';
import { scanAll, normWords } from './lib/scan.js';
import { renderProject } from './lib/render.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), UI = path.join(HERE, 'ui'), CONFIG = path.join(HERE, 'config.json');
const loadConfig = () => {
  const c = readJSON(CONFIG, {}) || {};
  const workspace = path.resolve(HERE, c.workspace || '..');
  const roots = (c.roots || [{ path: 'videos', type: 'folder' }, { path: 'finished', type: 'folder' }]).map(r => ({ ...r, path: path.resolve(workspace, r.path) }));
  return { port: +process.env.STUDIO_PORT || c.port || 7800, workspace, roots, workers: c.workers || Math.max(1, Math.min(4, Math.floor(os.cpus().length / 3))), raw: c };
};
let CFG = loadConfig();
const catalog = registry();
const agents = new Map();
const session=randomUUID();
function agentFor(p){
  const key=fs.realpathSync(p.dir);
  if(!agents.has(key))agents.set(key,manager(key,catalog.styles,{notify:()=>broadcast('agent',{id:p.id})}));
  return agents.get(key);
}
const permissions=JSON.parse(process.env.DRIFT_MCP_SESSIONS || '{}');
function mcpGrant(req,p,cap){
  const token=req.headers['x-studio-key'];
  const grant=token && Object.hasOwn(permissions,token) && permissions[token];
  if(!grant || grant.project!==p.id || !grant.allow?.includes(cap))throw Object.assign(Error('MCP permission required'),{status:403});
  return ['codex','claude'].includes(grant.actor)?grant.actor:'external';
}
for (const issue of catalog.errors) console.warn('Style unavailable',issue);
function drift(p,revision) {
  if (p.cfg.drift !== 1) throw Object.assign(Error('Unsupported project'),{status:422});
  const db=store(p.dir,catalog.styles);
  const rev=revision?db.read(revision):db.current();
  const data=rev.data;
  if (data.frames!==p.dur*p.fps || data.fps!==p.fps || p.width!==1080 || p.height!==1920)
    throw Object.assign(Error('Project timing or dimensions mismatch'),{status:422});
  return {revision:rev,manifest:catalog.styles.get(data.style.id)};
}
function inRevision(p,rev){
  return {...soundtrack(p,rev),pageUrl:p.pageUrl+'?project='+p.id+'&revision='+rev.id};
}

// ---------- projects ----------
let projects = [], scannedAt = 0;
const decorate = p => {
  const url = rel => isInside(path.join(p.dir, rel), CFG.workspace) ? 'w/' + path.relative(CFG.workspace, path.join(p.dir, rel)).split(path.sep).map(encodeURIComponent).join('/') : `f/${p.id}/${rel.split('/').map(encodeURIComponent).join('/')}`;
  const fileUrl = f => url(path.relative(p.dir, f).replace(/\\/g, '/'));
  return { ...p, pageUrl: p.page ? url(p.page) : null, audioUrl: p.audio ? url(p.audio) : null, videoUrl: p.video ? fileUrl(p.video) : null,
    framesUrl: p.frames ? { base: url(p.frames.rel === '' ? '.' : p.frames.rel).replace(/\/\.$/, ''), prefix: p.frames.prefix, digits: p.frames.digits, ext: p.frames.ext, start: p.frames.start, count: p.frames.count } : null,
    outputs: p.outputs.map(o => ({ ...o, url: fileUrl(o.file) })),
    posterUrl: (() => { const f = path.join(p.dir, '.studio', p.loose ? 'poster-' + p.id + '.jpg' : 'poster.jpg'); return fs.existsSync(f) ? fileUrl(f) + '?v=' + Math.round(fs.statSync(f).mtimeMs) : null; })() };
};
const rescan = async () => { projects = (await scanAll(CFG.roots)).map(decorate); scannedAt = Date.now(); return projects; };
const find = id => projects.find(p => p.id === id);
const pub = p => {
  const { cfg, ...rest } = p;
  // The editor and MCP can update notes between scans or during a rescan.
  rest.openNotes = notesOf(p).filter(n => n.status !== 'done').length;
  return rest;
};

// ---------- live updates (SSE) ----------
const clients = new Set();
const broadcast = (type, data) => { const m = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(m); };
let stopWatching = () => {};
function watchRoots() {
  stopWatching();
  stopWatching = watchProjects(CFG.roots, async changed => {
    await rescan();
    broadcast('projects', { changed });
  });
}

// ---------- notes ----------
const notesOf = p => readJSON(p.notesFile, []) || [];
const saveNotes = (p, n) => { writeJSON(p.notesFile, n); broadcast('notes', { id: p.id }); };
const saveImage = (p, nid, dataUrl) => {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl || ''); if (!m) return null;
  const f = path.join(path.dirname(p.notesFile), 'shots', `${nid}.${m[1] === 'png' ? 'png' : 'jpg'}`);
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(m[2], 'base64')); return f;
};

// ---------- waveform peaks (cached next to the notes) ----------
async function peaks(p) {
  const src = p.audio ? path.join(p.dir, p.audio) : p.video; if (!src) return null;
  const st = fs.statSync(src), cache = path.join(path.dirname(p.notesFile), `peaks-${p.loose ? p.id : 'main'}.json`), c = readJSON(cache);
  if (c && c.mtime === st.mtimeMs && c.src === src) return c;
  const rate = 4000, per = 40; // 100 values per second
  const ff = spawn('ffmpeg', ['-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { windowsHide: true });
  const vals = []; let max = 0, n = 0, rest = Buffer.alloc(0);
  ff.stdout.on('data', d => { const b = Buffer.concat([rest, d]); const len = b.length - (b.length % 2);
    for (let i = 0; i < len; i += 2) { const v = Math.abs(b.readInt16LE(i)); if (v > max) max = v; if (++n === per) { vals.push(max); max = 0; n = 0; } } rest = b.subarray(len); });
  await new Promise((r,fail)=>{ff.on('error',fail);ff.on('close',r);});
  const top = vals.reduce((a,b)=>Math.max(a,b),1); const out = { src, mtime: st.mtimeMs, perSec: rate / per, v: vals.map(x => Math.round(x / top * 255)) };
  writeJSON(cache, out); return out;
}

// ---------- render queue: one job at a time, chunks in parallel inside it ----------
const jobs = []; let running = null;
function enqueue(p,j){
  persist(p,j);
  if(j.bundle)record(p.dir,'render-start','started',j.style);
  jobs.unshift(j);broadcast('jobs',jobs.map(jobView));pump();
  return jobView(j);
}
const pump = async () => {
  if (running) return; const j = jobs.find(x => x.state === 'queued'); if (!j) return;
  running = j; j.started=Date.now(); j.state = 'running'; j.ctrl = new AbortController(); broadcast('jobs', jobs.map(jobView));
  try {
    const p = find(j.project); if (!p) throw new Error('project is gone');
    persist(p,j);
    j.out = await renderProject(input(p,j), {onMedia:media=>j.media=media, baseUrl: `http://127.0.0.1:${CFG.port}`, from: j.from, to: j.to, workers: CFG.workers, signal: j.ctrl.signal,
      onProgress: pr => { j.progress = pr; broadcast('job', jobView(j)); } });
    j.ctrl.signal.throwIfAborted();j.state = 'done';
  } catch (e) { j.state = j.ctrl.signal.aborted ? 'cancelled' : 'failed'; j.error = j.ctrl.signal.aborted?"Render dibatalkan.":failure(e); }
  j.ended = Date.now();
  try{persist(find(j.project),j);}catch(e){j.state='failed';j.error=failure(e);}
  if(j.bundle&&find(j.project))record(find(j.project).dir,'render-end',j.state,j.style,null,j.ended-j.started);
  running = null; broadcast('jobs', jobs.map(jobView)); await rescan(); broadcast('projects', {}); pump();
};

// ---------- http ----------
const body = req => new Promise((res, rej) => { let b = ''; req.on('data', d => { b += d; if (b.length > 40e6) req.destroy(); }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(e); } }); });
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), M = req.method;
  let P;
  try { P=decodeURIComponent(url.pathname); } catch { return send(res,400,{error:'Invalid path'}); }
  // only this machine, only our own pages may call the API
  const origin='http://'+req.headers.host;
  const browser=req.headers.origin===origin;
  const trustedUI=browser && req.headers['x-drift-session']===session;
  if(!['127.0.0.1','localhost'].some(h=>req.headers.host===h+':'+CFG.port) ||
    (req.headers.origin && !browser) || (req.headers['sec-fetch-site']==='cross-site' && P.startsWith('/api/')))
    return send(res,403,{error:'Origin ditolak'});
  try {
    const key=req.headers['x-studio-key'];
    const grant=key && Object.hasOwn(permissions,key) && permissions[key];
    if(key){
      if(!grant || !/^\w+$/.test(grant.project))return send(res,403,{error:'Unknown MCP session'});
      const own='/api/project/'+grant.project;
      const ok=(M==='GET' && ['/api/projects','/api/jobs',own].includes(P)) ||
        (M==='POST' && P==='/api/render') ||
        (M==='PATCH' && P.startsWith(own+'/notes/'));
      if(!ok)return send(res,403,{error:'Outside MCP scope'});
    }
    if(['/api/config','/api/reveal'].includes(P) && M==='POST' && !trustedUI)
      return send(res,403,{error:'Editor session required'});
    if(P==='/api/session' && M==='GET')return send(res,200,{session});
    if(P==='/api/agents' && M==='GET')return send(res,200,await Promise.all(['codex','claude'].map(id=>detect(id))));
    if(M==='GET'&&P.startsWith('/api/frozen/')){
      const j=jobs.find(x=>x.id===P.slice(12)&&x.state==='running'&&x.bundle);
      if(!j)return send(res,404,{error:'Snapshot tidak aktif.'});
      return send(res,200,frozen(find(j.project),j));
    }
    if (P === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.write(': hi\n\n');
      clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if(P==='/api/projects'&&M==='POST'){
      if(!trustedUI)return send(res,403,{error:'Editor session required'});
      const b=await body(req);
      let source;
      if(b.source){
        const p=find(b.source);
        if(!p)return send(res,404,{error:'Proyek tidak ditemukan.'});
        source={dir:p.dir,...drift(p)};
        if(source.revision.id!==b.baseRevision)return send(res,409,{error:'Muat ulang revisi.'});
      }
      const dir=createProject(CFG.roots.find(r=>r.type!=='project')?.path,b,catalog.styles,source);
      record(dir,'style','done',source?.revision.data.style||b.style);
      await rescan();broadcast('projects',{});
      return send(res,201,{id:projects.find(x=>x.dir===dir).id});
    }
    if(P==='/api/metrics'&&M==='POST'){
      if(!trustedUI)return send(res,403,{error:'Editor session required'});
      return send(res,200,summary(projects));
    }
    if (P === '/api/styles') return send(res,200,{styles:[...catalog.styles.values()],errors:catalog.errors});
    if (P === '/api/projects') { if (url.searchParams.has('rescan') || Date.now() - scannedAt > 60000) await rescan(); return send(res, 200, { projects: projects.filter(p=>!grant||p.id===grant.project).map(pub), ...(!grant?{roots:CFG.roots,workspace:CFG.workspace}:{}) }); }
    if (P === '/api/config' && M === 'POST') {
      const b = await body(req); const c = { ...CFG.raw, ...(b.roots ? { roots: b.roots.map(r => ({ path: r.path, type: r.type === 'project' ? 'project' : 'folder' })) } : {}), ...(b.workers ? { workers: +b.workers } : {}) };
      writeJSON(CONFIG, c); CFG = loadConfig(); watchRoots(); await rescan(); broadcast('projects', {}); return send(res, 200, { roots: CFG.roots, workers: CFG.workers });
    }
    if (P === '/api/config') return send(res, 200, { roots: CFG.roots, workspace: CFG.workspace, workers: CFG.workers, port: CFG.port });
    if (P === '/api/jobs' && M === 'GET') return send(res,200,jobs.filter(j=>!grant||j.project===grant.project).map(jobView));
    if (P === '/api/render' && M === 'POST') {
      const b = await body(req), p = find(b.id); if (!p) return send(res, 404, { error: 'no such project' });
      if (!['page', 'frames'].includes(p.kind)) return send(res, 400, { error: 'this project is already a video' });
      const j = { id: Math.random().toString(36).slice(2, 10), project: p.id, name: p.name, from: +b.from || 0, to: b.to != null ? +b.to : null, state: 'queued', progress: null, at: Date.now() };
      if(grant || (p.cfg.drift && !trustedUI))mcpGrant(req,p,'render');
      if(p.cfg.drift){
        const state=drift(p,b.revision);
        const issue=inspect(p,state).find(x=>x.block);
        if(issue)return send(res,422,{error:[issue.scene,issue.message].filter(Boolean).join(' · ')});
        j.bundle=freeze(p,state);
        j.revision=state.revision.id;
        j.style=state.revision.data.style;
      }
      return send(res,200,enqueue(p,j));
    }
    let m;
    if((m=/^\/api\/jobs\/(\w+)\/retry$/.exec(P))&&M==='POST'){
      if(!trustedUI)return send(res,403,{error:'Editor session required'});
      const old=jobs.find(x=>x.id===m[1]),p=old&&find(old.project);
      if(!p||!['failed','cancelled'].includes(old.state))return send(res,409,{error:'Render belum dapat diulang.'});
      const {project,name,from,to,bundle,revision,style}=old;
      return send(res,200,enqueue(p,{id:randomUUID().replaceAll('-',''),state:'queued',at:Date.now(),project,name,from,to,bundle,revision,style}));
    }
    if ((m = /^\/api\/jobs\/(\w+)\/cancel$/.exec(P)) && M === 'POST') {
      const j = jobs.find(x => x.id === m[1]); if (!j) return send(res, 404, {});
      if(!trustedUI)return send(res,403,{error:'Editor session required'});
      if (j.state === 'queued'){j.state='cancelled';j.ended=Date.now();persist(find(j.project),j);if(j.bundle)record(find(j.project).dir,'render-end','cancelled',j.style);} else if (j.state === 'running') j.ctrl.abort();
      broadcast('jobs', jobs.map(jobView)); return send(res, 200, jobView(j));
    }
    if ((m = /^\/api\/project\/(\w+)(\/.*)?$/.exec(P))) {
      if (!find(m[1])) await rescan();
      const p = find(m[1]), sub = m[2] || ''; if (!p) return send(res, 404, { error: 'no such project' });
      if(p.cfg.drift&&sub==='/metric'&&M==='POST'){
        if(!trustedUI)return send(res,403,{error:'Editor session required'});
        const b=await body(req);
        if(['preview','switch'].includes(b.event))record(p.dir,b.event,'ready',drift(p,b.revision).revision.data.style,b.provider,b.ms);
        return send(res,200,{});
      }
      if(p.cfg.drift&&sub==='/preflight'&&M==='GET'){
        const state=drift(p,url.searchParams.get('revision'));
        return send(res,200,{issues:inspect(p,state)});
      }
      if(p.cfg.drift&&sub==='/voice'){
        if(M==='GET'){
          const f=soundFile(p,drift(p,url.searchParams.get('revision')).revision);
          if(f)return serveFile(req,res,f);
          return send(res,404,{error:'Belum ada audio.'});
        }
        if(!trustedUI||M!=='POST')return send(res,403,{error:'Editor session required'});
        const b=await body(req);
        const {revision}=drift(p);
        if(b.baseRevision!==revision.id)return send(res,409,{error:'Revisi berubah. Muat ulang.'});
        const v=await voice(p,b);
        if(v?.needsTrim)return send(res,200,v);
        if(agentFor(p).locked())return send(res,409,{error:'Selesaikan usulan agen dulu.'});
        const rev=store(p.dir,catalog.styles).approve({baseRevision:b.baseRevision,data:{...revision.data,voice:v}});
        return send(res,200,{id:rev.id,voice:v});
      }
      if(p.cfg.drift && sub.startsWith('/assets/') && M==='GET')
        return serveFile(req,res,fileFor(p.dir,sub.slice(8)));
      if(p.cfg.drift && sub==='/assets' && M==='GET')return send(res,200,assets(p.dir));
      if(['/assets','/assign','/style','/starter'].includes(sub)&&M==='POST'){
        if(!trustedUI)return send(res,403,{error:'Editor session required'});
        const b=await body(req);
        const {revision}=drift(p);
        if(agentFor(p).locked())return send(res,409,{error:'Selesaikan usulan agen lebih dulu.'});
        if(b.baseRevision!==revision.id)return send(res,409,{error:'Muat ulang revisi.'});
        if(sub==='/assets')return send(res,200,importAsset(p.dir,b));
        let data;
        if(sub==='/style'){
          const draft=mapStyle(revision.data,b.style,assets(p.dir),catalog.styles);
          if(draft.conflicts.length && JSON.stringify(b.accept)!==JSON.stringify(draft.conflicts))
            return send(res,409,{error:'Setujui penggantian karakter yang hilang.'});
          data=draft.data;
        }else if(sub==='/starter'){
          if(revision.data.scenes.length)return send(res,409,{error:'Episode sudah diisi.'});
          data=storyboard(revision.data,b.topic,catalog.styles,p.dir);
        }else data=assign(revision.data,p.dir,b);
        const rev=store(p.dir,catalog.styles).approve({baseRevision:revision.id,data});
        if(sub==='/style')record(p.dir,'style','done',rev.data.style);
        return send(res,200,{id:rev.id});
      }
      if (sub === '/runs') {
        drift(p);
        if(req.headers['x-drift-session']!==session || (M!=='GET'&&!trustedUI))return send(res,403,{error:'Sesi tidak valid. Muat ulang.'});
        const runs=agentFor(p);
        if(M==='GET')return send(res,200,runs.state());
        if(M==='POST')return send(res,200,runs.action(await body(req),notesOf(p)));
      }
      if (sub === '/drift' && M === 'GET'){
        const data=drift(p,url.searchParams.get('revision'));
        if(url.searchParams.has('proposal'))data.revision=agentFor(p).preview(url.searchParams.get('proposal'));
        if(url.searchParams.has('style')){
          const draft=mapStyle(data.revision.data,catalog.styles.get(url.searchParams.get('style')),assets(p.dir),catalog.styles);
          return send(res,200,{...draft,revision:{...data.revision,data:draft.data}});
        }
        return send(res,200,data);
      }
      if (sub === '/drift' && M === 'POST') {
        if(!trustedUI)return send(res,403,{error:'Hanya editor lokal dapat menyimpan.'});
        const request=await body(req);
        drift(p);
        if(agentFor(p).locked())return send(res,409,{error:'Selesaikan usulan agen lebih dulu.'});
        const rev=store(p.dir,catalog.styles).commit(request);
        if(request.undo)record(p.dir,'undo','done',rev.data.style);
        return send(res,200,{id:rev.id});
      }
      if (sub === '' && M === 'GET') {
        let words = []; if (p.words) words = normWords(readJSON(path.join(p.dir, p.words), []));
        if (p.cfg.drift) {
          const state=drift(p);
          return send(res,200,{...pub(inRevision(p,state.revision)),...state,missing:missing(state.revision.data,assets(p.dir)),words,notes:notesOf(p)});
        }
        return send(res, 200, { ...pub(p), words, notes: notesOf(p) });
      }
      if(sub==='/peaks'){
        const state=p.cfg.drift?drift(p,url.searchParams.get('revision')):null;
        if(state)soundFile(p,state.revision);
        const data=await peaks(state?soundtrack(p,state.revision):p);
        return send(res,200,{v:data?.v||[],perSec:data?.perSec});
      }
      if (sub === '/detected' && M === 'POST') { // the page told the player its size/length: remember it for renders
        if (p.loose) return send(res, 200, {});
        const b = await body(req), f = path.join(p.dir, '.studio', 'detected.json'), old = readJSON(f, {}) || {};
        const nw = { width: +b.width || old.width, height: +b.height || old.height, fps: +b.fps || old.fps, dur: +b.dur || old.dur };
        if (JSON.stringify(nw) !== JSON.stringify(old)) { writeJSON(f, nw); await rescan(); }
        return send(res, 200, nw);
      }
      if (sub === '/poster' && M === 'POST') { // a frame grabbed by the player, used as the library card picture
        const b = await body(req), mm = /^data:image\/jpeg;base64,(.+)$/.exec(b.image || ''); if (!mm) return send(res, 400, {});
        const f = p.loose ? path.join(p.dir, '.studio', 'poster-' + p.id + '.jpg') : path.join(p.dir, '.studio', 'poster.jpg');
        fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(mm[1], 'base64')); return send(res, 200, {});
      }
      if (sub === '/status' && M === 'POST') {
        if (p.loose) return send(res, 400, { error: 'loose files have no status' });
        const b = await body(req), f = path.join(p.dir, 'studio.json'), c = readJSON(f, {}) || {}; c.status = String(b.status || 'draft'); writeJSON(f, c); await rescan(); broadcast('projects', {}); return send(res, 200, { status: c.status });
      }
      if(p.cfg.drift && !trustedUI && ['/notes','/status','/send','/detected','/poster'].includes(sub))
        return send(res,403,{error:'Editor session required'});
      if (sub === '/notes' && M === 'POST') {
        const b = await body(req), notes = notesOf(p), id = Math.random().toString(36).slice(2, 9);
        const n = { id, t: +b.t || 0, t2: b.t2 != null ? +b.t2 : null, text: String(b.text || '').slice(0, 4000), x: b.x ?? null, y: b.y ?? null, marks: b.marks || null, status: 'open', author: 'you', at: Date.now(), replies: [] };
        if (p.cfg.drift) {
          const {revision}=drift(p);
          if (b.revision!==revision.id) return send(res,409,{error:'Revision changed. Reload before pinning.'});
          const frame=Math.floor(n.t*p.fps+1e-7);
          const scene=revision.data.scenes.find(s=>s.start<=frame && frame<s.end);
          if(!scene || (b.objectId!=null && !scene.objects.some(o=>o.id===b.objectId)) ||
            ((n.x!=null||n.y!=null) && ![n.x,n.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1)))
            return send(res,422,{error:'Invalid pin'});
          Object.assign(n,{frame,sceneId:scene.id,revision:revision.id,objectId:b.objectId??null});
        }
        const img = saveImage(p, id, b.image); if (img) n.image = img;
        notes.push(n); saveNotes(p, notes); return send(res, 200, n);
      }
      if ((m = /^\/notes\/(\w+)$/.exec(sub))) {
        const notes = notesOf(p), i = notes.findIndex(n => n.id === m[1]); if (i < 0) return send(res, 404, {});
        const actor=trustedUI?'creator':(p.cfg.drift||grant)?mcpGrant(req,p,'reply'):'external';
        if(actor!=='creator'&&M!=='PATCH')return send(res,403,{error:'Reply only'});
        if (M === 'DELETE') { const [n] = notes.splice(i, 1); if (n.image) fs.rm(n.image, { force: true }, () => { }); saveNotes(p, notes); return send(res, 200, {}); }
        const b = await body(req), n = notes[i];
        if(actor!=='creator' && (grant||p.cfg.drift) && (!b.reply || b.text!=null || !['open','fixed'].includes(b.status)))
          return send(res,403,{error:'Only the creator can close notes'});
        if (b.text != null) n.text = String(b.text); if (b.status) n.status = String(b.status);
        if (b.reply) n.replies.push({ by: actor, text: String(b.reply), at: Date.now() });
        saveNotes(p, notes); return send(res, 200, n);
      }
      if (sub === '/send' && M === 'POST') { // mark open notes as sent to an agent and return the hand-off text
        const notes = notesOf(p), open = notes.filter(n => n.status === 'open'); open.forEach(n => n.status = 'sent'); saveNotes(p, notes);
        return send(res, 200, { count: open.length, prompt: handoff(p, open) });
      }
    }
    if (P === '/api/reveal' && M === 'POST') {
      const b = await body(req), f = path.resolve(String(b.file || ''));
      if (!projects.some(p => isInside(f, p.dir)) || !fs.existsSync(f)) return send(res, 400, { error: 'not a project file' });
      if (process.platform === 'win32') spawn('explorer.exe', ['/select,', f], { detached: true, stdio: 'ignore' }).unref();
      else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [process.platform === 'darwin' ? '-R' : path.dirname(f), ...(process.platform === 'darwin' ? [f] : [])], { detached: true, stdio: 'ignore' }).unref();
      return send(res, 200, {});
    }
    if (P.startsWith('/api/')) return send(res, 404, { error: 'unknown api' });

    // Resolve referenced files against the owning project, including symlinks.
    if(P.startsWith('/w/') || P.startsWith('/f/')){
      const match=/^\/f\/(\w+)\/(.*)$/.exec(P);
      const owner=match && find(match[1]);
      if(match && !owner)return send(res,404,{error:'Unknown project'});
      const file=path.resolve(owner?owner.dir:CFG.workspace,match?match[2]:P.slice(3));
      if(!fs.existsSync(file))return send(res,404,{error:'File not found'});
      const real=fs.realpathSync(file);
      const project=owner||projects.find(p=>!p.loose&&isInside(file,p.dir));
      const media=projects.some(p=>p.loose&&p.video===file&&real===fs.realpathSync(p.video));
      if(!media && (!project || !isInside(real,fs.realpathSync(project.dir)) ||
          /(^|\/)\.studio\/(?!poster[^/]*\.jpg$)/.test(real)))
        return send(res,403,{error:'Outside project'});
      return serveFile(req,res,real);
    }
    // the app itself
    const f = path.join(UI, P === '/' ? 'index.html' : P);
    if (!isInside(f, UI) || !fs.existsSync(f)) return serveFile(req, res, path.join(UI, 'index.html'));
    return serveFile(req, res, f);
  } catch (e) { send(res, e.status || 500, { error: failure(e) }); }
});

// the text handed to an agent: everything it needs to act on the notes without opening the studio
export function handoff(p, notes) {
  const ts = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
  return [`Studio notes for "${p.name}" (${p.kind}, folder: ${p.dir})`, '',
    ...notes.map((n, i) => `${i + 1}. [${ts(n.t)}${n.t2 != null ? '–' + ts(n.t2) : ''}${n.x != null ? ` · at ${Math.round(n.x * 100)}%,${Math.round(n.y * 100)}% of the frame` : ''}] ${n.text}${n.image ? `\n   frame: ${n.image}` : ''}`),
    '', 'Fix these in the project code only (no render). When done, reply to each note through the studio tools (studio_note_reply) and set it to "fixed".'].join('\n');
}

await rescan();
for(const p of projects)jobs.push(...recover(p));
jobs.sort((a,b)=>b.at-a.at);
server.listen(CFG.port, '127.0.0.1', () => { console.log(`Written as Code Studio → http://127.0.0.1:${CFG.port}  (${projects.length} projects)`); watchRoots(); });
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${CFG.port} is busy — the studio is probably already running.` : e.message); process.exit(1); });
