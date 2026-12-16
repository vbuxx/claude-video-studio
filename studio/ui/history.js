import * as T from './vendor/three.js';
import { createWorld } from './styles/illustrated-history/world.js';

const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
renderer.setSize(1080,1920,false);
renderer.setClearColor(0x000000,0);
const camera=new T.PerspectiveCamera(48,9/16,.1,100);
const ray=new T.Raycaster();
const params=new URLSearchParams(location.search);
const key=params.get('project');
const response=await fetch('/api/project/'+key+'/drift?revision='+encodeURIComponent(params.get('revision')||'initial')+(params.has('proposal')?'&proposal='+encodeURIComponent(params.get('proposal')):''));
if(!response.ok) throw Error((await response.json()).error);
const {revision,manifest}=await response.json();
const project=revision.data;
const img=new Image();
img.src='/styles/'+manifest.id+'/'+manifest.assets.find(a=>a.id==='conductor').file;
await img.decode();
const portrait=document.createElement('canvas');
portrait.width=220;portrait.height=350;
portrait.getContext('2d').drawImage(img,0,0);
const driver=new T.CanvasTexture(portrait);
driver.colorSpace=T.SRGBColorSpace;
const worlds=project.scenes.map(s=>createWorld(s,project.seed,manifest.tokens,driver));
let active,frame;
function lettering(shot,index){
  ctx.save();
  ctx.textAlign='center';
  ctx.fillStyle=manifest.tokens.ink;
  ctx.font='bold 27px Arial';
  ctx.letterSpacing='5px';
  ctx.fillText('MESIN UAP   /   0'+(index+1),540,203);
  ctx.letterSpacing='0px';
  if(index===1 || index===2){
    ctx.font='italic bold 81px '+manifest.font;
    ctx.fillText(shot.title,540,366);
    ctx.fillRect(468,413,144,5);
  }
  ctx.font='bold 66px '+manifest.font;
  const words=shot.caption.split(/\s+/),lines=[''];
  for(const word of words) {
    const test=(lines.at(-1)+' '+word).trim();
    if(lines.at(-1) && ctx.measureText(test).width>880)lines.push(word);
    else lines[lines.length-1]=test;
  }
  if(lines.length>2)lines.splice(1,lines.length-1,lines.slice(1).join(' '));
  const top=1470-(lines.length-1)*38;
  ctx.lineWidth=17;ctx.lineJoin='round';ctx.strokeStyle=manifest.tokens.ink;
  lines.forEach((line,i)=>{
    ctx.fillStyle=i?manifest.tokens.brass:manifest.tokens.paper;
    ctx.strokeText(line,540,top+i*79,880);
    ctx.fillText(line,540,top+i*79,880);
  });
  ctx.restore();
}
window.__config={width:1080,height:1920,fps:project.fps,duration:project.frames/project.fps};
window.__seek=t=>{
  frame=Math.min(project.frames-1,Math.max(0,Math.floor(t*project.fps+1e-7)));
  const index=project.scenes.findIndex(s=>s.start<=frame && s.end>frame);
  const shot=project.scenes[index];
  active=worlds[index];
  const u=(frame-shot.start)/(shot.end-shot.start);
  active.animate(camera,ctx,u,(frame-shot.start)/project.fps);
  renderer.render(active.scene,camera);
  ctx.drawImage(renderer.domElement,0,0);
  lettering(shot,index);
};
window.studioHit=(x,y)=>{
  ray.setFromCamera(new T.Vector2(x*2-1,1-y*2),camera);
  const hits=ray.intersectObjects(active.scene.children,true);
  for(const hit of hits){
    const obj=hit.object;
    if(obj.isLine || obj.userData.ignore)continue;
    if(obj.isSprite && hit.uv){
      const alpha=portrait.getContext('2d').getImageData(Math.floor(hit.uv.x*220),Math.floor((1-hit.uv.y)*350),1,1).data[3];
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
