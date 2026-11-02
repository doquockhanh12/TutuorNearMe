// Explicitly gated, synthetic Learner/Tutor only. No background cleanup or other-domain mutations.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import sharp from 'sharp';
import cookieParser from 'cookie-parser';
import { ConfigService } from '@nestjs/config';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';

if (process.env.TNM_AVATAR_STAGING_GO !== 'yes') throw Error('Explicit Staging approval required');
const project = 'gxplhjprdiomwdrmjwge', origin = `https://${project}.supabase.co`;
const env = dotenv.parse(fs.readFileSync(new URL('../.env',import.meta.url)));
assert.equal(new URL(env.SUPABASE_URL).origin,origin);
const dbUrl = new URL(env.DATABASE_URL);
assert.equal(decodeURIComponent(dbUrl.username),`tnm_backend.${project}`);
assert.ok(dbUrl.hostname.endsWith('.pooler.supabase.com')); assert.equal(dbUrl.pathname,'/postgres');
for (const key of dbUrl.searchParams.keys()) assert.ok(!['host','hostaddr','port','user','username','password','dbname','database','options','service'].includes(key.toLowerCase()));
const manifest = JSON.parse(fs.readFileSync(new URL('../../../artifacts/staging-test/tutor-credentials/credential-1793382295637-7c7d7bb9/credentials.local.json',import.meta.url)));
assert.equal(manifest.project,project);
const fixtures = ['learner','tutor'].map(role => {
  const f = manifest.fixtures.find(item=>item.role===role);
  assert.equal(f.email,`tnm-credential-1793382295637-7c7d7bb9-${role}@example.test`); return f;
});
const run = `avatar-${Date.now()}`;
const output = new URL(`../../../artifacts/staging-test/${run}.local.json`,import.meta.url);
const evidence = {project,run,checks:[],ids:[]};
const save = () => fs.writeFileSync(output,JSON.stringify(evidence,null,2));
const check = (name,actual,expected) => {
  evidence.checks.push({name,result:actual===expected?'PASS':'FAIL',actual,expected}); save();
  assert.equal(actual,expected,name);
};
const call = async (url,init={}) => {
  const r = await fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(30000)});
  let data; try { data=await r.json(); } catch {}
  return {status:r.status,data};
};
let app;
try {
  const {AppModule}=await import('../dist/app.module.js');
  const cfg=new ConfigService({...env,TUTOR_CREDENTIAL_CLEANUP_ENABLED:'false'}); cfg.skipProcessEnv=true;
  const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(ConfigService).useValue(cfg).compile();
  for(const [path,name] of [
    ['../dist/users/avatars.service.js','AvatarsService'],['../dist/tutors/tutor-documents.service.js','TutorDocumentsService'],
    ['../dist/payments/payments.service.js','PaymentsService'],['../dist/classes/classes.service.js','ClassesService'],
    ['../dist/identity/ekyc-evidence.service.js','EkycEvidenceService'],
  ]) module.get((await import(path))[name]).onModuleInit=()=>{};
  app=module.createNestApplication({logger:false}); app.setGlobalPrefix('api'); app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true,transform:true}));
  await app.listen(0,'127.0.0.1');
  const base=`http://127.0.0.1:${app.getHttpServer().address().port}/api`;
  const {PrismaService}=await import('../dist/prisma/prisma.service.js');const prisma=app.get(PrismaService);
  check('actual database runtime',(await prisma.$queryRaw`SELECT current_user AS role`)[0].role,'tnm_backend');
  const tokens=[];const users=[];
  const api=(index,method,path,body)=>call(base+path,{method,headers:{...(index===null?{}:{Authorization:`Bearer ${tokens[index]}`}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  for(const f of fixtures){
    const r=await call(`${origin}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:env.SUPABASE_PUBLISHABLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:f.email,password:f.password})});
    check(`${f.role} actual Auth login`,r.status,200);tokens.push(r.data.access_token);
    const me=await api(tokens.length-1,'GET','/auth/me');check('principal lookup',me.status,200);users.push(me.data.user.id);
  }
  const root='/users/me/avatar';
  check('anonymous view denied',(await api(null,'GET',`/users/${users[0]}/avatar`)).status,401);
  const originalCertificates=await api(1,'GET','/tutors/me/documents?page=1&limit=50');
  check('existing certificates read',originalCertificates.status,200);
  check('one certificate category returned',originalCertificates.data.data.every(d=>d.documentType==='certificate'),true);
  for(const index of [0,1]){
    const current=await api(index,'GET',root);check('read own avatar before fixture',current.status,200);
    assert.equal(current.data.avatar,null,'Fixture avatar already exists; refuse to overwrite it');
  }
  const png=await sharp({create:{width:8,height:8,channels:3,background:'#45a2a0'}}).png().toBuffer();
  const jpeg=await sharp({create:{width:8,height:8,channels:3,background:'#45a2a0'}}).jpeg().toBuffer();
  const uploadInput=(mimeType,bytes)=>({operationId:randomUUID(),fileName:`${run}.${mimeType==='image/png'?'png':'jpg'}`,mimeType,sizeBytes:bytes.length});
  const grant=async(index,mime,bytes)=>{
    const input=uploadInput(mime,bytes);const r=await api(index,'POST',`${root}/upload-intents`,input);
    check('create avatar upload intent',r.status,201);evidence.ids.push(r.data.id);save();return {...r.data,input};
  };
  const put=async(g,mime,bytes)=>{
    const url=new URL(g.upload.url);assert.equal(url.origin,origin);assert.ok(url.pathname.startsWith('/storage/v1/object/upload/sign/user-avatars-private/'));
    assert.equal(url.searchParams.get('token'),g.upload.token);
    const r=await fetch(url,{method:'PUT',headers:{'Content-Type':mime,'x-upsert':'false'},body:bytes,redirect:'error',signal:AbortSignal.timeout(30000)});
    check('real signed Storage PUT',r.status,200);await r.body?.cancel();
  };
  for(const mimeType of ['application/pdf','image/webp','image/gif']){
    const r=await api(0,'POST',`${root}/upload-intents`,{...uploadInput('image/png',png),mimeType});check('unsupported Avatar MIME rejected',r.status,400);
  }
  check('oversize metadata rejected',(await api(0,'POST',`${root}/upload-intents`,{...uploadInput('image/png',png),sizeBytes:10485761})).status,400);
  check('forged owner rejected',(await api(0,'POST',`${root}/upload-intents`,{...uploadInput('image/png',png),ownerId:users[1]})).status,400);
  const first=await grant(0,'image/png',png);
  const replay=await api(0,'POST',`${root}/upload-intents`,first.input);check('intent replay same id',replay.data.id,first.id);
  check('cross-account confirm denied',(await api(1,'POST',`${root}/${first.id}/confirm`,{operationId:randomUUID()})).status,404);
  check('confirm before upload remains pending',(await api(0,'POST',`${root}/${first.id}/confirm`,{operationId:randomUUID()})).status,409);
  await put(first,'image/png',png);
  const confirmOp=randomUUID();const confirms=await Promise.all([0,1].map(()=>api(0,'POST',`${root}/${first.id}/confirm`,{operationId:confirmOp})));
  for(const r of confirms){check('concurrent confirm HTTP',r.status,200);check('concurrent confirm one avatar',r.data.id,first.id);}
  const viewed=await api(1,'GET',`/users/${users[0]}/avatar`);check('Tutor views Learner avatar',viewed.status,200);check('expected active avatar',viewed.data.avatar.id,first.id);
  assert.ok(!Object.hasOwn(viewed.data.avatar,'storageKey')&&!Object.hasOwn(viewed.data.avatar,'sha256'));
  const image=await fetch(viewed.data.avatar.url,{redirect:'error'});check('signed avatar image download',image.status,200);check('avatar bytes preserved',Buffer.compare(Buffer.from(await image.arrayBuffer()),png),0);
  const fake=await grant(0,'image/png',Buffer.from('not a PNG'));await put(fake,'image/png',Buffer.from('not a PNG'));
  check('forged PNG content rejected',(await api(0,'POST',`${root}/${fake.id}/confirm`,{operationId:randomUUID()})).status,422);
  check('failed replacement preserves current avatar',(await api(1,'GET',`/users/${users[0]}/avatar`)).data.avatar.id,first.id);
  const next=await grant(0,'image/jpeg',jpeg);
  check('old avatar remains before new confirm',(await api(0,'GET',root)).data.avatar.id,first.id);
  await put(next,'image/jpeg',jpeg);const changed=await api(0,'POST',`${root}/${next.id}/confirm`,{operationId:randomUUID()});
  check('replace avatar confirmed',changed.status,200);check('new avatar after replacement',(await api(1,'GET',`/users/${users[0]}/avatar`)).data.avatar.id,next.id);
  const tutor=await grant(1,'image/jpeg',jpeg);await put(tutor,'image/jpeg',jpeg);
  check('Tutor confirms own avatar',(await api(1,'POST',`${root}/${tutor.id}/confirm`,{operationId:randomUUID()})).status,200);
  check('Learner views Tutor avatar',(await api(0,'GET',`/users/${users[1]}/avatar`)).data.avatar.id,tutor.id);
  check('cannot delete peer avatar by URL',(await api(0,'DELETE',`/users/${users[1]}/avatar`,{operationId:randomUUID()})).status,404);
  for(const index of [0,1]){
    const operationId=randomUUID();const r=await api(index,'DELETE',root,{operationId});check('avatar delete accepted',r.status,200);
    check('physical deletion waits for signed-upload horizon',r.data.status,'deletion_requested');
    check('removed avatar no longer served',(await api(1-index,'GET',`/users/${users[index]}/avatar`)).data.avatar,null);
    const duplicate=await api(index,'DELETE',root,{operationId});check('delete replay current state',duplicate.data.status,'deletion_requested');
  }
  const afterCertificates=await api(1,'GET','/tutors/me/documents?page=1&limit=50');
  const stable=rows=>rows.map(d=>Object.fromEntries(Object.entries(d).filter(([key])=>key!=='retryAfter')));
  check('Avatar tests leave existing certificates unchanged',JSON.stringify(stable(afterCertificates.data.data))===JSON.stringify(stable(originalCertificates.data.data)),true);
  evidence.pendingPhysicalDeletion='NOT RUN: fresh upload grants remain valid; no expiry shortened';save();
  console.log(JSON.stringify({run,evidence:output.pathname,checks:evidence.checks.length,failed:evidence.checks.filter(x=>x.result==='FAIL').length}));
}catch(error){evidence.error={name:error?.name||'Error',message:'Stopped; see sanitized checks. No secrets recorded.'};save();console.log(JSON.stringify({stopped:true,evidence:output.pathname}));process.exitCode=1;}
finally{await app?.close();}
