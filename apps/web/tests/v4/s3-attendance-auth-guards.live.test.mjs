import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
const sharp=createRequire(new URL('../../../api/package.json',import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE='1';
const f=await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-247/249/250 native authorization, capture nonce and replay', {timeout:150000},async()=>{
  const {approve,booking,db,deposit,expectBound,hold,launchedOfferings,learner,live,pathFor,post,total,tutor}=f;
  const offering=launchedOfferings[0];
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')",[offering.id]);
  const {rows:[address]}=await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ kiểm thử',0,0) RETURNING id",[learner.id]);
  const made=await post(learner,'/api/requests',{operationId:randomUUID(),offeringId:offering.id,scheduleSlotIds:[offering.slot],format:'in_person',addressId:address.id,goal:'Kiểm thử quyền và ghi nhận điểm danh.'},201);
  await approve(made.id); await deposit(total); await post(learner,pathFor(made.id,'fund'),{operationId:randomUUID()},200);
  const {lessons}=await expectBound(made.id), lesson=lessons[0].id, path=`/api/lessons/${lesson}/attendance`, intentPath=`${path}/evidence/upload-intent`;
  const objects=new Map(), originalFetch=globalThis.fetch;
  globalThis.fetch=(input,options)=>{
    const u=new URL(input instanceof Request?input.url:input); if(u.hostname!=='127.0.0.1') throw new Error('Outbound blocked');
    if(u.pathname==='/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({id:'lesson-evidence-private',public:false}));
    const prefix='/storage/v1/object/lesson-evidence-private/';
    if(u.pathname.startsWith(prefix)) {const key=u.pathname.slice(prefix.length), method=options?.method||'GET';
      if(method==='POST'){if(objects.has(key)) return Promise.resolve(new Response(null,{status:409})); objects.set(key,Buffer.from(options.body)); return Promise.resolve(new Response(null,{status:200}));}
      const bytes=objects.get(key); if(!bytes) return Promise.resolve(new Response(null,{status:404}));
      return Promise.resolve(new Response(method==='HEAD'?null:bytes,{status:200,headers:{etag:'"fixture"','content-length':String(bytes.length)}})); }
    return originalFetch(input,options);
  };
  const otherContext=await tutor.context.browser().newContext({baseURL:live.origin,viewport:{width:1440,height:900}});
  const guest=await tutor.context.browser().newContext({baseURL:live.origin});
  try {
    await otherContext.route('**/*',route=>new URL(route.request().url()).origin===live.origin?route.continue():route.abort());
    const otherPage=await otherContext.newPage(), other=await seedAccount(db,'tutor','Gia sư ngoài lớp thử điểm danh',783);
    const otherHeaders=await signIn(otherPage,other,'tutor','/tutor/requests');
    async function headers(actor) {const r=await actor.page.request.get('/api/auth/csrf/session',{headers:actor.headers}); expect(r.status()).toBe(200);return {...actor.headers,Origin:live.origin,'X-CSRF-Token':(await r.json()).csrfToken};}
    const th=await headers(tutor), lh=await headers(learner), oh=await headers({page:otherPage,headers:otherHeaders});
    const input={operationId:randomUUID(),eventType:'check_in'};
    const send=(page,url,h,data)=>page.request.post(url,{headers:h,data});
    const body={operationId:randomUUID(),captureId:randomUUID(),captureNonce:randomUUID()};
    for(const url of [intentPath,`${path}/gps-attempts`,path]) {
      const data=url===intentPath?input:url.endsWith('/gps-attempts')?{...body,outcome:'unavailable'}:body;
      expect((await guest.request.post(url,{data})).status()).toBe(401);
      expect((await send(learner.page,url,lh,data)).status()).toBe(403);
      expect([403,404]).toContain((await send(otherPage,url,oh,data)).status());
      expect((await send(tutor.page,url,{...tutor.headers,Origin:live.origin},data)).status()).toBe(403);
    }
    for(const [url,data] of [[intentPath,{...input,operationId:'bad'}],[`${path}/gps-attempts`,{...body,operationId:'bad',outcome:'unavailable'}],[path,{...body,operationId:'bad'}]]) {
      const invalid=await send(tutor.page,url,th,data);
      expect(invalid.status()).toBe(400); const err=await invalid.json();
      expect(err).toMatchObject({statusCode:400,code:expect.any(String),message:expect.anything(),requestId:expect.any(String)});
    }
    const intents=await Promise.all([send(tutor.page,intentPath,th,input),send(tutor.page,intentPath,th,input)]);
    expect(intents.map(r=>r.status())).toEqual([201,201]);
    const [intent,replay]=await Promise.all(intents.map(r=>r.json())); expect(replay).toEqual(intent);
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.lesson_attendance_captures WHERE lesson_id=$1',[lesson])).rows).toEqual([{n:1}]);
    const capturePath=`${path}/captures/${intent.captureId}`;
    const wrongNonce=await tutor.page.request.get(capturePath,{headers:{...tutor.headers,'X-Capture-Nonce':randomUUID()}});
    expect([403,404]).toContain(wrongNonce.status());
    const wrongLesson=await tutor.page.request.get(`/api/lessons/${lessons[1].id}/attendance/captures/${intent.captureId}`,{headers:{...tutor.headers,'X-Capture-Nonce':intent.captureNonce}});
    expect([403,404]).toContain(wrongLesson.status());
    const deniedBody=JSON.stringify(await wrongLesson.json());
    expect(deniedBody).not.toContain(intent.captureId);
    expect(deniedBody).not.toContain(intent.captureNonce);
    const gps={operationId:randomUUID(),captureId:intent.captureId,captureNonce:intent.captureNonce,outcome:'measured',latitude:0,longitude:0,accuracyM:5};
    const attempts=await Promise.all([send(tutor.page,`${path}/gps-attempts`,th,gps),send(tutor.page,`${path}/gps-attempts`,th,gps)]);
    expect(attempts.map(r=>r.status())).toEqual([200,200]);
    const [one,two]=await Promise.all(attempts.map(r=>r.json())); expect(two).toEqual(one); expect(one.attemptCount).toBe(1);
    expect((await db.query('SELECT attempt_number,passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1',[intent.captureId])).rows).toEqual([{attempt_number:1,passed:true}]);
    const png=await sharp({create:{width:128,height:64,channels:3,background:'#718c68'}}).png().toBuffer();
    const upload=await tutor.page.request.post(`/api/lessons/${lesson}/evidence/${intent.evidenceId}/content`,{headers:{...th,'X-Capture-Nonce':intent.captureNonce},multipart:{file:{name:'capture.png',mimeType:'image/png',buffer:png}}});
    expect(upload.status()).toBe(201);
    const final={operationId:randomUUID(),captureId:intent.captureId,captureNonce:intent.captureNonce};
    const results=await Promise.all([send(tutor.page,path,th,final),send(tutor.page,path,th,final)]);
    const receipts=[];
    for(const result of results) {
      if(result.status()===200) receipts.push(await result.json());
      else {
        expect(result.status()).toBe(409);
        expect(await result.json()).toMatchObject({code:'ATTENDANCE_PROCESSING'});
        receipts.push(await post(tutor,path,final,200));
      }
    }
    const committed=receipts[0]; expect(receipts[1]).toEqual(committed); expect(committed.verificationResult).toBe('verified');
    expect(await post(tutor,path,final,200)).toEqual(committed);
    await post(tutor,path,{...final,operationId:randomUUID()},409);
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1',[lesson])).rows).toEqual([{n:1}]);
    expect((await booking(made.id)).ledger).toEqual([hold]);
  } finally {await otherContext.close();await guest.close();globalThis.fetch=originalFetch;}
});
