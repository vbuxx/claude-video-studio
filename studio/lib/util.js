// Small shared helpers. No dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const isInside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
export const readJSON = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
export const writeJSON = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v, null, 1)); fs.renameSync(tmp, f); };
export const idOf = s => { let h = 2166136261; for (const c of s.toLowerCase()) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export const run = (cmd, args, opts = {}) => new Promise(res => {
  const p = spawn(cmd, args, { windowsHide: true, ...opts }); let out = '', err = '';
  p.stdout?.on('data', d => out += d); p.stderr?.on('data', d => err += d);
  p.on('error', e => res({ code: -1, out, err: String(e) })); p.on('close', code => res({ code, out, err }));
});
export const probe = async file => {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', file]);
  const j = (() => { try { return JSON.parse(r.out); } catch { return {}; } })();
  const v = (j.streams || []).find(s => s.codec_type === 'video'), [a, b] = (v?.r_frame_rate || '30/1').split('/').map(Number);
  return { dur: +j.format?.duration || 0, width: v?.width || 0, height: v?.height || 0, fps: b ? Math.round(a / b * 100) / 100 : 30, hasVideo: !!v };
};
export const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.hdr': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.srt': 'text/plain; charset=utf-8',
};
// serve one file with Range support (needed for seeking in <video>/<audio>)
export const serveFile = (req, res, file, extra = {}) => {
  let st; try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end('not found'); }
  if (!st.isFile()) { res.writeHead(404); return res.end('not found'); }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', ...extra };
  if (m && (m[1] || m[2])) {
    const a = m[1] ? +m[1] : Math.max(0, st.size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
    if (a >= st.size || b < a) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 });
    fs.createReadStream(file, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
  } else { res.writeHead(200, { ...head, 'Content-Length': st.size }); fs.createReadStream(file).on('error', () => res.destroy()).pipe(res); }
};
