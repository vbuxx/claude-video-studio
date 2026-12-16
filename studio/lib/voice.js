import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {isInside} from './util.js';
import {requireValue as check} from './agents/contract.js';
import {assets,missing} from './collection.js';
import {visual} from '../ui/preflight.js';

export const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const exec=promisify(execFile);
export function privateDir(dir,leaf){
  let root=dir;
  for(const part of ['.studio',leaf]){
    root=path.join(root,part);
    if(!fs.existsSync(root))fs.mkdirSync(root);
    check(fs.lstatSync(root).isDirectory(),'Folder Studio tidak valid.');
  }
  return root;
}
export async function voice(p,b){
  if(b.remove===true)return null;
  const match=typeof b.src==='string'&&/^data:[^,]*;base64,([A-Za-z0-9+/]+=*)$/.exec(b.src);
  check(match&&/\.(mp3|wav)$/i.test(b.name),'Pilih WAV atau MP3.');
  const bytes=Buffer.from(match[1],'base64');
  check(bytes.length>32&&bytes.length<=25000000,'Batas audio 25 MB.');
  const ext=b.name.split('.').pop().toLowerCase();
  const dir=privateDir(p.dir,'voice'),tmp=path.join(dir,randomUUID());
  try{
    fs.writeFileSync(tmp,bytes,{flag:'wx'});
    const samples=Math.round(p.dur*48000);
    // Decode through a fixed demuxer, including MP3 gapless metadata. One extra
    // sample detects overrun without decoding an arbitrarily long input.
    const {stdout}=await exec('ffmpeg',['-v','error','-xerror','-f',ext,'-i',tmp,'-map','0:a:0','-ac','2','-ar','48000',
      '-t',String(p.dur+.1),'-f','s16le','pipe:1'],{encoding:'buffer',maxBuffer:13000000,timeout:20000});
    check(stdout.length,'Audio kosong.');
    const count=stdout.length/4;
    if(count>samples&&b.trim!==true)return {needsTrim:true};
    const wav=Buffer.alloc(44+samples*4);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);
    wav.writeUInt32LE(48000,24);wav.writeUInt32LE(192000,28);wav.writeUInt16LE(4,32);
    wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*4,40);
    stdout.copy(wav,44);
    const hash=digest(wav);
    fs.writeFileSync(tmp,wav,{flush:true});
    fs.renameSync(tmp,path.join(dir,hash+'.wav'));
    return {hash,ext,samples:Math.min(count,samples),trimmed:count>samples};
  }catch(e){
    if(e.code==='ENOSPC'||e.status)throw e;
    throw Object.assign(Error('Gagal membaca audio. Periksa format file dan instalasi FFmpeg.'),{status:422});
  }finally{fs.rmSync(tmp,{force:true});}
}
export function soundtrack(p,revision){
  const v=revision.data.voice;
  if(v===undefined)return p;
  return {...p,audio:v?'.studio/voice/'+v.hash+'.wav':null,
    audioUrl:v?'api/project/'+p.id+'/voice?revision='+revision.id:null};
}
export function soundFile(p,revision){
  const {audio}=soundtrack(p,revision);
  if(!audio)return null;
  const f=path.resolve(p.dir,audio);
  check(fs.existsSync(f)&&isInside(fs.realpathSync(f),fs.realpathSync(p.dir))&&fs.lstatSync(f).isFile(),'Audio hilang. Impor ulang atau lepas voice-over.');
  if(revision.data.voice)check(digest(fs.readFileSync(f))===revision.data.voice.hash,'Audio berubah. Impor ulang voice-over.');
  return f;
}
export function inspect(p,{revision,manifest}){
  const data=revision.data,issues=visual(data,manifest);
  const block=(message,scene)=>issues.push({message,scene,block:true});
  if(!data.scenes.length)block('Buat storyboard dulu.');
  const lost=missing(data,assets(p.dir));
  for(const shot of data.scenes)if(shot.objects.some(o=>lost.includes(o.asset)))
    block('Karakter hilang. Tautkan ulang melalui Aset.',shot.id);
  try{
    const f=soundFile(p,revision);
    if(f&&data.voice===undefined){
      if(!p.audioDuration||p.audioDuration>p.dur)block('Durasi audio eksternal bermasalah. Impor melalui Audio dan setujui pemotongan.');
    }
    if(data.voice&&data.voice.samples<Math.round(p.dur*48000))issues.push({message:'Audio lebih pendek. Sisa video hening.',block:false});
  }catch(e){block(e.message);}
  return issues;
}
