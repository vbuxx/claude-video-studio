import {spawn,execFile} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';

export const providers = {
  codex:{
    label:'Codex', auth:['login','status'], login:'codex login',
    args:['exec','--ignore-user-config','--skip-git-repo-check','--ephemeral','--sandbox','read-only',
      '--disable','shell_tool','--disable','unified_exec','--disable','multi_agent','-c','web_search="disabled"','--json','-'],
    extract:e=>e.type==='item.completed' && e.item?.type==='agent_message' ? e.item.text : null,
  },
  claude:{
    label:'Claude Code', auth:['auth','status','--json'],login:'claude auth login',
    args:['-p','--restricted','--tools','','--strict-mcp-config','--no-session-persistence','--output-format','stream-json','--verbose'],
    extract:e=>e.type==='result'&&!e.is_error ? e.result:null
  }
};
const cliEnv=()=>{
  const env={...process.env};
  for(const k of Object.keys(env)) if(k.startsWith('STUDIO_')||k.startsWith('DRIFT_')||k==='PWD'||k==='OLDPWD')delete env[k];
  return env;
};
const probe=(bin,args)=>new Promise(resolve=>{
  execFile(bin,args,{cwd:tmpdir(),env:cliEnv(),timeout:12000,maxBuffer:65536},(err,out,stderr)=>
    resolve({code:err?.code??(err?'unknown':0),out,stderr}));
});
export async function detect(id,run=probe){
  const {label,auth,login}=providers[id];
  const v=await run(id,['--version']);
  const result={id,label,login,state:'unknown'};
  if(v.code)return {...result,state:v.code==='ENOENT'?'missing':'failed'};
  result.version=v.out.trim().split('\n')[0].slice(0,80);
  const authResult=await run(id,auth);
  if(id==='claude'){
    try{
      const {loggedIn}=JSON.parse(authResult.out);
      if(loggedIn===false)result.state='login';
      if(loggedIn===true&&!authResult.code)result.state='ready';
    }catch{}
  }else{
    const status=authResult.out+' '+authResult.stderr;
    if(!authResult.code && /logged in/i.test(status))result.state='ready';
    if(/not logged in|login required/i.test(status))result.state='login';
  }
  return result;
}
export function execute(id,input,{event,signal}){
  const provider=providers[id];
  const cwd=mkdtempSync(path.join(tmpdir(),'drift-agent-'));
  return new Promise((resolve,reject)=>{
    const child=spawn(id,provider.args,{cwd,env:cliEnv(),stdio:['pipe','pipe','pipe'],windowsHide:true});
    let final, error='', bytes=0, killer;
    const stop=()=>{
      child.kill('SIGTERM');
      killer=setTimeout(()=>child.kill('SIGKILL'),3000);
    };
    signal.addEventListener('abort',stop,{once:true});
    child.on('error',()=>{error='CLI tidak bisa dijalankan.';});
    child.stdin.on('error',()=>{});
    child.stderr.resume();
    createInterface({input:child.stdout}).on('line',line=>{
      bytes+=line.length;
      if(bytes>2e6){
        if(!killer){error='Respons terlalu besar.';stop();}
        return;
      }
      let e;try{e=JSON.parse(line);}catch{return;}
      if(typeof e.type!=='string')return;
      if(/^[a-z_.]{1,50}$/.test(e.type))event(e.type);
      if(['command_execution','file_change','mcp_tool_call','web_search'].includes(e.item?.type)||e.message?.content?.some?.(v=>v.type==='tool_use')){
        error='Penggunaan tool tidak diizinkan.';stop();return;
      }
      if(e.type==='turn.failed'||e.is_error)error='Permintaan ditolak. Cek login, jaringan dan kuota.';
      const value=provider.extract(e);
      if(typeof value==='string')final=value;
    });
    child.on('close',code=>{
      signal.removeEventListener('abort',stop);
      clearTimeout(killer);
      if(error||code!==0||!final)return reject(Error(error||'CLI gagal. Cek versi, login, jaringan dan kuota.'));
      resolve(final);
    });
    child.stdin.end(input);
  }).finally(()=>rmSync(cwd,{recursive:true,force:true}));
}
