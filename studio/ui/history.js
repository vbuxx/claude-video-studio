import {captionLayout,visual} from './preflight.js';
import * as T from './vendor/three.js';
import { createWorld } from './world.js';

const canvas=document.querySelector('canvas');
const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
const demo=location.search.includes('demo=1');
renderer.setSize(demo?360:1080,demo?640:1920,false);
renderer.setClearColor(0x000000,0);

const ray=new T.Raycaster();
const params=new URLSearchParams(location.search);
const key=params.get('project');
const frozen=params.get('frozen');
const response=await fetch(frozen?'/api/frozen/'+frozen:'/api/project/'+key+'/drift?revision='+encodeURIComponent(params.get('revision')||'initial')+(params.has('proposal')?'&proposal='+encodeURIComponent(params.get('proposal')):'')+(params.has('style')?'&style='+encodeURIComponent(params.get('style')):''));
if(!response.ok) throw Error((await response.json()).error);
const {revision,manifest,pictures}=await response.json();
// Generic monospace resolves differently in Chrome's interactive and headless profiles.
if(manifest.font==='monospace')manifest.font='"Courier New", "Liberation Mono", monospace';
const ctx=canvas.getContext('2d');
const project=revision.data;
const camera=manifest.id==='technical-blueprint'?new T.OrthographicCamera(-5,5,80/9,-80/9,.1,100):new T.PerspectiveCamera(48,9/16,.1,100);
const worlds=[];
for(const shot of project.scenes){
  const asset=shot.objects.find(o=>o.component==='driver')?.asset;
  let driver;
  if(asset && (asset.startsWith('img-')||manifest.id==='illustrated-history')){
    const img=new Image();
    img.src=pictures?.[asset]||(asset.startsWith('img-')?'/api/project/'+key+'/assets/'+asset:'/styles/'+manifest.id+'/driver.svg');
    try{
      await img.decode();
      const portrait=document.createElement('canvas');
      portrait.width=440;portrait.height=700;
      const k=Math.min(440/img.width,700/img.height);
      portrait.getContext('2d').drawImage(img,(440-img.width*k)/2,(700-img.height*k)/2,img.width*k,img.height*k);
      driver=new T.CanvasTexture(portrait);
      driver.colorSpace=T.SRGBColorSpace;
    }catch{ if(frozen)throw Error("Aset gagal dimuat"); /* Missing character uses procedural stand-in until relink. */ }
  }
  worlds.push(createWorld(shot,project.seed,manifest,driver));
}
const heading=project.scenes.some(s=>s.action==='symbol')?'SKEMA':project.scenes.some(s=>['sort','deliver'].includes(s.action))?'PERJALANAN SURAT':'MESIN UAP';
let active,frame;
function lettering(shot,index){
  ctx.save();
  ctx.textAlign='center';
  ctx.fillStyle=manifest.tokens.ink;
  ctx.font='bold 27px Arial';
  ctx.letterSpacing='5px';
  ctx.fillText(heading+'   /   0'+(index+1),540,224);
  ctx.letterSpacing='0px';
  if(index===1 || index===2){
    ctx.font='italic bold 81px '+manifest.font;
    ctx.fillText(shot.title,540,366,900);
    ctx.fillRect(468,413,144,5);
  }
  const {lines,size}=captionLayout(shot,manifest.font,ctx);
  ctx.font='bold '+size+'px '+manifest.font;
  const top=1470-(lines.length-1)*38;
  const plan=manifest.id==='technical-blueprint';
  ctx.lineWidth=17;ctx.lineJoin='round';ctx.strokeStyle=plan?manifest.tokens.paper:manifest.tokens.ink;
  lines.forEach((line,i)=>{
    ctx.fillStyle=i?manifest.tokens.brass:plan?manifest.tokens.ink:manifest.tokens.paper;
    ctx.strokeText(line,540,top+i*79,880);
    ctx.fillText(line,540,top+i*79,880);
  });
  ctx.restore();
}
window.studioIssues=visual(project,manifest,ctx);
window.__config={width:1080,height:1920,fps:project.fps,duration:project.frames/project.fps};
window.__seek=t=>{
  frame=Math.min(project.frames-1,Math.max(0,Math.floor(t*project.fps+1e-7)));
  const index=project.scenes.findIndex(s=>s.start<=frame && s.end>frame);
  const shot=project.scenes[index];
  if(!shot){
    ctx.fillStyle='#171922';ctx.fillRect(0,0,1080,1920);
    ctx.fillStyle='#dfef65';ctx.font='bold 58px Arial';ctx.textAlign='center';ctx.fillText('Buat storyboard baru',540,950);return;
  }
  active=worlds[index];
  const u=(frame-shot.start)/(shot.end-shot.start);
  active.animate(camera,ctx,u,(frame-shot.start)/project.fps);
  renderer.render(active.scene,camera);
  ctx.drawImage(renderer.domElement,0,0,1080,1920);
  if(manifest.id==='technical-blueprint'&&!demo){
    // Preserve fine wire edges when a full-resolution frame is shown on a phone.
    ctx.save();ctx.globalCompositeOperation='lighten';
    for(const [x,y] of [[1,0],[0,1],[1,1]])ctx.drawImage(renderer.domElement,x,y);
    ctx.restore();
  }
  active.overlay(ctx,camera);
  lettering(shot,index);
};
window.studioHit=(x,y)=>{
  if(!active)return null;
  ray.setFromCamera(new T.Vector2(x*2-1,1-y*2),camera);
  const hits=ray.intersectObjects(active.scene.children,true);
  for(const hit of hits){
    const obj=hit.object;
    if(obj.isLine || obj.userData.ignore)continue;
    if(obj.isSprite && hit.uv){
      const portrait=obj.material.map.image;
      const alpha=portrait.getContext('2d').getImageData(Math.floor(hit.uv.x*440),Math.floor((1-hit.uv.y)*700),1,1).data[3];
      if(alpha<50)continue;
    }
    let parent=obj;
    while(parent&&!parent.userData.id)parent=parent.parent;
    if(parent)return {objectId:parent.userData.id,sceneId:active.id,revision:revision.id,frame};
  }
  return {objectId:null,sceneId:active.id,revision:revision.id,frame};
};
window.__seek(0);
window.READY=true;
