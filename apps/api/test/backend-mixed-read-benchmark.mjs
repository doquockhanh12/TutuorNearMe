// Bounded real Staging reads. Never creates business, financial or identity fixtures.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
if(process.env.TNM_PERF_STAGING_GO!=='yes')throw Error('Explicit Staging benchmark gate required');
const label=process.env.TNM_PERF_LABEL||'baseline';assert.match(label,/^[a-z0-9-]+$/);
const project='gxplhjprdiomwdrmjwge',origin=`https://${project}.supabase.co`;
const env=dotenv.parse(fs.readFileSync('.env'));assert.equal(new URL(env.SUPABASE_URL).origin,origin);
assert.equal(decodeURIComponent(new URL(env.DATABASE_URL).username),`tnm_backend.${project}`);
const manifest=JSON.parse(fs.readFileSync('../../artifacts/staging-test/tutor-credentials/credential-1793382295637-7c7d7bb9/credentials.local.json'));assert.equal(manifest.project,project);
const evidence={label,project,kind:'bounded-real-staging-read-only',groups:[],routes:[]};let app;
const loop=monitorEventLoopDelay({resolution:20});loop.enable();
try{
 const {AppModule}=await import('../dist/app.module.js');const cfg=new ConfigService({...env,VIDEO_PROCESSING_WORKER_ENABLED:'false',RUNTIME_METRICS_LOG_ENABLED:'false'});cfg.skipProcessEnv=true;
 const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(ConfigService).useValue(cfg).compile();
 for(const [name,type]of[['users/avatars.service','AvatarsService'],['tutors/tutor-documents.service','TutorDocumentsService'],['tutors/tutor-videos.service','TutorVideosService'],['payments/payments.service','PaymentsService'],['classes/classes.service','ClassesService'],['identity/ekyc-evidence.service','EkycEvidenceService']])module.get((await import(`../dist/${name}.js`))[type]).onModuleInit=()=>{};
 if(fs.existsSync('dist/tutors/video-processing.service.js'))module.get((await import('../dist/tutors/video-processing.service.js')).VideoProcessingService).onModuleInit=()=>{};
 app=module.createNestApplication({logger:false});app.setGlobalPrefix('api');app.use(cookieParser());app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));await app.listen(0,'127.0.0.1');
 const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`,tokens={};
 const {PrismaService}=await import('../dist/prisma/prisma.service.js');const prisma=app.get(PrismaService);assert.equal((await prisma.$queryRaw`SELECT current_user AS role`)[0].role,'tnm_backend');
 for(const role of ['tutor','learner']){
  const f=manifest.fixtures.find(x=>x.role===role);assert.equal(f.email,`tnm-credential-1793382295637-7c7d7bb9-${role}@example.test`);
  const r=await fetch(`${origin}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:f.email,password:f.password}),signal:AbortSignal.timeout(30000)});
  assert.equal(r.status,200,'Synthetic fixture login');tokens[role]=(await r.json()).access_token;
 }
 const jobs=['tutor','learner'].flatMap(role=>['/auth/me','/users/me/profile','/wallet/me','/conversations?limit=5','/lessons?limit=5','/notifications?limit=5','/identity/verification/status',role==='learner'?'/tutors?q=math&limit=5':'/wallet/me/transactions?limit=5'].map(route=>({role,route})));
 for(const concurrency of [1,2,4]){
  let cursor=0;const latencies=[],statuses={},before=process.memoryUsage(),cpu=process.cpuUsage(),start=performance.now();let peak=before.rss;
  const sampler=setInterval(()=>{peak=Math.max(peak,process.memoryUsage().rss);},20);
  await Promise.all(Array.from({length:concurrency},async()=>{for(;;){const job=jobs[cursor++];if(!job)break;const started=performance.now();
   const r=await fetch(base+job.route,{headers:{Authorization:`Bearer ${tokens[job.role]}`},signal:AbortSignal.timeout(20000)});const bytes=Buffer.from(await r.arrayBuffer());const elapsed=performance.now()-started;
   let code;try{code=JSON.parse(bytes.toString()).code;}catch{}latencies.push(elapsed);statuses[r.status]=(statuses[r.status]||0)+1;
   evidence.routes.push({concurrency,...job,status:r.status,code,latencyMs:elapsed,responseBytes:bytes.length});
  }}));
  clearInterval(sampler);latencies.sort((a,b)=>a-b);const elapsed=performance.now()-start,used=process.cpuUsage(cpu),q=p=>latencies[Math.min(latencies.length-1,Math.ceil(latencies.length*p)-1)];
  evidence.groups.push({concurrency,requests:jobs.length,elapsedMs:elapsed,requestsPerSecond:jobs.length/(elapsed/1000),p50Ms:q(.5),p95Ms:q(.95),p99Ms:q(.99),statuses,peakRssDelta:peak-before.rss,cpuMs:(used.user+used.system)/1000,eventLoopP99Ms:loop.percentile(99)/1e6});
 }
 fs.mkdirSync('../../artifacts/staging-test/performance',{recursive:true});fs.writeFileSync(`../../artifacts/staging-test/performance/mixed-${label}.local.json`,JSON.stringify(evidence,null,2));console.log(JSON.stringify({label,groups:evidence.groups}));
}catch(error){console.error(JSON.stringify({benchmark:label,error:error.name,code:typeof error.code==='string'?error.code:undefined}));process.exitCode=1;}
finally{loop.disable();if(app)await app.close();}
