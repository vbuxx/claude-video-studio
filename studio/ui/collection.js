const ref=m=>({id:m.id,version:m.version});
const labels={driver:'Tokoh',train:'Kereta',platform:'Stasiun',track:'Rel',forest:'Pohon',boiler:'Ketel',piston:'Piston',letter:'Surat',postbox:'Kotak pos',house:'Rumah',symbol:'Simbol'};
export function collection({h,api,toast,main}){
  const button=(title,fn,cls='')=>h('button',{class:cls,onclick:async e=>{
    const el=e.currentTarget;el.disabled=true;
    try{await fn();}catch(e){error(e);}finally{el.disabled=false;}
  }},title);
  const error=e=>{
    const alert=main.querySelector('dialog[open] .warning');
    if(alert)alert.textContent=e.message;
    else toast(e.message,true);
  };
  const palette=m=>h('div',{class:'swatches'},Object.values(m.tokens).map(color=>h('i',{style:{background:color},title:color})));
  function modal(title,...content){
    const box=h('dialog',{class:'collection',onclose:()=>box.remove()},
      h('header',{},h('strong',{},title),button('Tutup',()=>box.close(),'ghost')),
      ...content,h('div',{role:'alert',class:'warning'}));
    main.append(box);box.showModal();
    return box;
  }
  async function create(body){
    const {id}=await api('projects',{body});
    location.hash='#/p/'+id;
  }
  function start(m){
    const title=h('input',{'aria-label':'Judul proyek',maxlength:100,value:'Bagaimana kereta uap bergerak?'});
    const topic=h('select',{'aria-label':'Cerita',onchange:()=>title.value=topic.selectedOptions[0].textContent},
      h('option',{value:'train'},'Bagaimana kereta uap bergerak?'),h('option',{value:'mail'},'Bagaimana surat berpindah kota?'));
    modal(m.title+' · '+m.version,h('label',{},'Cerita awal',topic),h('label',{},'Judul proyek',title),
      h('small',{},'4 adegan · 16 detik · Bisa diganti lewat Storyboard'),
      button('Buat proyek',()=>create({title:title.value,topic:topic.value,style:ref(m)}),'acc'));
  }
  async function gallery(){
    const {styles,errors}=await api('styles');
    const grid=h('section',{class:'style-grid'});
    main.append(h('div',{class:'page gallery'},h('div',{class:'kick'},'DRIFT  /  01—03'),h('h1',{},'Galeri gaya'),
      h('p',{class:'dim'},'Bagaimana kereta uap bergerak?  ·  4 adegan  /  16 detik  /  9∶16'),
      grid,...errors.map(e=>h('p',{class:'warning'},e.folder+' · '+e.error))));
    for(const m of styles){
      const path='/styles/'+m.id+'/';
      const clip=h('video',{controls:true,playsinline:true,preload:'metadata',src:path+m.preview,poster:path+m.thumbnail,'aria-label':m.title});
      const detail=h('details',{},h('summary',{},'Detail gaya'),palette(m),h('p',{},m.guide),
        h('p',{},m.components.map(k=>labels[k]).join(' · ')),h('small',{},m.font+' / '+m.license));
      grid.append(h('article',{},clip,h('h2',{},m.title),h('small',{},m.motion+'   /   v'+m.version),
        button('Pakai gaya',()=>{grid.querySelectorAll('video').forEach(v=>v.pause());start(m);},'acc'),detail));
    }
  }
  function actions({head,p,editor,P,reopen}){
    const path='project/'+p.id+'/',baseRevision=p.revision.id;
    const post=(route,body)=>api(path+route,{body:{baseRevision,...body}});
    const open=fn=>async()=>{
      P.pause();
      if(editor.dirty())throw Error('Simpan caption dulu.');
      await fn();
    };
    async function change(){
      const {styles}=await api('styles');
      const select=h('select',{'aria-label':'Gaya tujuan'},styles.filter(m=>m.id!==p.manifest.id).map(m=>h('option',{value:m.id},m.title+' · '+m.version)));
      const content=h('section');
      const box=modal('Ganti gaya',select,content);
      const compare=async()=>{
        const id=select.value;
        content.replaceChildren('Memuat…');
        if(!id)throw Error('Belum ada gaya lain yang tersedia.');
        const draft=await api(path+'drift?revision='+baseRevision+'&style='+id);
        if(id!==select.value||!box.open)return;
        const frames=[], t=P.t;
        const show=(label,extra)=>{
          const frame=h('iframe',{title:label,src:'/'+p.pageUrl+extra});
          frames.push(frame);
          return h('div',{},h('small',{},label),frame);
        };
        const accept=h('input',{type:'checkbox'});
        const apply=button('Terapkan gaya',async()=>{
          if(draft.conflicts.length&&!accept.checked)throw Error('Setujui pengganti terlebih dahulu.');
          await post('style',{style:ref(draft.manifest),accept:draft.conflicts});reopen();
        },'acc');
        const slider=h('input',{type:'range',min:0,max:p.revision.data.frames-1,value:editor.frame(),'aria-label':'Frame perbandingan'});
        content.replaceChildren(h('div',{class:'pair'},show(p.manifest.title,''),show(draft.manifest.title,'&style='+id)),slider,
          h('p',{},Object.keys(draft.mapping).map(k=>labels[k]).join(' · ')||'Episode kosong'),
          h('small',{},p.manifest.motion+' → '+draft.manifest.motion+' · ID, audio, narasi dan waktu tetap'),
          draft.conflicts.length?h('label',{class:'warning'},accept,' Ganti karakter hilang dengan tokoh bawaan di '+draft.data.scenes.filter(s=>p.revision.data.scenes.find(a=>a.id===s.id).objects.some(o=>draft.conflicts.includes(o.asset))).map(s=>s.id).join(', ')):null,
          h('footer',{},button('Batal',()=>box.close()),apply));
        apply.disabled=slider.disabled=true;
        const deadline=Date.now()+20000;
        while(!frames.every(f=>f.contentWindow?.READY)){
          if(!box.open||id!==select.value||!apply.isConnected)return;
          if(Date.now()>deadline)throw Error('Preview gagal dimuat.');
          await new Promise(resolve=>setTimeout(resolve,80));
        }
        frames.forEach(f=>f.contentWindow.__seek(t));
        slider.oninput=()=>frames.forEach(f=>f.contentWindow.__seek(+slider.value/p.fps));
        slider.disabled=false;
        accept.onchange=()=>apply.disabled=!!draft.conflicts.length&&!accept.checked;
        accept.onchange();
      };
      select.onchange=()=>compare().catch(error);await compare();
    }
    const thumb=a=>h('img',{alt:a.name,src:'/api/'+path+'assets/'+a.id});
    async function manage(){
      const list=h('section',{class:'asset-list'});
      const scope=h('select',{'aria-label':'Cakupan'},h('option',{value:'all'},'Semua adegan dengan tokoh'),h('option',{value:'scene'},'Hanya '+(editor.scene()?.id||'adegan aktif')));
      const assign=async asset=>{
        if(confirm('Ganti karakter untuk '+scope.selectedOptions[0].textContent+'?')){
          await post('assign',{scope:scope.value,asset,sceneId:editor.scene()?.id});reopen();
        }
      };
      function upload(relink){
        return h('input',{type:'file',accept:'image/png,image/jpeg','aria-label':relink?'Tautkan ulang':'Impor karakter',onchange:async e=>{
          try{
            const file=e.target.files[0];if(!file)return;
            if(file.size>1e7)throw Error('Maksimum 10 MB.');
            const src=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(file);});
            const saved=await post('assets',{src,name:file.name,relink});
            if(relink||p.missing.includes(saved.id))return reopen();
            await draw();e.target.value='';
          }catch(e){error(e);}
        }});
      }
      async function draw(){
        const items=await api(path+'assets');
        for(const id of p.missing)if(!items.some(a=>a.id===id))
          items.push({id,missing:true,name:id.slice(0,16),role:'Karakter',width:'?',height:'?'});
        list.replaceChildren(...items.map(a=>{
          const uses=p.revision.data.scenes.filter(s=>s.objects.some(o=>o.asset===a.id)).map(s=>s.id);
          return h('article',{},a.missing?null:thumb(a),h('div',{},h('b',{},a.name),h('small',{},a.role+' · '+a.width+'×'+a.height+' · '+(uses.join(', ')||'Belum dipakai'))),
            a.missing?h('label',{class:'warning'},'Hilang · Tautkan ulang',upload(a.id)):button('Gunakan',()=>assign(a.id)));
        }));
      }
      modal('Aset karakter',h('label',{},'PNG transparan atau JPG · maks. 10 MB / 16 MP',upload()),
        scope,list,button('Pulihkan tokoh bawaan',()=>assign('conductor')));
      await draw();
    }
    async function duplicate(){
      const title=h('input',{'aria-label':'Judul episode',maxlength:100,placeholder:'Judul episode'});
      const items=(await api(path+'assets')).filter(a=>!a.missing);
      const picks=items.map(()=>h('input',{type:'checkbox'}));
      modal('Episode baru',title,palette(p.manifest),h('small',{},p.manifest.title+' · '+p.manifest.version+' · '+p.manifest.font),
        h('p',{},'Mulai dengan storyboard kosong. Pilih karakter yang ingin disalin.'),
        ...items.map((a,i)=>h('label',{class:'pick'},picks[i],thumb(a),a.name)),
        button('Buat episode',()=>create({source:p.id,baseRevision,title:title.value,characters:items.filter((a,i)=>picks[i].checked).map(a=>a.id)}),'acc'));
    }
    head.querySelector('.sp').after(button('Ganti gaya',open(change)),button(p.missing.length?'Aset · hilang':'Aset',open(manage),p.missing.length?'warning':''),button('Episode baru',open(duplicate)));
  }
  return {gallery,actions};
}
