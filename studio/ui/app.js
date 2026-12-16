import {productionTools,metricsPanel} from './export.js';
import {collection} from './collection.js';
// Written as Code Studio — browser app. Hash routes: #/ library · #/p/<id> review · #/renders · #/settings
import { createChat } from './chat.js';
import { workspace } from './workspace.js';
import { createPlayer } from './player.js';
import { createTimeline } from './timeline.js';

const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v; else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
};
const session=fetch('/api/session').then(r=>r.json());
const api = async (url, opts = {}) => {
  const headers={'x-drift-session':(await session).session};
  const r=await fetch('/api/'+url,opts.body?{method:opts.method||'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(opts.body)}:{...opts,headers});
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.statusText); return j;
};
let toastT; const toast = (m, err) => { const t = $('#toast'); t.textContent = m; t.className = 'on' + (err ? ' err' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = '', 3200); };
const tc = (t, fps = 30) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t % 60; return `${m}:${s.toFixed(2).padStart(5, '0')} · frame ${Math.round(t * fps)}`; };
const short = t => { t = t || 0; return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
const mb = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : (b / 1e6).toFixed(0) + ' MB';
const KIND = { page: 'code', frames: 'frames', video: 'video' };
const STATUSES = ['draft', 'review', 'approved', 'published'];

// live updates from the server
const bus = new EventTarget();
const es = new EventSource('/api/events');
for (const ev of ['projects', 'notes', 'jobs', 'job', 'agent']) es.addEventListener(ev, e => bus.dispatchEvent(new CustomEvent(ev, { detail: JSON.parse(e.data) })));
let jobs = []; const jobBadge = () => { const n = jobs.filter(j => j.state === 'running' || j.state === 'queued').length; $('#jobBadge').hidden = !n; $('#jobBadge').textContent = n; };
bus.addEventListener('jobs', e => { jobs = e.detail; jobBadge(); });
bus.addEventListener('job', e => { const i = jobs.findIndex(j => j.id === e.detail.id); if (i >= 0) jobs[i] = e.detail; });
api('jobs').then(j => { jobs = j; jobBadge(); });

// ---------- router ----------
let cleanup = null;
const route = async () => {
  cleanup?.(); cleanup = null; const main = $('#main'); main.innerHTML = '';
  const [, page = '', id] = location.hash.split('/');
  document.querySelectorAll('.top nav a').forEach(a => a.classList.toggle('on', a.dataset.nav === ({ '': 'lib', p: 'lib', styles:'styles', renders: 'renders', settings: 'settings' })[page]));
  try {
    if (page === 'p' && id) cleanup = await reviewPage(main, id);
    else if(page==='styles')await collection({main,h,api,toast}).gallery();
    else if (page === 'renders') cleanup = rendersPage(main);
    else if (page === 'settings') await settingsPage(main);
    else cleanup = await libraryPage(main);
  } catch (e) { main.append(h('div', { class: 'page' }, h('h1', {}, 'Something went wrong'), h('p', { class: 'dim' }, e.message))); }
};
addEventListener('hashchange', route);

// ---------- library ----------
let libFilter = { kind: 'all', q: '' };
async function libraryPage(main) {
  const wrap = h('div', { class: 'lib' }); main.append(wrap);
  const render = async (rescan) => {
    const { projects } = await api('projects' + (rescan ? '?rescan=1' : ''));
    const kinds = ['all', 'page', 'frames', 'video'], count = k => k === 'all' ? projects.length : projects.filter(p => p.kind === k).length;
    const shown = projects.filter(p => (libFilter.kind === 'all' || p.kind === libFilter.kind) && (!libFilter.q || p.name.toLowerCase().includes(libFilter.q.toLowerCase())));
    const search = h('input', { type: 'search', placeholder: 'Search…', value: libFilter.q, oninput: e => { libFilter.q = e.target.value; clearTimeout(search.t); search.t = setTimeout(() => render().then(() => { const s = $('input[type=search]', wrap); s.focus(); s.setSelectionRange(99, 99); }), 150); } });
    wrap.replaceChildren(
      h('div', { class: 'kick' }, 'Library'), h('h1', {}, 'Your videos'),
      h('div', { class: 'bar' },
        ...kinds.map(k => h('button', { class: 'chip' + (libFilter.kind === k ? ' on' : ''), onclick: () => { libFilter.kind = k; render(); } }, `${k === 'all' ? 'All' : KIND[k][0].toUpperCase() + KIND[k].slice(1)} ${count(k)}`)),
        search, h('button', { onclick: () => render(true).then(() => toast('Folders scanned')) }, 'Rescan')),
      shown.length ? h('div', { class: 'grid' }, shown.map(card)) : h('div', { class: 'empty' }, projects.length ? 'Nothing matches.' : 'No videos found. Add a folder in Settings.'));
  };
  const card = p => {
    const pic = h('div', { class: 'pic', style: p.posterUrl ? { backgroundImage: `url("/${p.posterUrl}")` } : p.kind === 'frames' ? { backgroundImage: `url("/${p.framesUrl.base}/${p.framesUrl.prefix}${String(p.framesUrl.start).padStart(p.framesUrl.digits, '0')}${p.framesUrl.ext}")` } : {} },
      !p.posterUrl && p.kind === 'video' ? h('video', { src: `/${p.videoUrl}#t=1`, preload: 'metadata', muted: true }) : !p.posterUrl && p.kind === 'page' ? h('span', { class: 'ph' }, '</>') : null,
      h('span', { class: 'kind' }, KIND[p.kind]), p.openNotes ? h('span', { class: 'open', title: 'open notes' }, p.openNotes) : null,
      p.dur ? h('span', { class: 'dur' }, short(p.dur)) : null);
    return h('div', { class: 'card', onclick: () => location.hash = '#/p/' + p.id }, pic,
      h('div', { class: 'meta' }, h('div', { class: 'name', title: p.dir }, p.name),
        h('div', { class: 'sub' }, p.loose ? h('span', {}, 'file') : h('span', { class: 'status ' + p.status }, p.status), ' ', p.width ? `${p.width}×${p.height}` : '', p.outputs.length && p.kind !== 'video' ? ` · ${p.outputs.length} render${p.outputs.length > 1 ? 's' : ''}` : '')));
  };
  await render();
  const on = () => render(); bus.addEventListener('projects', on);
  return () => bus.removeEventListener('projects', on);
}

// ---------- review ----------
async function reviewPage(main, id) {
  const opened=performance.now();
  let p = await api('project/' + id);
  let editor,chat,review;
  const stage = h('div', { class: 'stage' }), tlHost = h('div', { class: 'tl' });
  const msg = h('div', { class: 'msg' }, 'Loading…'); stage.append(msg);
  const P = createPlayer(p, stage, {
    onReady: () => {
      if(p.revision)api('project/'+id+'/metric',{body:{event:'preview',revision:p.revision.id,ms:performance.now()-opened}}).catch(()=>{});
      msg.remove(); tl.fitAll(); if(editor){const time=sessionStorage.getItem("resume-"+id);if(time){sessionStorage.removeItem("resume-"+id);P.seek(+time);}} refreshTime(); if (p.kind === 'page' && !p.loose && (P.w !== p.width || P.h !== p.height || Math.abs(P.dur - p.dur) > 0.05)) api(`project/${id}/detected`, { body: { width: P.w, height: P.h, fps: P.fps, dur: P.dur } }).catch(() => { }); setTimeout(savePoster, 1200); },
    onError: m => { msg.textContent = m; if (!stage.contains(msg)) stage.append(msg); },
  });
  const savePoster = () => { if (p.posterUrl) return; const img = P.snapshot(); if (img) api(`project/${id}/poster`, { body: { image: img } }).catch(() => { }); };

  // header
  const statusSel = !p.loose ? h('select', { onchange: e => api(`project/${id}/status`, { body: { status: e.target.value } }).then(() => toast('Status: ' + e.target.value)) }, STATUSES.map(s => h('option', { value: s, selected: s === p.status }, s))) : null;
  const canRender = p.kind === 'page' || p.kind === 'frames';
  const renderBtn = canRender ? h('button', { class: 'acc', onclick: () => startRender() }, '● Render') : null;
  const head = h('div', { class: 'rv-head' }, h('button', { class: 'ghost', onclick: () => location.hash = '#/' }, '←'), h('span', { class: 'title' }, p.name),
    h('span', { class: 'status' }, KIND[p.kind]), statusSel, h('span', { class: 'sp' }),
    p.dir ? h('button', { class: 'ghost', title: 'Show in folder', onclick: () => api('reveal', { body: { file: p.kind === 'page' ? p.dir + '/' + p.page : p.video || p.dir } }) }, 'Folder') : null, renderBtn);

  // transport
  const playBtn = h('button', { class: 'play', onclick: () => P.toggle(), title: 'Play / pause (Space)' }, '▶');
  const tcEl = h('span', { class: 'tc' }), rngEl = h('span', { class: 'rng' });
  const rate = h('select', { title: 'Speed', onchange: e => P.setRate(+e.target.value) }, [0.25, 0.5, 1, 1.5, 2].map(r => h('option', { value: r, selected: r === 1 }, r + '×')));
  const loopBtn = h('button', { class: 'ghost', title: 'Loop (the range if one is selected)', onclick: () => { P.loop = !P.loop;loopBtn.textContent=P.loop?'⟲ Loop on':'⟲ Loop';loopBtn.setAttribute('aria-pressed',P.loop); loopBtn.style.color = P.loop ? 'var(--acc)' : ''; } }, '⟲ Loop');
  const transport = h('div', { class: 'transport' }, h('button', { class: 'ghost', onclick: () => P.step(-1), title: 'Previous frame (←)' }, '◀'), playBtn, h('button', { class: 'ghost', onclick: () => P.step(1), title: 'Next frame (→)' }, '▶'), tcEl, rngEl,
    h('span', { class: 'sp' }), loopBtn, rate, h('button', { class: 'ghost', onclick: () => tl.zoom(0.66), title: 'Zoom out' }, '−'), h('button', { class: 'ghost', onclick: () => tl.fitAll(), title: 'Whole video' }, 'Fit'), h('button', { class: 'ghost', onclick: () => tl.zoom(1.5), title: 'Zoom in' }, '+'));
  const keys = h('div', { class: 'keys', html: '<b>Space</b> play · <b>← →</b> frame · <b>Shift ← →</b> 1 s · <b>J K L</b> back/stop/forward · <b>I O</b> range in/out · <b>Esc</b> clear range · <b>N</b> note · click the picture to pin a note · Shift-drag the timeline for a range · Ctrl-wheel zoom' });
  const dock = h('div', { class: 'dock' }, transport, tlHost, keys);

  // side: notes / renders
  let tab = p.revision?'chat':'notes', pin = null, curNote = null;
  const side = h('div', { class: 'side' }), list = h('div', { class: 'list' });
  const ta = h('textarea', { placeholder: 'What should change here? (Enter to save, Shift+Enter new line)' });
  const where = h('span', { class: 'where' });
  const compose = h('div', { class: 'compose' }, ta, h('div', { class: 'row' }, where, h('button', { class: 'acc', onclick: () => addNote() }, 'Add note')));
  const sendBtn = h('button', { class: 'acc send', onclick: () => sendToMCP() }, 'Send notes to MCP');
  const tabs = h('div', { class: 'tabs' });
  const outs = h('div', { class: 'outs' });
  const drawSide = () => {
    tabs.replaceChildren(...[...(editor?[["chat","Chat"]]:[]),['notes', `Notes ${p.notes.filter(n => n.status !== 'done').length || ''}`], ['renders', `Renders ${p.outputs.length || ''}`]].map(([k, l]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; drawSide(); } }, l)));
    if(tab!=='chat')chat?.hide();
    if(tab==='chat'){
      side.replaceChildren(tabs,chat.root);
    } else if (tab === 'notes') {
      const open = p.notes.filter(n => n.status === 'open').length; sendBtn.textContent = `Send ${open || ''} note${open === 1 ? '' : 's'} to MCP`; sendBtn.disabled = !open;
      list.replaceChildren(...(p.notes.length ? [...p.notes].sort((a, b) => a.t - b.t).map(noteEl) : [h('div', { class: 'dim', style: { padding: '14px 4px', fontSize: '13px' } }, 'No notes yet. Pause where something is wrong, click the spot in the picture and write what to change.')]));
      side.replaceChildren(tabs, list, compose, ...(editor?[]:[sendBtn]));
    } else {
      outs.replaceChildren(...(p.outputs.length ? p.outputs.map(o => h('div', { class: 'out' }, h('div', { class: 'n' }, o.rel), h('div', { class: 's' }, `${mb(o.size)} · ${new Date(o.mtime).toLocaleString()}`),
        h('div', { class: 'row', style: { display: 'flex', gap: '6px' } }, h('a', { href: '/' + o.url, target: '_blank' }, h('button', {}, 'Play')), h('button', { onclick: () => api('reveal', { body: { file: o.file } }) }, 'Folder')))) : [h('div', { class: 'dim', style: { fontSize: '13px' } }, canRender ? 'No renders yet. Render the whole video or select a range first.' : 'This project is a video file.')]));
      side.replaceChildren(tabs, outs);
    }
    tl.notes = p.notes; tl.draw(); drawPins();
  };
  const noteEl = n => h('div', { class: 'note ' + n.status + (curNote === n.id ? ' cur' : ''), onclick: () => openNote(n) },
    n.revision && n.revision!==p.revision?.id ? h('small',{class:'dim'},'Revisi sebelumnya · '+n.revision.slice(0,10)+(n.objectId&&!p.revision.data.scenes.some(s=>s.objects.some(o=>o.id===n.objectId))?' · Objek hilang':' · Periksa ulang')) : null,
    h('div', { class: 'h' }, h('span', { class: 't' }, short(n.t) + (n.t2 != null ? '–' + short(n.t2) : '')), n.x != null ? h('span', {}, '◎ '+(n.objectId||'posisi')) : null, n.image ? h('span', {}, n.frame!=null?'f'+n.frame:'▣ frame') : null, h('span', { class: 'st ' + n.status }, n.status)),
    h('div', { class: 'tx' }, n.text),
    editor && n.status!=='done' && n.revision===p.revision.id ? h('button',{class:'to-agent',onclick:e=>{
      e.stopPropagation();chat.selectNote(n);
    }},'Buka di Chat') : null,
    ...(n.replies || []).map(r => h('div', { class: 'rep' }, h('b', {}, r.by), r.text)),
    curNote === n.id ? h('div', { class: 'acts' },
      n.status !== 'done' ? h('button', { onclick: e => { e.stopPropagation(); setNote(n, { status: 'done' }); } }, '✓ Done') : h('button', { onclick: e => { e.stopPropagation(); setNote(n, { status: 'open' }); } }, 'Reopen'),
      n.status === 'fixed' ? h('button', { onclick: e => { e.stopPropagation(); setNote(n, { status: 'open', reply: 'Not fixed yet — please look again.', by: 'you' }); } }, 'Still wrong') : null,
      h('button', { class: 'ghost', onclick: e => { e.stopPropagation(); if (confirm('Delete this note?')) api(`project/${id}/notes/${n.id}`, { method: 'DELETE' }).then(reload); } }, 'Delete')) : null);
  const openNote = n => { tab='notes';curNote = n.id; tl.curNote = n.id; P.pause(); P.seek(n.t); if (n.t2 != null) { P.range = [n.t, n.t2]; tl.setRange(P.range); } drawSide(); };
  const setNote = (n, b) => api(`project/${id}/notes/${n.id}`, { method: 'PATCH', body: b }).then(reload);
  const reload = async () => { const q = await api('project/' + id); p.notes = q.notes; p.outputs = q.outputs; p.posterUrl = q.posterUrl; drawSide(); };
  const addNote = async () => {
    const text = ta.value.trim(); if (!text) { ta.focus(); return; }
    P.pause();
    if (P.range) P.seek(P.range[0]);
    if(editor && !pin)P.seek(editor.frame()/P.fps);
    await P.settled?.();
    const image = pin?.image || P.snapshot();
    if(editor && !image)return toast('Frame belum siap',true);
    const b = { t: P.range ? P.range[0] : P.t, t2: P.range ? P.range[1] : null, text, x: pin?.x ?? null, y: pin?.y ?? null, image };
    if(editor) Object.assign(b,{revision:p.revision.id,t:(pin?.frame??editor.frame())/P.fps,objectId:pin?.objectId??null});
    let n;
    try {n=await api(`project/${id}/notes`,{body:b});}
    catch(e){return toast(e.message,true);} ta.value = ''; pin = null; curNote = n.id; refreshTime(); await reload(); toast('Note saved');
  };
  const sendToMCP = async () => {
    const r = await api(`project/${id}/send`, { body: {} });
    try { await navigator.clipboard.writeText(r.prompt); toast(`${r.count} note${r.count === 1 ? '' : 's'} sent · also copied — paste into your agent if needed`); }
    catch { toast(`${r.count} notes marked as sent to MCP`); }
    reload();
  };
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addNote(); } if (e.key === 'Escape') { ta.blur(); } e.stopPropagation(); });

  // pins on the picture
  const drawPins = () => {
    stage.querySelectorAll('.pin').forEach(x => x.remove()); if (!P.scale) return;
    const r = stage.getBoundingClientRect(), fr = P.frame.getBoundingClientRect();
    const put = (x, y, cls, label) => stage.append(h('div', { class: 'pin ' + cls, style: { left: (fr.left - r.left + x * fr.width) + 'px', top: (fr.top - r.top + y * fr.height) + 'px' } }, label));
    p.notes.forEach((n, i) => { if ((!n.revision || n.revision===p.revision?.id) && n.x != null && n.status !== 'done' && Math.abs(n.t - P.t) < 0.5) put(n.x, n.y, 'old', ''); });
    if (pin && (!editor||editor.frame()===pin.frame)) put(pin.x, pin.y, '', '+');
  };
  stage.addEventListener('click', async e => {
    if(editor&&!p.revision.data.scenes.length)return;
    if(chat?.comparing())return toast('Kembali ke versi awal untuk memasang pin.');
    const fr = P.frame.getBoundingClientRect(); const x = (e.clientX - fr.left) / fr.width, y = (e.clientY - fr.top) / fr.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    P.pause();
    if(editor){
      if(!P.ready)return;
      P.range=null;tl.setRange(null);
      await P.settled();
      const hit=P.hit(x,y);
      if(!hit || hit.revision!==p.revision.id)return toast('Muat ulang revisi.',true);
      pin={x,y,...hit,image:P.snapshot()};
    } else pin={x,y};
    drawPins(); tab = 'notes'; drawSide(); ta.focus(); refreshTime();
  });

  // time display
  const refreshTime = () => {
    editor?.update();chat?.update();
    tcEl.textContent = `${tc(P.t, P.fps)} / ${short(P.dur)}`; playBtn.textContent = P.playing ? '❚❚' : '▶';
    rngEl.textContent = P.range ? `range ${short(P.range[0])}–${short(P.range[1])} (${(P.range[1] - P.range[0]).toFixed(1)} s)` : '';
    where.textContent = `at ${short(P.range ? P.range[0] : P.t)}${P.range ? '–' + short(P.range[1]) : ''}${pin ? ' · pinned spot' : ''}`;
    if(editor && pin)where.textContent=(pin.objectId||"Posisi")+" · f"+pin.frame;
    if (P.playing) tl.follow(); tl.draw();
  };
  P.onTime = () => { if(editor && pin && editor.frame()!==pin.frame){pin=null;drawPins();} refreshTime(); if (!P.playing) drawPins(); };
  P.onState = () => { refreshTime(); drawPins(); };

  // render
  const startRender = async () => {
    if(chat?.comparing())return toast('Terapkan usulan sebelum render.');
    const r = P.range; const label = r ? `the range ${short(r[0])}–${short(r[1])}` : 'the whole video';
    const submit=async()=>{ await api('render', { body: { id, revision:p.revision?.id, from: r ? r[0] : 0, to: r ? r[1] : null } }); toast(`Rendering ${label} — see Renders`); };
    try{if(review)await review(submit);else await submit();} catch (e) { toast(e.message, true); }
  };
  const onJob = e => { const j = e.detail; if (j.project !== id || !renderBtn) return; renderBtn.textContent = j.state === 'running' && j.progress ? `● ${j.progress.phase === 'frames' ? Math.round(j.progress.done / j.progress.total * 100) + '%' : j.progress.phase}` : '● Render'; };
  const onJobs = e => { const j = e.detail.find(x => x.project === id); if(j && renderBtn && ['done','failed','cancelled'].includes(j.state)){
      renderBtn.textContent='● Render';
      if(j.state==='done')reload();else if(j.error)toast(j.error,true);
    } };

  // keys
  const onKey = e => {
    if (main.querySelector('dialog[open]'))return;
    if (e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||(e.key===' '&&e.target.matches('button,a')))return;
    if (e.target.matches('input, textarea, select')||e.target.closest('.agent-chat')) return;
    const k = e.key;
    if (k === ' ') { e.preventDefault(); P.toggle(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? P.seek(P.t - 1) : P.step(-1); }
    else if (k === 'ArrowRight') { e.preventDefault(); e.shiftKey ? P.seek(P.t + 1) : P.step(1); }
    else if (k === 'k' || k === 'K') P.pause();
    else if (k === 'l' || k === 'L') { P.setRate(Math.min(2, P.playing ? P.rate * 2 : 1)); P.play(); rate.value = P.rate; }
    else if (k === 'j' || k === 'J') P.seek(P.t - 2);
    else if (k === 'i' || k === 'I') { P.range = [Math.min(P.t,P.dur-.1), Math.min(P.dur,Math.max(P.t + 0.1, P.range?.[1] ?? P.dur))]; tl.setRange(P.range); refreshTime(); }
    else if (k === 'o' || k === 'O') { P.range = [Math.max(0,Math.min(P.range?.[0] ?? 0, P.t - 0.1)), Math.max(.1,P.t)]; tl.setRange(P.range); refreshTime(); }
    else if (k === 'Escape') { P.range = null; pin = null; tl.setRange(null); drawPins(); refreshTime(); }
    else if (k === 'n' || k === 'N') { e.preventDefault(); P.pause(); tab = 'notes'; drawSide(); ta.focus(); }
    else if (k === 'Home') P.seek(0); else if (k === 'End') P.seek(P.dur);
  };

  if(p.revision)editor=workspace({p,P,h,api,toast,
    go:t=>{P.pause();P.range=null;tl.setRange(null);P.seek(t);},
    reopen:()=>{sessionStorage.setItem('resume-'+id,String(P.t));route();}
  });
  if(editor)review=productionTools({main,h,api,toast,head,p,P,editor,reopen:()=>{sessionStorage.setItem('resume-'+id,String(P.t));route();}});
  if(editor)collection({main,h,api,toast}).actions({head,p,editor,P,reopen:()=>{sessionStorage.setItem('resume-'+id,String(P.t));route();}});
  if(editor)chat=createChat({h,api,p,P,editor,bus,toast,
    reopen:()=>{ sessionStorage.setItem('resume-'+id,String(P.t));route(); },
    showChat:()=>{tab='chat';drawSide();}
  });
  main.append(h('div', { class:editor?'rv production':'rv' }, head,editor?.rail,stage,side,dock));
  const tl = createTimeline(tlHost, P, { onSeek: t => { P.pause(); P.seek(t); }, onRange: r => { P.range = r; refreshTime(); }, onNote: openNote });
  tl.words = p.words || [];
  if(editor){
    tl.shots=p.revision.data.scenes;
    if(!tl.words.length)tl.words=tl.shots.map(s=>({s:s.start/p.fps,e:s.end/p.fps,w:s.caption}));
  }
  drawSide(); refreshTime();
  api(`project/${id}/peaks`+(editor?'?revision='+p.revision.id:'')).then(pk => { tl.peaks = pk; tl.draw(); }).catch(() => { tl.peaks = { v: [] }; tl.draw(); });
  const onNotes = e => { if (e.detail.id === id) reload(); };
  addEventListener('keydown', onKey); bus.addEventListener('notes', onNotes); bus.addEventListener('job', onJob); bus.addEventListener('jobs', onJobs);
  const onResize = () => requestAnimationFrame(drawPins); addEventListener('resize', onResize);
  return () => { chat?.destroy();P.destroy(); removeEventListener('keydown', onKey); removeEventListener('resize', onResize); bus.removeEventListener('notes', onNotes); bus.removeEventListener('job', onJob); bus.removeEventListener('jobs', onJobs); };
}

// ---------- renders ----------
function rendersPage(main) {
  const wrap = h('div', { class: 'page' }); main.append(wrap);
  const draw = () => wrap.replaceChildren(h('div', { class: 'kick' }, 'Queue'), h('h1', {}, 'Renders'),
    h('p', { class: 'help' }, 'One video at a time; each video is split into chunks that render side by side. Start a render from a video\'s page.'),
    ...(jobs.length ? jobs.map(j => {
      const pr = j.progress, pct = j.state === 'done' ? 100 : pr?.total ? pr.done / pr.total * 100 : 0;
      return h('div', { class: 'job' },
        h('div', { class: 'r1' }, h('a', { class: 'nm', href: '#/p/' + j.project }, j.name),j.revision?h('small',{class:'mono'},j.revision.slice(0,10)):null, h('span', { class: 'dim mono', style: { fontSize: '12px' } }, j.to != null ? `${short(j.from)}–${short(j.to)}` : 'whole video'), h('span', { style: { flex: 1 } }), h('span', { class: 'st ' + j.state }, j.state),
          ['queued', 'running'].includes(j.state) ? h('button', { onclick: () => api(`jobs/${j.id}/cancel`, { body: {} }) }, 'Cancel') : ['failed','cancelled'].includes(j.state)?h('button',{onclick:()=>api('jobs/'+j.id+'/retry',{body:{}}).catch(e=>toast(e.message,true))},'Coba lagi'):j.out?h('button',{onclick:()=>api('reveal',{body:{file:j.out}}).catch(e=>toast(e.message,true))},'Folder'):null),
        h('div', { class: 'prog' }, h('i', { style: { width: pct + '%' } })),
        h('div', { class: 'info' }, j.state === 'running' && pr ? (pr.phase === 'frames' ? `frame ${pr.done}/${pr.total} · ${pr.speed} fps · about ${short(pr.eta)} left` : pr.phase) : j.error || j.out || ''));
    }) : [h('div', { class: 'empty' }, 'No renders in this session yet.')]));
  draw(); bus.addEventListener('job',draw);bus.addEventListener('jobs',draw);
  return () => { bus.removeEventListener('job',draw); bus.removeEventListener('jobs', draw); };
}

// ---------- settings ----------
async function settingsPage(main) {
  const c = await api('config'); const wrap = h('div', { class: 'page' }); main.append(wrap);
  let roots = c.roots.map(r => ({ ...r }));
  const draw = () => wrap.replaceChildren(h('div', { class: 'kick' }, 'Settings'), h('h1', {}, 'Folders'),
    h('p', { class: 'help' }, 'Each "folder" holds one project per subfolder; video files lying in it show up on their own. Use "project" for a single project folder. Paths may be absolute or relative to ', h('code', {}, c.workspace), '.'),
    h('div', { class: 'roots' }, roots.map((r, i) => h('div', { class: 'r' },
      h('input', { value: r.path, oninput: e => r.path = e.target.value }),
      h('select', { onchange: e => r.type = e.target.value }, ['folder', 'project'].map(t => h('option', { value: t, selected: r.type === t }, t))),
      h('button', { class: 'ghost', onclick: () => { roots.splice(i, 1); draw(); } }, 'Remove')))),
    h('div', { style: { display: 'flex', gap: '8px' } }, h('button', { onclick: () => { roots.push({ path: '', type: 'folder' }); draw(); } }, '+ Add folder'),
      h('button', { class: 'acc', onclick: async () => { try { await api('config', { body: { roots: roots.filter(r => r.path.trim()), workers: +$('#workers').value } }); toast('Saved'); } catch (e) { toast(e.message, true); } } }, 'Save')),
    h('h1', { style: { marginTop: '34px' } }, 'Rendering'),
    h('p', { class: 'help' }, 'Parallel chunks per render (each one is a headless Chrome). More is faster but uses more memory.'),
    h('input', { id: 'workers', type: 'number', min: 1, max: 8, value: c.workers, style: { width: '90px' } }),
    metricsPanel({h,api,toast}),
    h('h1', { style: { marginTop: '34px' } }, 'Make any video work here'),
    h('div', { class: 'help', html: `
      <p><b>Code videos</b> (HTML, canvas, WebGL, three.js, anything in a browser): put an <code>index.html</code> in the project folder and let the page expose a time hook:
      <code>window.renderOut = t =&gt; draw(t)</code> (or an async <code>window.__seek(t)</code>) and, optionally, <code>window.__config = { width, height, fps, duration }</code>.
      The studio then plays it with sound, scrubs it frame by frame and renders it in parallel chunks.</p>
      <p><b>Frame sequences</b> (Blender, After Effects, AI image runs): a folder of numbered images (<code>frames/0001.png</code>…). Add <code>studio.json</code> with <code>{"fps": 24, "audio": "music.wav"}</code> if needed.</p>
      <p><b>Video files</b> (mp4, mov, webm): drop them into a watched folder to review and leave notes.</p>
      <p><b>studio.json</b> (optional, in the project folder) overrides anything guessed: <code>title, page, audio, words, width, height, fps, dur, frames, video, status</code>. A transcript (<code>words.json</code>, Whisper output) shows as words on the timeline.</p>` }));
  draw();
}

route();
