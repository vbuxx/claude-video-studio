// Live browser test in a disposable checkout. Cancellation can still consume quota.
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
const live=process.argv.includes('--live');
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out,{recursive:true});
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-chat-'));
const root=path.resolve(import.meta.dirname,'../..');
for(const item of ['studio','videos/kereta-uap']){
  fs.cpSync(path.join(root,item),path.join(cwd,item),{recursive:true,
    filter:f=>!['node_modules','config.json','.studio','renders'].includes(path.basename(f))});
}
if(!live){
  const adapter=path.join(cwd,'studio/lib/agents/providers.js');
  fs.writeFileSync(adapter,`export const providers={codex:{},claude:{}};
  export async function detect(id){return {id,label:id,state:'ready',version:'fixture'}}
  export async function execute(id,input,{event}){
    event('test.started');
    await new Promise(resolve=>setTimeout(resolve,1200));
    return JSON.stringify(input.includes('Create exactly')?
      {cards:['station','heat','push','ride'].map(action=>({action,title:action,caption:'Kartu uji',frames:120}))}:
      {operations:[{op:'setScale',sceneId:'s01',objectId:'train-01',value:1.1}]});
  }`);
}
const port=18000+process.pid%4000,url='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_PORT:String(port)},stdio:['ignore','pipe','inherit']});
let browser,page;
try{
  await once(server.stdout,'data');
  const api=async key=>(await fetch(url+'/api/'+key)).json();
  const {id}=(await api('projects')).projects[0];
  const project=()=>api('project/'+id);
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  page=await browser.newPage({viewport:{width:1440,height:960}});
  page.setDefaultTimeout(35000);
  const errors=[];
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
  const waitReady=async()=>{
    await page.locator('.agent-chat select[aria-label="Agen"] option').first().waitFor({state:'attached'});
    await page.waitForFunction(()=>document.querySelector('.stage iframe')?.contentWindow.READY && !document.querySelector('.stage .msg'));
  };
  const click=text=>page.getByRole('button',{name:text,exact:true}).click();
  async function cancelRetry(){
    await page.waitForFunction(()=>document.querySelector('.agent-progress')?.textContent.includes(' · ')&&!document.querySelector('.agent-progress').textContent.includes('menunggu'));
    await click('Batalkan');
    await page.getByRole('button',{name:/Coba lagi/}).click();
    await page.locator('.agent-progress').waitFor();
    await page.waitForFunction(()=>document.querySelector('.agent-chat .decision,.agent-chat .request.invalid')||
      [...document.querySelectorAll('.agent-chat button')].some(b=>b.textContent.startsWith('Coba lagi')),{},{timeout:130000});
    assert.equal(await page.locator('.decision').count(),1,await page.locator('.agent-chat').innerText());
  }
  if(!live){
    await page.route('**/api/agents',route=>route.fulfill({json:[
      {id:'codex',label:'Codex',state:'ready'},{id:'claude',label:'Claude Code',state:'missing'}
    ]}));
  }
  await page.goto(url+'/#/p/'+id);
  await waitReady();
  const agen=page.getByLabel('Agen',{exact:true});
  await agen.selectOption('codex');
  await click('Storyboard');
  await page.getByLabel('Instruksi').fill('Bagaimana kereta bergerak? Urutan station, heat, push, ride. Masing-masing 120 frame.');
  await click('Buat storyboard');
  await cancelRetry();
  assert.equal(await page.locator('.story-cards article').count(),4);
  await page.getByLabel('Frame 1',{exact:true}).fill('100');
  assert(await page.getByText('Terapkan',{exact:true}).isDisabled());
  await page.getByLabel('Frame 1',{exact:true}).fill('120');
  await page.getByLabel('Narasi 1',{exact:true}).fill('Apa yang membuat kereta bergerak?');
  await page.getByText('↓',{exact:true}).last().click();
  await page.getByText('↑',{exact:true}).last().click();
  await click('Perbarui preview');
  await page.locator('.proposal-tag').waitFor();
  await page.screenshot({path:path.join(out,'storyboard.png')});
  await click('Terapkan');
  await page.waitForFunction(()=>document.querySelector('.stage iframe')?.src.includes('revision=r-'));
  await waitReady();
  const base=await project();
  assert.equal(base.revision.actor,'codex');
  assert.equal(base.revision.data.scenes[0].caption,'Apa yang membuat kereta bergerak?');
  const box=await page.locator('.stage .frame').boundingBox();
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  await page.locator('.compose textarea').fill('Ubah skala lokomotif yang dipin ke 1.10');
  await click('Add note');
  if(!live){
    await page.unroute('**/api/agents');
    await click('Chat');
    await click('Cek CLI');
    await page.waitForFunction(()=>!document.querySelector('.agent-chat select').disabled);
    await page.locator('.tabs button').filter({hasText:'Notes'}).click();
  }
  await click('Buka di Chat');
  await agen.selectOption('claude');
  await click('Kirim revisi');
  await cancelRetry();
  await click('Lihat usulan');
  await page.locator('.proposal-tag').waitFor();
  await page.screenshot({path:path.join(out,'review.png')});
  await click('Lihat sebelum');
  await click('Terapkan');
  await page.waitForFunction(old=>{
    const src=document.querySelector('.stage iframe')?.src;return src && !src.includes(old);
  },base.revision.id);
  await waitReady();
  const edited=await project();
  assert.equal(edited.revision.actor,'claude');
  assert.equal(edited.revision.data.scenes[0].objects[0].scale,1.1);
  assert.equal(edited.notes[0].status,'open');
  await click('Urungkan');
  await page.waitForFunction(old=>{
    const src=document.querySelector('.stage iframe')?.src;return src && !src.includes(old);
  },edited.revision.id);
  await waitReady();
  assert.deepEqual((await project()).revision.data,base.revision.data);
  const runs=JSON.parse(fs.readFileSync(path.join(cwd,'videos/kereta-uap/.studio/agent-runs.json')));
  assert.deepEqual(runs.slice(0,4).map(r=>r.state),['cancelled','applied','cancelled','applied']);
  assert.equal(new Set(runs.map(r=>r.id)).size,runs.length);
  assert.deepEqual(errors,[]);
  console.log(live?'Live':'Fixture','PASS browser cancel/retry x2, cards, preview, pin, provider switch, approval, undo');
}catch(e){
  if(page){
    console.error(await page.locator('.agent-chat').allInnerTexts());
    await page.screenshot({path:path.join(out,'debug.png')});
  }
  throw e;
}finally{
  await browser?.close();server.kill();fs.rmSync(cwd,{recursive:true,force:true});
}
