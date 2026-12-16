import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect } from '@playwright/test';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE='1';
const direct=await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TE-E05-03 native grouped adjacent lessons preserve first and last attendance', {timeout:150_000}, async()=>{
  const { db, learner, tutor, launchedOfferings, post, approve, deposit, booking, hold, pathFor, expectCompletedScheduling }=direct;
  const offering=launchedOfferings[0], second=randomUUID();
  await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision) VALUES($1,$2,1,'18:45','Asia/Ho_Chi_Minh',1)`,[second,offering.id]);
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')",[offering.id]);
  const {rows:[address]}=await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ thử',0,0) RETURNING id",[learner.id]);
  const made=await post(learner,'/api/requests',{operationId:randomUUID(),offeringId:offering.id,scheduleSlotIds:[offering.slot,second],format:'in_person',addressId:address.id,goal:'Kiểm tra nhóm hai buổi liền nhau.'},201);
  await approve(made.id); await deposit(1440000); await post(learner,pathFor(made.id,'fund'),{operationId:randomUUID()},200);
  await expectCompletedScheduling(made.id, 25_000);
  const lessons=(await booking(made.id)).lessons;
  expect(lessons).toHaveLength(8);
  const [first, last]=lessons;
  expect(first.ends_at.getTime()).toBe(last.starts_at.getTime());
  const read=async(actor,id)=>{const r=await actor.page.request.get(`/api/lessons/${id}`,{headers:actor.headers});expect(r.status()).toBe(200);return r.json();};
  const groups=await Promise.all([read(learner,first.id),read(learner,last.id),read(tutor,first.id),read(tutor,last.id)]);
  const group=groups[0].attendanceGroup;
  expect(group.groupLessonIds).toEqual([first.id,last.id]);
  for(const row of groups) expect(row.attendanceGroup).toEqual(group);
  const objects=new Map(), originalFetch=globalThis.fetch;
  globalThis.fetch=(input,options)=>{
    const u=new URL(input instanceof Request?input.url:input);if(u.hostname!=='127.0.0.1')throw Error('Outbound denied');
    if(u.pathname==='/storage/v1/bucket/lesson-evidence-private')return Promise.resolve(Response.json({id:'lesson-evidence-private',public:false}));
    const prefix='/storage/v1/object/lesson-evidence-private/';if(!u.pathname.startsWith(prefix))return originalFetch(input,options);
    const k=u.pathname.slice(prefix.length), method=options?.method||'GET';
    if(method==='POST'){if(objects.has(k))return Promise.resolve(new Response(null,{status:409}));objects.set(k,Buffer.from(options.body));return Promise.resolve(new Response(null,{status:200}));}
    const bytes=objects.get(k);if(!bytes)return Promise.resolve(new Response(null,{status:404}));
    return Promise.resolve(new Response(method==='HEAD'?null:bytes,{status:200,headers:{etag:'"fixture-v1"','content-length':String(bytes.length)}}));
  };
  const base=id=>`/api/lessons/${id}/attendance`;
  async function capture(id,eventType,color){
    const path=base(id), intent=await post(tutor,`${path}/evidence/upload-intent`,{operationId:randomUUID(),eventType,groupRevision:group.groupRevision},201);
    await post(tutor,`${path}/gps-attempts`,{operationId:randomUUID(),captureId:intent.captureId,captureNonce:intent.captureNonce,outcome:'measured',latitude:0,longitude:0,accuracyM:5},200);
    const png=await sharp({create:{width:128,height:64,channels:3,background:color}}).png().toBuffer();
    const csrf=await tutor.page.request.get('/api/auth/csrf/session',{headers:tutor.headers});
    const upload=await tutor.page.request.post(`/api/lessons/${id}/evidence/${intent.evidenceId}/content`,{headers:{...tutor.headers,Origin:direct.live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken,'X-Capture-Nonce':intent.captureNonce},multipart:{file:{name:'capture.png',mimeType:'image/png',buffer:png}}});
    expect(upload.status(),JSON.stringify(await upload.json())).toBe(201);
    return post(tutor,path,{operationId:randomUUID(),captureId:intent.captureId,captureNonce:intent.captureNonce},200);
  }
  try{
    const stale=await post(tutor,`${base(first.id)}/evidence/upload-intent`,{operationId:randomUUID(),eventType:'check_in',groupRevision:'0'.repeat(64)},409);
    expect(stale.code).toBe('ATTENDANCE_GROUP_CHANGED');
    expect((await capture(first.id,'check_in','#718c68')).verificationResult).toBe('verified');
    const { rows: [{sql}] }=await db.query("SELECT pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure) AS sql");
    const boundary='clock_timestamp()<l.ends_at', recorded='recorded_at=coalesce(recorded_at,clock_timestamp())', duration='coalesce(c.recorded_at,clock_timestamp())-checkin.recorded_at';
    expect(sql.split(boundary)).toHaveLength(3);expect(sql.split(recorded)).toHaveLength(2);expect(sql.split(duration)).toHaveLength(2);
    const end=new Date(last.ends_at.getTime()+1000).toISOString();
    await db.query(sql.replaceAll(boundary,`TIMESTAMPTZ '${end}'<l.ends_at`).replace(recorded,`recorded_at=coalesce(recorded_at,CASE WHEN c.event_type='check_out' THEN TIMESTAMPTZ '${end}' ELSE clock_timestamp() END)`).replace(duration,`coalesce(c.recorded_at,TIMESTAMPTZ '${end}')-checkin.recorded_at`));
    try{expect((await capture(last.id,'check_out','#aabbaa')).verificationResult).toBe('verified');}finally{await db.query(sql);}
    const {rows}=await db.query('SELECT lesson_id,event_type FROM tnm_private.lesson_attendance_events WHERE lesson_id=ANY($1::uuid[]) ORDER BY event_type',[group.groupLessonIds]);
    expect(rows).toEqual([{lesson_id:first.id,event_type:'check_in'},{lesson_id:last.id,event_type:'check_out'}]);
    const ledger=(await booking(made.id)).ledger; expect(ledger).toEqual([{...hold,entries:['-1440000','1440000']}]);
    for(const actor of [learner,tutor]) for(const id of [first.id,last.id]){
      const r=await actor.page.request.get(`/api/lessons/${id}/completion`,{headers:actor.headers});expect(r.status()).toBe(200);
    }
    for (const lesson of [first,last]) {
      await tutor.page.goto(`/tutor/classes/${lesson.id}`);
      const tutorPanel=tutor.page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
      await expect(tutorPanel).toContainText('Check-in'); await expect(tutorPanel).toContainText('Check-out');
      await learner.page.goto(`/learner/classes/${made.id}?lesson=${lesson.id}`);
      const learnerPanel=learner.page.getByRole('region',{name:'Xác nhận hoàn thành và minh chứng'});
      await expect(learnerPanel).toContainText('Check-in'); await expect(learnerPanel).toContainText('Check-out');
    }
  }finally{globalThis.fetch=originalFetch;}
});
