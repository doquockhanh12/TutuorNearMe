import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { expect } from '@playwright/test';

const sharp = createRequire(new URL('../../../api/package.json', import.meta.url))('sharp');
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('LES-16 Finance rejects a GPS-flagged attendance without settling funds', { timeout: 150_000 }, async () => {
  const { approve, booking, db, deposit, expectBound, hold, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const offer = launchedOfferings[0];
  await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'in_person')", [offer.id]);
  const { rows: [address] } = await db.query("INSERT INTO public.user_addresses(user_id,address_line,latitude,longitude) VALUES($1,'Địa chỉ kiểm tra',0,0) RETURNING id", [learner.id]);
  const made = await post(learner, '/api/requests', { operationId: randomUUID(), offeringId: offer.id, scheduleSlotIds: [offer.slot], format: 'in_person', addressId: address.id, goal: 'Kiểm tra xem xét điểm danh.' }, 201);
  await approve(made.id); await deposit(total); await post(learner, pathFor(made.id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(made.id), lesson = lessons[0].id, path = `/api/lessons/${lesson}/attendance`;
  const objects = new Map(), originalFetch = globalThis.fetch;
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('Blocked outbound request');
    if (url.pathname === '/storage/v1/bucket/lesson-evidence-private') return Promise.resolve(Response.json({ id: 'lesson-evidence-private', public: false }));
    const sign = '/storage/v1/object/sign/lesson-evidence-private/';
    if (url.pathname.startsWith(sign)) return Promise.resolve(Response.json({ signedURL: '/object/sign/lesson-evidence-private/' + url.pathname.slice(sign.length) + '?token=local' }));
    const prefix = '/storage/v1/object/lesson-evidence-private/';
    if (url.pathname.startsWith(prefix)) {
      const key = url.pathname.slice(prefix.length), method = options?.method || 'GET';
      if (method === 'POST') { if (objects.has(key)) return Promise.resolve(new Response(null, { status: 409 })); objects.set(key, Buffer.from(options.body)); return Promise.resolve(new Response(null, { status: 200 })); }
      const bytes = objects.get(key); if (!bytes) return Promise.resolve(new Response(null, { status: 404 }));
      return Promise.resolve(new Response(method === 'HEAD' ? null : bytes, { status: 200, headers: { etag: '"fixture"', 'content-length': String(bytes.length) } }));
    }
    return originalFetch(input, options);
  };
  let context, originals;
  try {
    const intent = await post(tutor, `${path}/evidence/upload-intent`, { operationId: randomUUID(), eventType: 'check_in' }, 201);
    for (let n = 1; n <= 3; n++) {
      const result = await post(tutor, `${path}/gps-attempts`, { operationId: randomUUID(), captureId: intent.captureId, captureNonce: intent.captureNonce, outcome: 'measured', latitude: 0.001, longitude: 0, accuracyM: 5 }, 200);
      expect(result.attemptCount).toBe(n);
    }
    expect((await db.query('SELECT passed FROM tnm_private.lesson_attendance_gps_attempts WHERE capture_id=$1 ORDER BY attempt_number', [intent.captureId])).rows).toEqual([{passed:false},{passed:false},{passed:false}]);
    const png = await sharp({ create: { width: 128, height: 64, channels: 3, background: '#718c68' } }).png().toBuffer();
    const csrf = await tutor.page.request.get('/api/auth/csrf/session', { headers: tutor.headers });
    const uploaded = await tutor.page.request.post(`/api/lessons/${lesson}/evidence/${intent.evidenceId}/content`, { headers: { ...tutor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken, 'X-Capture-Nonce': intent.captureNonce }, multipart: { file: { name: 'capture.png', mimeType: 'image/png', buffer: png } } });
    expect(uploaded.status()).toBe(201);
    const result = await post(tutor, path, { operationId: randomUUID(), captureId: intent.captureId, captureNonce: intent.captureNonce }, 200);
    expect(result.verificationResult).toBe('review_required');
    const { rows: [event] } = await db.query('SELECT id,evidence_id,verification_result FROM tnm_private.lesson_attendance_events WHERE lesson_id=$1', [lesson]);
    expect(event).toMatchObject({ evidence_id: intent.evidenceId, verification_result: 'review_required' });
    const casePath = `/api/admin/lessons/${lesson}/attendance`, evidencePath = `${casePath}/${event.id}/evidence`, decisionPath = `${casePath}/${event.id}/decisions`;
    for (const actor of [learner, tutor]) expect((await actor.page.request.get(evidencePath, { headers: actor.headers })).status()).toBe(403);
    const adminId = randomUUID(), uid = randomUUID(), email = `att-${uid}@example.test`, password = `fixture-${randomBytes(16).toString('hex')}`;
    const build = resolve(process.cwd(), process.env.S1_API_DIST || 'apps/api/dist');
    const { hashAccountPassword } = await import(pathToFileURL(resolve(build, 'auth/account-password.js')).href);
    await db.query("INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at) VALUES($1,'authenticated','authenticated',$2,now(),'12025550778',now(),now(),now())", [uid, email]);
    await db.query("INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name) VALUES($1,$2,'admin',$3,'Admin fixture','Admin fixture')", [adminId, uid, `att_${adminId.replaceAll('-', '').slice(0,20)}`]);
    await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [adminId, await hashAccountPassword(password)]);
    await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)", [adminId, createHash('sha256').update(email).digest('hex')]);
    const { TutorEvaluationService } = await import(pathToFileURL(resolve(build, 'lessons/tutor-evaluation.service.js')).href);
    originals = new Map();
    for (const method of ['command', 'attendanceCase']) {
      const original = TutorEvaluationService.prototype[method]; originals.set(method, original);
      TutorEvaluationService.prototype[method] = function (...args) {
        if (!Object.hasOwn(this.payments, '__localFixture')) { if (this.payments.enabled !== false) throw new Error('Expected disabled local payments provider'); const payments = Object.create(this.payments); payments.assertEnabled = () => {}; payments.__localFixture = true; this.payments = payments; }
        return original.apply(this, args);
      };
    }
    context = await tutor.context.browser().newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 } });
    const page = await context.newPage(), adminCsrf = await page.request.get('/api/auth/csrf');
    const login = await page.request.post('/api/auth/login', { headers: { Origin: live.origin, 'X-CSRF-Token': (await adminCsrf.json()).csrfToken }, data: { email, password, role: 'admin' } });
    expect(login.status()).toBe(200);
    const me = await (await page.request.get('/api/auth/me')).json(), headers = { 'X-Account-Id': me.context.accountId, 'X-Account-Context': me.context.context };
    const before = await booking(made.id);
    const protectedImage = await page.request.get(`${evidencePath}?variant=original`, { headers });
    expect(protectedImage.status()).toBe(200); expect(protectedImage.headers()['cache-control']).toBe('private, no-store');
    const image = await protectedImage.json(), key = new URL(image.url).pathname.split('/lesson-evidence-private/')[1];
    expect(objects.get(key)).toEqual(png);
    await page.goto('/admin/finance');
    await page.getByRole('tab', { name: 'Điểm danh chờ xem xét', exact: true }).click();
    await page.getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
    const panel = page.getByRole('region', { name: 'Điểm danh, vắng mặt và phản hồi' });
    await expect(panel.getByLabel('Hồ sơ cần xem xét')).toHaveValue(event.id);
    await panel.getByLabel('Kết quả xem xét').selectOption('rejected');
    await panel.getByLabel('Lý do quyết định').fill('Vị trí ghi nhận không phù hợp với địa điểm học.');
    const submitted = page.waitForResponse(r => new URL(r.url()).pathname === decisionPath && r.request().method() === 'POST');
    await panel.getByRole('button', { name: 'Ghi nhận quyết định xem xét' }).click();
    const response = await submitted, body = await response.json();
    expect(response.status(), `admin decision status ${response.status()}, code ${body.code || 'none'}`).toBe(200);
    expect(response.request().postDataJSON()).toMatchObject({ decision: 'rejected', evidenceId: intent.evidenceId, expectedRevision: 0 });
    expect((await db.query('SELECT revision,decision,admin_user_id,evidence_id FROM tnm_private.lesson_attendance_decisions WHERE event_id=$1', [event.id])).rows).toEqual([{ revision: 1, decision: 'rejected', admin_user_id: adminId, evidence_id: intent.evidenceId }]);
    expect((await db.query('SELECT verification_result FROM tnm_private.lesson_attendance_events WHERE id=$1', [event.id])).rows).toEqual([{ verification_result: 'review_required' }]);
    expect((await db.query('SELECT verification_result FROM tnm_private.lesson_attendance_effective_events WHERE id=$1', [event.id])).rows).toEqual([{ verification_result: 'rejected' }]);
    expect(await booking(made.id)).toEqual(before); expect(before.ledger).toEqual([hold]);
  } finally {
    await context?.close();
    if (originals) { const { TutorEvaluationService } = await import(pathToFileURL(resolve(process.cwd(), process.env.S1_API_DIST || 'apps/api/dist', 'lessons/tutor-evaluation.service.js')).href); for (const [method, original] of originals) TutorEvaluationService.prototype[method] = original; }
    globalThis.fetch = originalFetch;
  }
});
