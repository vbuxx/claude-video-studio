import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {requireValue as check,proposal} from './agents/contract.js';
import {readJSON,writeJSON} from './util.js';
import {validate} from './drift.js';

const digest=b=>'img-'+createHash('sha256').update(b).digest('hex');
const valid=id=>typeof id==='string'&&/^img-[0-9a-f]{64}$/.test(id);
function directory(dir){
  const root=path.join(dir,'.studio','characters');
  for(const f of [path.dirname(root),root]){
    if(fs.existsSync(f))check(fs.lstatSync(f).isDirectory(),'Folder karakter tidak valid.');
  }
  return root;
}
export function assets(dir){
  const root=directory(dir);
  if(!fs.existsSync(root))return [];
  return fs.readdirSync(root).filter(f=>/^img-[a-f0-9]{64}\.json$/.test(f)).map(f=>{
    const id=f.slice(0,-5), m=readJSON(path.join(root,f));
    check(m?.id===id&&['png','jpg'].includes(m.ext),'Metadata karakter rusak.');
    const file=path.join(root,id+'.'+m.ext);
    return {...m,missing:!fs.existsSync(file)||!fs.lstatSync(file).isFile()||digest(fs.readFileSync(file))!==id};
  });
}
export function fileFor(dir,id){
  const m=assets(dir).find(a=>a.id===id&&!a.missing);
  check(m,'Karakter hilang. Tautkan ulang melalui Aset.',404);
  return path.join(directory(dir),id+'.'+m.ext);
}
export function importAsset(dir,{name,src,relink}){
  check(typeof name==='string'&&name.length<=200&&/\.(png|jpe?g)$/i.test(name),'Pilih PNG atau JPG.');
  check(typeof src==='string'&&src.length<14000000,'Ukuran maksimum 10 MB.');
  const match=/^data:image\/(png|jpeg);base64,([a-zA-Z0-9+/]+=*)$/.exec(src);
  check(match,'Format tidak didukung.');
  const b=Buffer.from(match[2],'base64'), ext=match[1]==='png'?'png':'jpg';
  check(b.length<=10000000 && b.length>24 && (ext==='png'?
    /\.png$/i.test(name)&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.subarray(-8).toString('hex')==='49454e44ae426082':
    /\.jpe?g$/i.test(name)&&b.readUInt16BE(0)===0xffd8&&b.readUInt16BE(b.length-2)===0xffd9),'Isi gambar atau ekstensi salah.');
  const id=digest(b), root=directory(dir), old=assets(dir).find(a=>a.id===id);
  if(relink)check(id===relink,'Gunakan file asli dengan hash yang sama.');
  if(old&&!old.missing)return old;
  // Decode the first frame with a pinned decoder. Never pass a user path to ffmpeg.
  const result=spawnSync('ffmpeg',['-v','error','-xerror','-f','image2pipe','-c:v',ext==='png'?'png':'mjpeg',
    '-max_pixels','16777216','-i','pipe:0','-frames:v','1','-f','framehash','pipe:1'],{input:b,timeout:6000});
  const size=/#dimensions 0:\s*(\d+)x(\d+)/.exec(String(result.stdout));
  check(result.status===0&&size&&/^0,/m.test(String(result.stdout)),'Gambar rusak, lebih dari 16 MP, atau FFmpeg tidak tersedia.');
  const meta={id,ext,name:old?.name||path.basename(name),role:'Karakter',width:+size[1],height:+size[2]};
  fs.mkdirSync(root,{recursive:true});
  const tmp=path.join(root,randomUUID());
  fs.writeFileSync(tmp,b,{flag:'wx'});
  fs.renameSync(tmp,path.join(root,id+'.'+ext));
  if(!old)writeJSON(path.join(root,id+'.json'),meta);
  return meta;
}
export function missing(data,list){
  return [...new Set(data.scenes.flatMap(s=>s.objects).map(o=>o.asset).filter(id=>valid(id)&&!list.some(a=>a.id===id&&!a.missing)))];
}
export function mapStyle(base,target,list,styles){
  const manifest=styles.get(target?.id);
  check(manifest&&manifest.version===target.version,'Versi gaya tidak tersedia.');
  const data=structuredClone(base), conflicts=missing(base,list);
  data.style={id:manifest.id,version:manifest.version};
  const mapping={};
  for(const o of data.scenes.flatMap(s=>s.objects)){
    check(manifest.components.includes(o.component),'Tidak ada padanan untuk '+o.component);
    if(conflicts.includes(o.asset))o.asset='conductor';
    mapping[o.component]=o.component==='driver'?'Karakter':o.component;
  }
  return {data:validate(data,styles),manifest,conflicts,mapping};
}
export function assign(base,dir,{sceneId,asset,scope}){
  if(asset!=='conductor')fileFor(dir,asset);
  const data=structuredClone(base);
  check(['scene','all'].includes(scope),'Pilih cakupan.');
  let changed=false;
  for(const shot of data.scenes){
    if(scope==='scene'&&shot.id!==sceneId)continue;
    for(const o of shot.objects)if(o.component==='driver'&&o.asset!==asset){o.asset=asset;changed=true;}
  }
  check(changed,'Tidak ada perubahan karakter dalam cakupan ini.');
  return data;
}
const stories={
  train:[['station','Di stasiun','Apa yang menggerakkan kereta uap?'],['heat','Ketel mendidih','Api memanaskan air hingga menjadi uap.'],['push','Tenaga uap','Uap bertekanan mendorong piston.'],['ride','Roda berputar','Batang penghubung memutar roda kereta.']],
  mail:[['sort','Kotak pos','Surat masuk ke kotak pos.'],['station','Di stasiun','Petugas menyortir surat menurut kota tujuan.'],['ride','Antarkota','Kereta membawa kantong surat ke kota tujuan.'],['deliver','Tiba di rumah','Petugas mengantar surat ke alamat penerima.']]
};
export function storyboard(base,topic,styles,dir){
  check(Object.hasOwn(stories,topic),'Pilih contoh cerita.');
  const cards=stories[topic].map(([action,title,caption],i)=>({action,title,caption,frames:120}));
  const data=proposal(base,{count:4,character:assets(dir).find(a=>!a.missing)?.id},{cards},styles);
  if(topic==='train')data.scenes.forEach((s,i)=>s.camera.dolly=[1.6,.6,.4,1.2][i]);
  return data;
}
export function createProject(root,b,styles,source){
  check(root,'Tambahkan folder proyek di Settings.');
  const style=source?.revision.data.style||b.style;
  check(styles.get(style?.id)?.version===style?.version&&style?.version,'Pilih versi gaya yang tersedia.');
  const title=b.title?.trim();
  check(title&&title.length<=100&&!/[\\/\x00-\x1f]/.test(title),'Judul harus 1–100 karakter tanpa garis miring.');
  const id='episode-'+randomUUID(),dir=path.join(root,id);
  fs.mkdirSync(root,{recursive:true});
  const tmp=fs.mkdtempSync(path.join(root,'.episode-'));
  try{
    let data=validate({id,title,schemaVersion:1,style,seed:1814,fps:30,frames:480,scenes:[]},styles);
    if(source){
      for(const key of new Set(b.characters||[])){
        const file=fileFor(source.dir,key), dest=directory(tmp);
        fs.mkdirSync(dest,{recursive:true});
        for(const f of [file,path.join(path.dirname(file),key+'.json')])fs.copyFileSync(f,path.join(dest,path.basename(f)));
      }
    }else data=storyboard(data,b.topic,styles,tmp);
    writeJSON(path.join(tmp,'project.json'),data);
    writeJSON(path.join(tmp,'studio.json'),{title,page:'index.html',drift:1,width:1080,height:1920,fps:30,dur:16});
    fs.copyFileSync(path.resolve(import.meta.dirname,'../ui/player-demo.html'),path.join(tmp,'index.html'));
    fs.renameSync(tmp,dir);
    return dir;
  }catch(e){fs.rmSync(tmp,{recursive:true,force:true});throw e;}
}
