import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CHROME } from './lib/render.js';
import { readJSON } from './lib/util.js';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = readJSON(path.join(here, 'config.json'), {});
const root = path.resolve(here, config.workspace || '..');
function report(label, value, fix) {
  console.log(value ? 'OK '+label+' · '+value : 'FAIL '+label+' · '+fix);
  if (!value) process.exitCode = 1;
}
report('Node '+process.version, Number(process.versions.node.split('.')[0]) >= 22 && '>=22', 'Install Node.js 22+ and reopen the terminal.');
for (const [label, cmd, arg] of [['Chrome / Edge',CHROME,'--version'],['FFmpeg','ffmpeg','-version'],['ffprobe','ffprobe','-version']]) {
  const result = cmd && spawnSync(cmd, [arg], {encoding:'utf8',timeout:5000});
  report(label, result?.status === 0 && result.stdout.split('\n')[0], arg === '--version'
    ? 'Install Chrome or set CHROME_PATH to an executable browser.'
    : 'Install FFmpeg including ffprobe and add its bin directory to PATH.');
}
const dirs = process.argv.length > 2 ? process.argv.slice(2) :
  [root, ...(config.roots || [{path:'videos'}]).map(r => path.resolve(root, r.path))];
for (const dir of new Set(dirs)) {
  try {
    const tmp = fs.mkdtempSync(path.join(dir,'.drift-check-'));
    fs.rmdirSync(tmp);
    report(dir, 'writable');
  } catch (e) {
    report(dir, false, e.code+' · Create the folder or select a writable project directory in Settings.');
  }
}
