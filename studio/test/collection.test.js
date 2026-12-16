import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {registry,store} from '../lib/drift.js';
import {assets,assign,createProject,fileFor,importAsset,mapStyle,storyboard} from '../lib/collection.js';

const {styles}=registry();
const style={id:'illustrated-history',version:'1.0.0'};
const next={id:'technical-blueprint',version:'1.0.0'};
const jpg=fs.readFileSync(path.resolve(import.meta.dirname,'../ui/styles/illustrated-history/poster.jpg'));
const image={name:'tokoh.jpg',src:'data:image/jpeg;base64,'+jpg.toString('base64')};
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'drift-packs-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=createProject(root,{style,topic:'train',title:'Kereta'},styles);
  const db=store(dir,styles);
  return {root,dir,db,base:db.current().data};
}
test('T23–25 two action sets and identical timing across all pinned packages',t=>{
  const {base,dir}=fixture(t);
  const fixtureData=JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname,'../../videos/kereta-uap/project.json')));
  assert.deepEqual(base.scenes,fixtureData.scenes);
  assert.equal(styles.size,3);
  for(const {id,version} of styles.values()){
    const train=mapStyle(base,{id,version},[],styles).data;
    assert.deepEqual(train.scenes,base.scenes);
    const mail=storyboard(train,'mail',styles,dir);
    assert.deepEqual(mail.scenes.map(s=>s.action),['sort','station','ride','deliver']);
  }
});
test('T26 missing original package blocks undo, restoring that exact version recovers original data and audio',t=>{
  const {base,dir,db}=fixture(t);
  const file=path.join(dir,'voice.wav');fs.writeFileSync(file,'untouched');
  const changed=db.approve({baseRevision:'initial',data:mapStyle(base,next,[],styles).data});
  const versions=new Map(styles);
  const limited=store(dir,versions);
  versions.set(style.id,{...styles.get(style.id),version:'2.0.0'});
  const undo={baseRevision:changed.id,undo:true};
  assert.throws(()=>limited.commit(undo),/illustrated-history v1.0.0/);
  assert.equal(db.current().id,changed.id);
  versions.delete(style.id);
  assert.throws(()=>limited.commit(undo),/Pulihkan paket/);
  versions.set(style.id,styles.get(style.id));
  assert.deepEqual(limited.commit(undo).data,base);
  assert.equal(fs.readFileSync(file,'utf8'),'untouched');
});
test('T27 JPG validation, dedup, scoped missing conflict and exact relink',t=>{
  const {base,dir}=fixture(t);
  assert.throws(()=>importAsset(dir,{...image,name:'fake.png'}));
  assert.throws(()=>importAsset(dir,{...image,src:'data:image/jpeg;base64,YWJj'}));
  const a=importAsset(dir,image);
  assert.equal(importAsset(dir,{...image,name:'copy.jpg'}).id,a.id);
  assert.equal(assets(dir).length,1);
  const data=assign(base,dir,{asset:a.id,sceneId:'s01',scope:'scene'});
  assert.deepEqual(mapStyle(data,next,assets(dir),styles).data.scenes,data.scenes);
  fs.unlinkSync(fileFor(dir,a.id));
  const draft=mapStyle(data,next,assets(dir),styles);
  assert.deepEqual(draft.conflicts,[a.id]);
  assert.equal(draft.data.scenes[0].objects[1].asset,'conductor');
  assert.throws(()=>importAsset(dir,{...image,relink:'img-wrong'}));
  importAsset(dir,{...image,relink:a.id});
  assert.deepEqual(fs.readFileSync(fileFor(dir,a.id)),jpg);
});
test('T28 duplicate is an independent blank project, selected characters only',t=>{
  const {root,dir,db}=fixture(t);
  const a=importAsset(dir,image);
  const hidden=path.join(dir,'.studio');
  for(const file of ['agent-runs.json','notes.json','poster.jpg'])fs.writeFileSync(path.join(hidden,file),'private');
  fs.writeFileSync(path.join(dir,'audio.wav'),'private');
  const source={dir,revision:db.current()};
  const copy=characters=>createProject(root,{title:'Episode baru',characters},styles,source);
  assert.deepEqual(assets(copy([])),[]);
  const newDir=copy([a.id]);
  assert.deepEqual(fs.readdirSync(path.join(newDir,'.studio')),['characters']);
  assert(!fs.existsSync(path.join(newDir,'audio.wav')));
  const rev=store(newDir,styles).current();
  assert.deepEqual(rev.data.style,style);assert.deepEqual(rev.data.scenes,[]);
  assert.equal(rev.brief,undefined);
  fs.unlinkSync(fileFor(newDir,a.id));
  assert.deepEqual(fs.readFileSync(fileFor(dir,a.id)),jpg);
});
