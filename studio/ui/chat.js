const statusText={ready:'Siap',missing:'Tidak terpasang',login:'Perlu login',failed:'Gagal',unknown:'Status belum diketahui'};
const states={checking:'Memeriksa CLI',running:'Menyusun usulan',validating:'Validasi',review:'Siap ditinjau',applied:'Diterapkan',rejected:'Ditolak',failed:'Gagal',interrupted:'Terputus',cancelled:'Dibatalkan',conflict:'Konflik'};
const actionNames={sort:'Kirim surat',deliver:'Surat tiba',symbol:'Simbol abstrak',station:'Stasiun',heat:'Ketel',push:'Piston',ride:'Perjalanan'};

export function createChat({h,api,p,P,editor,bus,toast,reopen,showChat}){
  const path='project/'+p.id+'/runs';
  const root=h('section',{class:'agent-chat'});
  const key='agent-'+p.id;
  let agents=[],selected=localStorage.getItem(key),state={runs:[]},mode=p.revision.data.scenes.length?'edit':'story',note=null;
  let submitting=false,preview=null,showing=false,disposed=false,checking=false,seq=0,dirty=false;
  const button=(label,fn,cls='')=>h('button',{class:cls,onclick:fn},label);
  const input=h('textarea',{rows:4,maxlength:3000,'aria-label':'Instruksi'});
  const count=h('select',{'aria-label':'Jumlah adegan'},[3,4,5,6,7,8].map(n=>h('option',{value:n,selected:n===4},n+' adegan')));
  const target=h('small',{class:'agent-scope'});
  const highlight=h('div',{class:'proposal-tag',hidden:true},'USULAN');
  const caption=h('small',{class:'agent-progress','aria-live':'polite'});
  const name=id=>id==='claude'?'Claude Code':'Codex';
  const locked=()=>['checking','running','validating','review'].includes(state.current?.state);
  function update(){
    const r=state.current;
    const linked=r?.state==='review' && r.request.noteId ? p.notes.find(n=>n.id===r.request.noteId):note;
    const requested=r?.state==='review' && r.mode==='edit'?r.request.frame:null;
    const source=requested!=null?p.revision.data.scenes.find(s=>s.start<=requested&&requested<s.end):null;
    const scope=linked?(linked.objectId||linked.sceneId)+' · f'+linked.frame:
      source?source.title+' · f'+requested:(mode==='story'?'Seluruh proyek · '+p.dur+' detik':editor.scene().title+' · f'+editor.frame());
    target.textContent=scope+' · '+p.revision.id.slice(0,10);
    if(showing && preview?.contentWindow?.READY){
      preview.contentWindow.__seek(P.t);
    }
  }
  function hide(){
    showing=false;preview?.remove();preview=null;highlight.remove();
    P.frame.classList.remove('comparing');
  }
  function compare(){
    if(showing){hide();render();return;}
    const r=state.current;
    if(r?.state!=='review')return;
    P.pause();
    if(r.mode==='edit')P.seek(r.request.frame/p.fps);
    showing=true;
    preview=h('iframe',{src:'/'+p.pageUrl+'&proposal='+r.id,title:'Pratinjau usulan'});
    const frame=preview;
    frame.style.visibility='hidden';
    frame.onload=()=>{
      const start=performance.now();
      const ready=()=>{
        if(preview!==frame)return;
        if(!frame.contentWindow.READY){
          if(performance.now()-start<20000){setTimeout(ready,50);return;}
          hide();render();toast('Usulan gagal dimuat.',true);return;
        }
        frame.style.visibility='visible';
        P.frame.classList.add('comparing');
        highlight.hidden=false;P.frame.parentElement.append(highlight);
        update();
      };
      ready();
    };
    P.frame.append(preview);render();
  }
  async function refresh(){
    const request=++seq;
    try{
      const latest=await api(path);
      if(disposed||request!==seq)return;
      const last=state.current;
      state=latest;
      if(locked())selected=state.current.provider;
      if(last?.id!==state.current?.id || last?.state!==state.current?.state || !locked()){
        if(state.current?.state!=='review')hide();
        render();
      } else progress();
    }catch(e){toast(e.message,true);}
  }
  async function probe(){
    checking=true;render();
    try{
      agents=await api('agents');
      if(!locked() && agents.some(a=>a.state==='ready') && !agents.some(a=>a.id===selected&&a.state==='ready'))selected=agents.find(a=>a.state==='ready').id;
      if(!selected)selected=(agents.find(a=>a.state==='ready')||agents[0])?.id;
    }catch(e){toast(e.message,true);}
    finally{checking=false;render();}
  }
  async function post(action,values={}){
    if(submitting)return false;
    submitting=true;
    try{
      const result=await api(path,{body:{action,id:state.current?.id,...values}});
      ++seq;state=result;
      if(locked())selected=state.current.provider;
      if(action==='apply' && result.current.state==='applied'){
        hide();reopen();return true;
      }
      if(!locked()&&agents.find(a=>a.id===selected)?.state!=='ready')selected=agents.find(a=>a.state==='ready')?.id||selected;
      if(['start','retry','reject','cancel'].includes(action)){input.value='';note=null;}
      dirty=false;hide();render();
      if(action==='start'||action==='retry')refresh();
      return true;
    }catch(e){toast(e.message,true);return false;}
    finally{submitting=false;}
  }
  function send(){
    if(!input.value.trim())return input.focus();
    if(editor.dirty())return toast('Simpan draf caption terlebih dahulu.',true);
    P.pause();
    post('start',{provider:selected,baseRevision:p.revision.id,mode,prompt:input.value,
      count:+count.value,frame:editor.frame(),noteId:note?.id});
  }
  function progress(){
    const r=state.current;
    caption.textContent=states[r.state]+' · '+(r.events.at(-1)||'menunggu');
    if(!r.stalled)root.querySelector('.wait-more')?.remove();
    if(r.stalled && !root.querySelector('.wait-more'))root.append(button('Tunggu 120 detik lagi',()=>post('wait'),'wait-more'));
  }
  function board(r,apply,view){
    const cards=structuredClone(r.answer.cards);
    const list=h('div',{class:'story-cards'}), total=h('small');
    const revise=button('Perbarui preview',async()=>{
      if(await post('revise',{cards}))compare();
    });
    function check(){
      const sum=cards.reduce((n,c)=>n+c.frames,0);
      const bad=cards.findIndex(c=>!c.title.trim()||!c.caption.trim()||!Number.isInteger(c.frames)||c.frames<30);
      const valid=sum===p.revision.data.frames && bad<0;
      total.textContent=bad>=0?'Periksa teks dan durasi adegan '+(bad+1)+' (min. 30 frame)':sum+' / '+p.revision.data.frames+' frame · '+(sum/30).toFixed(1)+' dtk';
      total.className=valid?'':'invalid';
      revise.disabled=!valid||!dirty;apply.disabled=dirty||!valid;view.disabled=dirty;
    }
    function draw(){
      list.replaceChildren(...cards.map((c,i)=>{
        const edit=(tag,label,k,opts={})=>h(tag,{'aria-label':label+' '+(i+1),...opts,
          oninput:e=>{c[k]=k==='frames'?+e.target.value:e.target.value;dirty=true;hide();check();}});
        const title=edit('input','Judul','title',{maxlength:32,value:c.title});
        const text=edit('textarea','Narasi','caption',{rows:2,maxlength:60});text.value=c.caption;
        const frames=edit('input','Frame','frames',{type:'number',min:30,value:c.frames});
        const move=n=>{[cards[i],cards[n]]=[cards[n],cards[i]];dirty=true;hide();draw();};
        return h('article',{},h('div',{class:'agent-row'},h('b',{},(i+1)+' · '+actionNames[c.action]),
          i?button('↑',()=>move(i-1)):null,i<cards.length-1?button('↓',()=>move(i+1)):null),
          title,text,h('label',{},frames,' frame'));
      }));check();
    }
    draw();return h('div',{class:'board'},list,total,revise);
  }
  function render(){
    if(disposed)return;
    const r=state.current,active=locked();
    editor.rail.querySelectorAll('.caption-editor textarea,.caption-editor button').forEach((el,i)=>{
      el.disabled=active||(i===2&&!p.revision.undoTarget);
    });
    const info=agents.find(a=>a.id===selected);
    const select=h('select',{'aria-label':'Agen',disabled:active||checking,onchange:e=>{
      selected=e.target.value;api('project/'+p.id+'/metric',{body:{event:'switch',provider:selected,revision:p.revision.id}}).catch(()=>{});localStorage.setItem(key,selected);render();
    }},agents.filter(a=>a.state!=='missing'||a.id===selected||!agents.some(b=>b.state==='ready')).map(a=>h('option',{value:a.id,selected:a.id===selected},a.label+' · '+statusText[a.state])));
    const history=h('details',{class:'run-history'},h('summary',{},'Riwayat · '+state.runs.length),
      state.runs.slice().reverse().map(x=>h('div',{},h('b',{},name(x.provider)+' · '+states[x.state]),
        h('p',{},x.summary),h('small',{},x.baseRevision.slice(0,10)+' → '+(x.result?.slice(0,10)||'—')))));
    root.replaceChildren(h('div',{class:'agent-row'},select,button(checking?'Cek…':'Cek CLI',()=>{if(!checking)probe();})),history);
    if(active){
      root.querySelector('.agent-row button').disabled=true;
      root.append(h('strong',{},name(r.provider)+' · '+(r.mode==='story'?'Storyboard':'Revisi')),h('p',{class:'request'},r.request.prompt));
      if(r.state!=='review'){
        root.append(caption,button('Batalkan',()=>post('cancel')));progress();return;
      }
      const symbolic=r.answer.cards?.some(c=>c.action==='symbol');
      const apply=button('Terapkan',()=>{
        if(!symbolic||confirm('Topik di luar paket. Gunakan diagram simbolis untuk adegan bertanda Simbol abstrak?'))post('apply',{acceptSymbol:!!symbolic});
      },'acc');
      const view=button(showing?'Lihat sebelum':'Lihat usulan',compare);
      if(r.mode==='story')root.append(board(r,apply,view));
      else{
        root.append(target);
        const fmt={setScale:'Skala',setCaption:'Caption',setDolly:'Dolly'};
        for(const op of r.answer.operations){
          const s=p.revision.data.scenes.find(s=>s.id===op.sceneId);
          const old=op.op==='setScale'?s?.objects.find(o=>o.id===op.objectId)?.scale:op.op==='setDolly'?s?.camera.dolly:s?.caption;
          root.append(h('div',{class:'change'},h('b',{},fmt[op.op]+' · '+(op.objectId||op.sceneId)),
            h('p',{},old+' → '+op.value)));
        }
      }
      root.append(h('div',{class:'decision'},view,h('div',{class:'agent-row'},button('Tolak',()=>post('reject')),apply)));
      update();return;
    }
    if(r && ['failed','cancelled','interrupted','conflict'].includes(r.state)){
      root.append(h('p',{class:'request'},r.error||states[r.state]));
      if(r.state!=='conflict')root.append(button('Coba lagi · '+name(r.provider),()=>post('retry')));
    }
    if(!checking&&info?.state!=='ready')root.append(h('p',{},'Periksa instalasi dan jalankan '+(info?.login||'login')+' di Terminal, lalu cek CLI.'));
    input.placeholder=mode==='edit'?'Misalnya, ubah caption menjadi “Uap mendorong piston”.':'Tulis brief kereta, pengiriman surat atau topik lain…';
    root.append(h('div',{class:'agent-row modes'},...(p.revision.data.scenes.length?['edit','story']:['story']).map(k=>button(k==='story'?'Storyboard':'Revisi',()=>{
      note=null;mode=k;input.value='';render();
    },mode===k?'selected':''))),target);
    if(mode==='story')root.append(count,h('small',{},'Kereta & pos tersedia. Topik lain memakai simbol abstrak setelah persetujuan.'));
    if(note)root.append(button('Lepas pin ×',()=>{note=null;render();}));
    const start=button(mode==='story'?'Buat storyboard':'Kirim revisi',send,'acc');
    start.disabled=checking||info?.state!=='ready';
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();start.click();}};
    const context=h('details',{class:'run-history'},h('summary',{},'Konteks yang dikirim'),
      h('div',{},p.name+' · '+p.manifest.title+' '+p.manifest.version,
        h('p',{},'Revisi '+p.revision.id+' · '+p.dur+' detik'),
        mode==='story'?h('p',{},'Brief baru menggantikan seluruh storyboard saat diterapkan.'):
          h('p',{},'Brief tersimpan, adegan terpilih, kamera, objek dan ID aset.'+(note?' Pin dan catatan: '+note.text:'')),
        h('small',{},'Tanpa screenshot, file lokal atau riwayat chat.')));
    root.append(input,context,h('small',{},'Agen menerima teks, gaya, revisi dan data adegan terkait. Menggunakan kuota akun CLI.'),
      h('div',{class:'agent-row'},button('Salin',async()=>{await navigator.clipboard.writeText(input.value);toast('Tersalin');}),start));
    update();
  }
  const handle=e=>{if(!submitting && e.detail.id===p.id)refresh();};
  bus.addEventListener('agent',handle);
  const tick=setInterval(()=>{if(!submitting&&locked()&&state.current.state!=='review')refresh();},3000);
  refresh();probe();
  return {root,update,hide,comparing:()=>showing,
    selectNote:n=>{
      if(editor.dirty())return toast('Simpan draf caption terlebih dahulu.',true);
      if(locked())return toast('Selesaikan usulan aktif lebih dulu.',true);
      note=n;mode='edit';input.value=n.text;
      P.pause();P.seek(n.t);showChat();render();input.focus();
    },
    destroy(){disposed=true;hide();clearInterval(tick);bus.removeEventListener('agent',handle);}};
}
