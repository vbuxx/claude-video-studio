import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {privateDir,digest,soundFile} from './voice.js';
import {fileFor} from './collection.js';
import {readJSON,writeJSON} from './util.js';
import {requireValue as check} from './agents/contract.js';

const defaultDriver=id=>path.resolve(import.meta.dirname,'../ui/styles',id,'driver.svg');
export const jobView=({id,project,name,from,to,state,progress,out,error,at,ended,revision,media,style,started})=>
  ({id,project,name,from,to,state,progress,out,error,at,ended,revision,media,style,started});
export const failure=e=>e.code==='ENOSPC'||/no space left|disk full/i.test(e.message)?
  'Disk penuh. Kosongkan ruang lalu coba lagi.':e.message;
function root(p){return privateDir(p.dir,'exports');}
function folder(p,id){
  check(/^[a-f0-9]{32}$/.test(id),'Snapshot tidak valid.');
  const dir=path.join(root(p),id);
  check(fs.lstatSync(dir).isDirectory(),'Snapshot hilang.');
  return dir;
}
export function freeze(p,{revision,manifest}){
  const id=randomUUID().replaceAll('-',''),stage=fs.mkdtempSync(path.join(root(p),'.draft-'));
  try{
    const pictures={};
    for(const o of revision.data.scenes.flatMap(s=>s.objects)){
      if(!o.asset||pictures[o.asset])continue;
      const f=o.asset==='conductor'?defaultDriver(manifest.id):fileFor(p.dir,o.asset);
      const type={'.jpg':'jpeg','.png':'png','.svg':'svg+xml'}[path.extname(f)];
      pictures[o.asset]='data:image/'+type+';base64,'+fs.readFileSync(f,'base64');
    }
    const payload=JSON.stringify({revision:{id:revision.id,data:revision.data},manifest,pictures});
    fs.writeFileSync(path.join(stage,'scene.json'),payload,{flush:true});
    const audio=soundFile(p,revision);
    let sound=null;
    if(audio){
      const bytes=fs.readFileSync(audio);sound=digest(bytes);
      fs.writeFileSync(path.join(stage,'sound'),bytes,{flush:true});
    }
    fs.renameSync(stage,path.join(root(p),id));
    return {id,hash:digest(payload),sound};
  }catch(e){fs.rmSync(stage,{force:true,recursive:true});throw e;}
}
export function frozen(p,j){
  const dir=folder(p,j.bundle.id);
  const bytes=fs.readFileSync(path.join(dir,'scene.json'));
  check(digest(bytes)===j.bundle.hash,'Snapshot berubah.');
  return JSON.parse(bytes);
}
export function input(p,j){
  if(!j.bundle)return p;
  const data=frozen(p,j);
  let audio=null;
  if(j.bundle.sound){
    const f=path.join(folder(p,j.bundle.id),'sound');
    check(digest(fs.readFileSync(f))===j.bundle.sound,'Audio snapshot berubah.');
    audio=path.relative(p.dir,f);
  }
  return {...p,pageUrl:'player-demo.html?frozen='+j.id,kind:'page',name:j.name,audio,
    fps:data.revision.data.fps,dur:data.revision.data.frames/data.revision.data.fps,width:1080,height:1920};
}
export function persist(p,j){
  if(!j.bundle)return;
  writeJSON(path.join(root(p),j.id+'.json'),{...jobView(j),bundle:j.bundle});
}
export function recover(p){
  const dir=path.join(p.dir,'.studio','exports');
  if(!p.cfg.drift||!fs.existsSync(dir))return [];
  return fs.readdirSync(root(p)).filter(x=>/^\w+\.json$/.test(x)).flatMap(f=>{
    const j=readJSON(path.join(dir,f));
    if(!j?.bundle||f!==j.id+'.json')return [];
    j.project=p.id;
    if(['running','queued'].includes(j.state)){
      j.state='failed';j.error='Studio dimulai ulang. Coba lagi dari snapshot.';j.ended=Date.now();
      try{persist(p,j);}catch{}
    }
    return [j];
  });
}
