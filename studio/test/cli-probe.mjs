// Opt-in paid CLI smoke test. Only the fixed synthetic prompt goes to providers.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
const cwd=mkdtempSync(path.join(tmpdir(),'drift-cli-'));
const prompt='Respond with exactly {"probe":"ok"} and do not use any tools.';
const options={cwd,timeout:12000,encoding:'utf8'};
try {
  for (const [cli,auth,args] of [
    ['codex',['login','status'],['exec','--ignore-user-config','--skip-git-repo-check','--ephemeral','--sandbox','read-only','--json','-']],
    ['claude',['auth','status','--json'],['-p','--tools','','--strict-mcp-config','--no-session-persistence','--output-format','stream-json','--verbose']]
  ]) {
    if(process.argv.includes('--claude-only') && cli!=='claude') continue;
    const version=spawnSync(cli,['--version'],options);
    if (version.status!==0) {console.log(cli,'unavailable');continue;}
    const login=spawnSync(cli,auth,options);
    let authenticated=login.status===0;
    if(cli==='claude') {
      try {authenticated=JSON.parse(login.stdout).loggedIn===true;} catch {authenticated=false;}
    }
    console.log(version.stdout.trim(), {authenticated});
    if(!authenticated || !process.argv.includes('--live')) continue;
    for(const cancel of [false,true]){
      const child=spawn(cli,args,{cwd,stdio:['pipe','pipe','ignore'],timeout:60000});
      const events=new Set();
      let buf='', matched=false, stopped=false;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',data=>{
        buf+=data;
        const lines=buf.split('\n');buf=lines.pop();
        for(const line of lines){
          try {
            const ev=JSON.parse(line);
            events.add(ev.type);
            const text=ev.item?.text ?? ev.result;
            if(text?.includes('"probe"') && text.includes('"ok"')) matched=true;
            if(cancel && !stopped) stopped=child.kill('SIGTERM');
          } catch {events.add('non-json');}
        }
      });
      child.stdin.on('error',()=>{});
      child.stdin.end(prompt);
      const timeout=setTimeout(()=>child.kill('SIGKILL'),65000);
      const [code,signal]=await once(child,'close');
      clearTimeout(timeout);
      console.log(JSON.stringify({cli,cancel,events:[...events],code,signal,matched,stopped}));
      if(!cancel && !matched) break;
    }
  }
} finally {rmSync(cwd,{recursive:true,force:true});}
