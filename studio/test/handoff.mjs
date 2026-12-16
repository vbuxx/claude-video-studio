// Live, opt-in integration test. Separate projects and real CLIs, billed to logged-in accounts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {setTimeout as sleep} from 'node:timers/promises';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
assert(process.argv.includes('--live'),'Explicit --live required');
const output=path.resolve(process.argv[2]),root=path.resolve(import.meta.dirname,'../..');
fs.mkdirSync(output,{recursive:true});
const cwd=fs.mkdtempSync(path.resolve(process.argv[3],'trial-'));
console.log('Workspace',cwd);
const copy=(src,dest)=>fs.cpSync(path.join(root,src),path.join(cwd,dest),{recursive:true,filter:f=>!['.studio','renders','config.json','node_modules'].includes(path.basename(f))});
copy('studio','studio');
const solo=process.argv.includes('--solo');
const voiced=process.argv.includes('--voice');
const directions=process.argv.includes('--reverse-only')?['claude']:process.argv.includes('--forward-only')?['codex']:['codex','claude'];
for(const a of directions)copy('videos/kereta-uap','videos/'+a);
if(solo){
  assert.equal(directions.length,1);
  const p=path.join(cwd,'videos',directions[0],'project.json');
  const data=JSON.parse(fs.readFileSync(p));
  data.style.id=directions[0]==='codex'?'low-poly-diorama':'technical-blueprint';
  fs.writeFileSync(p,JSON.stringify(data));
}
const port=28000+process.pid%5000,url='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_PORT:String(port)},stdio:['ignore','pipe','inherit']});
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
let browser,session;
async function api(route,data){
  const res=await fetch(url+'/api/'+route,{headers:{Origin:url,'x-drift-session':session||'','Content-Type':'application/json'},...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const body=await res.json();assert(res.ok,body.error||route);return body;
}
try{
  await once(server.stdout,'data');
  session=(await api('session')).session;
  const agents=await api('agents');
  console.log(agents);
  if(solo){assert.deepEqual(agents.filter(a=>a.state==='ready').map(a=>a.id),directions);assert(agents.some(a=>a.state==='missing'));}
  else assert(agents.every(a=>a.state==='ready'));
  const projects=(await api('projects')).projects;
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage();
  const renders=[];
  for(const first of directions){
    const second=solo?first:first==='codex'?'claude':'codex';
    const name=first+'-to-'+second;
    const project=projects.find(p=>p.pageUrl.includes('/'+first+'/'));
    const endpoint='project/'+project.id;
    const record={name,agents,runs:[]};
    const save=()=>fs.writeFileSync(path.join(output,name+'.json'),JSON.stringify(record,null,2));
    const runs=b=>api(endpoint+'/runs',b);
    async function ask(data){
      let r=(await runs({action:'start',...data})).current;
      for(let i=0;i<360 && ['checking','running','validating'].includes(r.state);i++){
        await sleep(500);r=(await runs()).current;
      }
      console.log(name,r.provider,r.state,r.error||'',r.events);
      assert.equal(r.state,'review');
      record.runs.push({provider:r.provider,base:r.baseRevision,elapsedMs:Date.now()-r.started,events:r.events,answer:r.answer});
      save();return r;
    }
    const brief=solo&&first==='claude'?'Bagaimana surat berpindah kota? Gunakan urutan station, sort, ride, deliver. Masing-masing 120 frame.':'Kereta uap untuk anak sekolah. Buat empat adegan sesuai urutan station, heat, push, ride. Masing-masing tepat 120 frame. Jelaskan hubungan api, uap, piston dan roda.';
    const story=await ask({mode:'story',count:4,provider:first,baseRevision:'initial',prompt:brief});
    await runs({action:'apply',id:story.id});
    if(voiced){
      const baseRevision=(await api(endpoint)).revision.id;
      const ext=first==='codex'?'wav':'mp3',name='marker.'+ext,file=path.join(cwd,name);
      execFileSync('ffmpeg',['-y','-v','error','-f','lavfi','-i','sine=frequency=660:duration=0.3',file]);
      await api(endpoint+'/voice',{baseRevision,name,src:'data:audio/'+ext+';base64,'+fs.readFileSync(file,'base64')});
    }
    const before=await api(endpoint);
    const frame=42;
    async function shot(proposal){
      await page.goto(url+'/'+before.pageUrl+(proposal?'&proposal='+proposal:''));
      await page.waitForFunction(()=>window.READY);
      return page.evaluate(async f=>{
        await window.__seek(f/30);
        return {hit:window.studioHit(.5,.5),image:document.querySelector('canvas').toDataURL('image/jpeg',.92)};
      },frame);
    }
    const {image,hit}=await shot();
    assert.equal(hit.objectId,'train-01');
    const instruction='Ubah skala objek yang dipin ke 1.10. Jangan ubah kamera, caption atau objek lain.';
    const note=await api(endpoint+'/notes',{t:frame/30,x:.5,y:.5,text:instruction,image,...hit});
    const change=await ask({mode:'edit',provider:second,baseRevision:before.revision.id,prompt:instruction,noteId:note.id});
    const preview=await shot(change.id);
    assert.notEqual(preview.image,image);
    for(const [suffix,source] of [['before',image],['after',preview.image]])fs.writeFileSync(path.join(output,name+'-'+suffix+'.jpg'),Buffer.from(source.split(',')[1],'base64'));
    const submit={action:'apply',id:change.id};
    const result=(await runs(submit)).current.result;
    assert.equal((await runs(submit)).current.result,result);
    const after=await api(endpoint);
    assert.equal(after.revision.parent,before.revision.id);
    assert.equal(after.revision.brief,brief);
    assert.equal(after.revision.actor,second);
    if(!voiced)assert.equal(before.revision.actor,first);
    else assert(before.revision.data.voice);
    const expected=structuredClone(before.revision.data);
    expected.scenes[0].objects.find(o=>o.id===hit.objectId).scale=1.1;
    assert.deepEqual(after.revision.data,expected);
    record.revision=result;
    record.pin=hit;
    record.unchangedScenes=after.revision.data.scenes.slice(1).map(hash);
    record.briefHash=hash(brief);
    record.style=after.revision.data.style;
    record.onlyChange='train-01.scale 1 → 1.10';
    if(voiced){
      await api(endpoint+'/drift',{baseRevision:result,undo:true});
      assert.deepEqual((await api(endpoint)).revision.data,before.revision.data);
      record.undoVerified=true;
    }
    save();renders.push({project,record,save});
  }
  await browser.close();
  for(const {project,record,save} of renders){
    const started=Date.now();
    const job=await api('render',{id:project.id,revision:record.revision,...(solo?{to:1}:{})});
    console.log(record.name,'rendering');
    for(let i=0;i<600;i++){
      await sleep(2000);
      const state=(await api('jobs')).find(j=>j.id===job.id);
      if(state.state==='failed')throw Error(state.error);
      if(state.state!=='done')continue;
      const out=path.join(output,record.name+'.mp4');
      fs.copyFileSync(state.out,out);
      record.renderMs=Date.now()-started;
      if(voiced){
        assert.equal(state.revision,record.revision);
        assert.equal(state.media.audio.codec_name,'aac');
        record.audio=state.media.audio;
        record.metrics=await api('metrics',{});
        assert.equal(record.metrics.providers[record.agents.find(a=>a.state==='ready').id].runs,2);
      }
      record.media=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height,r_frame_rate,nb_frames,codec_name,duration','-of','json',out])).streams[0];
      assert.equal(record.media.nb_frames,solo?'30':'480');
      save();console.log(record.name,record.media,record.renderMs);break;
    }
    assert(record.media);
  }
}finally{await browser?.close();server.kill();}
