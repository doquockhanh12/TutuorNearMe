// Real Auth + NestJS + restricted PostgreSQL + Storage. Synthetic existing fixtures only.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import sharp from 'sharp';
import cookieParser from 'cookie-parser';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
if (process.env.TNM_MEDIA_STAGING_GO !== 'yes') throw Error('Explicit Staging approval required');
const project='gxplhjprdiomwdrmjwge',origin=`https://${project}.supabase.co`;
const env=dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));
assert.equal(new URL(env.SUPABASE_URL).origin,origin);
const db=new URL(env.DATABASE_URL);
assert.equal(decodeURIComponent(db.username),`tnm_backend.${project}`);
assert.ok(db.hostname.endsWith('.pooler.supabase.com'));assert.equal(db.pathname,'/postgres');
for(const key of db.searchParams.keys())assert.ok(!['host','hostaddr','user','password','options','service'].includes(key));
const manifest=JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/tutor-credentials/credential-1793382295637-7c7d7bb9/credentials.local.json',import.meta.url)));
assert.equal(manifest.project,project);
const run=`media-${Date.now()}`,out=new URL(`../../../artifacts/staging-test/${run}.local.json`,import.meta.url);
const evidence={project,run,checks:[],createdVideoIds:[],createdDocumentIds:[]};
const videoOnly=process.env.TNM_MEDIA_VIDEO_ONLY==='yes';
const save=()=>fs.writeFileSync(out,JSON.stringify(evidence,null,2));
const check=(name,actual,expected)=>{evidence.checks.push({name,actual,expected,result:actual===expected?'PASS':'FAIL'});save();assert.equal(actual,expected,name);};
const call=async(url,init={})=>{const r=await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(45000)});let data;try{data=await r.json();}catch{}return {status:r.status,data};};
let app;let stage='startup';
try{
 const {AppModule}=await import('../dist/app.module.js');
 const decoder=videoOnly?path.resolve(process.env.TNM_FFMPEG_BIN||'../../artifacts/staging-test/tools/ffmpeg/bin'):null;
 const cfg=new ConfigService({...env,...(decoder?{FFMPEG_PATH:path.join(decoder,'ffmpeg.exe'),FFPROBE_PATH:path.join(decoder,'ffprobe.exe')}:{})});cfg.skipProcessEnv=true;
 const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(ConfigService).useValue(cfg).compile();
 for(const [path,name]of[['users/avatars.service','AvatarsService'],['tutors/tutor-documents.service','TutorDocumentsService'],['tutors/tutor-videos.service','TutorVideosService'],['payments/payments.service','PaymentsService'],['classes/classes.service','ClassesService'],['identity/ekyc-evidence.service','EkycEvidenceService']])module.get((await import(`../dist/${path}.js`))[name]).onModuleInit=()=>{};
 app=module.createNestApplication({logger:videoOnly?['error','warn']:false});app.setGlobalPrefix('api');app.use(cookieParser());
 app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
 await app.listen(0,'127.0.0.1');
 const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
 const {PrismaService}=await import('../dist/prisma/prisma.service.js');const prisma=app.get(PrismaService);
 check('runtime role',(await prisma.$queryRaw`SELECT current_user AS role`)[0].role,'tnm_backend');
 const tokens={};
 for(const role of videoOnly?['tutor','learner','outsider']:['tutor','learner']){
  stage=`${role}_auth`;
  const f=manifest.fixtures.find(f=>f.role===role);assert.equal(f.email,`tnm-credential-1793382295637-7c7d7bb9-${role}@example.test`);
  const r=await call(`${origin}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:f.email,password:f.password})});
  check(`${role} actual Auth login`,r.status,200);tokens[role]=r.data.access_token;
 }
 const api=(role,method,path,body)=>call(base+path,{method,headers:{...(role?{Authorization:`Bearer ${tokens[role]}`}:{ }),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 stage='media_http';
 if(videoOnly){
  assert.ok(process.env.TNM_MEDIA_VIDEO_FIXTURES,'Set exact synthetic video fixture manifest');
  const media=JSON.parse(fs.readFileSync(process.env.TNM_MEDIA_VIDEO_FIXTURES));
  assert.ok(media.directory.startsWith(path.resolve('../../artifacts/staging-test')+path.sep));
  const extraWorkers=[];let peakWorkers=0;let sample;let sampling;
  if(process.env.TNM_MEDIA_PARALLEL_WORKERS==='yes'){
   const {VideoProcessingService}=await import('../dist/tutors/video-processing.service.js');
   for(let n=0;n<2;n++){const worker=new VideoProcessingService(prisma,cfg);worker.onModuleInit();extraWorkers.push(worker);}
   sample=setInterval(()=>{if(!sampling)sampling=extraWorkers[0].metrics().then(m=>{peakWorkers=Math.max(peakWorkers,m.running);}).catch(()=>{evidence.metricSampleFailures=(evidence.metricSampleFailures||0)+1;}).finally(()=>{sampling=undefined;});},250);
  }
  const upload=async(f,extra={})=>{
   const bytes=fs.readFileSync(f.file);assert.equal(createHash('sha256').update(bytes).digest('hex'),f.sha256);
   const r=await api('tutor','POST','/tutors/me/videos/upload-intents',{operationId:randomUUID(),fileName:`${run}-${f.name}.${f.mimeType==='video/mp4'?'mp4':'webm'}`,mimeType:f.mimeType,sizeBytes:bytes.length,title:run,...extra});
   check('real video private intent',r.status,201);evidence.createdVideoIds.push(r.data.id);save();
   const target=new URL(r.data.upload.url);assert.equal(target.origin,origin);assert.ok(target.pathname.startsWith('/storage/v1/object/upload/sign/tutor-videos-private/'));
   const put=await fetch(target,{method:'PUT',headers:{'Content-Type':f.mimeType,'x-upsert':'false'},body:bytes,signal:AbortSignal.timeout(20000)});
   check('actual private video Storage upload',put.status,200);return {id:r.data.id,bytes};
  };
  const read=async(role,id,range)=>{
   const r=await fetch(`${base}/tutors/me/videos/${id}/access`,{headers:{Authorization:`Bearer ${tokens[role]}`,...(range?{Range:range}:{})},signal:AbortSignal.timeout(20000)});
   return {status:r.status,bytes:Buffer.from(await r.arrayBuffer()),range:r.headers.get('content-range'),cache:r.headers.get('cache-control')};
  };
  try{
   const confirm=async(id,operationId)=>{
    for(let attempt=0;attempt<4;attempt++){
     const r=await api('tutor','POST',`/tutors/me/videos/${id}/confirm`,{operationId});
     if(r.status!==503||r.data?.code!=='VIDEO_PROCESSING_PENDING')return r;
     evidence.checks.push({name:'bounded queued confirmation retry uses same operationId',actual:r.data.code,result:'OBSERVED'});save();
     await delay(2000);
    }
    throw Error('Video processing failed to complete within bounded retries');
   };
   let original;
   const processFixture=async(f)=>{
    const current=await upload(f);const op=randomUUID();
    const results=await Promise.all([confirm(current.id,op),confirm(current.id,op)]);
    for(const r of results)check(`actual decode ${f.name}`,r.status,f.expectedStatus);
    if(f.expectedStatus===200){
     check('confirmed remains private',results[0].data.published,false);
     check('actual server duration within five minutes',Number(results[0].data.durationSeconds)>0&&Number(results[0].data.durationSeconds)<=300,true);
     const full=await read('tutor',current.id);check('owner actual playback',full.status,200);
     check('owner playback exact bytes',createHash('sha256').update(full.bytes).digest('hex'),f.sha256);
     check('private cache policy',full.cache,'private, no-store');
     const partial=await read('tutor',current.id,'bytes=0-31');check('range playback',partial.status,206);check('range exact bytes',partial.bytes.equals(current.bytes.subarray(0,32)),true);
     check('range response header',partial.range,`bytes 0-31/${current.bytes.length}`);
     check('invalid range',(await read('tutor',current.id,'bytes=999999999-')).status,416);
     check('cross Tutor playback denied',(await read('outsider',current.id)).status,404);
     check('Learner cannot use owner playback',(await read('learner',current.id)).status,403);
     check('unreviewed cannot publish',(await api('tutor','POST',`/tutors/me/videos/${current.id}/publication`,{operationId:randomUUID(),published:true})).status,409);
     if(!original)original=current.id;
    }
   };
   if(extraWorkers.length)await Promise.all(media.fixtures.map(processFixture));
   else for(const f of media.fixtures)await processFixture(f);
   const f=media.fixtures.find(f=>f.name==='webm-short');const replacement=await upload(f,{replacesVideoId:original});
   check('actual replacement confirm',(await confirm(replacement.id,randomUUID())).status,200);
   check('replaced source access revoked',(await read('tutor',original)).status,404);
   check('replacement bytes valid',(await read('tutor',replacement.id)).status,200);
  }finally{
   if(sample)clearInterval(sample);await sampling;
   await Promise.all(extraWorkers.map(worker=>worker.onModuleDestroy()));
   if(extraWorkers.length){evidence.workerConcurrency={independentWorkers:3,observedRunningMaximum:peakWorkers};check('multiple workers respect global decoder cap',peakWorkers<=2,true);}
   for(const id of evidence.createdVideoIds)check('delete exact real-video fixture',(await api('tutor','DELETE',`/tutors/me/videos/${id}`,{operationId:randomUUID()})).status,200);
   for(const id of evidence.createdVideoIds)check('deleted fixture access revoked',(await read('tutor',id)).status,404);
  }
 }else{
 if(process.env.TNM_MEDIA_PREVIOUS_RUN){
  const previous=process.env.TNM_MEDIA_PREVIOUS_RUN;assert.match(previous,/^media-\d+$/);
  const saved=JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${previous}.local.json`,import.meta.url)));
  assert.equal(saved.project,project);assert.equal(saved.run,previous);
  const existing=await api('tutor','GET','/tutors/me/videos?limit=50');assert.equal(existing.status,200);
  for(const id of saved.createdVideoIds){
   const video=existing.data.data.find(v=>v.id===id);assert.equal(video?.fileName,`${previous}.mp4`);
   check('cleanup prior exact synthetic video',(await api('tutor','DELETE',`/tutors/me/videos/${id}`,{operationId:randomUUID()})).status,200);
  }
 }
 check('anonymous videos',(await api(null,'GET','/tutors/me/videos')).status,401);
 check('learner owner videos denied',(await api('learner','GET','/tutors/me/videos')).status,403);
 check('tutor cannot claim Admin',(await api('tutor','POST','/admin/tutor-videos/reviews/claim-next',{operationId:randomUUID()})).status,403);
 check('tutor cannot claim credential Admin',(await api('tutor','POST','/admin/tutor-credentials/reviews/claim-next',{operationId:randomUUID()})).status,403);
 const list=await api('tutor','GET','/tutors/me/videos');check('owner list',list.status,200);
 assert.equal(list.data.data.filter(x=>!['deleted','deletion_requested','rejected'].includes(x.status)).length,0,'Refuse to fill quota on occupied fixture');
 const input=()=>({operationId:randomUUID(),fileName:`${run}.mp4`,mimeType:'video/mp4',sizeBytes:100,title:run});
 for(const mutation of [{mimeType:'image/png'},{sizeBytes:50000001},{sizeBytes:0},{status:'approved'},{ownerId:randomUUID()},{durationSeconds:1}])check('invalid video metadata rejected',(await api('tutor','POST','/tutors/me/videos/upload-intents',{...input(),...mutation})).status,400);
 const inputs=Array.from({length:11},input);
 const results=await Promise.all(inputs.map(body=>api('tutor','POST','/tutors/me/videos/upload-intents',body)));
 evidence.createdVideoIds=results.filter(r=>r.status===201).map(r=>r.data.id);save();
 check('concurrent quota successful intents',results.filter(r=>r.status===201).length,10);
 check('concurrent quota one rejected',results.filter(r=>r.status===409).length,1);
 const first=results.findIndex(r=>r.status===201);
 check('same operation retry',(await api('tutor','POST','/tutors/me/videos/upload-intents',inputs[first])).data.id,results[first].data.id);
 check('operation payload conflict',(await api('tutor','POST','/tutors/me/videos/upload-intents',{...inputs[first],title:'changed'})).status,409);
 for(const id of evidence.createdVideoIds){
  check('learner cannot confirm other video',(await api('learner','POST',`/tutors/me/videos/${id}/confirm`,{operationId:randomUUID()})).status,403);
  // Upload-only objects have no moderation/publication resource yet: fail closed404.
  check('pending cannot publish',(await api('tutor','POST',`/tutors/me/videos/${id}/publication`,{operationId:randomUUID(),published:true})).status,404);
  check('remove own pending video',(await api('tutor','DELETE',`/tutors/me/videos/${id}`,{operationId:randomUUID()})).status,200);
 }
 const bytes=await sharp({create:{width:8,height:8,channels:3,background:'#768a67'}}).png().toBuffer();
 const intent=await api('tutor','POST','/tutors/me/documents/upload-intents',{operationId:randomUUID(),fileName:`${run}.png`,mimeType:'image/png',sizeBytes:bytes.length});
 check('actual certificate intent',intent.status,201);evidence.createdDocumentIds.push(intent.data.id);save();
 const upload=new URL(intent.data.upload.url);assert.equal(upload.origin,origin);
 check('actual private PNG upload',(await fetch(upload,{method:'PUT',headers:{'Content-Type':'image/png','x-upsert':'false'},body:bytes,signal:AbortSignal.timeout(20000)})).status,200);
 const confirmed=await api('tutor','POST',`/tutors/me/documents/${intent.data.id}/confirm`,{operationId:randomUUID()});
 check('certificate confirm queues review',confirmed.status,200);
 check('default private',confirmed.data.published,false);
 check('new certificate authenticity unverified',confirmed.data.authenticityStatus,'unverified');
 check('unapproved certificate cannot publish',(await api('tutor','POST',`/tutors/me/documents/${intent.data.id}/publication`,{operationId:randomUUID(),published:true})).status,409);
 check('remove synthetic certificate',(await api('tutor','DELETE',`/tutors/me/documents/${intent.data.id}`,{operationId:randomUUID()})).status,200);
 }
 console.log(JSON.stringify({run,pass:evidence.checks.filter(c=>c.result==='PASS').length,fail:evidence.checks.filter(c=>c.result==='FAIL').length,evidence:out.pathname}));
}catch(error){evidence.failure={stage,name:error?.name,code:typeof error?.code==='string'?error.code:undefined};console.error(JSON.stringify({run,failure:evidence.failure}));process.exitCode=1;}
finally{save();if(app)await app.close();}
