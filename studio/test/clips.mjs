// Regenerate gallery clips from the same scene graph and exact frame clock.
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {registry} from '../lib/drift.js';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE||'playwright-core');
const cwd=path.resolve(import.meta.dirname,'../..');
const server=spawn(process.execPath,['studio/server.js'],{cwd,env:{...process.env,STUDIO_PORT:'18808'},stdio:['ignore','pipe','inherit']});
let browser;
try{
  await once(server.stdout,'data');
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  for(const manifest of registry().styles.values()){
    const page=await browser.newPage();
    page.on('pageerror',console.error);
    const data=JSON.parse(fs.readFileSync(path.join(cwd,'videos/kereta-uap/project.json')));
    data.style={id:manifest.id,version:manifest.version};
    await page.route('**/api/project/demo/drift*',r=>r.fulfill({json:{manifest,revision:{id:'initial',data}}}));
    await page.goto('http://127.0.0.1:18808/player-demo.html?project=demo&demo=1');
    await page.waitForFunction(()=>window.READY);
    const dir=path.join(cwd,'studio/ui/styles',manifest.id);
    const proc=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate','15','-i','-','-c:v','libx264','-crf','18','-pix_fmt','yuv420p','-movflags','faststart',path.join(dir,'preview.mp4')],{stdio:['pipe','ignore','inherit']});
    const done=once(proc,'close');
    for(let f=0;f<480;f+=2){
      const bytes=Buffer.from(await page.evaluate(f=>{
        window.__seek(f/30);
        const c=document.createElement('canvas');c.width=360;c.height=640;
        c.getContext('2d').drawImage(document.querySelector('canvas'),0,0,360,640);
        return c.toDataURL('image/jpeg',.96).split(',')[1];
      },f),'base64');
      if(f===40)fs.writeFileSync(path.join(dir,'poster.jpg'),bytes);
      if(!proc.stdin.write(bytes))await once(proc.stdin,'drain');
    }
    proc.stdin.end();
    if((await done)[0])throw Error('ffmpeg');
    console.log(manifest.id);
    await page.close();
  }
}finally{await browser?.close();server.kill();}
