// Isolated browser test. Never writes to an existing creator project.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-ui-'));
const output=path.resolve(process.argv[2]||'evidence');
fs.mkdirSync(output,{recursive:true});
const root=path.resolve(import.meta.dirname,'../..');
for(const item of ['studio','videos/kereta-uap','videos/hello-studio']){
  fs.cpSync(path.join(root,item),path.join(cwd,item),{recursive:true,
    filter:f=>!['node_modules','config.json','.studio','renders'].includes(path.basename(f))});
}
const port=23000+process.pid%5000,url='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_PORT:String(port)},stdio:['ignore','pipe','inherit']});
let browser;
try{
  await once(server.stdout,'data');
  const api=async key=> (await fetch(url+'/api/'+key)).json();
  const {id}=(await api('projects')).projects.find(p=>p.name.includes('kereta'));
  const endpoint='project/'+id;
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
  page.setDefaultTimeout(20000);
  await page.goto(url+'/#/p/'+id);
  const ready=async()=>{
    await page.locator('.scene-link').first().waitFor();
    await page.locator('.stage .msg').waitFor({state:'detached'});
    await page.waitForFunction(()=>document.querySelector('iframe')?.contentWindow.READY);
  };
  await ready();
  assert.equal(await page.locator('.scene-link').count(),4);
  const frames=[357,118,119,120,359,360,173,435,11,272];
  const checks=await page.evaluate(async frames=>{
    const w=document.querySelector('iframe').contentWindow;
    async function sample(f){
      await w.__seek(f/30);
      const pixels=w.document.querySelector('canvas').getContext('2d').getImageData(0,0,1080,1920);
      const hash=await crypto.subtle.digest('SHA-256',pixels.data);
      return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
    }
    const hashes={};
    for(const f of frames)hashes[f]=await sample(f);
    for(const f of frames.reverse())if(hashes[f]!==await sample(f)) throw Error('Seek mismatch '+f);
    await w.__seek(0);
    return hashes;
  },frames);
  assert.equal(new Set(Object.values(checks)).size,frames.length);
  console.log('Ten deterministic seeks passed');
  const pin=async(x,y,note,expected)=>{
    const fr=await page.locator('.stage .frame').boundingBox();
    await page.mouse.click(fr.x+fr.width*x,fr.y+fr.height*y);
    const input=page.locator('.compose textarea');
    await input.fill(note);
    await input.press('Enter');
    await page.getByText(note,{exact:true}).waitFor();
    const data=await api(endpoint);
    const n=data.notes.find(v=>v.text===note);
    assert.equal(n.objectId,expected);
    assert.ok(fs.statSync(n.image).size>1000);
    assert.ok(Math.abs(x-n.x)<.01 && Math.abs(y-n.y)<.01);
    assert.equal(n.revision,data.revision.id);
    assert.equal(n.frame,0);assert.equal(n.sceneId,'s01');
  };
  await pin(.5,.5,'Perbesar lokomotif','train-01');
  await page.locator('#toast.on').waitFor({state:'hidden'});
  await page.screenshot({path:path.join(output,'Studio.png')});
  await page.setViewportSize({width:1280,height:720});
  await page.waitForFunction(()=>document.querySelector('.stage .frame').getBoundingClientRect().height<=document.querySelector('.stage').clientHeight);
  await pin(.09,.15,'Langit lebih hangat',null);
  await pin(.5,.5,'Lokomotif setelah resize','train-01');
  await page.locator('.scene-link').nth(1).click();
  await page.locator('.caption-editor textarea').fill('Uap mengembang di ketel.');
  await page.getByText('Simpan revisi',{exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('iframe')?.src.includes('revision=r-'));
  await ready();
  const first=await api(endpoint);
  assert.equal(first.revision.data.scenes[1].caption,'Uap mengembang di ketel.');
  await page.reload();await ready();
  assert.equal((await api(endpoint)).notes.length,3);
  await page.locator('.tabs button').filter({hasText:'Notes'}).click();
  assert.equal(await page.locator('.note').count(),3);
  await page.getByText('Urungkan',{exact:true}).click();
  await page.waitForFunction(id=>{const src=document.querySelector('iframe')?.src;return src?.includes('revision=r-')&&!src.includes(id);},first.revision.id);
  await ready();
  const last=await api(endpoint);
  assert.equal(last.revision.parent,first.revision.id);
  assert.match(last.revision.data.scenes[1].caption,/Api/);
  for(const tab of ['Chat','Renders','Notes'])await page.locator('.tabs button').filter({hasText:tab}).click();
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(output,'seeks.json'),JSON.stringify(checks,null,2));
  console.log('PASS object, sky, resize, snapshot, scene edit, reopen, undo and tabs');
}finally{
  await browser?.close();server.kill();fs.rmSync(cwd,{recursive:true,force:true});
}
