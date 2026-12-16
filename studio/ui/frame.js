// These functions are also serialized into Chrome by render.js. Keep them self-contained.
export function frameReady(w) {
  return w.document.readyState === 'complete' && w.READY !== false &&
    [w.__seek, w.renderOut, w.studioSeek].some(h => typeof h === 'function');
}

export async function drawFrame(w, time, capture = false) {
  const hook = [w.__seek, w.renderOut, w.studioSeek].find(h => typeof h === 'function');
  if (!hook) throw new Error('No time hook');
  await w.studioAssetsReady;
  await w.document.fonts.ready;
  await hook.call(w, time);
  // The hook may have introduced a font or a late asset.
  await w.studioAssetsReady;
  await w.document.fonts.ready;
  if (capture) await new Promise(resolve =>
    w.requestAnimationFrame(() => w.requestAnimationFrame(() => resolve())));
}

// Composite the explicit canvas layers in paint order, including subtitle overlays.
export function snapshotLayers(w, width, height) {
  const canvases = [...w.document.querySelectorAll('canvas')];
  const base = canvases.filter(c => !c.hasAttribute('data-studio-overlay'))
    .sort((a,b) => b.width*b.height-a.width*a.height)[0];
  if (!base || base.width < 200) return null;
  const out = w.document.createElement('canvas');
  out.width = Math.min(width, 1280);
  out.height = Math.round(out.width*height/width);
  const ctx = out.getContext('2d');
  ctx.drawImage(base, 0, 0, out.width, out.height);
  const bounds = base.getBoundingClientRect();
  for (const canvas of canvases.filter(c => c.hasAttribute('data-studio-overlay'))) {
    const rect = canvas.getBoundingClientRect();
    const style = w.getComputedStyle(canvas);
    if (!rect.width || !rect.height || style.visibility === 'hidden') continue;
    const sx = out.width/bounds.width, sy = out.height/bounds.height;
    ctx.globalAlpha = Number(style.opacity);
    ctx.drawImage(canvas, (rect.left-bounds.left)*sx, (rect.top-bounds.top)*sy, rect.width*sx, rect.height*sy);
  }
  return out.toDataURL('image/jpeg', .82);
}
