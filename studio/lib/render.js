import { frameReady, drawFrame } from '../ui/frame.js';
// Turns a project into an mp4.
//   page   : headless Chrome over the DevTools protocol, frame by frame, split into parallel chunks (one Chrome each)
//   frames : ffmpeg straight from the image sequence
// Publish only after probing the completed temporary file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import { spawn } from 'node:child_process';
import { run } from './util.js';

export const CHROME = [process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(p => p && fs.existsSync(p));
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function cdpSession(profile, W, H) {
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
    '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--force-device-scale-factor=1', '--hide-scrollbars', '--no-first-run', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let target;
  for (let i = 0; i < 80 && !target; i++) { await sleep(250); try { const port=Number(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0]);target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === 'page'); } catch { } }
  if (!target) { chrome.kill(); throw new Error('Chrome did not start'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map();
  ws.onclose=()=>{for(const {rej} of pending.values())rej(Error("Chrome disconnected"));pending.clear();};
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

const SEEK = t => `(${drawFrame.toString()})(window,${JSON.stringify(t)},true)`;
const READY = `(${frameReady.toString()})(window)`;

async function renderChunk({ url, W, H, fps, f0, f1, out, onFrame, signal }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-render-'));
  let ff;
  const s = await cdpSession(profile, W, H);
  try {
    await s.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await s.send('Page.enable'); await s.send('Page.navigate', { url });
    let ok = false; for (let i = 0; i < 400 && !ok; i++) { signal.throwIfAborted();await sleep(150); try { ok = await s.evaluate(READY); } catch { } }
    if (!ok) throw new Error('the page never became ready (no __seek / renderOut / READY)');

    const structured=new URL(url).searchParams.has('frozen');
    if(structured){
      const error=await s.evaluate('window.studioIssues?.find(x=>x.block)');
      if(error)throw Error(error.scene+' · '+error.message);
    }
    ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
    let ffErr = ''; ff.stderr.on('data', d => ffErr += d);
    ff.stdin.on('error',()=>{});
    const done=new Promise(resolve=>{
      ff.once('error',e=>resolve(e));
      ff.once('close',code=>resolve(code===0?null:Error('ffmpeg: '+ffErr.slice(-300))));
    });
    for(let f=f0;f<f1;f++){
      signal.throwIfAborted();
      let data;
      if(structured){
        data=await s.evaluate('('+SEEK(f/fps)+').then(()=>document.querySelector("canvas").toDataURL("image/png").split(",")[1])');
      }else{
        await s.evaluate(SEEK(f/fps));
        ({data}=await s.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:W,height:H,scale:1}}));
      }
      const bytes=Buffer.from(data,'base64');
      // Only the opt-in QA harness sets this path. Capture exactly the encoder input.
      if(structured&&process.env.STUDIO_QA_FRAMES&&[0,42,119,120,239,240,301,359,360,479].includes(f))
        fs.writeFileSync(path.join(process.env.STUDIO_QA_FRAMES,f+'.png'),bytes);
      await new Promise((resolve,reject)=>ff.stdin.write(bytes,e=>e?reject(e):resolve()));
      onFrame();
    }
    ff.stdin.end(); const failure=await done;if(failure)throw failure;
  } finally { ff?.kill();s.close(); }
}

export async function renderProject(p, { baseUrl, from = 0, to, workers = 3, onProgress = () => { }, onMedia=()=>{}, signal=new AbortController().signal }) {
  if (!['page', 'frames'].includes(p.kind)) throw new Error('only page and frame-sequence projects can be rendered');
  const fps = p.fps, end = Math.min(to ?? p.dur, p.dur || to), stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
  if (!(from>=0&&end > from)) throw new Error('unknown length: set "dur" in studio.json or open the live preview once');
  const outDir = path.join(p.dir, 'renders'); fs.mkdirSync(outDir, { recursive: true });
  const part = from > 0 || (to && to < p.dur) ? `-${from.toFixed(1)}-${end.toFixed(1)}s` : '';
  const final = path.join(outDir, `${p.name.replace(/[\\/]/g,'-')}${part}-${stamp}-${randomUUID().slice(0,8)}.mp4`);
  const out=path.join(outDir,'.partial-'+randomUUID()+'.tmp');
  const frames=Math.round(end*fps)-Math.round(from*fps);
  if(frames<1)throw Error('Rentang minimal satu frame.');
  const publish=async()=>{
    signal.throwIfAborted();
    const media=await verify(out,{frames,fps,width:p.width,height:p.height,audio:!!audio});
    signal.throwIfAborted();
    onMedia(media);
    fs.renameSync(out,final);
    return final;
  };
  const audio = p.audio ? path.join(p.dir, p.audio) : null;
  const audioArgs = audio ? ['-ss', String(from), '-t', String(end - from), '-i', audio] : [];
  const mux = audio ? ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-af','apad','-t',String(frames/fps)] : [];

  try{
  if (p.kind === 'frames') {
    const fr = p.frames, pattern = path.join(fr.dir, `${fr.prefix}%0${fr.digits}d${fr.ext}`);
    onProgress({ phase: 'encoding', done: 0, total: 1 });
    const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-start_number', String(fr.start + Math.round(from * fps)), '-i', pattern, ...audioArgs,
      '-frames:v', String(frames), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', ...mux, '-movflags', '+faststart','-f','mp4', out]);
    if (r.code) throw new Error('ffmpeg: ' + r.err.slice(-300));
    return await publish();
  }

  if (!CHROME) throw new Error('Chrome or Edge was not found (set CHROME_PATH)');
  const W = p.width || 1920, H = p.height || 1080, f0 = Math.round(from * fps), f1 = Math.round(end * fps), total = f1 - f0;
  const n = Math.max(1, Math.min(workers, Math.ceil(total / (fps * 4)))), per = Math.ceil(total / n);
  const tmp = fs.mkdtempSync(path.join(outDir, '.chunks-')); let doneFrames = 0; const t0 = Date.now();
  const url = `${baseUrl}/${p.pageUrl}${p.pageUrl.includes('?')?'&':'?'}render=1`;
  const tick = () => { doneFrames++; if (doneFrames % 10 === 0 || doneFrames === total) { const fpsNow = doneFrames / ((Date.now() - t0) / 1000); onProgress({ phase: 'frames', done: doneFrames, total, speed: +fpsNow.toFixed(1), eta: Math.round((total - doneFrames) / fpsNow) }); } };
  try {
    const chunks = Array.from({ length: n }, (_, i) => ({ a: f0 + i * per, b: Math.min(f1, f0 + (i + 1) * per), file: path.join(tmp, `c${String(i).padStart(3, '0')}.mp4`) })).filter(c => c.b > c.a);
    const results=await Promise.allSettled(chunks.map(async (c, i) => {
      for (let attempt = 0; ; attempt++) {
        try { return await renderChunk({ url, W, H, fps, f0: c.a, f1: c.b, out: c.file, onFrame: tick, signal }); }
        catch (e) { if (attempt >= 2 || signal.aborted) throw e; }
      }
    }));
    const failed=results.find(v=>v.status==='rejected');
    if(failed)throw failed.reason;
    signal.throwIfAborted();
    onProgress({ phase: 'joining', done: total, total });
    fs.writeFileSync(path.join(tmp, 'list.txt'), chunks.map(c => `file '${path.basename(c.file)}'`).join('\n'));
    const r = await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), ...audioArgs, '-c:v', 'copy', ...mux, '-movflags', '+faststart','-f','mp4', out]);
    if (r.code) throw new Error('ffmpeg join: ' + r.err.slice(-300));
    return await publish();
  } finally { fs.rm(tmp, { recursive: true, force: true }, () => { }); }
  }finally{fs.rmSync(out,{force:true});}
}

export async function verify(file,{frames,fps,width,height,audio}){
  const probe=await run('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type,width,height,r_frame_rate,nb_frames,duration,start_time','-of','json',file]);
  if(probe.code)throw Error('ffprobe gagal. Periksa berkas dan ruang disk.');
  const {streams}=JSON.parse(probe.out),v=streams.find(s=>s.codec_type==='video'),a=streams.find(s=>s.codec_type==='audio');
  const [n,d]=(v?.r_frame_rate||'0/1').split('/').map(Number);
  if(v?.codec_name!=='h264'||(width&&width!==v.width)||(height&&height!==v.height)||
    Math.abs(n/d-fps)>.01||+v.nb_frames!==frames||!(Math.abs(+v.duration-frames/fps)<=1/fps))
    throw Error('Video gagal verifikasi dimensi, waktu, fps atau jumlah frame.');
  if(!!a!==audio||(a&&(a.codec_name!=='aac'||!(Math.abs(+a.duration-frames/fps)<=1/fps)||!(Math.abs(+a.start_time)<=1/fps))))
    throw Error('Audio gagal verifikasi AAC atau durasi.');
  return {video:v,audio:a||null};
}
