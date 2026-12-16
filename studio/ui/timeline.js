// Timeline on one canvas: ruler, waveform, transcript words, notes, selected range, playhead.
// Click/drag = scrub · Shift+drag = select a range · wheel = scroll · Ctrl+wheel = zoom at the cursor · click a note = open it
const C = { bg: '#0e0e11', lane: '#121215', line: '#232328', dim: '#8a8a8f', faint: '#55555c', acc: '#cbf43c', wave: '#5c5f52', waveOn: '#cbf43c', word: '#1b1b1f', wordOn: '#2a3314', note: '#ffd95a', sent: '#8fd3ff', fixed: '#cbf43c', range: 'rgba(203,244,60,.12)', text: '#f2f0ea' };
const LANES = { ruler: [0, 20], wave: [22, 62], words: [86, 26], notes: [114, 30] };

export function createTimeline(host, P, { onSeek, onRange, onNote }) {
  const cv = document.createElement('canvas'); host.append(cv);
  const g = cv.getContext('2d'); let W = 0, H = 0, dpr = 1;
  const T = { pps: 0, x0: 0, peaks: null, words: [], notes: [], range: null, curNote: null };
  const dur = () => P.dur || 1;
  const fitAll = () => { T.pps = (W - 20) / dur(); T.x0 = 0; };
  const x = t => 10 + (t - T.x0) * T.pps, tAt = px => Math.max(0, Math.min(dur(), T.x0 + (px - 10) / T.pps));
  const size = () => { const fitted=!T.pps||Math.abs(T.pps*dur()-(W-20))<1; const r = host.getBoundingClientRect(); dpr = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; if(fitted)fitAll(); T.pps = Math.max(T.pps, (W - 20) / dur()); draw(); };
  new ResizeObserver(size).observe(host);
  const fmt = s => s >= 60 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${s.toFixed(s < 10 && T.pps > 200 ? 1 : 0)}s`;

  function draw() {
    if (!W) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    const tA = T.x0, tB = tAt(W);
    for (const [k, [y, h]] of Object.entries(LANES)) if (k !== 'ruler') { g.fillStyle = C.lane; g.fillRect(0, y, W, h); }
    // ruler
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300], step = steps.find(s => s * T.pps >= 70) || 600;
    g.font = '10.5px JetBrains Mono, Consolas, monospace'; g.textBaseline = 'middle';
    for (let s = Math.floor(tA / step) * step; s <= tB; s += step) { const px = x(s); g.fillStyle = C.line; g.fillRect(px, 12, 1, 8); g.fillStyle = C.faint; g.fillText(fmt(s), px + 3, 9); }
    // selected range
    if (T.range) { g.fillStyle = C.range; g.fillRect(x(T.range[0]), 20, x(T.range[1]) - x(T.range[0]), H - 20); g.fillStyle = C.acc; g.fillRect(x(T.range[0]), 20, 1.5, H - 20); g.fillRect(x(T.range[1]), 20, 1.5, H - 20); }
    // waveform
    const [wy, wh] = LANES.wave, mid = wy + wh / 2;
    if (T.peaks?.v?.length) {
      const per = T.peaks.perSec, v = T.peaks.v;
      for (let px = 0; px < W; px++) {
        const a = Math.floor(tAt(px) * per), b = Math.max(a + 1, Math.floor(tAt(px + 1) * per)); let m = 0;
        for (let i = a; i < b && i < v.length; i++) if (v[i] > m) m = v[i];
        const hh = Math.max(1, m / 255 * (wh / 2 - 2)); g.fillStyle = tAt(px) <= P.t ? C.waveOn : C.wave; g.fillRect(px, mid - hh, 1, hh * 2);
      }
    } else if (T.shots) {
      for(const [i,shot] of T.shots.entries()){
        const a=x(shot.start/P.fps), b=x(shot.end/P.fps)-3;
        if(b<0 || a>W)continue;
        const current=P.t>=shot.start/P.fps && P.t<shot.end/P.fps;
        g.fillStyle=current?C.wordOn:C.word;
        g.fillRect(a,wy+2,b-a,wh-4);
        g.fillStyle=current?C.acc:C.dim;
        g.font='bold 12px system-ui';
        g.fillText(shot.title,a+10,mid-7,b-a-16);
        g.font='10px monospace';
        g.fillText('0'+(i+1)+'   '+((shot.end-shot.start)/P.fps).toFixed(1)+'s',a+10,mid+12,b-a-16);
      }
    } else { g.fillStyle = C.faint; g.fillText(P.ready || T.peaks ? 'no sound' : 'reading sound…', 12, mid); }
    // words
    const [yy, yh] = LANES.words; g.font = '11.5px Inter Tight, Segoe UI, sans-serif';
    for (const w of T.words) {
      if (w.e < tA || w.s > tB) continue; const a = x(w.s), b = Math.max(a + 2, x(w.e) - 1), on = P.t >= w.s && P.t < w.e;
      g.fillStyle = on ? C.wordOn : C.word; g.fillRect(a, yy + 2, b - a, yh - 4);
      if (b - a > 14) { g.save(); g.beginPath(); g.rect(a, yy, b - a - 2, yh); g.clip(); g.fillStyle = on ? C.acc : C.dim; g.fillText(w.w, a + 3, yy + yh / 2); g.restore(); }
    }
    // notes
    const [ny, nh] = LANES.notes;
    T.notes.forEach((n, i) => {
      if (n.status === 'done') return; const a = x(n.t), col = n.status === 'sent' ? C.sent : n.status === 'fixed' ? C.fixed : C.note;
      if (n.t2 != null) { g.fillStyle = col + '33'; g.fillRect(a, ny + 4, x(n.t2) - a, nh - 8); }
      g.fillStyle = col; g.beginPath(); g.moveTo(a, ny + 4); g.lineTo(a + 8, ny + 4); g.lineTo(a + 8, ny + 17); g.lineTo(a + 4, ny + 22); g.lineTo(a, ny + 17); g.fill();
      if (T.curNote === n.id) { g.strokeStyle = C.text; g.lineWidth = 1.5; g.strokeRect(a - 2, ny + 2, 12, 22); }
    });
    // lane labels
    g.font = '600 9.5px JetBrains Mono, Consolas, monospace'; g.fillStyle = C.faint;
    if(!T.shots){ g.fillText('SOUND', W - 46, LANES.wave[0] + 8); g.fillText('WORDS', W - 46, yy + 6); } g.fillText('NOTES', W - 46, ny + 6);
    // playhead
    const ph = x(P.t); g.fillStyle = C.acc; g.fillRect(ph - 0.75, 0, 1.5, H); g.beginPath(); g.moveTo(ph - 6, 0); g.lineTo(ph + 6, 0); g.lineTo(ph, 8); g.fill();
  }

  // follow the playhead while playing
  const follow = () => { const px = x(P.t); if (px > W - 40 || px < 0) { T.x0 = Math.max(0, P.t - 20 / T.pps); } };
  let drag = null;
  cv.addEventListener('pointerdown', e => {
    const r = cv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, t = tAt(px);
    if (py >= LANES.notes[0]) { const hit = T.notes.find(n => n.status !== 'done' && Math.abs(x(n.t) + 4 - px) < 8); if (hit) { onNote(hit); return; } }
    cv.setPointerCapture(e.pointerId);
    if (e.shiftKey) { drag = { mode: 'range', a: t }; T.range = [t, t]; } else { drag = { mode: 'seek' }; onSeek(t); }
    draw();
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return; const r = cv.getBoundingClientRect(), t = tAt(e.clientX - r.left);
    if (drag.mode === 'seek') onSeek(t); else { T.range = [Math.min(drag.a, t), Math.max(drag.a, t)]; } draw();
  });
  cv.addEventListener('pointerup', () => { if (drag?.mode === 'range') { if (T.range[1] - T.range[0] < 0.05) T.range = null; onRange(T.range); } drag = null; draw(); });
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const r = cv.getBoundingClientRect(), px = e.clientX - r.left;
    if (e.ctrlKey || e.metaKey) { const t = tAt(px); T.pps = Math.max((W - 20) / dur(), Math.min(800, T.pps * (e.deltaY < 0 ? 1.25 : 0.8))); T.x0 = Math.max(0, t - (px - 10) / T.pps); }
    else T.x0 = Math.max(0, Math.min(dur() - (W - 20) / T.pps, T.x0 + (e.deltaY + e.deltaX) / T.pps));
    draw();
  }, { passive: false });

  return Object.assign(T, { draw, fitAll: () => { fitAll(); draw(); }, follow, setRange: r => { T.range = r; draw(); },
    zoom: f => { T.pps = Math.max((W - 20) / dur(), Math.min(800, T.pps * f)); T.x0 = Math.max(0, P.t - (W / 2) / T.pps); draw(); } });
}
