import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {registry,store} from '../lib/drift.js';
import {visual} from '../ui/preflight.js';
import {renderProject,verify} from '../lib/render.js';
import {freeze,input,failure,persist,recover,frozen} from '../lib/queue.js';
import {inspect} from '../lib/voice.js';
import {summary,record} from '../lib/metrics.js';
import {manager} from '../lib/agents/manager.js';
import {assign,importAsset,fileFor} from '../lib/collection.js';

const {styles}=registry();
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-export-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.resolve(import.meta.dirname,'../../videos/kereta-uap/project.json'),path.join(dir,'project.json'));
  const revision=store(dir,styles).current();
  const p={id:'p',dir,cfg:{drift:1},dur:16};
  return {dir,p,revision,manifest:styles.get(revision.data.style.id)};
}
const poster=path.resolve(import.meta.dirname,'../ui/styles/illustrated-history/poster.jpg');
test('T30–31 duration, missing media and visual limits',t=>{
  const {p,revision,manifest}=fixture(t),state={revision,manifest};
  assert(!inspect(p,state).some(x=>x.block));
  p.audio='gone.wav';
  assert(inspect(p,state).some(x=>x.block&&x.message.includes('Audio')));
  fs.writeFileSync(path.join(p.dir,p.audio),'test');p.audioDuration=17;
  assert(inspect(p,state).some(x=>x.block&&x.message.includes('Durasi')));
  const data=revision.data;
  data.scenes[1].title='a'.repeat(30);
  data.scenes[1].caption='W'.repeat(45);
  data.scenes[2].caption='one\ntwo\nthree';
  data.scenes[0].end=2;
  const issues=visual(data,{...manifest,tokens:{...manifest.tokens,ink:manifest.tokens.paper}});
  assert(issues.some(i=>i.message.includes('Kontras')));
  assert(issues.some(i=>i.message.includes('margin')));
  for(const id of ['s01','s02','s03'])assert(issues.some(i=>i.block&&i.scene===id));
});
test('T32 initial revision, imported image and audio remain frozen after edits and restart',t=>{
  const {p,revision,manifest}=fixture(t);
  const a=importAsset(p.dir,{name:'a.jpg',src:'data:image/jpeg;base64,'+fs.readFileSync(poster,'base64')});
  revision.data=assign(revision.data,p.dir,{scope:'all',asset:a.id});
  p.audio='vo.wav';fs.writeFileSync(path.join(p.dir,p.audio),'original');
  const j={id:'job',project:p.id,state:'running',bundle:freeze(p,{revision,manifest})};
  persist(p,j);
  fs.unlinkSync(fileFor(p.dir,a.id));fs.writeFileSync(path.join(p.dir,p.audio),'new');
  fs.writeFileSync(path.join(p.dir,'project.json'),'{}');
  const [old]=recover(p);assert.equal(old.state,'failed');
  const data=frozen(p,old);
  assert.deepEqual(data.revision.data,revision.data);
  assert.equal(data.pictures[a.id],'data:image/jpeg;base64,'+fs.readFileSync(poster,'base64'));
  const sound=path.join(p.dir,input(p,old).audio);
  assert.equal(fs.readFileSync(sound,'utf8'),'original');
  fs.writeFileSync(sound,'changed');
  assert.throws(()=>input(p,old),/berubah/);
});
test('T32 ENOSPC at publication leaves no visible output or partial file',async t=>{
  const {dir}=fixture(t);
  fs.copyFileSync(poster,path.join(dir,'im001.jpg'));
  const p={kind:'frames',dir,name:'disk',width:360,height:640,dur:1/30,fps:30,frames:{dir,prefix:'im',start:1,digits:3,ext:'.jpg'}};
  const mock=t.mock.method(fs,'renameSync',()=>{throw Object.assign(Error('ENOSPC'),{code:'ENOSPC'});});
  await assert.rejects(renderProject(p,{}),e=>failure(e).includes('Disk penuh'));
  assert.equal(mock.mock.callCount(),1);
  assert.deepEqual(fs.readdirSync(path.join(dir,'renders')),[]);
  await assert.rejects(verify(poster,{frames:1,width:360,height:640,fps:30,audio:false}),/verifikasi/);
});
test('T35 aggregate successful and failed runs without prompts, account or raw errors',async t=>{
  const {p,dir,revision}=fixture(t);
  const inspect=async()=>({state:'ready',version:'fixture'});
  const m=manager(dir,styles,{inspect,launch:async id=>{
    if(id==='claude')throw Error('private token');
    return JSON.stringify({operations:[{op:'setCaption',sceneId:'s01',value:'private script'}]});
  }});
  for(const provider of ['claude','codex']){
    const {current:{id}}=m.action({action:'start',mode:'edit',frame:0,provider,baseRevision:'initial',prompt:'private prompt'},[]);
    await sleep(20);
    if(provider==='codex')m.action({action:'apply',id});
  }
  record(dir,'preview','ready',revision.data.style,'private token',210);
  const result=summary([p]);
  assert.equal(result.providers.claude.failed,1);
  assert.equal(result.providers.codex.applied,1);
  assert.equal(result.providers.codex.runs,1);
  assert.equal(result.preview.ms,210);
  const raw=fs.readFileSync(path.join(dir,'.studio/metrics/events.jsonl'),'utf8');
  assert(!/private|token|script|prompt|kereta|\.png/i.test(raw+JSON.stringify(result)));
});
