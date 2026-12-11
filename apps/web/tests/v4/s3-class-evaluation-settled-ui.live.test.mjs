import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { hash } from './s2-live/marketplace-fixture.mjs';

process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
process.env.TNM_S3_EVALUATION_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

async function openAdmin(db, browser, origin) {
  const id = randomUUID(), uid = randomUUID(), email = `admin-${uid}@example.test`;
  const password = `test-${randomBytes(16).toString('hex')}`;
  const { hashAccountPassword } = await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')));
  await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
    VALUES($1,'authenticated','authenticated',$2,now(),'12025550792',now(),now(),now())`, [uid, email]);
  await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
    VALUES($1,$2,'admin',$3,'Admin tổng hợp','Admin tổng hợp')`, [id, uid, `test_${id.replaceAll('-', '').slice(0, 20)}`]);
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [id, await hashAccountPassword(password)]);
  await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)", [id, hash(email)]);
  const context = await browser.newContext({ baseURL: origin });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage(), csrf = await page.request.get('/api/auth/csrf');
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email, password, role: 'admin' },
  });
  expect(login.status()).toBe(200);
  const identity = await (await page.request.get('/api/auth/me')).json();
  return { context, page, headers: { 'X-Account-Id': identity.context.accountId, 'X-Account-Context': identity.context.context } };
}

test('API-187 Finance opens a settled class and records the official assessment', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, live, pathFor, post, total, tutor } = direct;
  const request = await create(launchedOfferings[0], 'Kiểm tra tác nghiệp lớp sau khi đối soát học phí.');
  await approve(request);
  await deposit(total);
  await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  await expectBound(request);
  expect((await booking(request)).ledger).toEqual([hold]);
  const { rows: windows } = await db.query(`SELECT lesson_id, opens_at, deadline_at, revision
    FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal`, [request]);
  expect(windows).toHaveLength(4);

  const definitions = new Map();
  async function freeze(signature, instant, expression = 'clock_timestamp()') {
    if (!definitions.has(signature)) {
      const { rows: [{ source }] } = await db.query('SELECT pg_get_functiondef($1::regprocedure) AS source', [signature]);
      expect(source).toContain(expression);
      definitions.set(signature, source);
    }
    await db.query(definitions.get(signature).replaceAll(expression, `TIMESTAMPTZ '${instant.toISOString()}'`));
  }

  const confirm = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
  const mark = 'tnm_private.class_financial_closeout_try(uuid)';
  const settle = 'tnm_private.class_settlement_post_clean(uuid)';
  const evaluation = 'tnm_private.tutor_class_evaluate_impl(uuid,uuid,boolean,boolean)';
  const projection = 'tnm_private.tutor_rank_projection_impl(uuid,uuid,boolean,boolean)';
  const admin = await openAdmin(db, tutor.context.browser(), live.origin);
  const evaluate = `/api/admin/tutor-evaluations/classes/${request}/evaluate`;
  const ratingPath = `/api/lessons/${windows[0].lesson_id}/review`;
  const classRead = `/api/tutor/classes/${request}/evaluation`;
  const completionRead = `/api/lessons/${windows[0].lesson_id}/completion`;
  const read = async (actor, path) => {
    const response = await actor.page.request.get(path, { headers: actor.headers });
    expect(response.status(), `${path} ${response.ok() ? '' : (await response.json()).code}`).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    return response.json();
  };
  let priorEvaluationDefault;
  try {
    const { rows: [before] } = await db.query('SELECT tnm_private.canonical_bound_funding_valid($1) AS valid', [request]);
    expect(before.valid).toBe(true);
    for (const window of windows) {
      await freeze(confirm, new Date(window.opens_at.getTime() + 1));
      const receipt = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
        operationId: randomUUID(), expectedRevision: window.revision, decision: 'approve',
        assessment: 'Buổi thử nghiệm diễn ra đúng lịch và đã hoàn thành nội dung học.',
        tutorOnTime: true, tutorTaughtFullDuration: true,
      }, 200);
      expect(receipt.status).toBe('completed');
    }
    expect((await booking(request)).ledger).toEqual([hold]);
    expect((await read(learner, completionRead)).lessonRating).toMatchObject({ canWrite: true, review: null });
    const rating = await post(learner, ratingPath, { operationId: randomUUID(), rating: 8, comment: 'Nhận xét về buổi học.' }, 201);
    const edited = await post(learner, ratingPath, { operationId: randomUUID(), rating: 9, comment: 'Nhận xét đã cập nhật về buổi học.' }, 201);
    expect(edited).toMatchObject({ id: rating.id, lesson_id: windows[0].lesson_id, rating: 9, moderation_status: 'pending' });
    expect((await read(learner, completionRead)).lessonRating.review).toMatchObject({ id: edited.id, rating: 9 });
    expect(await read(tutor, classRead)).toMatchObject({ requestId: request, evaluationComplete: false, assessmentStatus: 'pending_financial_closeout' });
    await post(admin, evaluate, { operationId: randomUUID() }, 409);

    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
    await freeze(mark, closeout);
    const { rows: [readiness] } = await db.query(`SELECT tnm_private.canonical_bound_funding_valid($1) AS funded,
      tnm_private.class_material_obligations_ready($1,$2) AS materials,
      (SELECT count(*)::int FROM tnm_private.class_absence_liability_rows($1) WHERE state='clear') AS cleared`, [request, closeout]);
    expect(readiness).toEqual({ funded: true, materials: true, cleared: 8 });
    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [request])).rows).toEqual([{ marked: true }]);

    await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
      VALUES ($1,'user_available','VND') ON CONFLICT DO NOTHING`, [tutor.id]);
    await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
      VALUES (NULL,'platform_revenue','VND') ON CONFLICT DO NOTHING`);
    const postSettlement = async () => (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [request])).rows[0].id;
    const deadline = closeout.getTime() + 24 * 3_600_000;
    await freeze(settle, new Date(deadline));
    expect(await postSettlement()).toBeNull();
    expect((await booking(request)).ledger).toEqual([hold]);
    await freeze(settle, new Date(deadline + 1));
    // The insert also uses a table default. Keep the fixture's ledger and receipt on the same clock.
    await db.query(`ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${new Date(deadline + 1).toISOString()}'`);
    let transaction;
    try {
      transaction = await postSettlement();
    } finally {
      await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
    }
    expect(transaction).toBeTruthy();
    expect(await postSettlement()).toBe(transaction);
    const { rows: ledger } = await db.query(`SELECT x.status, x.transaction_type, sum(e.amount_exact)::text AS balance,
      count(*)::int AS entries FROM public.ledger_transactions x
      JOIN public.ledger_entries e ON e.transaction_id=x.id WHERE x.id=$1 GROUP BY x.id`, [transaction]);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ status: 'posted', transaction_type: 'class_settlement' });
    expect(Number(ledger[0].balance)).toBe(0);
    expect(ledger[0].entries).toBeGreaterThanOrEqual(2);
    const { rows: [allocations] } = await db.query(`SELECT count(*)::int AS settled FROM tnm_private.request_tuition_allocations a
      JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE a.request_id=$1 AND o.status='settled' AND o.final_transaction_id=$2`, [request, transaction]);
    expect(allocations.settled).toBe(4);
    const { rows: [financial] } = await db.query(`SELECT tnm_private.class_evaluation_settled_at($1) IS NOT NULL AS reconciled,
      tnm_private.tutor_rank_fee_evidence($1,$2) IS NOT NULL AS fee`, [request, tutor.id]);
    expect(financial).toEqual({ reconciled: true, fee: true });
    expect((await read(learner, completionRead)).lessonRating).toMatchObject({ canWrite: false, review: { id: edited.id, rating: 9 } });
    const locked = await post(learner, ratingPath, { operationId: randomUUID(), rating: 10 }, 409);
    expect(locked.code).toBe('LESSON_RATING_CLOSED');
    expect((await db.query('SELECT lesson_id, rating FROM public.lesson_reviews WHERE reviewer_id=$1', [learner.id])).rows)
      .toEqual([{ lesson_id: windows[0].lesson_id, rating: 9 }]);

    const assessmentTime = new Date(deadline + 14 * 24 * 3_600_000);
    await freeze(evaluation, assessmentTime);
    await freeze(projection, assessmentTime);
    const { rows: [evaluationDefault] } = await db.query(`SELECT pg_get_expr(d.adbin,d.adrelid) AS source FROM pg_attrdef d
      JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
      WHERE d.adrelid='tnm_private.tutor_class_evaluations'::regclass AND a.attname='evaluated_at'`);
    priorEvaluationDefault = evaluationDefault.source;
    await db.query(`ALTER TABLE tnm_private.tutor_class_evaluations ALTER COLUMN evaluated_at SET DEFAULT TIMESTAMPTZ '${assessmentTime.toISOString()}'`);
    const ready = await read(tutor, classRead);
    expect(ready).toMatchObject({ assessmentStatus: 'ready_for_admin', evaluationComplete: false });
    const bookingBefore = await booking(request);
    const { page } = admin;
    await page.goto('/admin/finance');
    await page.getByRole('tab', { name: 'Giao dịch', exact: true }).click();
    const row = page.getByRole('row').filter({ hasText: transaction });
    await expect(row).toHaveCount(1);
    await row.getByRole('button', { name: 'Xem', exact: true }).click();
    const cta = page.getByRole('button', { name: 'Tính và lưu đánh giá lớp', exact: true });
    await expect(cta).toBeVisible();
    const submitted = page.waitForResponse(response => new URL(response.url()).pathname === evaluate && response.request().method() === 'POST');
    await cta.click();
    const response = await submitted, result = await response.json();
    expect(response.status(), JSON.stringify({ status: response.status(), code: result.code, requestId: result.requestId })).toBe(200);
    expect(response.request().postDataJSON()).toEqual({ operationId: expect.any(String) });
    expect(result).toMatchObject({ requestId: request, revision: 1, evaluationComplete: true, assessmentStatus: 'finalized', badgeAssessment: { friendly: 'no_data' } });
    const evaluationPanel = page.getByRole('region', { name: 'Đánh giá lớp sau quyết toán' });
    await expect(evaluationPanel.getByRole('status')).toContainText('Đã lưu đánh giá lớp');
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await read(tutor, classRead)).toMatchObject({ evaluationId: result.evaluationId, evaluationComplete: true, assessmentStatus: 'finalized' });
    expect((await db.query('SELECT id FROM tnm_private.tutor_class_evaluations WHERE request_id=$1', [request])).rows).toEqual([{ id: result.evaluationId }]);
    expect(await booking(request)).toEqual(bookingBefore);
  } finally {
    if (priorEvaluationDefault) await db.query(`ALTER TABLE tnm_private.tutor_class_evaluations ALTER COLUMN evaluated_at SET DEFAULT ${priorEvaluationDefault}`);
    for (const source of definitions.values()) await db.query(source);
    await admin.context.close();
  }
});
