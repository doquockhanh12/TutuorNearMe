import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { hash } from './s2-live/marketplace-fixture.mjs';

process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
process.env.TNM_S3_EVALUATION_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('API-187 Admin Finance dispatches real class evaluation and displays its rejection', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra đánh giá lớp khi có hồ sơ đang chờ.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request), lesson = lessons[0].id;
  // Historical legacy dispute snapshot in the disposable database, scoped to the bound class.
  await db.query('BEGIN');
  try {
    const { rows: [evidence] } = await db.query(`INSERT INTO tnm_private.lesson_evidence(lesson_id,owner_user_id,purpose,object_path,status,sha256,size_bytes,mime_type,uploaded_at)
      VALUES($1,$2,'completion',$3,'ready',$4,64,'image/png',now()) RETURNING id`, [lesson,tutor.id,`historical-fixture/${randomUUID()}`, 'a'.repeat(64)]);
    await db.query("INSERT INTO tnm_private.lesson_completions(lesson_id,tutor_user_id,report,status) VALUES($1,$2,'Báo cáo buổi học trong hồ sơ thử nghiệm.','disputed')", [lesson,tutor.id]);
    await db.query('INSERT INTO tnm_private.lesson_completion_evidence(lesson_id,evidence_id) VALUES($1,$2)', [lesson,evidence.id]);
    await db.query("INSERT INTO tnm_private.lesson_completion_assessments(lesson_id,learner_user_id,decision,assessment) VALUES($1,$2,'dispute','Cần xem lại nội dung buổi học đã ghi nhận.')", [lesson,learner.id]);
    await db.query("INSERT INTO tnm_private.lesson_disputes(lesson_id,opened_by,reason,status) VALUES($1,$2,'Cần xem lại nội dung buổi học đã ghi nhận.','open')", [lesson,learner.id]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  const adminId = randomUUID(), uid = randomUUID(), email = `admin-${uid}@example.test`, password = `test-${randomBytes(16).toString('hex')}`;
  const { hashAccountPassword } = await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')));
  await db.query("INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at) VALUES($1,'authenticated','authenticated',$2,now(),'12025550792',now(),now(),now())", [uid,email]);
  await db.query("INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name) VALUES($1,$2,'admin',$3,'Admin tổng hợp','Admin tổng hợp')", [adminId,uid,`test_${adminId.replaceAll('-', '').slice(0,20)}`]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [adminId,await hashAccountPassword(password)]);
  await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)", [adminId,hash(email)]);
  const context = await tutor.context.browser().newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 } });
  try {
    await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page = await context.newPage(), csrf = await page.request.get('/api/auth/csrf');
    const login = await page.request.post('/api/auth/login', { headers: { Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email,password,role:'admin' } });
    expect(login.status()).toBe(200);
    await page.goto('/admin/finance');
    const card = page.locator('.finance-dispute-card').filter({ hasText: lesson });
    await expect(card).toHaveCount(1); await card.getByRole('button', { name: 'Xem bằng chứng và xử lý' }).click();
    const panel = page.getByRole('region', { name: 'Điểm danh, vắng mặt và phản hồi' });
    const evaluate = `/api/admin/tutor-evaluations/classes/${request}/evaluate`;
    const cta = panel.getByRole('button', { name: 'Tính và lưu đánh giá lớp' });
    await expect(cta).toBeVisible();
    const sent = page.waitForResponse(r => new URL(r.url()).pathname === evaluate && r.request().method() === 'POST');
    await cta.click();
    const response = await sent, body = await response.json();
    console.log('EVALUATION_REJECTION', JSON.stringify({ status: response.status(), code: body.code, requestId: body.requestId }));
    expect(response.status()).toBe(409); expect(body.requestId).toBeTruthy();
    expect(body.code).toBe('FINANCIAL_STATE_CONFLICT');
    expect(response.request().postDataJSON()).toEqual({ operationId: expect.any(String) });
    await expect(panel.getByRole('alert')).toContainText('Hồ sơ đã thay đổi hoặc chưa cho phép thao tác');
    const retry = page.waitForResponse(r => new URL(r.url()).pathname === evaluate && r.request().method() === 'POST');
    await cta.click();
    const repeated = await retry;
    expect(repeated.status()).toBe(409);
    expect(repeated.request().postDataJSON()).toEqual(response.request().postDataJSON());
    expect((await db.query('SELECT id FROM tnm_private.tutor_class_evaluations WHERE request_id=$1', [request])).rows).toEqual([]);
    expect((await booking(request)).ledger).toEqual([hold]);
    await expect(panel.getByRole('alert')).toContainText((await repeated.json()).requestId);
  } finally { await context.close(); }
});
