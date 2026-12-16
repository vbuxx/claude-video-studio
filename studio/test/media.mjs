// Full Q6 run. Only synthetic pulses, no CLI or private projects.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-media-'));
fs.cpSync(path.resolve(import.meta.dirname,'..'),path.join(cwd,'studio'),{recursive:true,filter:f=>!['config.json','node_modules'].includes(path.basename(f))});
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out,{recursive:true});
const origin='http://127.0.0.1:'+(24000+process.pid%5000);
const server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_QA_FRAMES:cwd,STUDIO_PORT:origin.split(':').pop()},stdio:['ignore','pipe','inherit']});
let browser,session;
async function api(route,b){
  const r=await fetch(origin+'/api/'+route,{headers:{origin,'x-drift-session':session||''},...(b?{method:'POST',body:JSON.stringify(b)}:{})});
  const v=await r.json();assert.ok(r.ok,v.error);return v;
}
try{
  await once(server.stdout,'data');
  session=(await api('session')).session;
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error(e.message));
  for(const style of (await api('styles')).styles){
    if(process.argv[3]&&style.id!==process.argv[3])continue;
    const {id}=await api('projects',{title:'Test',topic:'train',style:{id:style.id,version:style.version}});
    const ep='project/'+id,ext=style.id==='low-poly-diorama'?'mp3':'wav';
    const name='marker.'+ext,file=path.join(cwd,name);
    execFileSync('ffmpeg',['-y','-v','error','-f','lavfi','-i','aevalsrc=if(between(mod(t\\,4)\\,1\\,1.08)\\,0.6*sin(2*PI*880*t)\\,0):s=48000:d=14',file]);
    const voice=await api(ep+'/voice',{baseRevision:'initial',name,src:'data:audio/'+ext+';base64,'+fs.readFileSync(file,'base64')});
    assert(voice.id);
    const project=await api(ep);
    const peaks=await api(ep+'/peaks');
    assert.equal(peaks.v.length,1600);assert(peaks.v[101]>150&&peaks.v.at(-1)===0);
    await page.goto(origin+'/'+project.pageUrl);
    await page.waitForFunction(()=>window.READY);
    const frames=[479,0,42,120,119,239,240,360,359,301];
    const report={style:style.id,version:style.version,chrome:browser.version(),ffmpeg:execFileSync('ffmpeg',['-version'],{encoding:'utf8'}).split('\n')[0],ext,ssim:{},driftFrames:[]};
    for(const f of frames){
      const result=await page.evaluate(async f=>{
        await window.__seek(f/30);
        return {png:document.querySelector('canvas').toDataURL().split(',')[1],object:window.studioHit(.5,.5),sky:window.studioHit(.1,.09)};
      },f);
      if(f===42){
        assert.equal(result.object.objectId,'train-01');assert.equal(result.sky.objectId,null);
        report.pins=[result.object.objectId,result.sky.objectId];
      }
      fs.writeFileSync(path.join(cwd,'p'+f+'.png'),Buffer.from(result.png,'base64'));
    }
    const job=await api('render',{id,revision:voice.id});
    await api(ep+'/drift',{baseRevision:voice.id,operations:[{op:'setCaption',sceneId:'s01',value:'Changed after queue'}]});
    await api(ep+'/voice',{baseRevision:(await api(ep)).revision.id,remove:true});
    console.log(style.id,'rendering',new Date().toISOString());
    let done;
    for(let i=0;i<900;i++){
      const j=(await api('jobs')).find(x=>x.id===job.id);
      if(j.state==='done'){done=j;break;}
      assert.equal(j.state,'running',j.error);
      if(i%30===0)console.log(j.progress?.done||0);
      await sleep(1000);
    }
    assert(done);assert.equal(done.revision,voice.id);
    report.renderMs=done.ended-done.started;report.ffprobe=done.media;
    assert.equal(done.media.video.nb_frames,'480');
    fs.copyFileSync(done.out,path.join(out,style.id+'.mp4'));
    const pcm=execFileSync('ffmpeg',['-v','error','-i',done.out,'-vn','-ac','1','-ar','48000','-f','s16le','-'],{maxBuffer:2000000});
    for(const second of [1,5,9,13]){
      let sample=second*48000-4800;
      while(sample<pcm.length/2&&Math.abs(pcm.readInt16LE(2*sample))<4000)sample++;
      const drift=(sample-second*48000)/1600;
      report.driftFrames.push(drift);assert(Math.abs(drift)<=1);
    }
    for(const f of frames){
      const result=spawnSync('ffmpeg',['-i','p'+f+'.png','-i',f+'.png','-lavfi','ssim','-f','null','-'],{cwd,encoding:'utf8'});
      const score=Number(result.stderr.match(/All:([\d.]+)/)?.[1]);
      if(!(score>=.99)){
        for(const prefix of ['p',''])fs.copyFileSync(path.join(cwd,prefix+f+'.png'),path.join(out,prefix+f+'.png'));
      }
      report.ssim[f]=score;
    }
    fs.writeFileSync(path.join(out,style.id+'.json'),JSON.stringify(report,null,2));
    console.log(report);assert(Object.values(report.ssim).every(score=>score>=.99));
  }
}finally{await browser?.close();server.kill();fs.rmSync(cwd,{recursive:true,force:true});}
