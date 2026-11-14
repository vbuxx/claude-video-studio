// Turns a project into an mp4.
//   page   : headless Chrome over the DevTools protocol, frame by frame, split into parallel chunks (one Chrome each)
//   frames : ffmpeg straight from the image sequence
// Chunks are kept until the final file is made, so a failed chunk can be retried without redoing the others.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { run } from './util.js';

const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(p => p && fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cdpSession(port, profile, W, H) {
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
    '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--force-device-scale-factor=1', '--hide-scrollbars', '--no-first-run', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let target;
  for (let i = 0; i < 80 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === 'page'); } catch { } }
  if (!target) { chrome.kill(); throw new Error('Chrome did not start'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const close = () => { try { ws.close(); } catch { } try { chrome.kill(); } catch { } setTimeout(() => fs.rm(profile, { recursive: true, force: true }, () => { }), 800); };
  return { send, evaluate, close };
}

// seek contract, in order: __seek(t) (may return a promise) → renderOut(t) → studioSeek(t); then two animation frames
const SEEK = t => `(async () => { const t = ${t}; if (window.__seek) await window.__seek(t); else if (window.renderOut) window.renderOut(t); else if (window.studioSeek) await window.studioSeek(t);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return true; })()`;
const READY = `(() => { const ok = window.READY === true || !!window.__meta || typeof window.__seek === 'function' || typeof window.renderOut === 'function'; return ok; })()`;

async function renderChunk({ url, W, H, fps, f0, f1, out, port, onFrame, signal }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-render-'));
  const s = await cdpSession(port, profile, W, H);
  try {
    await s.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await s.send('Page.enable'); await s.send('Page.navigate', { url });
    let ok = false; for (let i = 0; i < 400 && !ok; i++) { await sleep(150); try { ok = await s.evaluate(READY); } catch { } }
    if (!ok) throw new Error('the page never became ready (no __seek / renderOut / READY)');
    await s.evaluate('document.fonts.ready.then(() => true)');
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let ffErr = ''; ff.stderr.on('data', d => ffErr += d);
    const done = new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg: ' + ffErr.slice(-300)))));
    for (let f = f0; f < f1; f++) {
      if (signal.aborted) { ff.stdin.destroy(); throw new Error('cancelled'); }
      await s.evaluate(SEEK(f / fps));
      const { data } = await s.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
      if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
      onFrame();
    }
    ff.stdin.end(); await done;
  } finally { s.close(); }
}

export async function renderProject(p, { baseUrl, from = 0, to, workers = 3, onProgress = () => { }, signal }) {
  if (!['page', 'frames'].includes(p.kind)) throw new Error('only page and frame-sequence projects can be rendered');
  const fps = p.fps, end = Math.min(to ?? p.dur, p.dur || to), stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  if (!(end > from)) throw new Error('unknown length: set "dur" in studio.json or open the live preview once');
  const outDir = path.join(p.dir, 'renders'); fs.mkdirSync(outDir, { recursive: true });
  const part = from > 0 || (to && to < p.dur) ? `-${from.toFixed(1)}-${end.toFixed(1)}s` : '';
  const out = path.join(outDir, `${p.name}${part}-${stamp}.mp4`);
  const audio = p.audio ? path.join(p.dir, p.audio) : null;
  const audioArgs = audio ? ['-ss', String(from), '-t', String(end - from), '-i', audio] : [];
  const mux = audio ? ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-shortest'] : [];

  if (p.kind === 'frames') {
    const fr = p.frames, pattern = path.join(fr.dir, `${fr.prefix}%0${fr.digits}d${fr.ext}`);
    onProgress({ phase: 'encoding', done: 0, total: 1 });
    const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-start_number', String(fr.start + Math.round(from * fps)), '-i', pattern, ...audioArgs,
      '-frames:v', String(Math.round((end - from) * fps)), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', ...mux, '-movflags', '+faststart', out]);
    if (r.code) throw new Error('ffmpeg: ' + r.err.slice(-300));
    return out;
  }

  if (!CHROME) throw new Error('Chrome or Edge was not found (set CHROME_PATH)');
  const W = p.width || 1920, H = p.height || 1080, f0 = Math.round(from * fps), f1 = Math.round(end * fps), total = f1 - f0;
  const n = Math.max(1, Math.min(workers, Math.ceil(total / (fps * 4)))), per = Math.ceil(total / n);
  const tmp = fs.mkdtempSync(path.join(outDir, '.chunks-')); let doneFrames = 0; const t0 = Date.now();
  const url = `${baseUrl}/${p.pageUrl}?render=1`;
  const tick = () => { doneFrames++; if (doneFrames % 10 === 0 || doneFrames === total) { const fpsNow = doneFrames / ((Date.now() - t0) / 1000); onProgress({ phase: 'frames', done: doneFrames, total, speed: +fpsNow.toFixed(1), eta: Math.round((total - doneFrames) / fpsNow) }); } };
  try {
    const chunks = Array.from({ length: n }, (_, i) => ({ a: f0 + i * per, b: Math.min(f1, f0 + (i + 1) * per), file: path.join(tmp, `c${String(i).padStart(3, '0')}.mp4`) })).filter(c => c.b > c.a);
    await Promise.all(chunks.map(async (c, i) => {
      for (let attempt = 0; ; attempt++) {
        try { return await renderChunk({ url, W, H, fps, f0: c.a, f1: c.b, out: c.file, port: 9700 + i * 7 + attempt, onFrame: tick, signal }); }
        catch (e) { if (attempt >= 2 || signal.aborted) throw e; }
      }
    }));
    onProgress({ phase: 'joining', done: total, total });
    fs.writeFileSync(path.join(tmp, 'list.txt'), chunks.map(c => `file '${path.basename(c.file)}'`).join('\n'));
    const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), ...audioArgs, '-c:v', 'copy', ...mux, '-movflags', '+faststart', out]);
    if (r.code) throw new Error('ffmpeg join: ' + r.err.slice(-300));
    return out;
  } finally { fs.rm(tmp, { recursive: true, force: true }, () => { }); }
}
