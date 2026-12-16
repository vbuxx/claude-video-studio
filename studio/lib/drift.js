import fs from 'node:fs';
import path from 'node:path';
import {createHash, randomUUID} from 'node:crypto';

const json = file => JSON.parse(fs.readFileSync(file,'utf8'));
const check = (condition, label) => {
  if (!condition) throw Object.assign(new Error(label),{status:422});
};
const keys = (obj, fields) => check(obj && Object.keys(obj).sort().join(' ') === fields.split(' ').sort().join(' '),'Unexpected or missing fields');
const name = s => typeof s==='string' && /^[a-z][a-z0-9-]{0,63}$/.test(s);
const text = (s,max=100) => typeof s==='string' && s.trim().length && s.length<=max;
export const required = {
  sort:['letter','postbox'],deliver:['letter','house'],symbol:['symbol'],
  station:['train','driver','platform','track','forest'],
  heat:['boiler'], push:['piston'], ride:['train','driver','track','forest']
};
const supported = new Set(Object.values(required).flat());
export function registry(root=path.resolve(import.meta.dirname,'../ui/styles')){
  const styles = new Map(), errors=[];
  if(!fs.existsSync(root)) return {styles,errors};
  for (const folder of fs.readdirSync(root).sort()){
    try {
      const dir=path.join(root,folder);
      const m=json(path.join(dir,'manifest.json'));
      const file = f=>typeof f==='string' && /^[\w-]+\.\w+$/.test(f)
        && fs.lstatSync(path.join(dir,f)).isFile() && fs.statSync(path.join(dir,f)).size>0;
      check(name(m.id) && m.id===folder && /^\d+\.\d+\.\d+$/.test(m.version) && m.runtime===1,'Unsupported style version');
      check(['illustrated-history','technical-blueprint','low-poly-diorama'].includes(m.id) && file(m.thumbnail) && text(m.motion) && m.fallback==='symbol' && JSON.stringify(m.parameters)===JSON.stringify({scale:[.7,1.3],dolly:[-2,2]}),'Unsupported runtime pack or thumbnail');
      check(text(m.title) && text(m.font) && text(m.guide,800) && m.license==='MIT','Missing style metadata');
      check(file(m.preview) && m.preview.endsWith('.mp4'),'Missing preview');
      check(Array.isArray(m.components) && new Set(m.components).size===supported.size && m.components.length===supported.size && m.components.every(k=>supported.has(k)),'Invalid components');
      keys(m.tokens,'ink brass red teal paper');
      check(Object.values(m.tokens).every(v=>/^#[a-f0-9]{6}$/i.test(v)),'Invalid palette');
      const ids=new Set();
      for(const a of m.assets){
        check(name(a.id) && !ids.has(a.id) && a.license==='MIT' && text(a.source) && file(a.file),'Invalid or unlicensed asset');
        ids.add(a.id);
      }
      check(ids.has('conductor'),'Missing conductor');
      styles.set(m.id,m);
    } catch(e){errors.push({folder,error:e.message});}
  }
  return {styles,errors};
}

export function validate(p,styles){
  check(p?.schemaVersion===1,'Unsupported project version');
  keys(p,'schemaVersion id title style fps frames seed scenes'+(Object.hasOwn(p,'voice')?' voice':''));
  if(p.voice!=null){
    keys(p.voice,'hash ext samples trimmed');
    check(/^[a-f0-9]{64}$/.test(p.voice.hash)&&['mp3','wav'].includes(p.voice.ext)&&typeof p.voice.trimmed==='boolean'&&Number.isInteger(p.voice.samples)&&p.voice.samples>0&&p.voice.samples<=p.frames*1600,'Invalid voice');
  }
  keys(p.style,'id version');
  const m=styles.get(p.style.id);
  check(m && m.version===p.style.version,'Style version unavailable · Pulihkan paket '+p.style.id+' v'+p.style.version+' di studio/ui/styles lalu mulai ulang Studio.');
  check(name(p.id) && text(p.title) && Number.isSafeInteger(p.seed),'Invalid project');
  check(p.fps===30 && p.frames>=450 && p.frames<=1800,'Invalid duration');
  check(Array.isArray(p.scenes) && (p.scenes.length===0||p.scenes.length>=3) && p.scenes.length<=8,'Invalid scene count');
  const ids=new Set();
  const register=id=>{check(name(id) && !ids.has(id),'Duplicate or invalid ID');ids.add(id);};
  let next=0;
  for(const s of p.scenes){
    keys(s,'id start end title caption action camera objects');
    register(s.id);
    check(s.start===next && Number.isInteger(s.end) && s.end>s.start,'Non-contiguous frames');
    next=s.end;
    keys(s.camera,'dolly');
    check(Number.isFinite(s.camera.dolly) && Math.abs(s.camera.dolly)<=2,'Invalid dolly');
    check(text(s.title) && text(s.caption,60) && Object.hasOwn(required,s.action),'Invalid scene');
    const needed=new Set(required[s.action]);
    for(const o of s.objects){
      keys(o,'id component scale asset');
      register(o.id);
      check(needed.delete(o.component) && m.components.includes(o.component),'Unknown component');
      check(Number.isFinite(o.scale) && o.scale>=0.7 && o.scale<=1.3,'Invalid scale');
      check(o.component==='driver' ? (m.assets.some(a=>a.id===o.asset)||/^img-[a-f0-9]{64}$/.test(o.asset)) : o.asset===null,'Foreign asset');
    }
    check(!needed.size,'Missing component');
  }
  check(!p.scenes.length||next===p.frames,'Duration mismatch');
  return p;
}

export function apply(p,ops,styles){
  check(Array.isArray(ops) && ops.length>0 && ops.length<=20,'Invalid operations');
  const draft=structuredClone(p);
  for(const op of ops){
    const scene=draft.scenes.find(s=>s.id===op.sceneId);
    check(scene,'Unknown scene');
    if(op.op==='setScale'){
      keys(op,'op sceneId objectId value');
      const target=scene.objects.find(o=>o.id===op.objectId);
      check(target,'Unknown object');
      target.scale=op.value;
    } else {
      keys(op,'op sceneId value');
      if(op.op==='setCaption') scene.caption=op.value;
      else if(op.op==='setDolly') scene.camera.dolly=op.value;
      else check(false,'Unsupported operation');
    }
  }
  return validate(draft,styles);
}

const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
export function store(dir,styles){
  const folder=path.join(dir,'.studio','revisions');
  const head=path.join(folder,'HEAD.json');
  function read(id){
    check(/^(initial|r-[a-f0-9-]{36})$/.test(id),'Invalid revision');
    const file=path.join(folder,id+'.json');
    const rev=id==='initial' && !fs.existsSync(file) ?
      {id,parent:null,undoTarget:null,data:json(path.join(dir,'project.json'))} : json(file);
    check(rev.id===id && ((id==='initial'&&!fs.existsSync(file))||rev.hash===hash(rev.data)),'Corrupt snapshot');
    validate(rev.data,styles);
    return rev;
  }
  function current(){
    if(!fs.existsSync(head))return read('initial');
    const meta=json(head);
    check(meta.schemaVersion===1,'Unsupported HEAD version');
    return read(meta.id);
  }
  // Synchronous compare-and-swap in the single local server. HEAD publishes last.
  function commit(request,beforePublish=()=>{},approved=null){
    check(json(path.join(dir,'project.json')).schemaVersion===1,'Unsupported project version');
    const prev=current();
    if(request.baseRevision!==prev.id)throw Object.assign(Error('Revision changed. Reload project.'),{status:409});
    const undo=request.undo===true;
    if(!approved)keys(request,undo?'baseRevision undo':'baseRevision operations');
    if(undo)check(prev.undoTarget,'No previous revision');
    const target=undo?read(prev.undoTarget):null;
    const data=approved?validate(approved.data,styles):undo?target.data:apply(prev.data,request.operations,styles);
    const id='r-'+randomUUID();
    const rev={id,parent:prev.id,undoTarget:undo?(target.undoTarget??null):prev.id,actor:approved?.provider||'creator',runId:approved?.id??null,brief:approved?.brief??(target||prev).brief??'',time:Date.now(),hash:hash(data),data};
    fs.mkdirSync(folder,{recursive:true});
    const write=(dest,value)=>{
      const tmp=dest+'.'+randomUUID()+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify(value),{flag:'wx',flush:true});
      fs.renameSync(tmp,dest);
    };
    if(prev.id==='initial' && !fs.existsSync(path.join(folder,'initial.json')))
      write(path.join(folder,'initial.json'),{...prev,hash:hash(prev.data)});
    write(path.join(folder,id+'.json'),rev);
    beforePublish();
    write(head,{schemaVersion:1,id});
    return rev;
  }
  return {current,read,commit,approve:run=>commit({baseRevision:run.baseRevision},undefined,run)};
}
