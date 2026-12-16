import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {spawnSync} from 'node:child_process';
import {watchProjects} from '../lib/watch.js';
import {drawFrame,frameReady} from '../ui/frame.js';

test('EMFILE at startup or later leaves other roots and manual refresh usable',()=>{
  const fail=Object.assign(Error('watch failure'),{code:'EMFILE'});
  const logs=[], closed=[];
  const watchers=[new EventEmitter(),new EventEmitter()];
  watchers.forEach((w,i)=>w.close=()=>closed.push(i));
  let i=-1;
  const close=watchProjects(Array(3).fill({path:'.'}),()=>{},()=>{
    if(i++===-1) throw fail;
    return watchers[i-1];
  },message=>logs.push(message));
  watchers[0].emit('error',fail);
  assert.deepEqual(closed,[0]);
  assert.equal(logs.length,2);
  assert.match(logs[1],/Rescan/);
  close();close();
  assert.deepEqual(closed,[0,1]);
});

test('preview and serialized CDP functions wait for assets and select the same hook',async()=>{
  for (const fn of [drawFrame,Function('return '+drawFrame.toString())()]){
    const log=[];
    const w={document:{readyState:'complete',fonts:{ready:Promise.resolve()}},
      studioAssetsReady:Promise.resolve().then(()=>log.push('asset')),
      __seek(t){log.push(t);this.document.fonts.ready=Promise.resolve().then(()=>log.push('font'));},
      renderOut(){log.push('wrong')}, requestAnimationFrame(fn){log.push('raf');fn();}};
    assert.equal(frameReady({...w,READY:false}),false);
    assert.equal(frameReady(w),true);
    await fn(w,0.25,true);
    assert.deepEqual(log,['asset',0.25,'font','raf','raf']);
    delete w.__seek;
    await fn(w,1);
    assert.equal(log.at(-1),'wrong');
    delete w.renderOut;
    assert.equal(frameReady(w),false);
    await assert.rejects(fn(w,1),/No time hook/);
  }
});

test('doctor reports missing media binaries and an invalid directory',()=>{
  const r=spawnSync(process.execPath,['doctor.js','package.json'],{
    cwd:new URL('../',import.meta.url),encoding:'utf8',env:{...process.env,PATH:''}});
  assert.equal(r.status,1);
  for(const label of ['FFmpeg','ffprobe','package.json'])assert.ok(r.stdout.includes('FAIL '+label));
});
