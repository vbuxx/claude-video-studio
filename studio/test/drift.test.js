import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {registry,validate,apply,store} from '../lib/drift.js';

const sample=path.resolve(import.meta.dirname,'../../videos/kereta-uap');
const fixture=()=>JSON.parse(fs.readFileSync(path.join(sample,'project.json')));
const {styles}=registry();
const operations=[{op:'setCaption',sceneId:'s01',value:'Uji revisi'}];
function sandbox(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'drift-revisions-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.copyFileSync(path.join(sample,'project.json'),path.join(dir,'project.json'));
  return dir;
}

test('T07 project and operation boundaries',()=>{
  assert.deepEqual(validate(fixture(),styles),fixture());
  for(const mutate of [
    p=>p.scenes[1].id='s01',p=>p.scenes[0].objects[0].id='s01',
    p=>p.scenes[1].start++,p=>p.scenes[2].start--,p=>p.frames--,
    p=>p.scenes[0].objects[1].asset='foreign',p=>p.style.version='9.0.0',
    p=>p.schemaVersion++,p=>p.scenes[1].camera.dolly=Infinity
  ]){
    const p=fixture();mutate(p);assert.throws(()=>validate(p,styles));
  }
  for(const op of [{op:'eval'},{js:'alert()'},{sceneId:'s99'},{value:' '},
    {op:'setScale',objectId:'train-04',value:1.2},{op:'setScale',objectId:'train-01',value:100}]){
    assert.throws(()=>apply(fixture(),[{...operations[0],...op}],styles));
  }
  const p=fixture();
  const draft=apply(p,[{op:'setScale',sceneId:'s01',objectId:'train-01',value:1.1},{op:'setDolly',sceneId:'s01',value:.8}],styles);
  assert.equal(draft.scenes[0].objects[0].scale,1.1);
  assert.equal(draft.scenes[0].camera.dolly,.8);
  assert.deepEqual(draft.scenes.slice(1),p.scenes.slice(1));
  assert.deepEqual(p,fixture());
});

test('T08 process dies after snapshot, before HEAD. Reopen, conflict, undo, future formats',t=>{
  const dir=sandbox(t);
  const db=store(dir,styles);
  const r1=db.commit({baseRevision:'initial',operations});
  const request={baseRevision:r1.id,operations:[{...operations[0],value:'unpublished'}]};
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {registry,store} from './lib/drift.js';
    store(${JSON.stringify(dir)},registry().styles).commit(${JSON.stringify(request)},()=>process.exit(71));
  `],{cwd:path.resolve(import.meta.dirname,'..')});
  assert.equal(child.status,71);
  assert.deepEqual(store(dir,styles).current(),r1);
  assert.throws(()=>db.commit({baseRevision:'initial',operations}),/Revision changed/);
  const r2=db.commit({baseRevision:r1.id,undo:true});
  assert.equal(r2.parent,r1.id);assert.notEqual(r2.id,'initial');
  assert.deepEqual(r2.data,fixture());
  assert.deepEqual(db.read(r1.id),r1);
  const head=path.join(dir,'.studio/revisions/HEAD.json');
  const future='{"schemaVersion":2}';
  fs.writeFileSync(head,future);
  assert.throws(()=>db.commit(request),/Unsupported/);
  assert.equal(fs.readFileSync(head,'utf8'),future);
});

test('T09 bad manifests are quarantined while the healthy pack remains usable',t=>{
  const dir=sandbox(t);
  const root=path.join(dir,'styles');
  fs.cpSync(path.resolve(import.meta.dirname,'../ui/styles'),root,{recursive:true});
  const good=path.join(root,'illustrated-history');
  const bad=path.join(root,'bad');
  fs.cpSync(good,bad,{recursive:true});
  for(const mutate of [m=>m.version='invalid',m=>m.components.pop(),m=>m.tokens.red='abc',
    m=>m.preview='../other.mp4',m=>m.assets[0].license='',m=>delete m.guide]){
    const data=JSON.parse(fs.readFileSync(path.join(good,'manifest.json')));
    data.id='bad';mutate(data);
    fs.writeFileSync(path.join(bad,'manifest.json'),JSON.stringify(data));
    const result=registry(root);
    assert.equal(result.errors.length,1);
    assert.deepEqual([...result.styles.keys()],['illustrated-history','low-poly-diorama','technical-blueprint']);
  }
});

test('T08 repeated undo follows edits without bouncing between snapshots',t=>{
  const dir=sandbox(t);
  const db=store(dir,styles);
  const one=db.commit({baseRevision:'initial',operations});
  const two=db.commit({baseRevision:one.id,operations:[{...operations[0],value:'Second edit'}]});
  const back=db.commit({baseRevision:two.id,undo:true});
  assert.deepEqual(back.data,one.data);
  const start=db.commit({baseRevision:back.id,undo:true});
  assert.deepEqual(start.data,fixture());
  assert.throws(()=>db.commit({baseRevision:start.id,undo:true}),/No previous/);
  fs.writeFileSync(path.join(dir,'project.json'),'{"schemaVersion":999}');
  assert.throws(()=>db.commit({baseRevision:start.id,operations}),/Unsupported/);
});
