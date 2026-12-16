import * as T from './vendor/three.js';
const tau=2*Math.PI;
const sky=(seed)=>{
  const c=document.createElement('canvas');
  c.width=1440;c.height=1920;
  const g=c.getContext('2d');
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  const gradient=g.createLinearGradient(0,0,0,1380);
  ['#75b9c1','#f9e6b8','#ffc27e'].forEach((v,i)=>gradient.addColorStop(i/2,v));
  g.fillStyle=gradient;g.fillRect(0,0,1440,1920);
  function ellipse(x,y,w,h,col){
    g.fillStyle=col;g.beginPath();g.ellipse(x,y,w,h,0,0,tau);g.fill();
  }
  ellipse(939,477,174,174,'#fff5c9');
  for(let i=0;i<16;i++){
    const x=random()*1400,y=300+random()*420;
    for(let j=0;j<7;j++)ellipse(x+random()*220,y-random()*48,30+random()*120,9+random()*28,'#fff6d7a6');
  }
  for(let j=0;j<3;j++){
    const y=765+j*145;
    g.fillStyle=['#91a8a2','#5e8c86','#346d67'][j];
    g.beginPath();g.moveTo(0,1500);
    for(let i=0;i<=48;i++){
      const x=i*30;
      g.lineTo(x,y-135*Math.cos(x*.006+j*1.6)-random()*60);
    }
    g.lineTo(1440,1500);g.fill();
  }
  g.fillStyle='#866744';g.fillRect(0,1150,1440,770);
  for(let i=0;i<9000;i++)ellipse(random()*1440,1150+random()*770,random()*12,random()*4,random()<.5?'#402d2922':'#ffca7822');
  return c;
};

export function createWorld(shot,seed,manifest,driver){
  const p=manifest.tokens, poly=manifest.id==='low-poly-diorama', plan=manifest.id==='technical-blueprint';
  const scene=new T.Scene(), bg=poly||plan?null:sky(seed), ride=shot.action==='ride';
  const sun=new T.DirectionalLight(poly?'#ffce88':'#fff2da',poly?3.1:2.15);
  sun.position.set(poly?-7:5,8,3);
  scene.add(sun,new T.HemisphereLight(poly?'#fffaff':'#fff3de',poly?'#87568a':'#bd9475',1.8));
  const groups={};
  for(const o of shot.objects){
    const group=new T.Group();
    group.userData.id=o.id;
    group.scale.setScalar(o.scale);
    scene.add(group);groups[o.component]=group;
  }
  const {ink,brass,red,teal,paper}=p;
  const line=new T.LineBasicMaterial({color:ink});
  function solid(group,geometry,color,x,y,z,edge=true){
    const o=new T.Mesh(geometry,plan?new T.MeshBasicMaterial({color:color===paper?'#195075':'#09294a',polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1}):new T.MeshLambertMaterial({color,flatShading:true}));
    o.position.set(x,y,z);group.add(o);
    if(!poly&&(edge||plan))o.add(new T.LineSegments(new T.EdgesGeometry(geometry,plan?19:27),
      plan?new T.LineBasicMaterial({color:[brass,red].includes(color)?brass:teal}):line));
    return o;
  }
  const box=(g,x,y,z,w,h,d,c,e)=>solid(g,new T.BoxGeometry(w,h,d),c,x,y,z,e);
  function tube(g,x,y,z,r,h,c,axis='y',r2=r){
    const mesh=solid(g,new T.CylinderGeometry(r,r2,h,poly?10:24),c,x,y,z);
    if(axis==='x')mesh.rotation.z=-Math.PI/2;
    if(axis==='z')mesh.rotation.x=Math.PI/2;
    return mesh;
  }
  const orb=(g,x,y,z,r,c)=>solid(g,poly||plan?new T.IcosahedronGeometry(r):new T.SphereGeometry(r,12,8),c,x,y,z,false);
  function wheel(group,x,y,z,r){
    const w=new T.Group();group.add(w);w.position.set(x,y,z);
    tube(w,0,0,0,r,.26,ink,'z');
    tube(w,0,0,.14,r*.89,.08,brass,'z');
    tube(w,0,0,.19,r*.80,.08,'#452628','z');
    for(let j=0;j<6;j++)box(w,0,0,.24,r*1.6,.10,.07,red).rotation.z=j*Math.PI/6;
    tube(w,0,0,.29,r*.25,.18,brass,'z');
    return w;
  }
  const updates=[];
  let pointer;
  const {train,track,forest,platform,boiler,piston}=groups;
  const {letter,postbox,house,symbol}=groups;
  if(letter){
    box(letter,0,0,0,2.36,1.46,.12,paper);
    for(const k of [-1,1])box(letter,k*.58,.34,.08,1.39,.06,.05,teal).rotation.z=k*.56;
    tube(letter,0,0,.13,.22,.08,red,'z');
    box(letter,.87,.42,.11,.34,.4,.05,brass);
    updates.push(u=>{
      const v=.5-.5*Math.cos(u*Math.PI);
      letter.position.set(-2+v*3.6,1.7+Math.sin(v*Math.PI)*1.1-v*(house?2.8:1.3),2);
      letter.rotation.z=.32-.55*v;
      letter.scale.setScalar(shot.objects.find(o=>o.component==='letter').scale*(1.3-.88*v));
    });
    if(postbox){
      tube(postbox,1.6,-1,0,.95,3.2,red);
      tube(postbox,1.6,.65,0,1.07,.25,ink);
      tube(postbox,1.6,.92,0,.64,.34,red,'y',1);
      box(postbox,1.6,.26,.97,1.42,.32,.12,ink);
      box(postbox,1.6,-.6,.96,.95,.64,.1,paper);
    }else{
      box(house,1,-.78,-.4,4,3.67,3,brass);
      solid(house,new T.ConeGeometry(3.5,1.9,4),red,1,2,-.4).rotation.y=Math.PI/4;
      box(house,1.65,-1.34,1.16,1.27,2.58,.15,teal);
      box(house,1.65,-1,1.28,1,.21,.1,ink);
      box(house,-.24,-.57,1.16,1.1,1.1,.2,paper);
    }
  }
  if(symbol){
    for(let i=-1;i<=1;i++){
      const node=solid(symbol,new T.IcosahedronGeometry(.89),[red,brass,teal][i+1],i*2.8,0,0);
      updates.push((u,t)=>{node.rotation.y=t;node.position.y=.42*Math.sin(t*3-i);});
    }
    box(symbol,0,0,-1,5.6,.12,.15,brass);
  }
  if(poly){
    const floor=boiler?-1.3:0;
    tube(scene,0,floor-3.05,0,6.2,1.07,'#99583b','y',5.6);
    tube(scene,0,floor-2.52,0,6.24,.23,'#829648');
    for(let i=0;i<7;i++)solid(scene,new T.DodecahedronGeometry(.48+i%3*.23),'#547445',i*1.25-3.9,floor-2.3,-3.1,false);
  }
  if(train){
    box(train,0,-.72,0,6.9,.43,2.05,red);
    box(train,0,-.42,0,6.6,.2,1.9,ink);
    // Cabin with open windows and a billboard conductor.
    box(train,-2.18,.17,0,2.06,1.22,1.95,teal);
    for(const x of [-3.08,-1.25])for(const z of [-.91,.91])box(train,x,1.45,z,.16,1.69,.15,teal);
    box(train,-2.15,2.25,0,2.48,.24,2.46,ink);
    box(train,-2.15,2.4,0,2.24,.11,2.18,red);
    box(train,-2.16,.34,1.01,1.2,.55,.09,brass);
    box(train,-2.16,.34,1.07,1.06,.39,.05,teal);
    if(!driver){
      const g=groups.driver;
      tube(g,0,-.37,0,.32,.65,teal,'y',.44);
      orb(g,0,.15,0,.38,poly?'#ffba7b':paper);
      tube(g,0,.49,0,.42,.23,red);
      box(g,0,.4,.28,.85,.08,.54,ink);
      for(const x of [-.15,.15])orb(g,x,.16,.35,.046,ink);
    }else{
    const sprite=new T.Sprite(new T.SpriteMaterial({map:driver,alphaTest:.35}));
    sprite.scale.set(.97,1.56,1);groups.driver.add(sprite);
    }
    groups.driver.position.set(-2.18,1.42,.95);
    tube(train,.98,.52,0,.87,4.15,teal,'x');
    for(const x of [-.82,.45,1.74,2.76])tube(train,x,.52,0,.902,.10,brass,'x');
    tube(train,3.04,.52,0,.96,.42,ink,'x');
    tube(train,3.28,.52,0,.79,.12,'#32404b','x');
    tube(train,3.38,.52,0,.39,.14,brass,'x');
    tube(train,3.47,.52,0,.27,.08,paper,'x');
    for(let j=0;j<12;j++)tube(train,3.36,.52+.68*Math.cos(j*tau/12),.68*Math.sin(j*tau/12),.043,.06,brass,'x');
    tube(train,-.12,1.54,0,.36,.64,brass);
    orb(train,-.12,1.86,0,.36,brass).scale.y=.56;
    tube(train,2.12,1.8,0,.315,1.35,ink);
    tube(train,2.12,2.38,0,.55,.54,'#233342','y',.31);
    tube(train,2.12,2.7,0,.56,.16,brass);
    for(const z of [-.68,.68])tube(train,3.53,-.7,z,.18,.4,ink,'x');
    const wheels=[-2.08,-.32,1.44].map(x=>wheel(train,x,-1.21,.94,.833));
    wheels.push(wheel(train,2.76,-1.62,.91,.42));
    const bar=box(train,-.32,-1.21,1.48,3.83,.15,.1,brass);
    for(let i=0;i<8;i++){
      const smoke=orb(train,0,0,0,1,i%2?'#efe0c1':'#fff1d7');
      smoke.userData.ignore=true;
      updates.push((u,t)=>{
        const f=(t*.34+i/8)%1;
        smoke.position.set(2.12-f*(ride?6:3.9)+.16*Math.sin(12*f),2.82+f*3.21,0);
        smoke.scale.setScalar((.13+.78*f)*Math.min(1,(1-f)*6));
      });
    }
    updates.push((u,t)=>{
      const a=ride?-t*4:0;
      wheels.forEach((w,i)=>w.rotation.z=i===3?2*a:a);
      bar.position.set(-.32+.39*Math.cos(a),-1.21+.39*Math.sin(a),1.48);
      groups.driver.position.y=1.42+.035*Math.sin(4*t);
    });
    for(const z of [-.9,.9])box(track,0,-2.14,z,poly?11:60,.18,.18,ink);
    for(let i=0;i<(poly?11:29);i++){
      const sleeper=box(track,0,-2.32,0,.38,.2,3.15,'#764024');
      updates.push((u,t)=>sleeper.position.x=i-(poly?5:14)-(ride?(3.33*t)%1:0));
    }
    if(!poly&&!plan){
    box(track,0,-2.51,0,74,.2,32,'#b48653',false);
    // Procedural ballast, evaluated at absolute travel distance.
    const ballast=new T.InstancedMesh(new T.DodecahedronGeometry(1),new T.MeshLambertMaterial({color:'#936540'}),480);
    const transform=new T.Object3D();
    let rng=seed;
    const random=()=> (rng=rng*16807%2147483647)/2147483647;
    for(let i=0;i<480;i++){
      transform.position.set(random()*32-12,-2.39,random()*13-3);
      transform.scale.set(.05+random()*.14,.03+random()*.05,.05+random()*.11);
      transform.updateMatrix();ballast.setMatrixAt(i,transform.matrix);
    }
    track.add(ballast);
    if(ride)updates.push((u,t)=>ballast.position.x=-3.33*t);
    }
    for(let i=0;i<(poly?4:24);i++){
      const x=poly?i*2.2-3.5:i*2.5-31,y=1.9+.8*Math.sin(i*131+seed);
      const tree=new T.Group();forest.add(tree);if(poly)tree.scale.setScalar(1.34);tree.position.set(x,-2.42,poly?-3.5:-5-(i%3)*1.4);
      tube(tree,0,1,0,.136,2,'#75422c');
      for(let j=0;j<3;j++)solid(tree,new T.ConeGeometry(1.1-j*.21,y,7),['#144336','#246448','#498056'][j],0,1.44+j*.79,0,false);
      if(ride&&!poly)updates.push((u,t)=>tree.position.x=x-3.33*t);
    }
    if(platform){
      if(poly){platform.scale.multiplyScalar(.87);platform.position.set(.98,.25,.6);}
      box(platform,-4,-.43,-5,7,4,3,'#dfab64');
      for(let i=0;i<4;i++)box(platform,-6.4+i*1.64,-.22,-3.45,.91,2.58,.12,teal);
      for(const k of [-1,1])box(platform,-4,2,-5+1.03*k,8,.22,2.53,red).rotation.x=k*.43;
      box(platform,-5,2.48,-5,.6,1.62,.64,ink);
    }
  }
  if(boiler){
    // Cutaway boiler, liquid, rising bubbles and steam pipe.
    box(boiler,0,0,0,6,4.6,.8,ink);
    box(boiler,0,.12,.46,5.58,3.94,.24,brass);
    box(boiler,0,.12,.64,5.22,3.6,.23,'#d7e5d1');
    box(boiler,0,-.76,.82,5.22,1.86,.16,'#3999ae');
    tube(boiler,1.75,2.69,0,.34,1.22,teal);
    tube(boiler,1.75,3.28,0,.47,.22,brass);
    for(let i=0;i<15;i++){
      const x=(i%8-3.5)*.59;
      const bubble=orb(boiler,x,0,1,.11,paper);
      const flame=solid(boiler,new T.ConeGeometry(.32,1,8),i%2?red:brass,x,-2.9,.2+(i%2)*.48,false);
      updates.push((u,t)=>{
        const f=(i*.345+t*.65)%1;
        bubble.position.y=-1.45+f*3.3;
        bubble.scale.setScalar(.46+f);
        flame.scale.y=.93+.34*Math.sin(t*11+i);
      });
    }
  }
  if(piston){
    const w=wheel(piston,2,0,0,1.73);
    box(piston,-2.15,0,0,3.6,2.27,.7,ink);
    box(piston,-2.15,0,.43,3.21,1.77,.18,teal);
    const head=box(piston,-2,0,.69,.35,1.74,.22,brass);
    pointer=head;
    const steam=box(piston,-3,0,.6,1,1.63,.1,paper);
    const arm=box(piston,0,0,.85,4.2,.24,.19,red);
    const nut=tube(piston,0,0,.99,.19,.18,brass,'z');
    updates.push((u,t)=>{
      const a=-t*3.6,y=.98*Math.sin(a),x=2+.98*Math.cos(a);
      const hx=x-Math.sqrt(4.2**2-y**2);
      w.rotation.z=a;head.position.x=hx;
      arm.position.set((hx+x)/2,y/2,.85);arm.rotation.z=Math.asin(y/4.2);
      nut.position.set(x,y,.99);
      steam.scale.x=hx+3.74;steam.position.x=(hx-3.74)/2;
    });
  }
  return {scene,id:shot.id,overlay(ctx,camera){
    if(!plan)return;
    const label={station:'LOKOMOTIF',heat:'KETEL',push:'PISTON',ride:'PENGGERAK',sort:'POS  /  KIRIM',deliver:'POS  /  TERIMA',symbol:'SKEMA'}[shot.action];
    ctx.save();ctx.strokeStyle=ctx.fillStyle=brass;ctx.lineWidth=4;
    ctx.font='bold 32px '+manifest.font;ctx.fillText(label,90,540);
    const anchor=pointer||letter||boiler||train||symbol;
    const point=new T.Vector3(...(ride?[1.44,-1.21,1.3]:train?[0,1.75,0]:boiler?[0,.8,1]:[0,0,0]));
    anchor.localToWorld(point).project(camera);
    const x=540*(1+point.x),y=960*(1-point.y);
    ctx.beginPath();ctx.moveTo(90,560);ctx.lineTo(435,560);ctx.lineTo(x,y);ctx.stroke();
    ctx.translate(x,y);ctx.rotate(Math.atan2(y-560,x-435));
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-34,-12);ctx.lineTo(-34,12);ctx.fill();ctx.restore();
  },animate(camera,ctx,u,t){
    if(bg)ctx.drawImage(bg,-120-u*78,0);
    else{
      const grad=ctx.createLinearGradient(0,0,0,1920);
      grad.addColorStop(0,plan?'#041932':'#e5a16c'); grad.addColorStop(1,plan?'#0d4161':'#ffe9ae');
      ctx.fillStyle=grad;ctx.fillRect(0,0,1080,1920);
      if(plan)for(let i=0;i<1920;i+=48){
        ctx.fillStyle=i%240?'#5ebfea28':'#5ebfea55';
        ctx.fillRect(0,i,1080,2);ctx.fillRect(i,0,2,1920);
      }
    }
    const theta=poly?.76*u-.22:plan?.14:train?(ride?.08+.24*u:.73-.22*u):.12-.19*u;
    const radius=poly?26-u*shot.camera.dolly:(train?19:18)-u*shot.camera.dolly;
    camera.position.set(Math.sin(theta)*radius,poly?11:plan?1:train?4:2,Math.cos(theta)*radius);
    if(plan){camera.zoom=1+u*shot.camera.dolly*.04;camera.updateProjectionMatrix();}
    camera.lookAt(0,train?.24:boiler?-.56:0,0);
    for(const fn of updates)fn(u,t);
  }};
}
