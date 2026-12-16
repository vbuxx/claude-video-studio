import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {privateDir} from './voice.js';

const types=new Set(['style','brief','run-start','run-end','preview','switch','apply','reject','undo','render-start','render-end']);
const states=new Set(['started','ready','review','applied','rejected','done','cancelled','failed','conflict','interrupted']);
const providers=new Set(['codex','claude']);
const packs=new Set(['illustrated-history','technical-blueprint','low-poly-diorama']);
const file=dir=>path.join(dir,'.studio','metrics','events.jsonl');
export function record(dir,event,status,style,provider,ms=0){
  // No event payload, request, path or exception text crosses this boundary.
  try{
    if(!types.has(event)||!states.has(status)||!packs.has(style?.id)||!/^\d+\.\d+\.\d+$/.test(style.version))return;
    const entry={id:randomUUID(),at:Date.now(),event,status,style:style.id,version:style.version,
      provider:providers.has(provider)?provider:null,ms:Number.isFinite(ms)?Math.max(0,Math.round(ms)):0};
    privateDir(dir,'metrics');
    const dest=file(dir);
    if(fs.existsSync(dest)&&!fs.lstatSync(dest).isFile())return;
    fs.appendFileSync(dest,JSON.stringify(entry)+'\n');
  }catch{ /* Metrics must never interrupt production. */ }
}
export function summary(projects){
  const totals={events:{},providers:{},styles:{},render:{done:0,failed:0,cancelled:0,ms:0},preview:{count:0,ms:0}};
  for(const p of projects){
    if(!p.cfg.drift||!fs.existsSync(file(p.dir)))continue;
    if(!fs.lstatSync(file(p.dir)).isFile())continue;
    for(const line of fs.readFileSync(file(p.dir),'utf8').split('\n')){
      let e;try{e=JSON.parse(line);}catch{continue;}
      if(!e||!types.has(e.event)||!states.has(e.status)||!packs.has(e.style)||!/^\d+\.\d+\.\d+$/.test(e.version)||!Number.isSafeInteger(e.ms))continue;
      const key=e.style+'@'+e.version;
      totals.styles[key]=(totals.styles[key]||0)+1;
      totals.events[e.event]=(totals.events[e.event]||0)+1;
      if(e.event==='preview'){totals.preview.count++;totals.preview.ms+=e.ms;}
      if(e.event==='render-end'&&['failed','cancelled','done'].includes(e.status)){
        totals.render[e.status]++;totals.render.ms+=e.ms;
      }
      if(!providers.has(e.provider))continue;
      const a=totals.providers[e.provider]??={runs:0,failed:0,cancelled:0,applied:0,rejected:0,ms:0};
      if(e.event==='run-end'){
        a.runs++;a.ms+=e.ms;
        if(['failed','conflict','interrupted'].includes(e.status))a.failed++;
        if(e.status==='cancelled')a.cancelled++;
      }
      if(e.event==='apply')a.applied++;
      if(e.event==='reject')a.rejected++;
    }
  }
  return totals;
}
