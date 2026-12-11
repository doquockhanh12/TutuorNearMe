import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect, request as playwrightRequest } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
process.env.TNM_S3_EVALUATION_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('class evaluation remains provisional before settlement and respects roles', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const id = await create(launchedOfferings[0], 'Lớp kiểm tra quyền xem và đánh giá sau quyết toán.');
  await approve(id); await deposit(total);
  await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(id);
  const read = `/api/tutor/classes/${id}/evaluation`;
  const evaluate = `/api/admin/tutor-evaluations/classes/${id}/evaluate`;
  const baseline = await booking(id);
  const saved = async () => ({
    assessments: (await db.query('SELECT id FROM tnm_private.tutor_class_evaluations WHERE request_id=$1', [id])).rows,
    ranks: (await db.query('SELECT id FROM tnm_private.tutor_rank_history WHERE tutor_user_id=$1', [tutor.id])).rows,
  });
  const baselineSaved = await saved();
  const guest = await playwrightRequest.newContext({ baseURL: live.origin });
  const contexts = [];
  try {
    const outsiderContext = await tutor.context.browser().newContext({ baseURL: live.origin }); contexts.push(outsiderContext);
    await outsiderContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const outsiderPage = await outsiderContext.newPage();
    const outsider = { page: outsiderPage, headers: await signIn(outsiderPage, await seedAccount(db, 'tutor', 'Gia sư khác', 711), 'tutor', '/tutor/requests') };
    const signed = [];
    const { hashAccountPassword } = await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')));
    for (const [index, role] of ['admin', 'super_admin'].entries()) {
      const accountId = randomUUID(), uid = randomUUID(), email = `evaluation-${uid}@example.test`, password = `fixture-${randomBytes(16).toString('hex')}`;
      await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
        VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`, [uid, email, `1202555090${index}`]);
      await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
        VALUES($1,$2,$3,$4,'Synthetic account','Synthetic account')`, [accountId, uid, role, `eval_${accountId.replaceAll('-', '').slice(0, 20)}`]);
      await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [accountId, await hashAccountPassword(password)]);
      await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)", [accountId, createHash('sha256').update(email).digest('hex')]);
      const context = await tutor.context.browser().newContext({ baseURL: live.origin }); contexts.push(context);
      await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const page = await context.newPage(), csrf = await page.request.get('/api/auth/csrf');
      const login = await page.request.post('/api/auth/login', { headers: { Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email, password, role } });
      expect(login.status(), `${role} login`).toBe(200);
      const me = await (await page.request.get('/api/auth/me')).json();
      signed.push({ role, page, headers: { 'X-Account-Id': me.context.accountId, 'X-Account-Context': me.context.context } });
    }
    const admin = signed[0], superAdmin = signed[1];
    expect((await guest.get(read)).status()).toBe(401);
    expect((await learner.page.request.get(read, { headers: learner.headers })).status()).toBe(403);
    for (const actor of signed) expect((await actor.page.request.get(read, { headers: actor.headers })).status()).toBe(403);
    let expectedPreview;
    await db.query('BEGIN');
    try {
      await db.query('SET LOCAL ROLE tnm_backend');
      await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutor.id]);
      const assessment = await db.query('SELECT tnm_private.tutor_class_evaluate($1,$2,false) AS data', [tutor.id, id]);
      const rank = await db.query('SELECT tnm_private.tutor_rank_projection($1,$2,false) AS data', [tutor.id, id]);
      expectedPreview = { ...assessment.rows[0].data, rankProjection: rank.rows[0].data };
    } finally { await db.query('ROLLBACK'); }
    const own = await tutor.page.request.get(read, { headers: tutor.headers });
    const preview = await own.json();
    expect(own.status()).toBe(200);
    expect(own.headers()['cache-control']).toBe('private, no-store');
    expect(preview).toEqual(expectedPreview);
    expect(preview).toMatchObject({ totalLessons: 4, evaluationComplete: false, assessmentStatus: 'pending_financial_closeout' });
    expect(preview.rankProjection.history).toEqual([]);
    expect((await outsider.page.request.get(read, { headers: outsider.headers })).status()).toBe(404);
    expect((await guest.post(evaluate, { data: { operationId: randomUUID() } })).status()).toBe(401);
    await post(learner, evaluate, { operationId: randomUUID() }, 403);
    await post(tutor, evaluate, { operationId: randomUUID() }, 403);
    await post(superAdmin, evaluate, { operationId: randomUUID() }, 403);
    expect((await admin.page.request.post(evaluate, { headers: { ...admin.headers, Origin: live.origin }, data: { operationId: randomUUID() } })).status()).toBe(403);
    await post(admin, evaluate, { operationId: 'invalid' }, 400);
    await post(admin, evaluate, { operationId: randomUUID(), extra: true }, 400);
    await post(admin, evaluate, { operationId: randomUUID() }, 409);
    expect(await saved()).toEqual(baselineSaved);
    expect(await booking(id)).toEqual(baseline);
    const page = tutor.page;
    await page.goto(`/tutor/classes/${lessons[0].id}`);
    const evaluationResponse = page.waitForResponse(response => new URL(response.url()).pathname === read);
    await page.getByRole('button', { name: 'Xem đánh giá lớp', exact: true }).click();
    expect((await evaluationResponse).status()).toBe(200);
    const section = page.getByRole('region', { name: 'Điểm danh, vắng mặt và phản hồi' });
    await expect(section).toContainText('Lớp chưa kết thúc');
    await expect(section).toContainText('Chưa có đánh giá được duyệt');
    const failureId = randomUUID();
    await page.route(url => url.pathname === read, route => route.fulfill({ status: 500, contentType: 'application/json',
      body: JSON.stringify({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'raw rank sql failure', requestId: failureId }) }), { times: 1 });
    const failed = page.waitForResponse(response => new URL(response.url()).pathname === read);
    await section.getByRole('button', { name: 'Xem đánh giá lớp', exact: true }).click();
    expect((await failed).status()).toBe(500);
    await expect(section.getByRole('alert')).toContainText(failureId);
    await expect(section).not.toContainText('raw rank sql failure');
    const retried = page.waitForResponse(response => new URL(response.url()).pathname === read);
    await section.getByRole('button', { name: 'Xem đánh giá lớp', exact: true }).click();
    expect((await retried).status()).toBe(200);
    await expect(section.getByRole('alert')).toHaveCount(0);
    await expect(section).toContainText('Lớp chưa kết thúc');
    expect(await saved()).toEqual(baselineSaved);
  } finally { await guest.dispose(); await Promise.all(contexts.map(context => context.close())); }
});
