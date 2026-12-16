import { frameReady, drawFrame, snapshotLayers } from './frame.js';
// One player for every kind of project. All share: seek(t), play(), pause(), t, dur, w, h, snapshot().
//   page   : the film page runs in an iframe; the studio owns the clock and calls the page's time hook every frame
//            hooks, first found wins: __seek(t) → renderOut(t) → studioSeek(t)
//            size/length: window.__config {width,height,fps,duration} → __meta → studio.json → biggest canvas → 1920×1080
//   video  : a <video> element
//   frames : numbered images, preloaded around the playhead; optional sound
export function createPlayer(p, host, { onReady = () => { }, onError = () => { } } = {}) {
  const P = { t: 0, dur: p.dur || 0, fps: p.fps || 30, w: p.width || 0, h: p.height || 0, playing: false, ready: false, rate: 1, loop: false, range: null };
  const frame = document.createElement('div'); frame.className = 'frame'; host.append(frame);
  let audio = null, clock0 = 0, t0 = 0, raf = 0, destroyed = false, draw = () => { }, snap = () => null, pending = null;
  const fit = () => {
    if (!P.w) return; const r = host.getBoundingClientRect(), s = Math.min((r.width - 24) / P.w, (r.height - 24) / P.h);
    frame.style.width = P.w + 'px'; frame.style.height = P.h + 'px';
    frame.style.transform = `translate(${(r.width - P.w * s) / 2}px, ${(r.height - P.h * s) / 2}px) scale(${s})`; P.scale = s;
  };
  const ro = new ResizeObserver(fit); ro.observe(host);
  const ready = () => { P.ready = true; fit(); draw(P.t); onReady(P); };
  const grab = src => { const c = document.createElement('canvas'); c.width = Math.min(P.w, 1280); c.height = Math.round(c.width * P.h / P.w); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .82); };

  if (p.audioUrl && p.kind !== 'video') { audio = new Audio('/' + p.audioUrl); audio.preload = 'auto'; audio.addEventListener('loadedmetadata', () => { if (!P.dur) P.dur = audio.duration; }); }

  if (p.kind === 'page') {
    const f = document.createElement('iframe'); f.src = '/' + p.pageUrl + (p.pageUrl.includes('?')?'&':'?') + 'studio=1'; frame.append(f);
    const started = performance.now();
    const wait = setInterval(() => {
      if (destroyed) return clearInterval(wait);
      let w; try { w = f.contentWindow; } catch { }
      if (w && frameReady(w)) {
        clearInterval(wait);
        const c = w.__config || w.VH_CONFIG || {}, m = w.__meta || {};
        const cv = [...w.document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
        P.w = +c.width || p.width || (cv && cv.width >= 200 ? cv.width : 1920); P.h = +c.height || p.height || (cv && cv.height >= 200 ? cv.height : 1080);
        P.dur = +c.duration || +m.duration || P.dur; P.fps = +c.fps || +m.fps || P.fps;
        let latest, failed;
        // Coalesce scrub events but always paint the last requested frame.
        draw = t => {
          latest = t;
          if (pending) return;
          pending = (async () => {
            while (!destroyed && latest !== undefined) {
              const next = latest;
              latest = undefined;
              failed = false;
              try { await drawFrame(w, next); }
              catch (error) { failed = true; onError(error.message); }
            }
          })().finally(() => { pending = null; });
        };
        P.hit = (x,y) => w.studioHit?.(x,y);
        P.settled = () => pending || Promise.resolve();
        snap = () => {
          if (failed || pending) return null;
          try { return snapshotLayers(w, P.w, P.h); }
          catch (error) { onError(error.message); return null; }
        };
        ready();
      } else if (performance.now() - started > 90000) { clearInterval(wait); onError('The page never exposed a time hook (renderOut / __seek). It plays on its own; notes still work.'); P.w = p.width || 1920; P.h = p.height || 1080; fit(); }
    }, 100);
    f.addEventListener('load', () => { try { f.contentWindow.addEventListener('error', e => onError(e.message)); } catch { } });
  } else if (p.kind === 'video') {
    const v = document.createElement('video'); v.src = '/' + p.videoUrl; v.preload = 'auto'; v.playsInline = true; frame.append(v);
    v.addEventListener('loadedmetadata', () => { P.w = v.videoWidth; P.h = v.videoHeight; P.dur = v.duration; ready(); });
    v.addEventListener('error', () => onError('This video cannot be played in the browser (codec?).'));
    audio = v; draw = t => { if (Math.abs(v.currentTime - t) > 0.04 && !P.playing) v.currentTime = t; };
    snap = () => grab(v);
  } else if (p.kind === 'frames') {
    const fu = p.framesUrl, img = document.createElement('img'); img.className = 'fr'; frame.append(img);
    const src = i => `/${fu.base}/${fu.prefix}${String(fu.start + i).padStart(fu.digits, '0')}${fu.ext}`;
    const cache = new Map(); const load = i => { if (i < 0 || i >= fu.count || cache.has(i)) return; const im = new Image(); im.src = src(i); cache.set(i, im); if (cache.size > 240) cache.delete(cache.keys().next().value); };
    P.dur = P.dur || fu.count / P.fps;
    draw = t => { const i = Math.min(fu.count - 1, Math.max(0, Math.floor(t * P.fps + 1e-6))); const im = cache.get(i); img.src = im?.complete ? im.src : src(i); for (let k = 1; k < 48; k++) load(i + k); };
    snap = () => img.naturalWidth ? grab(img) : null;
    img.addEventListener('load', function first() { img.removeEventListener('load', first); P.w = P.w || img.naturalWidth; P.h = P.h || img.naturalHeight; ready(); });
    draw(0);
  }

  const now = () => audio && !audio.paused ? audio.currentTime : t0 + (performance.now() - clock0) / 1000 * P.rate;
  const loop = () => {
    if (destroyed) return; raf = requestAnimationFrame(loop);
    if (!P.playing) return;
    let t = now(); const end = P.range ? P.range[1] : P.dur;
    if (t >= end) { if (P.loop || P.range) { seek(P.range ? P.range[0] : 0); start(); return; } t = end; pause(); }
    P.t = t; draw(t); P.onTime?.(t);
  };
  const start = () => { clock0 = performance.now(); t0 = P.t; if (audio) { audio.currentTime = P.t; if(P.t>=audio.duration)return; audio.playbackRate = P.rate; audio.play().catch(() => { }); } };
  function play() { if (!P.ready && p.kind !== 'page') return; if (P.t >= (P.range ? P.range[1] : P.dur) - 0.01) P.t = P.range ? P.range[0] : 0; P.playing = true; start(); P.onState?.(); }
  function pause() { P.playing = false; if (audio) audio.pause(); P.t = Math.min(P.t, P.dur || P.t); P.onState?.(); }
  function seek(t) { P.t = Math.max(0, Math.min(P.dur || t, t)); if (audio){audio.currentTime = P.t;if(P.playing&&audio.paused&&P.t<audio.duration)audio.play().catch(()=>{});} clock0 = performance.now(); t0 = P.t; draw(P.t); P.onTime?.(P.t); }
  Object.assign(P, { play, pause, seek, toggle: () => P.playing ? pause() : play(), step: n => { pause(); seek(Math.round(P.t * P.fps + n) / P.fps); },
    setRate: r => { P.rate = r; if (audio) audio.playbackRate = r; if (P.playing) start(); }, snapshot: () => snap(), fit, frame,
    destroy: () => { destroyed = true; cancelAnimationFrame(raf); ro.disconnect(); if (audio) { audio.pause(); audio.src = ''; } frame.remove(); } });
  raf = requestAnimationFrame(loop);
  return P;
}
