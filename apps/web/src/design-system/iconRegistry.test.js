import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {ICON_CATALOG,ICON_COUNTS,ICON_REGISTRY,ICON_ASSET_FOLDER_BY_ID,getTNMIcon,listTNMIcons} from './iconRegistry.js';
const root=resolve('public/assets/icons');
const records=JSON.parse(readFileSync(resolve(root,'coral-bloom/icon-locations.json'),'utf8'));
const original=JSON.parse(readFileSync(resolve(root,'static/manifest.json'),'utf8'));
const expected={subjects:17,learner:13,tutor:20,learning:35,finance:12,safety:12,shared:10,auth:5,achievements:6};
const byId=new Map(records.map(x=>[x.id,x]));
test('130 ready icons, 60+50+20 unique semantic IDs',()=>{
 assert.equal(ICON_COUNTS.total,130);
 assert.equal(ICON_COUNTS.ready,130);
 assert.equal(ICON_COUNTS.planned,0);
 assert.equal(ICON_COUNTS.pendingImport,0);
 assert.equal(ICON_COUNTS.original60,60);
 assert.equal(ICON_COUNTS.added50,50);
 assert.equal(ICON_COUNTS.added20,20);
 assert.equal(ICON_COUNTS.installedP0,30);
 assert.equal(ICON_COUNTS.installedP1,15);
 assert.equal(ICON_COUNTS.installedSubjects,5);
 assert.equal(records.length,130);
 assert.equal(byId.size,130);
 assert.equal(Object.keys(ICON_REGISTRY).length,130);
 assert.equal(new Set(ICON_CATALOG.map(x=>x.id)).size,130);
 assert.equal(original.length,60);
});
test('all assets exist as 512x512 RGBA PNG and match SHA-256 manifest',()=>{
 const groups=Object.fromEntries(Object.keys(expected).map(k=>[k,0]));
 for(const icon of ICON_CATALOG){
  assert.equal(icon.assetStatus,'ready',icon.id);
  assert.ok(icon.label&&icon.staticSrc&&icon.fallback,icon.id);
  assert.equal(icon.animatedSrc,null,icon.id);
  assert.ok(!icon.roles.includes('admin')&&!icon.roles.includes('super_admin'),icon.id);
  const rec=byId.get(icon.id);assert.ok(rec,icon.id);
  assert.equal(icon.sourceFile,rec.filename,icon.id);
  assert.equal(icon.staticSrc,rec.staticSrc,icon.id);
  assert.equal(ICON_ASSET_FOLDER_BY_ID[icon.id],rec.folder,icon.id);
  groups[rec.folder]++;
  const p=resolve('public',rec.staticSrc.slice(1));
  assert.ok(existsSync(p),p);
  const data=readFileSync(p);
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(data.readUInt32BE(16),512);
  assert.equal(data.readUInt32BE(20),512);
  assert.equal(data[25],6);
  assert.equal(createHash('sha256').update(data).digest('hex'),rec.sha256);
 }
 assert.deepEqual(groups,expected);
 for(const [g,num] of Object.entries(expected)){
  assert.equal(readdirSync(resolve(root,'coral-bloom/static',g)).filter(n=>n.endsWith('.png')).length,num,g);
 }
});
test('three generations have stable names and source provenance',()=>{
 let current=0,prior=0,new20=0;
 for(const icon of ICON_CATALOG){
  const rec=byId.get(icon.id);
  if(icon.priority==='existing'){current++;assert.ok(original.some(x=>x.subject===icon.id&&x.filename===icon.sourceFile));}
  else if(icon.priority==='addon20'){new20++;assert.equal(icon.sourceFile,icon.id+'.png');assert.match(rec.sourceFilename,/^\d\d_\d\d_/);assert.equal(rec.normalization,'aspect-preserving to transparent 512x512');}
  else {prior++;assert.equal(icon.sourceFile,icon.id+'.png');}
 }
 assert.deepEqual([current,prior,new20],[60,50,20]);
});
test('cross-role contexts and new auth/rank categories available',()=>{
 for(const id of ['post_class','tutor_profile','tutor_absence','attendance_checkin','attendance_checkout']){
  const icon=getTNMIcon(id);
  assert.ok(icon.roles.includes('learner')&&icon.roles.includes('tutor'),id);
 }
 assert.equal(getTNMIcon('subject_history').category,'subjects');
 assert.equal(getTNMIcon('rank_elite').category,'achievements');
 assert.equal(getTNMIcon('login_security').category,'auth');
 assert.equal(listTNMIcons({assetStatus:'ready'}).length,130);
 assert.equal(listTNMIcons({role:'admin'}).length,0);
 assert.equal(getTNMIcon('__unknown__'),null);
});
