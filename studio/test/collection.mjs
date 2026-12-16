import {createRequire} from 'node:module';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out,{recursive:true});
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-collection-'));
fs.cpSync(path.resolve(import.meta.dirname,'..'),path.join(cwd,'studio'),{recursive:true,filter:f=>!['config.json','node_modules'].includes(path.basename(f))});
const url='http://127.0.0.1:'+(20000+process.pid%5000);
const server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_PORT:url.split(':').pop()},stdio:['ignore','pipe','inherit']});
let browser,page,session;
async function api(route,data,status){
  const res=await fetch(url+'/api/'+route,{headers:{Origin:url,'x-drift-session':session||''},...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const j=await res.json();assert(status?res.status===status:res.ok,route+' '+j.error);return j;
}
try{
  await once(server.stdout,'data');
  session=(await api('session')).session;
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  page=await browser.newPage({viewport:{width:1366,height:900}});
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  page.on('dialog',d=>d.accept());
  await page.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const wait=async()=>page.waitForFunction(()=>document.querySelector('.frame iframe')?.contentWindow?.READY);
  const project=()=>api('project/'+page.url().split('/').pop());
  const set=async fn=>{
    const old=(await project()).revision.id;
    await fn();
    await page.waitForFunction(old=>document.querySelector('.caption-editor small:last-child')?.textContent.includes('REV')&&!document.querySelector('.caption-editor small:last-child').textContent.includes(old.slice(0,10)),old);
    await wait();
  };
  const {styles,errors:bad}=await api('styles');
  assert.equal(styles.length,3);assert.deepEqual(bad,[]);
  await page.goto(url+'/#/styles');
  await page.waitForFunction(()=>document.querySelectorAll('video').length===3&&[...document.querySelectorAll('video')].every(v=>v.readyState>=1));
  for(const video of await page.locator('video').all()){
    await video.evaluate(async v=>{await v.play();await new Promise(r=>v.ontimeupdate=r);v.pause();});
    assert(await video.evaluate(v=>v.paused&&v.currentTime>0&&v.duration===16));
  }
  await page.screenshot({path:path.join(out,'gallery.png')});
  await page.locator('summary').first().click();
  await page.getByText('Pakai gaya').first().click();await click('Buat proyek');await wait();
  const orig=await project(),ep='project/'+orig.id;
  if(process.env.SOLO){
    const other=process.env.SOLO==='claude'?'codex':'claude';
    await page.evaluate(([id,other])=>localStorage.setItem('agent-'+id,other),[orig.id,other]);
    await page.reload();await wait();
    await page.waitForFunction(expected=>{
      const select=document.querySelector('.agent-chat select');
      return select?.value===expected&&!select.disabled&&select.options.length===1;
    },process.env.SOLO);
    console.log('only',process.env.SOLO,'ready after stale preference');
  }
  assert.deepEqual(orig.revision.data.style,{id:styles[0].id,version:styles[0].version});
  console.log('gallery ok');
  const input=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=150;c.height=250;
    const g=c.getContext('2d');g.fillStyle='red';g.fillRect(45,30,80,200);return c.toDataURL();
  });
  const png={name:'tokoh.png',mimeType:'image/png',buffer:Buffer.from(input.split(',')[1],'base64')};
  await click('Aset');await page.getByLabel('Impor karakter').setInputFiles(png);
  await page.getByText('tokoh.png').waitFor();
  const [asset]=await api(ep+'/assets');
  const file=path.join(orig.dir,'.studio/characters',asset.id+'.png');
  assert.deepEqual(fs.readFileSync(file),png.buffer);
  await page.getByLabel('Cakupan').selectOption('scene');
  await set(()=>click('Gunakan'));
  const assigned=await project();
  assert.equal(assigned.revision.data.scenes[0].objects[1].asset,asset.id);
  assert.equal(assigned.revision.data.scenes[3].objects[1].asset,'conductor');
  await click('Ganti gaya');await page.waitForSelector('.pair iframe');await click('Batal');
  assert.equal((await project()).revision.id,assigned.revision.id);
  await click('Ganti gaya');await set(()=>click('Terapkan gaya'));
  const changed=await project();
  assert.equal(changed.revision.data.style.id,styles[1].id);
  assert.deepEqual(changed.revision.data.scenes,assigned.revision.data.scenes);
  await set(()=>click('Urungkan'));
  assert.deepEqual((await project()).revision.data,assigned.revision.data);
  fs.unlinkSync(file);
  await click('Ganti gaya');
  await page.waitForFunction(()=>document.querySelector('.pair + input')?.disabled===false);
  assert(await page.getByText('Terapkan gaya').isDisabled());
  const baseRevision=(await project()).revision.id;
  const style={id:styles[2].id,version:styles[2].version};
  await api(ep+'/style',{baseRevision,style},409);
  await api('render',{id:orig.id},422);
  await click('Batal');await page.reload();await wait();
  await click('Aset · hilang');await page.getByLabel('Tautkan ulang').setInputFiles(png);
  await page.getByText('Aset',{exact:true}).waitFor();await wait();
  assert.deepEqual(fs.readFileSync(file),png.buffer);
  await api(ep+'/assets',{baseRevision,name:'copy.png',src:input});
  assert.equal((await api(ep+'/assets')).length,1);
  await click('Aset');await set(()=>click('Gunakan'));
  const source=await project();
  assert.equal(source.revision.data.scenes[3].objects[1].asset,asset.id);
  console.log('assets, switch, cancel, conflict, undo ok');
  await click('Episode baru');await page.getByLabel('Judul episode').fill('Episode dua');
  await page.locator('.pick input').check();await click('Buat episode');
  await page.waitForSelector('text=Contoh surat');await wait();
  const dupe=await project();
  assert.deepEqual(dupe.revision.data.scenes,[]);
  assert.deepEqual(dupe.revision.data.style,source.revision.data.style);
  assert.deepEqual(dupe.notes,[]);assert.deepEqual(dupe.outputs,[]);assert.equal(dupe.audioUrl,null);
  assert.deepEqual((await api('project/'+dupe.id+'/runs')).runs,[]);
  await set(()=>click('Contoh surat'));
  assert.equal((await project()).revision.data.scenes[1].objects[1].asset,asset.id);
  assert.deepEqual((await api(ep)).revision,source.revision);
  console.log('episode ok');
  for(const m of styles)for(const topic of ['train','mail']){
    const {id}=await api('projects',{topic,title:topic,style:{id:m.id,version:m.version}});
    const data=await api('project/'+id);
    await page.goto(url+'/'+data.pageUrl);
    await page.waitForFunction(()=>window.READY);
    const sheet=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=1080;c.height=480;
      for(let i=0;i<4;i++){
        window.__seek(i*4+1.7);
        c.getContext('2d').drawImage(document.querySelector('canvas'),i*270,0,270,480);
      }
      return c.toDataURL('image/jpeg',.94);
    });
    fs.writeFileSync(path.join(out,topic+'-'+m.id+'.jpg'),Buffer.from(sheet.split(',')[1],'base64'));
  }
  assert.deepEqual(errors,[]);console.log('six stories ok');
}catch(e){
  await page?.screenshot({path:path.join(out,'failure.png')});
  console.log((await page?.locator('body').innerText())?.slice(-700));throw e;
}finally{await browser?.close();server.kill();fs.rmSync(cwd,{recursive:true,force:true});}
