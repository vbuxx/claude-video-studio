import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {manager} from '../lib/agents/manager.js';
import {context,proposal,parseAnswer,promptFor} from '../lib/agents/contract.js';
import {detect,providers} from '../lib/agents/providers.js';
import {registry,store} from '../lib/drift.js';

const {styles}=registry();
const inspect=async()=>({state:'ready',version:'test'});
const edit={action:'start',baseRevision:'initial',provider:'codex',mode:'edit',prompt:'Skala 1.1',frame:42};
const note={id:'n1',text:'lokomotif',revision:'initial',frame:42,objectId:'train-01',x:.5,y:.5};
const operation={op:'setScale',sceneId:'s01',objectId:'train-01',value:1.1};
const response=JSON.stringify({operations:[operation]});
const cards=['station','heat','push','ride'].map(action=>({action,frames:120,title:action,caption:'Coba'}));
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drift-unit-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.resolve(import.meta.dirname,'../../videos/kereta-uap/project.json'),path.join(dir,'project.json'));
  return {dir,db:store(dir,styles)};
}

test('T14 cancellation, timeout, late answer, retry and concurrent lock',async t=>{
  const {dir,db}=setup(t);
  const completions=[];
  const m=manager(dir,styles,{inspect,idle:10,launch:()=>new Promise(resolve=>completions.push(resolve))});
  const {current:{id}}=m.action(edit,[]);
  assert.throws(()=>m.action(edit,[]),/aktif/);
  await sleep(25);
  assert(m.state().current.stalled);
  m.action({action:'wait',id});
  assert(!m.state().current.stalled);
  m.action({id,action:'cancel'});
  const next=m.action({id,action:'retry'},[]).current;
  assert.notEqual(next.id,id);
  completions[0](response);
  await sleep(1);
  assert.equal(m.state().current.state,'running');
  completions[1](response);
  await sleep(1);
  assert.equal(m.state().current.state,'review');
  assert.throws(()=>m.action(edit,[]),/aktif/);
  m.action({id:next.id,action:'reject'});
  assert.equal(db.current().id,'initial');
});
test('T15 only selected object and text data, reject illegal operations and foreign notes',t=>{
  const rev=setup(t).db.current(),style=styles.get(rev.data.style.id);
  const request={...edit,noteId:'n1'};
  const c=context(rev,style,request,[{...note,image:'private.jpg'},{...note,id:'n2',text:'other note'}]);
  assert.doesNotMatch(promptFor(c),/private.jpg|other note|boiler-02/);
  assert.throws(()=>context(rev,style,request,[]));
  assert.throws(()=>context(rev,style,{...request,baseRevision:'old'},[note]));
  for(const override of [{sceneId:'s04'},{objectId:'driver-01'},{op:'setDolly'},{execute:'x'},{value:20}]){
    assert.throws(()=>proposal(rev.data,c,{operations:[{...operation,...override}]},styles));
  }
  assert.throws(()=>parseAnswer('not json'));
  assert.throws(()=>proposal(rev.data,{...c,target:null},{operations:[{op:'setCaption',sceneId:'s01',value:'<script>'}]},styles));
});
test('T16/T17 authentication and provider-specific results',async()=>{
  for(const id of Object.keys(providers)){
    assert.equal((await detect(id,async()=>({code:'ENOENT'}))).state,'missing');
    for(const expected of ['ready','login','unknown']){
      const ok=expected==='ready';
      const mock=async(_,args)=>args[0]==='--version'?{code:0,out:'v1'}:
        {code:ok?0:1,out:expected==='unknown'?'?':id==='codex'?(ok?'Logged in':'Not logged in'):JSON.stringify({loggedIn:ok}),stderr:''};
      assert.equal((await detect(id,mock)).state,expected);
    }
  }
  assert.equal(providers.codex.extract({type:'item.completed',item:{type:'agent_message',text:response}}),response);
  assert.equal(providers.claude.extract({type:'result',result:response}),response);
});
test('T20 storyboard validation, T21 single apply, actor, preserved brief, undo',async t=>{
  const {dir,db}=setup(t);
  const m=manager(dir,styles,{inspect,launch:async()=>JSON.stringify({cards})});
  const {current:{id}}=m.action({...edit,mode:'story',count:4},[]);
  await sleep(1);
  assert.throws(()=>m.action({action:'revise',id,cards:cards.map(c=>({...c,frames:32}))}));
  assert.throws(()=>m.action({action:'revise',id,cards:cards.slice(0,2)}));
  const update=structuredClone(cards);
  update[0].caption='Perubahan';
  m.action({action:'revise',id,cards:update});
  assert.equal(m.preview(id).data.scenes[0].caption,'Perubahan');
  const rev=m.action({action:'apply',id}).current.result;
  assert.equal(m.action({action:'apply',id}).current.result,rev);
  assert.equal(db.current().actor,'codex');
  assert.equal(db.current().brief,edit.prompt);
  assert.equal(db.commit({baseRevision:rev,undo:true}).data.scenes[0].caption,db.read('initial').data.scenes[0].caption);
});
test('Interrupted runs, malformed JSON, signed-out CLI, stale and cross-project proposals',async t=>{
  const {dir,db}=setup(t);
  const start=(launch,auth=inspect)=>{
    const m=manager(dir,styles,{inspect:auth,launch});
    m.action(edit,[]);return m;
  };
  const broken=start(async()=>'{');
  await sleep(1);assert.equal(broken.state().current.state,'failed');
  const login=start(async()=>response,async()=>({state:'login'}));
  await sleep(1);assert.equal(login.state().current.state,'failed');
  const m=start(async()=>response);
  await sleep(1);
  const id=m.state().current.id;
  assert.throws(()=>manager(setup(t).dir,styles).preview(id));
  assert.equal(manager(dir,styles).state().current.state,'interrupted');
  db.commit({baseRevision:'initial',operations:[operation]});
  assert.equal(m.action({action:'apply',id}).current.state,'conflict');
});

test('T29 symbolic storyboard needs explicit consent even with a single agent',async t=>{
  const {dir,db}=setup(t);
  const m=manager(dir,styles,{inspect,launch:async()=>JSON.stringify({cards:cards.map(c=>({...c,action:'symbol'}))})});
  const {current:{id}}=m.action({...edit,mode:'story',prompt:'Siklus air',count:4},[]);
  await sleep(20);
  assert.equal(m.state().current.state,'review');
  assert.throws(()=>m.action({action:'apply',id}),/simbolis/);
  assert.equal(db.current().id,'initial');
  m.action({action:'apply',id,acceptSymbol:true});
  assert(db.current().data.scenes.every(s=>s.action==='symbol'));
});
