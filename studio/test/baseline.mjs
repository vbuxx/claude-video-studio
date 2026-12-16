// Run against a temporary copy. No agent, paid API, or active user browser profile.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const output=path.resolve(process.argv[2] || 'evidence');
fs.mkdirSync(output,{recursive:true});
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-baseline-'));
const studio=path.resolve(import.meta.dirname,'..');
fs.cpSync(studio,path.join(cwd,'studio'),{recursive:true,filter:f=>!['node_modules','config.json','.studio','renders'].includes(path.basename(f))});
const install=name=>{
  const dir=path.join(cwd,'videos',name);
  fs.mkdirSync(dir,{recursive:true});
  fs.copyFileSync(name==='hello-studio'?path.resolve(studio,'../videos/hello-studio/index.html'):path.join(import.meta.dirname,'overlay.html'),path.join(dir,'index.html'));
};
install('hello-studio');
const overlay=fs.existsSync(path.join(import.meta.dirname,'overlay.html'));
if(overlay) install('overlay');
const port=19000+process.pid%9000, base='http://127.0.0.1:'+port;
const env={...process.env,STUDIO_PORT:String(port)};
const server=spawn(process.execPath,['studio/server.js'],{cwd,env,stdio:['ignore','pipe','inherit']});
const api=async(route,body)=>{
  const resp=await fetch(base+'/api/'+route,body?{method:'POST',body:JSON.stringify(body)}:{});
  assert.ok(resp.ok,route+' '+resp.status);return resp.json();
};
const record={};
function tool(name,args={}){
  const request=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
  const response=execFileSync(process.execPath,['studio/mcp.js'],{cwd,env:{...env,PATH:cwd+path.delimiter+env.PATH},input:request+'\n',timeout:15000});
  const {result}=JSON.parse(response);
  assert.ok(!result.isError,result.content[0].text);
  return record[name]=result.content[0].text;
}
let browser;
try{
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Server exited');})]);
  // Intercept only the OS launcher invoked by studio_open on macOS/Linux.
  assert.notEqual(process.platform,'win32');
  fs.writeFileSync(path.join(cwd,process.platform==='darwin'?'open':'xdg-open'),'#!/bin/sh\necho "$1" > opened-url\n',{mode:0o700});
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage();
  await page.goto(base);
  async function preview(name){
    const project=(await api('projects')).projects.find(p=>p.name===name);
    const result=await page.evaluate(async p=>{
      const {createPlayer}=await import('/player.js');
      const host=document.createElement('div');document.body.append(host);
      const player=await new Promise((resolve,reject)=>createPlayer(p,host,{onReady:resolve,onError:reject}));
      const samples=[];
      for(const t of [0,1,0.25]){
        player.seek(t);
        if(player.settled) await player.settled();
        samples.push(await player.snapshot());
      }
      return {samples,width:player.w,height:player.h,dur:player.dur,fps:player.fps};
    },project);
    const {samples,...config}=result;
    assert.equal(new Set(samples).size,3);
    await api('project/'+project.id+'/detected',config);
    samples.forEach((v,i)=>fs.writeFileSync(path.join(output,name+'-'+i+'.jpg'),Buffer.from(v.split(',')[1],'base64')));
    return {project:project.id,image:samples[2],config};
  }
  const {project,image,config}=await preview('hello-studio');
  const route='project/'+project;
  record.seek={times:[0,1,0.25],...config};
  tool('studio_projects');tool('studio_open',{project});
  const note=await api(route+'/notes',{t:.25,x:.3,y:.6,text:'Test pin',image});
  assert.ok(fs.existsSync(note.image));
  record.pin={x:note.x,y:note.y,t:note.t};
  await api(route+'/send',{});
  if(overlay) assert.match(tool('studio_notes'),/Test pin/);
  assert.match(tool('studio_notes',{project}),/Test pin/);
  tool('studio_note_reply',{project,note:note.id,reply:'Fixture reply'});
  assert.equal((await api(route)).notes[0].status,'fixed');
  async function render(id,name){
    tool('studio_render',{project:id});
    for(let i=0;i<600;i++){
      const job=(await api('jobs')).find(j=>j.project===id);
      if(job.state==='failed') throw Error(job.error);
      if(job.state==='done'){
        tool('studio_jobs');
        const file=path.join(output,name+'.mp4');
        fs.copyFileSync(job.out,file);
        const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height,nb_frames,r_frame_rate,codec_name,duration','-of','json',file])).streams[0];
        return meta;
      }
      await sleep(500);
    }
    throw Error('Render timed out');
  }
  record.mp4=await render(project,'hello-studio');
  assert.equal(record.mp4.nb_frames,'240');
  assert.equal(fs.readFileSync(path.join(cwd,'opened-url'),'utf8').trim(),base+'/#/p/'+project);
  if(overlay){
    const saved={...record};
    const fixture=await preview('overlay');
    const meta=await render(fixture.project,'overlay');
    assert.equal(meta.nb_frames,'10');
    const ssim=[];
    for (const [index,frame] of [0,8,2].entries()){
      const log=spawnSync('ffmpeg',['-i',path.join(output,'overlay.mp4'),'-i',path.join(output,'overlay-'+index+'.jpg'),
        '-filter_complex',`[0:v]select=eq(n\\,${frame}),setpts=PTS-STARTPTS,format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]ssim=shortest=1`,'-f','null','-'],{encoding:'utf8'}).stderr;
      const score=Number(log.match(/All:([\d.]+)/)?.[1]);
      assert.ok(score>=0.99,log.slice(-600));
      ssim.push(score);
    }
    Object.assign(record,saved,{overlay:meta,ssim});
  }
  const report=JSON.stringify(record,null,2).replaceAll(cwd,'<workspace>');
  fs.writeFileSync(path.join(output,'report.json'),report+'\n');
  console.log(report);
}finally{
  await browser?.close();server.kill();
  fs.rmSync(cwd,{recursive:true,force:true});
}
