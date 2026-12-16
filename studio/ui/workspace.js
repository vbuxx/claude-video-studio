// Structured projects only. Keep the upstream player as the sole transport.
export function workspace({p, P, h, api, toast, reopen, go}){
  const {revision,manifest}=p;
  const shots=revision.data.scenes;
  const frame=()=>Math.min(revision.data.frames-1,Math.floor(P.t*p.fps+1e-7));
  const scene=()=>shots.find(s=>s.start<=frame() && frame()<s.end);
  const label=h('small');
  const text=h('textarea',{rows:3,maxlength:60,'aria-label':'Caption adegan'});
  const buttons=shots.map((s,i)=>h('button',{class:'scene-link',onclick:()=>go(s.start/p.fps)},
    h('span',{},String(i+1).padStart(2,'0')),h('div',{},h('b',{},s.title),
      h('small',{},(s.start/p.fps).toFixed(1)+' – '+(s.end/p.fps).toFixed(1)+' s'))));
  let active, saving=false;
  const drafts=new Map();
  text.addEventListener('input',()=>drafts.set(active.id,text.value));
  text.addEventListener('focus',()=>P.pause());
  const status=h('small',{'aria-live':'polite',class:'save-status'},'Tersimpan');
  text.addEventListener('input',()=>status.textContent=shots.some(s=>drafts.has(s.id)&&drafts.get(s.id)!==s.caption)?'Belum disimpan':'Tersimpan');
  const update=()=>{
    const next=scene();
    if(!next||active===next)return;
    active=next;
    text.value=drafts.get(active.id)??active.caption;
    label.textContent='CAPTION  /  '+active.id.toUpperCase();
    buttons.forEach((button,i)=>{
      button.classList.toggle('selected',shots[i]===active);
      button.setAttribute('aria-current',shots[i]===active?'step':'false');
    });
  };
  async function save(undo=false){
    if(saving)return;
    const operations=shots.filter(s=>drafts.has(s.id)&&drafts.get(s.id)!==s.caption)
      .map(s=>({op:'setCaption',sceneId:s.id,value:drafts.get(s.id).trim()}));
    if(!undo && !operations.length)return toast('Belum ada perubahan.');
    if(undo && operations.length && !confirm('Buang draf caption dan urungkan revisi?'))return;
    saving=true;P.pause();
    try{
      await api('project/'+p.id+'/drift',{body:{baseRevision:revision.id,...(undo?{undo:true}:{operations})}});
      reopen();
    }catch(e){
      if(/revisi berubah|revision changed/i.test(e.message)){
        status.replaceChildren('Konflik revisi. Salin draf sebelum memuat ulang.',h('button',{onclick:()=>{if(confirm('Buang draf lokal dan buka versi terakhir?'))reopen();}},'Muat ulang'));
      }
      toast(e.message,true);
    }
    finally{saving=false;}
  }
  const rail=h('aside',{class:'scenes'},
    h('small',{},'STYLE  /  '+manifest.version),h('strong',{},manifest.title),
    h('div',{class:'swatches'},Object.values(manifest.tokens).map(color=>h('i',{style:{background:color}}))),
    h('small',{},'ADEGAN  /  '+shots.length),...buttons,
    h('div',{class:'caption-editor'},label,text,status,
      h('button',{class:'acc',onclick:()=>save()},'Simpan revisi'),
      h('button',{disabled:!revision.undoTarget,onclick:()=>save(true)},'Urungkan'),
      h('small',{},'REV  ·  '+revision.id.slice(0,10))));
  if(!shots.length){
    rail.querySelector('.caption-editor').hidden=true;
    rail.append(h('p',{},'Tulis brief di Chat atau mulai dari contoh.'),
      ...['train','mail'].map(topic=>h('button',{onclick:async()=>{
        try{await api('project/'+p.id+'/starter',{body:{baseRevision:revision.id,topic}});reopen();}
        catch(e){toast(e.message,true);}
      }},topic==='train'?'Contoh kereta':'Contoh surat')));
  }
  update();
  return {rail,update,frame,scene,dirty:()=>shots.some(s=>drafts.has(s.id)&&drafts.get(s.id)!==s.caption)};
}
