import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {readJSON,writeJSON} from '../util.js';
import {record} from '../metrics.js';
import {assets} from '../collection.js';
import {store} from '../drift.js';
import {providers,detect,execute} from './providers.js';
import {context,parseAnswer,proposal,promptFor,requireValue} from './contract.js';

const busy=['checking','running','validating','review'];
export function manager(dir,styles,{inspect=detect,launch=execute,notify=()=>{},idle=120000}={}){
  const file=path.join(dir,'.studio','agent-runs.json');
  const db=store(dir,styles);
  const history=readJSON(file,[]);
  let current=history.at(-1);
  const persist=()=>writeJSON(file,history);
  const locked=()=>busy.includes(current?.state);
  const save=()=>{persist();notify();};
  if(locked()){
    const head=db.current();
    current.state=head.runId===current.id?'applied':'interrupted';
    if(current.state==='applied')current.result=head.id;
    current.ended=Date.now();
    if(!current.reviewed)record(dir,'run-end','interrupted',head.data.style,current.provider,current.ended-current.started);
    persist();
  }
  function state(){
    const runs=history.slice(-24).map(({id,provider,version,mode,state,started,ended,baseRevision,result,summary})=>
      ({id,provider,version,mode,state,started,ended,baseRevision,result,summary}));
    const view=current&&{...runs.at(-1),request:current.request,events:current.events,stalled:current.stalled,error:current.error,
      answer:current.state==='review'?current.answer:undefined};
    return {current:view,runs};
  }
  function end(r,status,error){
    clearTimeout(r.timer);
    r.state=status;r.ended=Date.now();r.error=error;r.stalled=false;
    record(dir,status==='applied'?'apply':status==='rejected'?'reject':'run-end',status,r.context.style,r.provider,r.ended-r.started);
    delete r.candidate;delete r.answer;delete r.context;
    save();
  }
  function pulse(r){
    clearTimeout(r.timer);r.stalled=false;
    r.timer=setTimeout(()=>{r.stalled=true;notify();},idle);
    r.timer.unref();
  }
  async function run(r){
    try{
      const status=await inspect(r.provider);
      if(r.state!=='checking')return;
      if(status.state!=='ready')throw Error('CLI belum siap. Periksa instalasi dan login.');
      r.version=status.version;r.state='running';pulse(r);save();
      const raw=await launch(r.provider,promptFor(r.context),{
        signal:r.abort.signal,event:type=>{
          if(r.state!=='running')return;
          pulse(r);
          r.events.push(type);if(r.events.length>30)r.events.shift();
          notify();
        }
      });
      if(r.state!=='running')return;
      clearTimeout(r.timer);
      r.state='validating';notify();
      const base=db.current();
      if(base.id!==r.baseRevision)return end(r,'conflict','Revisi berubah. Muat ulang.');
      r.answer=parseAnswer(raw);
      r.candidate=proposal(base.data,r.context,r.answer,styles);
      r.reviewed=Date.now();
      record(dir,'run-end','review',r.context.style,r.provider,r.reviewed-r.started);
      r.state='review';r.stalled=false;save();
    }catch(e){
      if(['checking','running','validating'].includes(r.state))end(r,'failed',e.message.slice(0,200));
    }
  }
  function start(body,notes){
    requireValue(!locked(),'Selesaikan run aktif dulu.',409);
    requireValue(Object.hasOwn(providers,body.provider),'Agen tidak dikenal.');
    const rev=db.current();
    const ctx=context(rev,styles.get(rev.data.style.id),body,notes);
    if(body.mode==='story'&&!rev.data.scenes.length)ctx.character=assets(dir).find(a=>!a.missing)?.id;
    const {provider,mode,baseRevision}=body;
    const request={provider,mode,baseRevision,prompt:ctx.instruction,frame:ctx.frame,count:ctx.count,noteId:ctx.note?.id};
    const r={id:randomUUID(),provider,mode,baseRevision,request,started:Date.now(),state:'checking',events:[],
      summary:ctx.instruction.slice(0,160)};
    // Ephemeral execution state and proposed contents must never leak into the run log.
    for(const [key,value] of Object.entries({abort:new AbortController(),context:ctx,timer:null,candidate:null,answer:null}))
      Object.defineProperty(r,key,{value,writable:true,configurable:true});
    if(mode==='story')record(dir,'brief','started',ctx.style,provider);
    record(dir,'run-start','started',ctx.style,provider);
    history.push(r);current=r;save();run(r);
    return state();
  }
  function action(b,notes){
    if(b.action==='start')return start(b,notes);
    const r=current;
    requireValue(r&&b.id===r.id,'Run tidak aktif.',409);
    if(b.action==='apply' && r.state==='applied')return state();
    if(b.action==='retry'){
      requireValue(['failed','cancelled','interrupted'].includes(r.state),'Tidak bisa mengulang run ini.',409);
      return start(r.request,notes);
    }
    requireValue(locked(),'Run sudah berakhir.',409);
    if(b.action==='cancel' && r.state!=='review'){
      end(r,'cancelled');r.abort.abort();return state();
    }
    if(b.action==='wait'&&r.stalled){pulse(r);return state();}
    requireValue(r.state==='review','Usulan belum siap.',409);
    if(b.action==='reject'){end(r,'rejected');return state();}
    const base=db.current();
    if(base.id!==r.baseRevision){end(r,'conflict','Revisi berubah.');return state();}
    if(b.action==='revise' && r.mode==='story'){
      const next=proposal(base.data,r.context,{cards:b.cards},styles);
      r.answer={cards:b.cards};r.candidate=next;save();return state();
    }
    requireValue(b.action==='apply','Aksi tidak dikenal.');
    if(r.mode==='story'&&r.candidate.scenes.some(s=>s.action==='symbol'))requireValue(b.acceptSymbol===true,'Setujui visual simbolis dulu.');
    const rev=db.approve({provider:r.provider,id:r.id,baseRevision:r.baseRevision,data:r.candidate,
      brief:r.mode==='story'?r.context.instruction:base.brief});
    r.result=rev.id;end(r,'applied');return state();
  }
  function preview(id){
    requireValue(current?.state==='review' && current.id===id && db.current().id===current.baseRevision,'Usulan tidak aktif.',409);
    return {id,data:current.candidate};
  }
  return {state,action,preview,locked};
}
