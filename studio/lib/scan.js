// Finds video projects of any kind under the configured roots.
//   page   : a web page that draws the film from code (HTML/CSS/canvas/WebGL); time is driven through the page contract
//   frames : a numbered image sequence (Blender, After Effects exports, AI frames…)
//   video  : finished or raw video files (mp4/mov/webm) — review only
// A project folder may hold studio.json to override anything that is guessed (see docs in README.md).
import fs from 'node:fs';
import path from 'node:path';
import { idOf, readJSON, probe } from './util.js';

const VIDEO = /\.(mp4|mov|webm|m4v|mkv)$/i, AUDIO = /\.(wav|mp3|m4a|ogg|flac)$/i, IMG = /\.(png|jpe?g|webp)$/i;
const SKIP = new Set(['node_modules', '.git', '.studio', 'chunks', 'raw', 'cache', 'tmp']);
const probeCache = new Map();
const cachedProbe = async f => {
  let st; try { st = fs.statSync(f); } catch { return null; }
  const k = f + ':' + st.mtimeMs; if (!probeCache.has(k)) probeCache.set(k, await probe(f)); return probeCache.get(k);
};
// ids survive moving the whole workspace: "<root folder name>/<path inside it>"
const stableId = (f, root) => idOf(path.relative(path.dirname(root), f).split(path.sep).join('/'));
const ls = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

// longest run of numbered images in a folder → { dir, pattern, start, count, ext }
const findSequence = dir => {
  const groups = {};
  for (const e of ls(dir)) {
    if (!e.isFile() || !IMG.test(e.name)) continue;
    const m = /^(.*?)(\d+)(\.\w+)$/.exec(e.name); if (!m) continue;
    const k = m[1] + '|' + m[2].length + '|' + m[3]; (groups[k] ||= []).push(+m[2]);
  }
  let best = null;
  for (const [k, nums] of Object.entries(groups)) if (nums.length >= 10 && (!best || nums.length > best.count)) {
    const [pre, len, ext] = k.split('|'); nums.sort((a, b) => a - b);
    best = { dir, prefix: pre, digits: +len, ext, start: nums[0], count: nums.length };
  }
  return best;
};

export async function readProject(dir, root) {
  const cfg = { ...(readJSON(path.join(dir, '.studio', 'detected.json'), {}) || {}), ...(readJSON(path.join(dir, 'studio.json'), {}) || {}) };
  const entries = ls(dir), files = entries.filter(e => e.isFile()).map(e => e.name);
  const has = f => fs.existsSync(path.join(dir, f));
  const p = { id: stableId(dir, root), name: cfg.title || path.basename(dir), dir, root, cfg, kind: null, outputs: [], notesFile: path.join(dir, '.studio', 'notes.json') };
  // outputs: videos in the folder itself and in renders/
  for (const sub of ['', 'renders']) for (const e of ls(path.join(dir, sub))) if (e.isFile() && VIDEO.test(e.name)) {
    const f = path.join(dir, sub, e.name), st = fs.statSync(f); p.outputs.push({ file: f, rel: path.join(sub, e.name).replace(/\\/g, '/'), size: st.size, mtime: st.mtimeMs });
  }
  p.outputs.sort((a, b) => b.mtime - a.mtime);
  if (cfg.page || has('index.html')) { p.kind = 'page'; p.page = cfg.page || 'index.html'; }
  else {
    const seqDir = cfg.frames ? path.join(dir, path.dirname(cfg.frames)) : [dir, path.join(dir, 'frames'), path.join(dir, 'render'), path.join(dir, 'out')].find(d => findSequence(d));
    const seq = seqDir && findSequence(seqDir);
    if (seq) { p.kind = 'frames'; p.frames = { ...seq, rel: path.relative(dir, seq.dir).replace(/\\/g, '/') }; }
    else if (p.outputs.length) { p.kind = 'video'; p.video = cfg.video ? path.join(dir, cfg.video) : p.outputs[0].file; }
  }
  if (!p.kind) return null;
  // sound: studio.json → common names → largest audio file in the folder
  const audioName = cfg.audio || ['mix.wav', 'final.wav', 'vo.wav', 'audio/mix.wav', 'audio/vo.wav', 'mix.mp3', 'vo.mp3'].find(has)
    || files.filter(f => AUDIO.test(f)).sort((a, b) => fs.statSync(path.join(dir, b)).size - fs.statSync(path.join(dir, a)).size)[0];
  if (audioName && p.kind !== 'video') p.audio = audioName.replace(/\\/g, '/');
  const wordsName = cfg.words || ['words.json', 'transcript.json', 'words.fixed.json'].find(has);
  if (wordsName) p.words = wordsName;
  // timing and size: studio.json wins, then media; pages report the rest themselves when they load
  const media = p.kind === 'video' ? await cachedProbe(p.video) : p.audio ? await cachedProbe(path.join(dir, p.audio)) : null;
  if(p.audio)p.audioDuration=media?.dur;
  p.fps = +cfg.fps || (p.kind === 'video' ? media?.fps : p.kind === 'frames' ? 24 : 30) || 30;
  p.dur = +cfg.dur || (p.kind === 'frames' ? p.frames.count / p.fps : 0) || media?.dur || 0;
  p.width = +cfg.width || (p.kind === 'video' ? media?.width : 0) || 0;
  p.height = +cfg.height || (p.kind === 'video' ? media?.height : 0) || 0;
  if (p.kind === 'frames' && !p.width) { const m = await cachedProbe(path.join(p.frames.dir, p.frames.prefix + String(p.frames.start).padStart(p.frames.digits, '0') + p.frames.ext)); if (m) { p.width = m.width; p.height = m.height; } }
  p.status = cfg.status || 'draft';
  p.mtime = Math.max(...entries.filter(e => e.isFile()).map(e => { try { return fs.statSync(path.join(dir, e.name)).mtimeMs; } catch { return 0; } }), 0);
  const notes = readJSON(p.notesFile, []);
  p.openNotes = notes.filter(n => n.status !== 'done').length;
  return p;
}

// a video file lying directly in a root folder (e.g. finished/) is its own review project
async function looseVideo(file, root) {
  const st = fs.statSync(file), m = await cachedProbe(file), id = stableId(file, root);
  return { id, name: path.basename(file).replace(VIDEO, ''), dir: root, root, cfg: {}, kind: 'video', video: file, loose: true,
    outputs: [{ file, rel: path.basename(file), size: st.size, mtime: st.mtimeMs }], notesFile: path.join(root, '.studio', 'notes-' + id + '.json'),
    fps: m?.fps || 30, dur: m?.dur || 0, width: m?.width || 0, height: m?.height || 0, status: 'draft', mtime: st.mtimeMs,
    openNotes: (readJSON(path.join(root, '.studio', 'notes-' + id + '.json'), []) || []).filter(n => n.status !== 'done').length };
}

// roots: [{ path, type: 'folder' (each subfolder is a project) | 'project' }]
export async function scanAll(roots) {
  const out = [];
  for (const r of roots) {
    if (!fs.existsSync(r.path)) continue;
    if (r.type === 'project') { const p = await readProject(r.path, r.path); if (p) out.push(p); continue; }
    for (const e of ls(r.path)) {
      if (e.isFile() && VIDEO.test(e.name)) { out.push(await looseVideo(path.join(r.path, e.name), r.path)); continue; }
      if (!e.isDirectory() || SKIP.has(e.name) || e.name.startsWith('.')) continue;
      const p = await readProject(path.join(r.path, e.name), r.path); if (p) out.push(p);
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

// any common transcript shape → [{ w, s, e }]
export const normWords = j => {
  const arr = Array.isArray(j) ? j : j?.words || j?.segments?.flatMap(s => s.words || []) || [];
  return arr.map(x => ({ w: String(x.w ?? x.word ?? x.text ?? '').trim(), s: +(x.s ?? x.start ?? 0), e: +(x.e ?? x.end ?? 0) })).filter(x => x.w);
};
