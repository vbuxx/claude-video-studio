// One-provider UI regression. Requires exactly one CLI in PATH, no prompts sent.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {spawn,execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-export-'));
fs.cpSync(path.resolve(import.meta.dirname,'..'),path.join(cwd,'studio'),{recursive:true,filter:f=>!['config.json','node_modules'].includes(path.basename(f))});
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out,{recursive:true});
const origin='http://127.0.0.1:'+(31000+process.pid%5000);
let browser,session,server,page;
async function boot(){
  server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_PORT:origin.split(':').pop()},stdio:['ignore','pipe','inherit']});
  await once(server.stdout,'data');
  session=(await api('session')).session;
}
async function api(route,b,status){
  const r=await fetch(origin+'/api/'+route,{headers:{origin,'x-drift-session':session||'',connection:'close'},...(b?{method:'POST',body:JSON.stringify(b)}:{})});
  const v=await r.json();assert.ok(status?r.status===status:r.ok,v.error||route);return v;
}
try{
  await boot();
  const solo=process.env.SOLO,ext=solo==='codex'?'wav':'mp3';
  const style=(await api('styles')).styles[0];
  const {id}=await api('projects',{title:'Private title',style:{id:style.id,version:style.version},topic:'train'});
  const ep='project/'+id;
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const ready=()=>page.waitForFunction(()=>document.querySelector('.stage iframe')?.contentWindow?.READY&&!document.querySelector('.stage .msg'));
  await page.addInitScript(()=>{
    const Audio=window.Audio;
    window.Audio=class extends Audio{constructor(...args){super(...args);window.sound=this;}};
  });
  await page.goto(origin+'/#/p/'+id);await ready();
  await page.waitForFunction(id=>{
    const select=document.querySelector('.agent-chat select');
    return select?.value===id&&!select.disabled&&select.options.length===1;
  },solo);
  const file=path.join(cwd,'private.'+ext);
  execFileSync('ffmpeg',['-y','-loglevel','error','-f','lavfi','-i','sine=frequency=880:duration=17',file]);
  let trim=false,asked=0;
  page.on('dialog',async d=>{asked++;if(trim)await d.accept();else await d.dismiss();});
  await click('Audio');
  await page.getByLabel('Berkas voice-over').setInputFiles(file);
  await click('Pasang audio');await page.getByText(/Belum disimpan/).waitFor();
  assert.equal((await api(ep)).revision.id,'initial');
  trim=true;await click('Pasang audio');await page.getByText('Audio ✓').waitFor();await ready();
  assert.equal(asked,2);
  const data=await api(ep);assert(data.revision.data.voice.trimmed);
  await page.waitForFunction(()=>window.sound?.readyState>=2);
  assert.equal(await page.evaluate(()=>sound.duration),16);
  for(const [width,height] of [[960,720],[1440,900],[1280,720]]){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>document.activeElement.blur());
    for(const [key,expected] of [['Home',0],['Shift+ArrowRight',1],['ArrowRight',31/30],['ArrowLeft',1],['End',16],['Shift+ArrowLeft',15]]){
      await page.keyboard.press(key);
      assert(Math.abs(await page.evaluate(()=>sound.currentTime)-expected)<1/30,key);
    }
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');await page.waitForFunction(()=>sound.currentTime>.1);
    await page.keyboard.press('k');
    assert(await page.evaluate(()=>sound.paused));
    assert(await page.evaluate(()=>document.querySelector('.rv').scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(out,width+'.png')});
  }
  await click('● Render');await page.getByText('Siap dirender').waitFor();
  await page.screenshot({path:path.join(out,'preflight.png')});
  await click('Tutup');
  const change=(baseRevision,value)=>api(ep+'/drift',{baseRevision,operations:[{op:'setCaption',sceneId:'s01',value}]});
  await page.evaluate(()=>document.activeElement.blur());
  await page.keyboard.press('Tab');
  assert(await page.evaluate(()=>document.activeElement!==document.body));
  await page.evaluate(()=>document.activeElement.blur());
  await page.keyboard.press('n');
  await page.keyboard.type('Old pin');
  await page.keyboard.press('Enter');
  await page.locator('.note .tx',{hasText:'Old pin'}).waitFor();
  await click('Chat');
  await page.getByLabel('Caption adegan').fill('Unpublished text');
  const tooWide=await change(data.revision.id,'W'.repeat(57));
  await click('Simpan revisi');await page.getByText(/Konflik revisi/).waitFor();
  await page.reload();await ready();
  await page.locator('.tabs button').filter({hasText:'Notes'}).click();
  await page.getByText(/Revisi sebelumnya/).waitFor();
  await click('● Render');await page.getByText('Terblokir').waitFor();
  assert(await page.getByText('Mulai render').isDisabled());
  await api('render',{id},422);
  const fixed=await change(tooWide.id,'Private narration');
  await page.reload();await ready();
  await page.keyboard.press('Shift+ArrowRight');await page.keyboard.press('o');
  await click('● Render');await click('Mulai render');
  await page.locator('dialog').waitFor({state:'detached'});
  const [active]=await api('jobs');assert.equal(active.revision,fixed.id);
  const queued=await api('render',{id,to:.5});
  assert.equal(queued.state,'queued');
  await api('jobs/'+queued.id+'/cancel',{});
  await api('jobs/'+active.id+'/cancel',{});
  await api(ep+'/voice',{baseRevision:fixed.id,remove:true});
  const retry=await api('jobs/'+queued.id+'/retry',{});
  assert.equal(retry.revision,fixed.id);
  let result;
  for(let i=0;i<160;i++){
    result=(await api('jobs')).find(j=>j.id===retry.id);
    if(!['running','queued'].includes(result.state))break;
    await sleep(1000);
  }
  assert.equal(result.state,'done',result.error);
  assert.equal(result.media.video.nb_frames,'15');assert.equal(result.media.audio.codec_name,'aac');
  assert.equal((await api(ep)).outputs.length,1);
  await page.goto(origin+'/#/settings');
  await click('Lihat ringkasan');
  const download=page.waitForEvent('download');
  await click('Ekspor ringkasan JSON');
  const summary=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
  assert.equal(summary.render.cancelled,2);assert.equal(summary.render.done,1);
  assert(!/Private|Old pin|Unpublished|\.wav|\.mp3|prompt|token/i.test(JSON.stringify(summary)));
  await page.close();server.kill();await once(server,'close');await boot();
  const jobs=await api('jobs');
  assert.equal(jobs.filter(j=>j.state==='cancelled').length,2);
  assert.equal(jobs.find(j=>j.id===result.id).out,result.out);
  assert.deepEqual(errors,[]);
  console.log(solo,ext,'trim, seek, keyboard, preflight, stale pin, conflict, cancel, retry, summary, restart PASS',summary);
}catch(e){
  if(page&&!page.isClosed()){await page.screenshot({path:path.join(out,'failure.png')});console.log((await page.locator('body').innerText()).slice(-700));}
  throw e;
}finally{await browser?.close();server?.kill();fs.rmSync(cwd,{recursive:true,force:true});}
