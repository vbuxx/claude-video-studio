import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {spawn,execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {idOf} from '../lib/util.js';

const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-mcp-'));
const root=path.resolve(import.meta.dirname,'../..');
for(const item of ['studio','videos/kereta-uap','videos/hello-studio']){
  fs.cpSync(path.join(root,item),path.join(cwd,item),{recursive:true,filter:f=>!['.studio','node_modules','renders','config.json'].includes(path.basename(f))});
}
const project=idOf('videos/kereta-uap'),other=idOf('videos/hello-studio');
const sessions={};
for(const actor of ['codex','claude','external'])sessions[randomUUID()]={project,actor,allow:['reply']};
const port=30000+process.pid%5000, origin='http://127.0.0.1:'+port;
const env={...process.env,STUDIO_PORT:String(port),DRIFT_MCP_SESSIONS:JSON.stringify(sessions)};
const child=spawn(process.execPath,['studio/server.js'],{cwd,env,stdio:['ignore','pipe','inherit']});
const endpoint='/api/project/'+project;
const run=(key,name,args={})=>{
  const payload={jsonrpc:'2.0',id:1,method:name?'tools/call':'tools/list',params:{name,arguments:args}};
  const output=execFileSync(process.execPath,['studio/mcp.js'],{cwd,env:{...env,DRIFT_MCP_KEY:key},input:JSON.stringify(payload)+'\n',timeout:10000});
  return JSON.parse(output).result;
};
try{
  await once(child.stdout,'data');
  // Synchronous CLI calls can outlive the server's idle connection timeout.
  const fetch=(url,opts={})=>globalThis.fetch(url,{...opts,headers:{...opts.headers,connection:'close'}});
  const {session}=await (await fetch(origin+'/api/session')).json();
  const send=(route,body,headers={})=>fetch(origin+route,{method:'POST',body:JSON.stringify(body),
    headers:{'content-type':'application/json',origin,'x-drift-session':session,...headers}});
  assert.equal((await send(endpoint+'/runs',{}, {origin:'http://localhost:9999'})).status,403);
  assert.equal((await send(endpoint+'/drift',{}, {'x-drift-session':'wrong'})).status,403);
  assert.equal((await send(endpoint+'/runs',{action:'start',provider:'unknown'})).status,422);
  const n=await (await send(endpoint+'/notes',{revision:'initial',t:0,text:'Review'})).json();
  assert(n.id);
  const args={project,note:n.id,reply:'Test'};
  assert.equal(run('','studio_note_reply',args).isError,true);
  assert.equal(run('','studio_render',{project}).isError,true);
  for(const [key,grant] of Object.entries(sessions)){
    assert.equal(run(key).tools.length,6);
    assert.equal(run(key,'studio_notes',{project:other}).isError,true);
    assert.equal(run(key,'studio_note_reply',{...args,status:'done'}).isError,true);
    assert.equal(run(key,'studio_render',{project}).isError,true);
    assert(!run(key,'studio_note_reply',args).isError);
    const view=await (await fetch(origin+endpoint)).json();
    assert.equal(view.notes[0].replies.at(-1).by,grant.actor);
    assert.equal(view.notes[0].status,'fixed');
    assert.equal((await fetch(origin+'/w/videos/hello-studio/index.html',{headers:{'x-studio-key':key}})).status,403);
  }
  assert.equal((await fetch(origin+'/w/videos/kereta-uap/.studio/notes.json')).status,403);
  assert.equal((await fetch(origin+'/w/videos/kereta-uap/index.html')).status,200);
  assert.equal((await fetch(origin+'/api/jobs').then(r=>r.json())).length,0);
  console.log('PASS six MCP tools, three identities, scoped reply, denied render, origin and session isolation');
}finally{child.kill();fs.rmSync(cwd,{recursive:true,force:true});}
