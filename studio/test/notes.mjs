// Inject a real asynchronous watcher error into an isolated server process.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'drift-watch-'));
const port=30000+process.pid%5000;
const server=path.join(import.meta.dirname,'../server.js');
const script=`
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
fs.watch = () => {
  const watcher = new EventEmitter();
  watcher.close = () => {};
  setImmediate(()=>watcher.emit('error',Object.assign(Error('limit'),{code:'EMFILE'})));
  return watcher;
};
await import('./studio/server.js');
`;
fs.cpSync(path.dirname(server),path.join(cwd,'studio'),{recursive:true,
  filter:f=>!['node_modules','config.json'].includes(path.basename(f))});
fs.mkdirSync(path.join(cwd,'videos/test'),{recursive:true});
fs.writeFileSync(path.join(cwd,'videos/test/index.html'),'<canvas></canvas>');
const env={...process.env,STUDIO_PORT:String(port)};
const proc=spawn(process.execPath,['--input-type=module','-e',script],{cwd,env});
const api=async(route,body)=>{
  const r=await fetch('http://127.0.0.1:'+port+'/api/'+route,body?{method:'POST',body:JSON.stringify(body)}:{});
  assert.ok(r.ok);
  return r.json();
};
try {
  const [warning]=await once(createInterface({input:proc.stderr}),'line',{signal:AbortSignal.timeout(8000)});
  assert.match(warning,/EMFILE/);
  const count=async()=> (await api('projects')).projects[0].openNotes;
  assert.equal(await count(),0);
  const project=(await api('projects')).projects[0].id;
  const note=await api('project/'+project+'/notes',{t:1,text:'watcher offline'});
  await api('project/'+project+'/send',{});
  assert.equal(await count(),1);
  const client=spawn(process.execPath,['studio/mcp.js'],{cwd,env,timeout:10000});
  const lines=createInterface({input:client.stdout})[Symbol.asyncIterator]();
  async function call(name,args){
    client.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})+'\n');
    return JSON.parse((await lines.next()).value).result.content[0].text;
  }
  try {
    for(const args of [{},{project}]) assert.match(await call('studio_notes',args),/watcher offline/);
    await call('studio_note_reply',{project,note:note.id,reply:'closed',status:'done'});
    assert.equal(await count(),0);
    assert.equal(await call('studio_notes',{}),'No notes waiting.');
    assert.equal((await api('projects?rescan=1')).projects.length,1);
    console.log('PASS EMFILE, project and global MCP notes, close, manual rescan');
  } finally { client.stdin.end(); }
} finally {
  proc.kill();
  fs.rmSync(cwd,{recursive:true,force:true});
}
