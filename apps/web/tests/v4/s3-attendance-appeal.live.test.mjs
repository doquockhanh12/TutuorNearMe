import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
import { expect, request as playwrightRequest } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
process.env.TNM_S3_EVALUATION_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-248 attendance appeal on real review-required evidence', { timeout: 120_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, total, tutor } = direct;
  const offering = launchedOfferings[0];
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')", [offering.id]);
  const { rows: [address] } = await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ thử tổng hợp',0,0) RETURNING id", [learner.id]);
  const created = await post(learner, '/api/requests', { operationId: randomUUID(), offeringId: offering.id, scheduleSlotIds: [offering.slot], format: 'in_person', addressId: address.id, goal: 'Điểm danh tại nhà thử nghiệm.' }, 201);
  const request = created.id;
  await approve(request);
  await deposit(total);
  await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request);
  const path = `/api/lessons/${lessons[0].id}/attendance`;
  const objects = new Map();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    if (url.pathname === '/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({ id: 'lesson-evidence-private', public: false }));
    const signPrefix = '/storage/v1/object/sign/lesson-evidence-private/';
    if (url.pathname.startsWith(signPrefix)) return Promise.resolve(Response.json({signedURL:'/object/sign/lesson-evidence-private/'+url.pathname.slice(signPrefix.length)+'?token=local'}));
    const prefix = '/storage/v1/object/lesson-evidence-private/';
    if (url.pathname.startsWith(prefix)) {
      const key = url.pathname.slice(prefix.length);
      const method = options?.method || 'GET';
      if (method === 'POST') {
        if (objects.has(key)) return Promise.resolve(new Response(null, { status: 409 }));
        objects.set(key, Buffer.from(options.body));
        return Promise.resolve(new Response(null, { status: 200 }));
      }
      const bytes = objects.get(key);
      if (!bytes) return Promise.resolve(new Response(null, { status: 404 }));
      const headers = { etag: '"fixture-v1"', 'content-length': String(bytes.length) };
      return Promise.resolve(new Response(method === 'HEAD' ? null : bytes, { status: 200, headers }));
    }
    return originalFetch(input, options);
  };
  try {
    const intent = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_in' }, 201);
    expect(intent.gpsRequired).toBe(true);
    const args = { captureId: intent.captureId, captureNonce: intent.captureNonce, operationId: randomUUID() };
    const denied = await post(tutor, `${path}/gps-attempts`, { ...args, outcome: 'permission_denied' }, 403);
    expect(denied.code).toBe('LOCATION_PERMISSION_REQUIRED');
    const outside = await post(tutor, `${path}/gps-attempts`, { ...args, operationId: randomUUID(), outcome: 'measured', latitude: 0.001, longitude: 0, accuracyM: 5 }, 200);
    expect(outside.attemptCount).toBe(1);
    const inaccurate = await post(tutor, `${path}/gps-attempts`, { ...args, operationId: randomUUID(), outcome: 'measured', latitude: 0, longitude: 0, accuracyM: 20.01 }, 200);
    expect(inaccurate.attemptCount).toBe(2);
    const inside = await post(tutor, `${path}/gps-attempts`, { ...args, operationId: randomUUID(), outcome: 'measured', latitude: 0.001, longitude: 0, accuracyM: 20 }, 200);
    expect(inside.attemptCount).toBe(3);
    const fourth = await post(tutor, `${path}/gps-attempts`, { ...args, operationId:randomUUID(), outcome:'measured', latitude:0, longitude:0, accuracyM:5 }, 409);
    expect(fourth.code).toBe('ATTENDANCE_STATE_CONFLICT');
    const attempts = await db.query('SELECT attempt_number, passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1 ORDER BY attempt_number', [intent.captureId]);
    expect(attempts.rows).toEqual([{ attempt_number: 1, passed: false }, { attempt_number: 2, passed: false }, { attempt_number: 3, passed: false }]);
    const early = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_out' }, 409);
    expect(early.code).toBe('ATTENDANCE_CHECKOUT_TOO_EARLY');
    const missing = await post(tutor, path, args, 409);
    expect(missing.code).toBe('ATTENDANCE_EVIDENCE_INCOMPLETE');
    const png = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#718c68' } }).png().toBuffer();
    const csrf = await tutor.page.request.get('/api/auth/csrf/session', { headers: tutor.headers });
    const { csrfToken } = await csrf.json();
    const uploaded = await tutor.page.request.post(`/api/lessons/${lessons[0].id}/evidence/${intent.evidenceId}/content`, {
    headers: { ...tutor.headers, Origin: direct.live.origin, 'X-CSRF-Token': csrfToken, 'X-Capture-Nonce': intent.captureNonce },
    multipart: { file: { name: 'capture.png', mimeType: 'image/png', buffer: png } },
    });
    expect(uploaded.status(), JSON.stringify(await uploaded.json())).toBe(201);
    const submission = { ...args, operationId: randomUUID() };
    const committed = await post(tutor, path, submission, 200);
    expect(committed.verificationResult).toBe('review_required');
    expect(await post(tutor, path, submission, 200)).toEqual(committed);
    const { rows: events } = await db.query('SELECT id,evidence_id,verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lessons[0].id]);
    expect(events).toHaveLength(1); expect(events[0]).toMatchObject({ evidence_id: intent.evidenceId, verification_result: 'review_required' });
    const eventId=events[0].id, lessonId=lessons[0].id;
    const appealPath=`/api/lessons/${lessonId}/attendance/${eventId}/appeals`;
    const valid={operationId:randomUUID(),reason:'Đề nghị xem xét vị trí điểm danh và minh chứng.'};
    const before=await booking(request);
    const guest=await playwrightRequest.newContext({baseURL:direct.live.origin});
    const outsiderContext=await tutor.context.browser().newContext({baseURL:direct.live.origin});
    const roleContexts=[];
    await outsiderContext.route('**/*',route=>new URL(route.request().url()).origin===direct.live.origin?route.continue():route.abort());
    try {
      const outsiderPage=await outsiderContext.newPage();
      const outsider={page:outsiderPage,headers:await signIn(outsiderPage,await seedAccount(db,'tutor','Gia sư ngoài lớp',714),'tutor','/tutor/requests')};
      expect((await guest.post(appealPath,{data:valid})).status()).toBe(401);
      const { hashAccountPassword }=await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist','auth/account-password.js')));
      for(const [index,role] of ['admin','super_admin'].entries()) {
        const accountId=randomUUID(),uid=randomUUID(),email=`appeal-${uid}@example.test`,password=`fixture-${randomBytes(16).toString('hex')}`;
        await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
          VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`,[uid,email,`1202555060${index}`]);
        await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
          VALUES($1,$2,$3,$4,'Synthetic account','Synthetic account')`,[accountId,uid,role,`appeal_${accountId.replaceAll('-','').slice(0,20)}`]);
        await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',[accountId,await hashAccountPassword(password)]);
        await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",[accountId,createHash('sha256').update(email).digest('hex')]);
        const context=await tutor.context.browser().newContext({baseURL:direct.live.origin});roleContexts.push(context);
        await context.route('**/*',route=>new URL(route.request().url()).origin===direct.live.origin?route.continue():route.abort());
        const page=await context.newPage(),csrf=await page.request.get('/api/auth/csrf');
        const login=await page.request.post('/api/auth/login',{headers:{Origin:direct.live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{email,password,role}});
        expect(login.status(),`${role} login`).toBe(200);
        const me=await (await page.request.get('/api/auth/me')).json();
        expect(me.user.role).toBe(role);
        await post({page,headers:{'X-Account-Id':me.context.accountId,'X-Account-Context':me.context.context}},appealPath,valid,403);
      }
      const noCsrf=await tutor.page.request.post(appealPath,{headers:{...tutor.headers,Origin:direct.live.origin},data:valid});
      expect(noCsrf.status()).toBe(403);
      await post(outsider,appealPath,valid,404);
      await post(tutor,`/api/lessons/${lessons[1].id}/attendance/${eventId}/appeals`,{...valid,operationId:randomUUID()},404);
      for(const fields of [{reason:'ngắn'},{reason:undefined},{reason:'x'.repeat(2001)},{operationId:'bad'},{extra:true},{evidenceIds:['bad']},{expectedRevision:0}]) {
        const rejected=await post(tutor,appealPath,{...valid,...fields},400);
        expect(rejected).toMatchObject({statusCode:400,code:'INVALID_INPUT',requestId:expect.any(String)});
      }
      expect((await db.query("SELECT id FROM tnm_private.class_appeal_cases WHERE issue_kind='attendance' AND subject_id=$1",[eventId])).rows).toEqual([]);
      const page=tutor.page;
      await page.goto(`/tutor/classes/${lessonId}`);
      const panel=page.getByRole('region',{name:'Điểm danh, vắng mặt và phản hồi'});
      await expect(panel.getByLabel('Hồ sơ cần khiếu nại / phản hồi')).toBeVisible();
      await panel.getByLabel('Hồ sơ cần khiếu nại / phản hồi').selectOption(eventId);
      await panel.getByLabel('Nội dung phản hồi / khiếu nại').fill(valid.reason);
      const failureId=randomUUID();
      await page.route(url=>url.pathname===appealPath,route=>route.fulfill({status:500,contentType:'application/json',
        body:JSON.stringify({statusCode:500,code:'INTERNAL_ERROR',message:'raw internal attendance failure',requestId:failureId})}),{times:1});
      const failure=page.waitForResponse(response=>new URL(response.url()).pathname===appealPath&&response.request().method()==='POST');
      await panel.getByRole('button',{name:'Gửi phản hồi để xem xét'}).click();
      const failed=await failure, failedReceipt=failed.request().postDataJSON();
      expect(failed.status()).toBe(500);
      await expect(panel.getByRole('alert')).toContainText(failureId);
      await expect(panel.getByRole('alert')).toContainText(/chưa xác nhận|thử tiếp|tải lại/i);
      await expect(panel).not.toContainText('raw internal attendance failure');
      expect((await db.query("SELECT id FROM tnm_private.class_appeal_cases WHERE issue_kind='attendance' AND subject_id=$1",[eventId])).rows).toEqual([]);
      let duplicates;
      await page.route(url=>url.pathname===appealPath,async route=>{
        const responses=await Promise.all([route.fetch(),route.fetch()]);
        duplicates=await Promise.all(responses.map(async response=>({status:response.status(),value:await response.json()})));
        await route.fulfill({response:responses[0]});
      },{times:1});
      const submitted=page.waitForResponse(response=>new URL(response.url()).pathname===appealPath&&response.request().method()==='POST');
      await panel.getByRole('button',{name:'Gửi phản hồi để xem xét'}).click();
      const response=await submitted, value=await response.json(), receipt=response.request().postDataJSON();
      expect(response.status(),JSON.stringify(value)).toBe(201);
      expect(receipt).toEqual(failedReceipt);
      await expect(panel.getByRole('alert')).toHaveCount(0);
      expect(duplicates).toEqual([{status:201,value},{status:201,value}]);
      expect(value).toMatchObject({issueKind:'attendance',subjectId:eventId,attendanceId:eventId,status:'open',revision:1});
      expect(await post(tutor,appealPath,receipt,201)).toEqual(value);
      await post(tutor,appealPath,{...receipt,reason:receipt.reason+' Thay đổi.'},409);
      const learnerReceipt={operationId:randomUUID(),reason:'Tôi bổ sung phản hồi về cùng sự kiện điểm danh.'};
      const learnerResult=await post(learner,appealPath,learnerReceipt,201);
      expect(learnerResult).toMatchObject({canonicalCaseId:value.canonicalCaseId,issueKind:'attendance',subjectId:eventId,status:'open'});
      expect(await post(learner,appealPath,learnerReceipt,201)).toEqual(learnerResult);
      const cases=await db.query("SELECT id,queued_at,review_deadline_at FROM tnm_private.class_appeal_cases WHERE issue_kind='attendance' AND subject_id=$1",[eventId]);
      expect(cases.rows).toHaveLength(1);
      expect(cases.rows[0].id).toBe(value.canonicalCaseId);
      expect(cases.rows[0].review_deadline_at.getTime()-cases.rows[0].queued_at.getTime()).toBe(24*60*60*1000);
      const submissions=await db.query('SELECT actor_account_id,submission_kind FROM tnm_private.class_appeal_submissions WHERE case_id=$1 ORDER BY submitted_at',[value.canonicalCaseId]);
      expect(submissions.rows).toEqual([{actor_account_id:tutor.id,submission_kind:'initial'},{actor_account_id:learner.id,submission_kind:'response'}]);
      expect(await booking(request)).toEqual(before);
      await expect(panel.getByRole('status').filter({hasText:'Đã gửi phản hồi'})).toBeVisible();
      await page.reload();
      await expect(page.getByRole('region',{name:'Điểm danh, vắng mặt và phản hồi'})).toBeVisible();
    } finally {await guest.dispose();await outsiderContext.close();await Promise.all(roleContexts.map(context=>context.close()));}
    expect((await booking(request)).ledger).toEqual([hold]);
  } finally { globalThis.fetch=originalFetch; }
});
