import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';

process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;

test('TF-DONE-04 Tutor projected income follows captured fee and class closeout', { timeout: 150_000 }, async () => {
  const { approve, booking, create, db, deposit, expectBound, hold, launchedOfferings, learner, pathFor, post, responseFor, total, tutor } = direct;
  await db.query("UPDATE public.platform_settings SET value='1250'::jsonb,updated_by=NULL WHERE key='platform_fee_bps'");
  const request = await create(launchedOfferings[0], 'Đối chiếu thu nhập dự kiến sau phí.');
  await approve(request); await deposit(total); await post(learner, pathFor(request, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(request), lesson = lessons[0].id;
  expect((await db.query('SELECT platform_fee_bps FROM tnm_private.class_fee_snapshots WHERE request_id=$1', [request])).rows).toEqual([{ platform_fee_bps: 1250 }]);
  await db.query("UPDATE public.platform_settings SET value='2500'::jsonb,updated_by=NULL WHERE key='platform_fee_bps'");
  const get = async (actor, path) => {
    const response = await actor.page.request.get(path, { headers: actor.headers });
    const body = await response.json();
    return { status: response.status(), body };
  };
  const detail = `/api/lessons/${lesson}`, summary = '/api/lessons?summary=income';
  const definitions = new Map();
  async function freeze(signature, instant) {
    if (!definitions.has(signature)) {
      const { rows: [{ source }] } = await db.query('SELECT pg_get_functiondef($1::regprocedure) AS source', [signature]);
      expect(source).toContain('clock_timestamp()'); definitions.set(signature, source);
    }
    await db.query(definitions.get(signature).replaceAll('clock_timestamp()', `TIMESTAMPTZ '${instant.toISOString()}'`));
  }
  async function projections(expected) {
    const before = await booking(request);
    const tutorDetail = await get(tutor, detail), tutorSummary = await get(tutor, summary), learnerDetail = await get(learner, detail), learnerSummary = await get(learner, summary);
    expect([tutorDetail.status, tutorSummary.status, learnerDetail.status, learnerSummary.status]).toEqual([200,200,200,403]);
    expect(tutorDetail.body).toHaveProperty('expectedTeachingIncomeHundredths', expected);
    expect(tutorSummary.body.summary).toHaveProperty('expectedTeachingIncomeHundredths', expected);
    expect(learnerDetail.body).not.toHaveProperty('expectedTeachingIncomeHundredths');
    expect(await booking(request)).toEqual(before);
  }
  try {
    expect((await booking(request)).ledger).toEqual([hold]);
    await projections(null);
    const { rows: windows } = await db.query('SELECT lesson_id,opens_at,deadline_at,revision FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal', [request]);
    expect(windows).toHaveLength(4);
    for (const window of windows) {
      await freeze('tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)', new Date(window.opens_at.getTime() + 1));
      const result = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, { operationId: randomUUID(), expectedRevision: window.revision, decision: 'approve', assessment: 'Buổi học đã hoàn thành đầy đủ nội dung.', tutorOnTime: true, tutorTaughtFullDuration: true }, 200);
      expect(result.status).toBe('completed');
    }
    await projections(null);
    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
    await freeze('tnm_private.class_financial_closeout_try(uuid)', closeout);
    const { rows: [ready] } = await db.query(`SELECT tnm_private.canonical_bound_funding_valid($1) AS funded,
      tnm_private.class_material_obligations_ready($1,$2) AS materials,
      (SELECT count(*)::int FROM tnm_private.class_absence_liability_rows($1) WHERE state='clear') AS cleared`, [request, closeout]);
    expect(ready).toEqual({ funded: true, materials: true, cleared: 8 });
    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [request])).rows).toEqual([{ marked: true }]);
    await projections('63000000');
    const completedSummary = await get(tutor, summary);
    expect(completedSummary.body.summary.stats).toMatchObject({ completedLessons: 4, eligibleLessons: 4 });
    const detailLoaded = responseFor(tutor.page, 'GET', detail);
    await tutor.page.goto(`/tutor/classes/${lesson}`);
    const detailResponse = await detailLoaded;
    expect(detailResponse.status(), 'Tutor class navigation loads the selected lesson from the API').toBe(200);
    expect((await detailResponse.json()).expectedTeachingIncomeHundredths).toBe('63000000');
    await expect(tutor.page.getByRole('region', { name: 'Thu nhập dự kiến của lớp' })).toContainText('630.000');
    const summaryLoaded = tutor.page.waitForResponse(response => {
      const { pathname, searchParams } = new URL(response.url());
      return response.request().method() === 'GET' && pathname === '/api/lessons' && searchParams.get('summary') === 'income';
    });
    await tutor.page.goto('/tutor/dashboard');
    const summaryResponse = await summaryLoaded;
    expect(summaryResponse.status(), 'Tutor dashboard loads the income summary from the API').toBe(200);
    expect((await summaryResponse.json()).summary.expectedTeachingIncomeHundredths).toBe('63000000');
    await expect(tutor.page.getByRole('region', { name: 'Thu nhập dự kiến', exact: true })).toContainText('630.000');
    await learner.page.goto(`/learner/classes/${request}?lesson=${lesson}`);
    await expect(learner.page.getByText(/Thu nhập dự kiến/i)).toHaveCount(0);
    expect((await booking(request)).ledger).toEqual([hold]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING", [tutor.id]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES(NULL,'platform_revenue','VND') ON CONFLICT DO NOTHING");
    const instant = new Date(closeout.getTime() + 24 * 3_600_000 + 1);
    await freeze('tnm_private.class_settlement_post_clean(uuid)', instant);
    await db.query(`ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${instant.toISOString()}'`);
    try {
      const { rows: [settled] } = await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [request]);
      expect(settled.id).toBeTruthy();
      const { rows: [amount] } = await db.query('SELECT tutor_income_hundredths::text AS amount FROM tnm_private.class_financial_settlements WHERE request_id=$1', [request]);
      expect(amount.amount).toBe('63000000');
    } finally { await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()'); }
    await projections(null);
  } finally { for (const source of definitions.values()) await db.query(source); }
});
