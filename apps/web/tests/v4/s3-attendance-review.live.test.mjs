import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
import { expect } from '@playwright/test';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TF-ATT three failed GPS attempts and Admin decision', { timeout: 120_000 }, async () => {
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
    const adminPath = `/api/admin/lessons/${lessons[0].id}/attendance/${events[0].id}/decisions`;
    let decision = { operationId:randomUUID(), decision:'verified', evidenceId:intent.evidenceId, expectedRevision:0, reason:'Reviewed the location and original evidence.' };
    const casePath = `/api/admin/lessons/${lessons[0].id}/attendance`;
    const evidencePath = `${casePath}/${events[0].id}/evidence`;
    const queuePath = '/api/admin/lessons/attendance/review-queue';
    const queueChecks = {};
    const guest=await tutor.context.browser().newContext({baseURL:direct.live.origin});
    try { const page=await guest.newPage(); queueChecks.guest=(await page.request.get(queuePath)).status(); expect((await page.request.get(casePath)).status()).toBe(401); expect((await page.request.get(evidencePath)).status()).toBe(401); expect((await page.request.post(adminPath,{data:decision})).status()).toBe(401); } finally {await guest.close();}
    for (const actor of [learner,tutor]) { queueChecks[actor===learner?'learner':'tutor']=(await actor.page.request.get(queuePath,{headers:actor.headers})).status(); expect((await actor.page.request.get(casePath,{headers:actor.headers})).status()).toBe(403); expect((await actor.page.request.get(evidencePath,{headers:actor.headers})).status()).toBe(403); }
    await post(tutor, adminPath, decision, 403);
    await post(learner, adminPath, decision, 403);
    const adminId=randomUUID(), uid=randomUUID(), email=`att-${uid}@example.test`, password=`fixture-${randomBytes(16).toString('hex')}`;
    const build=resolve(process.cwd(),process.env.S1_API_DIST || 'apps/api/dist');
    const { hashAccountPassword } = await import(pathToFileURL(resolve(build,'auth/account-password.js')).href);
    await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at) VALUES($1,'authenticated','authenticated',$2,now(),'12025550778',now(),now(),now())`,[uid,email]);
    await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name) VALUES($1,$2,'admin',$3,'Admin fixture','Admin fixture')`,[adminId,uid,`att_${adminId.replaceAll('-','').slice(0,20)}`]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',[adminId,await hashAccountPassword(password)]);
    await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",[adminId,createHash('sha256').update(email).digest('hex')]);
    const { TutorEvaluationService } = await import(pathToFileURL(resolve(build,'lessons/tutor-evaluation.service.js')).href);
    const originals = new Map();
    for (const method of ['command','attendanceCase']) {
      const original=TutorEvaluationService.prototype[method]; originals.set(method,original);
      TutorEvaluationService.prototype[method]=function (...args) {
        if (!Object.hasOwn(this.payments,'__localFixture')) {
          if (this.payments.enabled !== false) throw new Error('Expected disabled local payments provider');
          const payments=Object.create(this.payments); payments.assertEnabled=()=>{}; payments.__localFixture=true; this.payments=payments;
        }
        return original.apply(this,args);
      };
    }
    const context=await tutor.context.browser().newContext({baseURL:direct.live.origin});
    try {
      const page=await context.newPage(), csrf=await page.request.get('/api/auth/csrf');
      const login=await page.request.post('/api/auth/login',{headers:{Origin:direct.live.origin,'X-CSRF-Token':(await csrf.json()).csrfToken},data:{email,password,role:'admin'}});
      expect(login.status(), JSON.stringify(await login.json())).toBe(200);
      const me=await (await page.request.get('/api/auth/me')).json();
      const admin={page,headers:{'X-Account-Id':me.context.accountId,'X-Account-Context':me.context.context}};
      const ledgerBefore=await booking(request);
      const queue=await page.request.get(queuePath+'?page=1&limit=20',{headers:admin.headers});
      queueChecks.adminStatus=queue.status();
      queueChecks.adminBody=await queue.json();
      queueChecks.invalidPage=(await page.request.get(queuePath+'?page=0&limit=20',{headers:admin.headers})).status();
      await page.goto('/admin/finance');
      queueChecks.pagePath=new URL(page.url()).pathname;
      const tab=page.getByRole('tab',{name:'Điểm danh chờ xem xét',exact:true});
      queueChecks.tab=await tab.waitFor({state:'visible',timeout:8000}).then(()=>true,()=>false);
      if (queueChecks.tab) {
        await tab.click();
        const open=page.getByRole('button',{name:'Mở hồ sơ',exact:true});
        await expect(open).toHaveCount(1);
        await page.route(`**${casePath}`,route=>route.fulfill({status:500,headers:{'X-Request-Id':'ATT-CASE-FAIL'},json:{statusCode:500,code:'INTERNAL_ERROR',message:'Không tải được hồ sơ điểm danh.',requestId:'ATT-CASE-FAIL'}}),{times:1});
        await open.click();
        const panel=page.getByRole('region',{name:'Điểm danh, vắng mặt và phản hồi'});
        await expect(panel).toBeVisible();
        await expect(panel.getByRole('alert')).toContainText('ATT-CASE-FAIL');
        await expect(panel.getByText('GPS minh chứng')).toHaveCount(0);
        await panel.getByRole('button',{name:'Tải lại hồ sơ xem xét'}).click();
        await expect(panel.getByLabel('Hồ sơ cần xem xét')).toHaveValue(events[0].id);
        await page.route(url=>url.pathname===evidencePath,route=>route.fulfill({status:500,headers:{'X-Request-Id':'ATT-EVIDENCE-FAIL'},json:{statusCode:500,code:'INTERNAL_ERROR',message:'Không tải được minh chứng điểm danh.',requestId:'ATT-EVIDENCE-FAIL'}}),{times:1});
        await panel.getByRole('button',{name:'Xem ảnh đóng dấu (mặc định)'}).click();
        await expect(panel.getByRole('alert')).toContainText('ATT-EVIDENCE-FAIL');
        await expect(panel.getByRole('img',{name:'Minh chứng điểm danh có đóng dấu watermark'})).toHaveCount(0);
        const evidence=page.waitForResponse(response=>new URL(response.url()).pathname===evidencePath && response.status()===200);
        await panel.getByRole('button',{name:'Xem ảnh đóng dấu (mặc định)'}).click(); await evidence;
        await panel.getByLabel('Kết quả xem xét').selectOption('verified');
        await panel.getByLabel('Lý do quyết định').fill(decision.reason);
        let race;
        await page.route(`**${adminPath}`,async route=>{
          race=await Promise.all([route.fetch(),route.fetch()]);
          await route.fulfill({response:race[0]});
        },{times:1});
        const sent=page.waitForResponse(response=>new URL(response.url()).pathname===adminPath && response.request().method()==='POST');
        await panel.getByRole('button',{name:'Ghi nhận quyết định xem xét'}).click();
        const submitted=await sent; expect(submitted.status()).toBe(200);
        expect(race.map(response=>response.status())).toEqual([200,200]);
        expect(await race[0].json()).toEqual(await race[1].json());
        decision=submitted.request().postDataJSON();
      }
      const noCsrf=await page.request.post(adminPath,{headers:{...admin.headers,Origin:direct.live.origin},data:decision}); expect(noCsrf.status()).toBe(403);
      await post(admin,adminPath,{...decision,operationId:randomUUID(),decision:'other'},400);
      await post(admin,adminPath,{...decision,operationId:randomUUID(),extra:true},400);
      for (const invalid of [{ reason: undefined }, { reason: 'ngắn' }, { reason: 'x'.repeat(2001) },
        { evidenceId: 'invalid' }, { expectedRevision: '0' }]) {
        const rejected = await post(admin, adminPath, { ...decision, ...invalid, operationId: randomUUID() }, 400);
        expect(rejected).toMatchObject({ statusCode: 400, code: 'INVALID_INPUT', requestId: expect.any(String) });
      }
      expect((await page.request.get(casePath+'?extra=1',{headers:admin.headers})).status()).toBe(400);
      expect((await page.request.get(`/api/admin/lessons/${randomUUID()}/attendance`,{headers:admin.headers})).status()).toBe(404);
      expect((await page.request.get(evidencePath+'?variant=invalid',{headers:admin.headers})).status()).toBe(400);
      expect((await page.request.get(casePath+'/'+randomUUID()+'/evidence',{headers:admin.headers})).status()).toBe(404);
      expect((await page.request.get(`/api/admin/lessons/${lessons[1].id}/attendance/${events[0].id}/evidence`, { headers: admin.headers })).status()).toBe(404);
      for(const variant of ['original','watermark']) {
        const signed=await page.request.get(evidencePath+'?variant='+variant,{headers:admin.headers});
        expect(signed.status()).toBe(200); expect(signed.headers()['cache-control']).toBe('private, no-store');
        const body=await signed.json(); expect(body).toMatchObject({id:intent.evidenceId,expiresIn:60});
        const objectKey=new URL(body.url).pathname.split('/lesson-evidence-private/')[1];
        const bytes=objects.get(objectKey); expect(bytes?.length).toBeGreaterThan(0);
        if(variant==='original') expect(bytes).toEqual(png);
      }
      const decided=await post(admin,adminPath,decision,200);
      expect(await post(admin,adminPath,decision,200)).toEqual(decided);
      await post(admin, adminPath, { ...decision, operationId: randomUUID() }, 409);
      const decisions=await db.query('SELECT revision,decision,admin_user_id,evidence_id FROM tnm_private.lesson_attendance_decisions WHERE event_id=$1',[events[0].id]);
      expect(decisions.rows).toEqual([{revision:1,decision:'verified',admin_user_id:adminId,evidence_id:intent.evidenceId}]);
      const read=await page.request.get(`/api/admin/lessons/${lessons[0].id}/attendance`,{headers:admin.headers});
      expect(read.status()).toBe(200); expect(read.headers()['cache-control']).toBe('private, no-store');
      const record=await read.json(); expect(record.events).toEqual(expect.arrayContaining([expect.objectContaining({id:events[0].id})]));
      const afterQueue=await page.request.get(queuePath+'?page=1&limit=20',{headers:admin.headers});
      queueChecks.afterStatus=afterQueue.status(); queueChecks.afterBody=await afterQueue.json();
      if (queueChecks.tab) {
        await page.reload();
        await tab.click();
        await expect(page.getByText('Không có điểm danh đang chờ xem xét.', { exact: true })).toBeVisible();
        await expect(page.getByRole('button',{name:'Mở hồ sơ',exact:true})).toHaveCount(0);
      }
      expect(await booking(request)).toEqual(ledgerBefore);
      console.log('ATTENDANCE_QUEUE_BASELINE',JSON.stringify(queueChecks));
      expect(queueChecks).toMatchObject({guest:401,learner:403,tutor:403,adminStatus:200,invalidPage:400,pagePath:'/admin/finance',tab:true,afterStatus:200});
      expect(queueChecks.adminBody).toMatchObject({data:[{lessonId:lessons[0].id,eventId:events[0].id,eventType:'check_in',recordedAt:expect.any(String),title:expect.any(String)}],meta:{page:1,limit:20,hasMore:false}});
      expect(Object.keys(queueChecks.adminBody.data[0]).sort()).toEqual(['eventId','eventType','lessonId','recordedAt','title'].sort());
      expect(queueChecks.afterBody).toMatchObject({data:[],meta:{page:1,limit:20,hasMore:false}});
    } finally { await context.close(); for (const [method,original] of originals) TutorEvaluationService.prototype[method]=original; }
    expect((await booking(request)).ledger).toEqual([hold]);
  } finally { globalThis.fetch = originalFetch; }
});
