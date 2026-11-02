import {readFileSync,writeFileSync,existsSync,mkdirSync,readdirSync,copyFileSync,unlinkSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {ICON_CATALOG,ICON_ASSET_FOLDER_BY_ID} from '../src/design-system/iconRegistry.js';
const web=resolve(dirname(fileURLToPath(import.meta.url)),'..'),repo=resolve(web,'../..');
const root=join(web,'public/assets/icons'),src=join(root,'TutorNearMe_Coral_Bloom_110_Multicolor_REVIEW'),oldRoot=join(root,'coral-bloom/static');
const manifestPath=join(root,'coral-bloom/icon-locations.json'),regPath=join(web,'src/design-system/iconRegistry.js');
const backup=join(repo,'artifacts/design-reviews/legacy-60-before-multicolor');
const groups={"subjects":"economics_business dance sports_martial_arts chess soft_skills","learner":"learner_profile parent_guardian direct_tutor_request distance_radius learner_class_post","tutor":"credential_upload credential_pending offering_detail application_submit application_selected application_rejected application_withdrawn tutor_subject_offering","learning":"class_matched lesson_in_progress lesson_reschedule lesson_cancelled homework_assignment homework_submission lesson_evidence completion_review lesson_rating course_renewal empty_classes empty_timetable","finance":"wallet_deposit wallet_withdraw escrow_held tuition_refund tutor_payout finance_dispute empty_wallet","safety":"attendance_checkin attendance_checkout safety_trip emergency_sos tutor_absence suspicious_class_post dispute_evidence identity_rejected report_issue","shared":"custom_offer_chat user_appeal post_hidden empty_messages"},extra={};
for(const [folder,words] of Object.entries(groups))for(const id of words.split(' ')){if(extra[id])throw Error('Duplicate new ID '+id);extra[id]=folder;}
const expect=(ok,msg)=>{if(!ok)throw Error(msg);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const replace=(s,a,b)=>{expect(s.includes(a),'Registry has changed: '+a);return s.replace(a,b);};
const original=ICON_CATALOG.filter(x=>x.priority==='existing'),added=ICON_CATALOG.filter(x=>x.priority!=='existing');
expect(original.length===60&&added.length===50&&Object.keys(extra).length===50,'Registry mapping mismatch');
expect(added.every(x=>extra[x.id]),'Unmapped supplementary icon');
expect(!existsSync(backup),'Existing backup directory: '+backup);
const manifest=JSON.parse(readFileSync(join(src,'manifest.json'),'utf8'));
expect(manifest.images?.length===110&&manifest.count===110,'Invalid review manifest');
const incoming=new Map(manifest.images.map(x=>[x.id,x]));
expect(incoming.size===110,'Duplicate incoming IDs');
expect(readdirSync(join(src,'icons')).filter(x=>x.endsWith('.png')).length===110,'Source image count mismatch');
const existing=JSON.parse(readFileSync(manifestPath,'utf8'));
expect(existing.length===60,'Existing active set must have 60 icons');
const oldById=new Map(existing.map(x=>[x.id,x]));
const folderMap={...ICON_ASSET_FOLDER_BY_ID,...extra};
expect(Object.keys(folderMap).length===110,'Folder map must have 110 icons');
const target=ICON_CATALOG.map(x=>{
 const meta=incoming.get(x.id),filename=x.priority==='existing'?x.sourceFile:x.id+'.png',folder=folderMap[x.id];
 expect(meta?.filename===x.id+'.png','Source missing/misnamed '+x.id);
 const source=join(src,'icons',meta.filename),dest=join(oldRoot,folder,filename);
 expect(existsSync(source),'Missing source '+x.id);
 const data=readFileSync(source);
 expect(data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&data.readUInt32BE(16)===512&&data.readUInt32BE(20)===512&&data[25]===6,'PNG not RGBA512 '+x.id);
 expect(sha(data)===meta.sha256,'Source checksum mismatch '+x.id);
 if(x.priority==='existing'){
  const old=oldById.get(x.id);
  expect(old?.folder===folder&&old.filename===filename&&sha(readFileSync(dest))===old.sha256,'Legacy asset unexpected '+x.id);
 }else expect(!existsSync(dest),'Supplementary destination occupied '+x.id);
 return {id:x.id,folder,filename,source,dest,sha256:meta.sha256,bytes:data.length,staticSrc:'/assets/icons/coral-bloom/static/'+folder+'/'+filename,sourceFilename:meta.filename,sourceSheet:meta.source_sheet,generation:x.priority==='existing'?'replacement60':'additional50'};
});
const previousRegistry=readFileSync(regPath,'utf8'),previousManifest=readFileSync(manifestPath,'utf8');
let next=replace(previousRegistry,'export const ICON_ASSET_FOLDER_BY_ID=Object.freeze('+JSON.stringify(ICON_ASSET_FOLDER_BY_ID)+');','export const ICON_ASSET_FOLDER_BY_ID=Object.freeze('+JSON.stringify(folderMap)+');');
next=replace(next,"assetStatus:'planned',staticSrc:null,sourceFile:null","assetStatus:'ready',staticSrc:ICON_ASSET_BASE+'/'+ICON_ASSET_FOLDER_BY_ID[id]+'/'+id+'.png',sourceFile:id+'.png'");
next=replace(next,"ICON_PACK_VERSION = '1.0.0'","ICON_PACK_VERSION = '2.0.0'");
next=replace(next,'total:ICON_CATALOG.length,ready:installedList.length,pendingImport:0,planned:plannedList.length,','total:ICON_CATALOG.length,ready:ICON_CATALOG.length,pendingImport:0,planned:0,original60:installedList.length,added50:plannedList.length,');
for(const [name,priority] of [['missingP0','P0'],['missingP1','P1'],['missingSubjects','P2']]){
 next=replace(next,name+":plannedList.filter(icon=>icon.priority==='"+priority+"').length",name+":0, installed"+(priority==='P2'?'Subjects':priority)+":plannedList.filter(icon=>icon.priority==='"+priority+"').length");
}
next=replace(next,'Approved PNGs installed in categorized static folders.','110 multicolor 3D-style PNGs installed in categorized static folders.');
let applied=[];
try{
 mkdirSync(backup,{recursive:true});
 writeFileSync(join(backup,'iconRegistry.legacy.js'),previousRegistry);
 writeFileSync(join(backup,'icon-locations.legacy.json'),previousManifest);
 for(const x of original){const f=target.find(z=>z.id===x.id);const saved=join(backup,f.folder,f.filename);mkdirSync(dirname(saved),{recursive:true});copyFileSync(f.dest,saved);}
 for(const x of target){mkdirSync(dirname(x.dest),{recursive:true});copyFileSync(x.source,x.dest);applied.push(x);}
 writeFileSync(regPath,next);
 writeFileSync(manifestPath,JSON.stringify(target.map(({id,folder,filename,sha256,bytes,staticSrc,sourceFilename,sourceSheet,generation})=>({id,folder,filename,sha256,bytes,staticSrc,sourceFilename,sourceSheet,generation})),null,2)+'\n');
 for(const x of target)expect(sha(readFileSync(x.dest))===x.sha256,'Installed checksum mismatch '+x.id);
 const tally=Object.fromEntries(Object.keys(groups).map(folder=>[folder,target.filter(x=>x.folder===folder).length]));
 console.log('SUCCESS installed=110 replaced=60 added=50 groups='+JSON.stringify(tally));
 console.log('BACKUP '+backup);
}catch(err){
 for(const x of applied.reverse()){if(x.generation==='replacement60')copyFileSync(join(backup,x.folder,x.filename),x.dest);else if(existsSync(x.dest))unlinkSync(x.dest);}
 writeFileSync(regPath,previousRegistry);writeFileSync(manifestPath,previousManifest);
 throw err;
}
