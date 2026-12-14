import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { expect } from '@playwright/test';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

const modality = process.env.TNM_S3_E05_MODALITY || 'online';
if (!['online','in_person'].includes(modality)) throw new Error('Unsupported E05 modality');

test(`TE-E05-01 ${modality} attendance, report and learner confirmation retain HOLD`, { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, responseFor, total, tutor } = direct;
  const offering=launchedOfferings[0];
  let id;
  if(modality==='in_person') {
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')",[offering.id]);
    const {rows:[address]}=await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ thử tổng hợp',0,0) RETURNING id",[learner.id]);
    const created=await post(learner,'/api/requests',{operationId:randomUUID(),offeringId:offering.id,scheduleSlotIds:[offering.slot],format:'in_person',addressId:address.id,goal:'Kiểm tra báo cáo và điểm danh tại nhà.'},201);
    id=created.id;
  } else id=await create(offering,'Kiểm tra báo cáo sau buổi học và học phí tạm giữ.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const first = lessons[0], path = `/api/lessons/${first.id}`;
  // Disposable historical snapshot; normal immutable schedule triggers are not changed.
  await db.query('BEGIN');
  try {
    await db.query('SET LOCAL session_replication_role = replica');
    await db.query("UPDATE public.confirmed_schedule_slots SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=(SELECT confirmed_schedule_slot_id FROM public.lessons WHERE id=$1)", [first.id]);
    await db.query("UPDATE public.lessons SET starts_at=starts_at-interval '14 days', ends_at=ends_at-interval '14 days' WHERE id=$1", [first.id]);
    await db.query("UPDATE tnm_private.lesson_completion_windows SET opens_at=opens_at-interval '14 days' WHERE lesson_id=$1", [first.id]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  const oldFetch = globalThis.fetch, objects = new Map(), materials = new Map();
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    if(url.pathname==='/storage/v1/bucket/lesson-materials-private') return Response.json({id:'lesson-materials-private',public:false});
    const materialPrefix='/storage/v1/object/lesson-materials-private/';
    if(url.pathname.startsWith(materialPrefix)) {
      const key=decodeURIComponent(url.pathname.slice(materialPrefix.length));
      if(options.method==='POST') { if(materials.has(key))return new Response(null,{status:409}); const bytes=Buffer.from(options.body);
        await db.query('INSERT INTO storage.objects(bucket_id,name,metadata,version) VALUES($1,$2,$3,$4)', ['lesson-materials-private',key,JSON.stringify({size:bytes.length}),randomUUID()]);
        materials.set(key,bytes);return new Response(null,{status:200}); }
      const bytes=materials.get(key);return bytes?new Response(bytes):new Response(null,{status:404});
    }
    if(url.pathname==='/storage/v1/bucket/lesson-evidence-private') return Response.json({id:'lesson-evidence-private',public:false});
    const prefix = '/storage/v1/object/lesson-evidence-private/';
    if (!url.pathname.startsWith(prefix)) return oldFetch(input, options);
    const key = url.pathname.slice(prefix.length);
    if (options.method === 'POST') { if (objects.has(key)) return new Response(null, { status: 409 }); objects.set(key, Buffer.from(options.body)); return new Response(null, { status: 200 }); }
    if (objects.has(key)) { const bytes=objects.get(key); return new Response(options.method==='HEAD'?null:bytes,{headers:{etag:'\"fixture-v1\"','content-length':String(bytes.length)}}); }
    return new Response(null,{status:404});
  };
  try {
    const { rows: [{ sql }] } = await db.query("SELECT pg_get_functiondef('tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)'::regprocedure) AS sql");
    const historicalStart=new Date(first.starts_at.getTime()-14*86400000).toISOString();
    const historicalEnd=new Date(first.ends_at.getTime()-14*86400000+1000).toISOString();
    const late="c.event_type='check_in' AND clock_timestamp()>l.ends_at", recorded='recorded_at=coalesce(recorded_at,clock_timestamp())', duration='coalesce(c.recorded_at,clock_timestamp())-checkin.recorded_at';
    expect(sql.split(late)).toHaveLength(2); expect(sql.split(recorded)).toHaveLength(2); expect(sql.split(duration)).toHaveLength(2);
    const frozen=sql.replace(late,`c.event_type='check_in' AND TIMESTAMPTZ '${historicalStart}'>l.ends_at`)
      .replace(recorded,`recorded_at=coalesce(recorded_at,CASE WHEN c.event_type='check_in' THEN TIMESTAMPTZ '${historicalStart}' ELSE TIMESTAMPTZ '${historicalEnd}' END)`)
      .replace(duration,`coalesce(c.recorded_at,TIMESTAMPTZ '${historicalEnd}')-checkin.recorded_at`);
    await db.query(frozen);
    try {
      for (const [eventType,color] of [['check_in','#718c68'],['check_out','#aabbaa']]) {
        const intent=await post(tutor,`${path}/attendance/evidence/upload-intent`,{operationId:randomUUID(),eventType},201);
        expect(intent.gpsRequired).toBe(modality==='in_person');
        if(modality==='in_person') {
          const gps=await post(tutor,`${path}/attendance/gps-attempts`,{operationId:randomUUID(),captureId:intent.captureId,captureNonce:intent.captureNonce,outcome:'measured',latitude:0,longitude:0,accuracyM:5},200);
          expect(gps.attemptCount).toBe(1);
        }
        const png=await sharp({create:{width:128,height:64,channels:3,background:color}}).png().toBuffer();
        const csrf=await tutor.page.request.get('/api/auth/csrf/session',{headers:tutor.headers});
        const upload=await tutor.page.request.post(`${path}/evidence/${intent.evidenceId}/content`,{headers:{...tutor.headers,Origin:direct.live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken,'X-Capture-Nonce':intent.captureNonce},multipart:{file:{name:'camera.png',mimeType:'image/png',buffer:png}}});
        expect(upload.status(),JSON.stringify(await upload.json())).toBe(201);
        const done=await post(tutor,`${path}/attendance`,{operationId:randomUUID(),captureId:intent.captureId,captureNonce:intent.captureNonce},200);
        expect(done.verificationResult).toBe('verified');
      }
    } finally {await db.query(sql);}
    const events=await db.query('SELECT event_type,verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1 ORDER BY event_type',[first.id]);
    expect(events.rows).toEqual([{event_type:'check_in',verification_result:'verified'},{event_type:'check_out',verification_result:'verified'}]);
    if(modality==='in_person') {
      const gps=await db.query('SELECT latitude::float8 AS latitude,longitude::float8 AS longitude,accuracy_m::float8 AS accuracy FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1 ORDER BY event_type',[first.id]);
      expect(gps.rows).toEqual([{latitude:0,longitude:0,accuracy:5},{latitude:0,longitude:0,accuracy:5}]);
    }
    const materialBase=`${path}/materials`;
    const file=(name,text)=>({name,mimeType:'text/plain',buffer:Buffer.from(text)});
    async function upload(actor,method,url,fields,status) {
      const csrf=await actor.page.request.get('/api/auth/csrf/session',{headers:actor.headers});
      const response=await actor.page.request.fetch(url,{method,headers:{...actor.headers,Origin:direct.live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},multipart:fields});
      const data=await response.json();expect(response.status(),JSON.stringify(data)).toBe(status);return data;
    }
    const assignment=await upload(tutor,'POST',materialBase,{operationId:randomUUID(),kind:'homework',originalName:'de-bai.txt',submissionDeadlineAt:new Date(Date.now()+86400000).toISOString(),file:file('de-bai.txt','Đề bài tổng hợp')},201);
    const subs=`${materialBase}/${assignment.id}/submissions`;
    const work=await upload(learner,'POST',subs,{operationId:randomUUID(),originalName:'bai-lam.txt',file:file('bai-lam.txt','Bản đầu')},201);
    const replacement=await upload(learner,'PATCH',`${subs}/${work.id}`,{operationId:randomUUID(),expectedRevision:'1',originalName:'bai-lam.txt',file:file('bai-lam.txt','Bản sửa')},200);
    expect(replacement).toMatchObject({id:work.id,contentRevision:2});
    const download=await tutor.page.request.get(`${subs}/${work.id}/download`,{headers:tutor.headers});
    expect(download.status()).toBe(200);expect(await download.body()).toEqual(Buffer.from('Bản sửa'));
    const grade=await post(tutor,`${subs}/${work.id}/grade`,{operationId:randomUUID(),expectedRevision:0,score:8,feedback:'Hoàn thành các bước giải.'},200);
    expect(grade.score).toBe(8);
    const stored=await db.query('SELECT content_revision,tutor_download_revision,tutor_download_requested_at FROM public.homework_submissions WHERE id=$1',[work.id]);
    expect(stored.rows).toEqual([{content_revision:2,tutor_download_revision:2,tutor_download_requested_at:expect.any(Date)}]);
    const page = tutor.page;
    await page.goto(`/tutor/classes/${first.id}`);
    const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(panel).toBeVisible();
    await expect(page.getByText('de-bai.txt',{exact:true})).toBeVisible();
    await page.reload();
    await expect(page.getByText('8/10',{exact:true})).toBeVisible();
    await expect(page.getByText('bai-lam.txt',{exact:false})).toBeVisible();
    const image = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#789abc' } }).png().toBuffer();
    const ready = responseFor(page, 'POST', `${path}/evidence/upload-intent`);
    await panel.getByLabel('Ảnh minh chứng cuối buổi').setInputFiles({ name: 'evidence.png', mimeType: 'image/png', buffer: image });
    const intentResponse = await ready;
    expect(intentResponse.status()).toBe(201);
    const { evidenceId } = await intentResponse.json();
    await expect(panel.getByRole('button', { name: 'Gửi Learner xác nhận' })).toBeEnabled({ timeout: 20_000 });
    const report = 'Buổi học đã hoàn thành nội dung và giao bài tập ôn luyện cho học viên.';
    await panel.getByLabel('Báo cáo kết quả buổi học').fill(report);
    const sent = responseFor(page, 'POST', `${path}/completion-submit`);
    await panel.getByRole('button', { name: 'Gửi Learner xác nhận' }).click();
    const submitted = await sent; expect(submitted.status(), JSON.stringify(await submitted.json())).toBe(200);
    expect(submitted.request().postDataJSON()).toMatchObject({ report, evidenceIds: [evidenceId] });
    const { rows: evidence } = await db.query('SELECT status,purpose FROM tnm_private.lesson_evidence WHERE id=$1', [evidenceId]);
    expect(evidence).toEqual([{ status: 'ready', purpose: 'completion' }]);
    const student = learner.page;
    await student.goto(`/learner/classes/${id}?lesson=${first.id}`);
    const review = student.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(review).toContainText(report);
    await expect(student.getByText('8/10',{exact:true})).toBeVisible();
    await student.reload();
    await expect(student.getByText('8/10',{exact:true})).toBeVisible();
    await review.getByLabel('Đánh giá việc hoàn thành').fill('Buổi học đầy đủ và có bài tập phù hợp.');
    await review.getByRole('checkbox', { name: 'Tôi xác nhận buổi học đã hoàn thành.', exact: true }).check();
    await review.getByLabel('Điểm chất lượng (không bắt buộc)').selectOption('9');
    const confirming = responseFor(student, 'POST', `${path}/completion-review`);
    await review.getByRole('button', { name: 'Xác nhận hoàn thành', exact: true }).click();
    const confirmed = await confirming; expect(confirmed.status(), JSON.stringify(await confirmed.json())).toBe(200);
    const { rows: outcome } = await db.query('SELECT outcome,rating FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1', [first.id]);
    expect(outcome).toEqual([{ outcome: 'completed', rating: 9 }]);
    for (const [actor, completionPanel] of [[learner, review], [tutor, panel]]) {
      const refreshed = responseFor(actor.page, 'GET', `${path}/completion`);
      await actor.page.reload();
      const reply = await refreshed;
      expect(reply.status()).toBe(200);
      const completion = await reply.json();
      expect(completion).toMatchObject({ teachingOutcome: { outcome: 'completed', rating: 9 }, escrow: { status: 'held' } });
      expect(completion.lessonRating?.review ?? null).toBeNull();
      await expect(completionPanel).toContainText('Đã xác nhận hoàn thành');
      await expect(completionPanel).toContainText('Đang giữ');
    }
    expect((await booking(id)).ledger).toEqual([hold]);
    const { rows: escrows } = await db.query(`SELECT o.status,o.final_transaction_id FROM tnm_private.wallet_sandbox_operations o JOIN tnm_private.request_tuition_allocations a ON a.escrow_id=o.id WHERE a.request_id=$1`, [id]);
    expect(escrows).toHaveLength(4); expect(escrows.every(x => x.status === 'held' && x.final_transaction_id === null)).toBe(true);
  } finally { globalThis.fetch = oldFetch; }
});
