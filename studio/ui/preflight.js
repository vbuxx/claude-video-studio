// One layout calculation for the player, the worker and the export dialog.
export function captionLayout(shot,font,ctx){
  let lines,size,width;
  for(size=66;size>=42;size-=2){
    if(ctx)ctx.font='bold '+size+'px '+font;
    const measure=t=>ctx?ctx.measureText(t).width:[...t].reduce((w,c)=>w+size*(font==='monospace'?.61:/[MW@]/.test(c)?.95:/\s/.test(c)?.32:.54),0);
    lines=[''];
    for(const word of shot.caption.trim().split(/\s+/)){
      const next=(lines.at(-1)+' '+word).trim();
      if(lines.at(-1)&&measure(next)>880)lines.push(word);
      else lines[lines.length-1]=next;
    }
    width=Math.max(...lines.map(measure));
    if(lines.length<=2&&width<=880)break;
  }
  return {lines,size:Math.max(size,42),width};
}
const luminance=color=>color.slice(1).match(/../g).reduce((n,hex,i)=>{
  const c=parseInt(hex,16)/255;
  return n+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
},0);
export function visual(data,manifest,ctx){
  const issues=[],{ink,paper,brass}=manifest.tokens;
  const [stroke,fill]=manifest.id==='technical-blueprint'?[paper,ink]:[ink,paper];
  ctx?.save();
  if(ctx)ctx.letterSpacing='0px';
  for(const [i,s] of data.scenes.entries()){
    const report=(message,block=false)=>issues.push({scene:s.id,message,block});
    const {lines,width,size}=captionLayout(s,manifest.font,ctx);
    if(width>880||lines.length>2||s.caption.split(/\r?\n/).length>2)report('Caption melebihi dua baris atau lebar aman. Pendekkan teks atau pisahkan kata panjang.',true);
    else if(size<50)report('Caption diperkecil agar muat. Ringkas narasi.');
    if(s.end-s.start<data.fps)report('Adegan kurang dari satu detik. Perpanjang lewat storyboard.',true);
    if(s.action==='symbol')report('Visual simbolis. Periksa apakah sudah mewakili narasi.');
    if([fill,...(lines.length>1?[brass]:[])].some(c=>{
      const a=luminance(c),b=luminance(stroke);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5;
    }))report('Kontras caption rendah. Pilih gaya dengan kontras lebih tinggi.');
    if(i===1||i===2){
      if(ctx)ctx.font='italic bold 81px '+manifest.font;
      if((ctx?ctx.measureText(s.title).width:s.title.length*42)>907)
        report('Judul melewati margin 8% sebelum pengecilan. Ringkas judul.');
    }
  }
  ctx?.restore();
  return issues;
}
