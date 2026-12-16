export function productionTools({main,h,p,P,api,editor,reopen,head,toast}){
  const endpoint='project/'+p.id+'/',baseRevision=p.revision.id;
  const show=(label,...children)=>{
    P.pause();
    const box=h('dialog',{class:'collection export-panel',onclose:()=>box.remove()},
      h('header',{},h('strong',{},label),h('button',{onclick:()=>box.close()},'Tutup')),
      ...children,h('div',{role:'alert',class:'warning'}));
    main.append(box);box.showModal();return box;
  };
  const voice=p.revision.data.voice;
  const track=voice?(voice.ext.toUpperCase()+' · '+(voice.samples/48000).toFixed(2)+' dtk'+(voice.trimmed?' · dipotong':voice.samples<p.dur*48000?' · sisa hening':'')):p.audioUrl?'Audio proyek':'Tanpa audio';
  const button=h('button',{onclick:()=>{
    if(editor.dirty())return toast('Simpan draf caption dahulu.',true);
    const picker=h('input',{type:'file',accept:'.mp3,.wav','aria-label':'Berkas voice-over'});
    const info=h('p',{role:'status'},track);
    const action=h('button',{class:'acc',disabled:true},'Pasang audio');
    const remove=h('button',{disabled:!p.audioUrl},'Lepas audio');
    const box=show('Voice-over',info,h('label',{},'WAV atau MP3 · Maks. 25 MB',picker),
      h('small',{},'Video '+p.dur+' detik. Sisa waktu setelah audio berakhir akan hening. Berkas asli tetap utuh.'),
      h('footer',{},remove,action));
    picker.onchange=()=>{action.disabled=!picker.files.length;};
    async function save(clear){
      picker.disabled=remove.disabled=action.disabled=true;
      const error=box.querySelector('[role=alert]');error.textContent='';
      try{
        const body={baseRevision,remove:clear};
        if(!clear){
          const file=picker.files[0];
          if(file.size>25000000)throw Error('Batas 25 MB.');
          info.textContent='Memeriksa durasi…';
          body.name=file.name;
          body.src=await new Promise((ok,fail)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=fail;r.readAsDataURL(file);});
        }
        const submit=()=>api(endpoint+'voice',{body});
        const result=await submit();
        if(result.needsTrim){
          if(!box.open||!confirm('Audio lebih panjang dari video. Potong salinan pada '+p.dur+' detik?')){
            info.textContent='Belum disimpan. Pilih audio lebih pendek atau setujui pemotongan.';return;
          }
          body.trim=true;await submit();
        }
        if(main.contains(box))reopen();
      }catch(e){error.textContent=e.message;info.textContent=track;}
      finally{picker.disabled=false;remove.disabled=!p.audioUrl;action.disabled=!picker.files.length;}
    }
    action.onclick=()=>save(false);remove.onclick=()=>save(true);
  }},p.audioUrl?'Audio ✓':'Audio');
  head.querySelector('.sp').after(button);
  return async function review(submit){
    if(editor.dirty())return toast('Simpan draf caption sebelum render.',true);
    if(!P.ready)return toast('Tunggu preview siap.',true);
    P.pause();await P.settled();
    const {issues}=await api(endpoint+'preflight?revision='+baseRevision);
    for(const issue of P.frame.querySelector('iframe').contentWindow.studioIssues||[])
      if(!issues.some(i=>i.message===issue.message&&i.scene===issue.scene))issues.push(issue);
    const blocked=issues.some(i=>i.block);
    const action=h('button',{class:'acc',disabled:blocked},'Mulai render');
    const box=show('Periksa ekspor',h('small',{},p.manifest.title+' · '+baseRevision.slice(0,10)),
      h('b',{},'1080 × 1920 · 30 fps · '+(P.range?P.range.map(n=>n.toFixed(2)).join(' – '):p.dur)+' dtk'),
      h('p',{},track),h('small',{},'Teks aman · kiri/kanan 8% · atas 10% · bawah 18% · maks. 2 baris'),
      ...issues.map(i=>h('article',{},h('strong',{class:i.block?'warning':''},i.block?'Terblokir':'Perhatian'),
        i.scene?h('button',{onclick:()=>{box.close();P.seek(p.revision.data.scenes.find(s=>s.id===i.scene).start/p.fps);}},i.scene):null,
        h('p',{},i.message))),
      h('footer',{},h('b',{},blocked?'Perlu perbaikan':'Siap dirender'),action));
    action.onclick=async()=>{
      action.disabled=true;
      try{await submit();box.close();}
      catch(e){box.querySelector('[role=alert]').textContent=e.message;action.disabled=false;}
    };
  };
}

export function metricsPanel({h,api,toast}){
  const result=h('section',{'aria-live':'polite'});
  const load=async()=>{
    try{
      const summary=await api('metrics',{body:{}});
      const seconds=ms=>(ms/1000).toFixed(1)+' dtk';
      const download=h('button',{onclick:()=>{
        const url=URL.createObjectURL(new Blob([JSON.stringify(summary,null,2)],{type:'application/json'}));
        h('a',{href:url,download:'drift-summary.json'}).click();
        setTimeout(()=>URL.revokeObjectURL(url),5000);
      }},'Ekspor ringkasan JSON');
      result.replaceChildren(...Object.entries(summary.providers).map(([id,a])=>h('p',{},
        id+' · '+a.runs+' run · '+a.failed+' gagal · '+a.cancelled+' batal · '+seconds(a.ms)+' total')),
        h('p',{},'Render · '+summary.render.done+' selesai · '+summary.render.failed+' gagal · '+seconds(summary.render.ms)+' total'),download);
    }catch(e){toast(e.message,true);}
  };
  return h('section',{class:'metrics'},h('h1',{},'Metrik lokal'),
    h('p',{class:'help'},'Ringkasan dari semua proyek Drift di folder aktif. Hanya hitungan dan durasi. Tidak dikirim otomatis.'),
    h('button',{onclick:load},'Lihat ringkasan'),result);
}
