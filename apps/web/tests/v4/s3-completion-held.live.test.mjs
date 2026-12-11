import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE = '1';
const direct = await import('./s2-learner-direct-fixture.mjs');
delete process.env.TNM_S3_LESSON_WORKFLOW_FIXTURE;
const { approve, booking, create, deposit, expectBound, hold, launchedOfferings, pathFor, post, responseFor, total } = direct;

test('TE-E05-01 desktop confirms an ended lesson without a check-in and keeps the exact escrow', { timeout: 120_000 }, async () => {
  const { db, learner, tutor } = direct;
  const requestId = await create(launchedOfferings[0], 'Buổi học kiểm tra xác nhận và học phí tạm giữ.');
  await approve(requestId);
  await deposit(total);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const { lessons } = await expectBound(requestId);
  const first = lessons[0];
  const path = `/api/lessons/${first.id}`;
  const state = {
    async escrow() {
      const { rows } = await db.query(`SELECT o.id,o.status,o.amount_minor::text AS amount,o.final_transaction_id
        FROM tnm_private.wallet_sandbox_operations o JOIN tnm_private.request_tuition_allocations a ON a.escrow_id=o.id
        WHERE a.request_id=$1 ORDER BY o.id`, [requestId]);
      return rows;
    },
    async outcome() {
      const { rows } = await db.query(`SELECT outcome,learner_account_id,tutor_on_time,tutor_taught_full_duration
        FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1`, [first.id]);
      return rows;
    },
  };
  const originalHolds = await state.escrow();
  expect(originalHolds.map(x => [x.status, x.amount, x.final_transaction_id])).toEqual(Array(4).fill(['held', '180000', null]));
  const assessment = 'Buổi học đã diễn ra và cần bổ sung bài tập luyện thêm.';
  const command = { expectedRevision: 1, decision: 'approve', assessment, tutorOnTime: true, tutorTaughtFullDuration: false };
  await post(learner, `${path}/completion-review`, { ...command, operationId: randomUUID() }, 409);
  expect(await state.outcome()).toEqual([]);

  const reference = new Date(first.ends_at.getTime() + 60_000);
  expect(reference.getTime()).toBeLessThan(lessons[1].starts_at.getTime());
  const { rows: [{ deadline_at: deadline }] } = await db.query(
    'SELECT deadline_at FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [first.id]);
  // Replace only the clock read in this disposable database. The entire accepted
  // schedule, consent, ledger, windows, and signed GoTrue sessions remain real.
  const { rows: [{ sql }] } = await db.query(`SELECT pg_get_functiondef(
    'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)'::regprocedure) AS sql`);
  const clockRead = 'now_at := clock_timestamp();';
  expect(sql.split(clockRead)).toHaveLength(2);
  const freezeDatabase = instant => db.query(sql.replace(clockRead, `now_at := TIMESTAMPTZ '${instant.toISOString()}';`));
  try {
    for (const instant of [deadline, new Date(deadline.getTime() + 1)]) {
      await freezeDatabase(instant);
      await post(learner, `${path}/completion-review`, { ...command, operationId: randomUUID() }, 409);
      expect(await state.outcome()).toEqual([]);
    }
    await freezeDatabase(reference);
    await post(learner, `${path}/completion-review`, {
      expectedRevision: 1, decision: 'approve', assessment, tutorOnTime: true, operationId: randomUUID(),
    }, 400);
    expect(await state.outcome()).toEqual([]);

    const page = learner.page;
    await page.clock.setFixedTime(reference);
    await page.goto(`/learner/classes/${requestId}?lesson=${first.id}`);
    const panel = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Đang giữ');
    await panel.getByLabel('Đánh giá việc hoàn thành').fill(assessment);
    await panel.getByRole('checkbox').check();
    await panel.getByRole('group', { name: 'Gia sư có đi dạy đúng giờ không?' }).getByRole('radio', { name: 'Có', exact: true }).check();
    await panel.getByRole('group', { name: 'Gia sư có dạy đủ thời lượng buổi học không?' }).getByRole('radio', { name: 'Không', exact: true }).check();
    const lastMillisecond = new Date(deadline.getTime() - 1);
    await freezeDatabase(lastMillisecond);
    await page.clock.setFixedTime(lastMillisecond);
    const submitted = responseFor(page, 'POST', `${path}/completion-review`);
    await panel.getByRole('button', { name: 'Xác nhận hoàn thành', exact: true }).click();
    const response = await submitted;
    expect(response.status(), (await response.json()).code).toBe(200);
    const replay = await post(learner, `${path}/completion-review`, response.request().postDataJSON(), 200);
    expect(replay.status).toBe('completed');
    expect(await state.outcome()).toEqual([{ outcome: 'completed', learner_account_id: learner.id,
      tutor_on_time: true, tutor_taught_full_duration: false }]);
    await page.reload();
    await expect(panel).toContainText('Đã xác nhận hoàn thành');
    await expect(panel).toContainText('Đang giữ');

    const tutorResponse = await tutor.page.request.get(`${path}/completion`, { headers: tutor.headers });
    expect(tutorResponse.status()).toBe(200);
    expect(await tutorResponse.json()).toMatchObject({ teachingOutcome: { outcome: 'completed' }, escrow: { status: 'held' } });
    const { rows: [{ deadline_at: secondDeadline }] } = await db.query(
      'SELECT deadline_at FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [lessons[1].id]);
    const { rows: [{ definition }] } = await db.query(`SELECT pg_get_functiondef(
      'tnm_private.finalize_due_teaching_outcomes(integer)'::regprocedure) AS definition`);
    const workerInstant = secondDeadline.toISOString();
    expect(definition).toContain('clock_timestamp()');
    await db.query(definition.replaceAll('clock_timestamp()', `TIMESTAMPTZ '${workerInstant}'`));
    const timeout = async () => (await db.query('SELECT tnm_private.finalize_due_teaching_outcomes(20) AS written')).rows[0].written;
    try {
      const [written, repeated] = await Promise.all([timeout(), post(learner, `${path}/completion-review`, response.request().postDataJSON(), 200)]);
      expect(written).toBe(1);
      expect(repeated).toEqual(replay);
      expect(await timeout()).toBe(0);
      const expired = await db.query(`SELECT outcome, source, learner_account_id, operation_id, rating
        FROM tnm_private.lesson_teaching_outcomes WHERE lesson_id=$1`, [lessons[1].id]);
      expect(expired.rows).toEqual([{ outcome: 'not_completed', source: 'deadline', learner_account_id: null, operation_id: null, rating: null }]);
      expect(await state.outcome()).toEqual([{ outcome: 'completed', learner_account_id: learner.id,
        tutor_on_time: true, tutor_taught_full_duration: false }]);
    } finally { await db.query(definition); }
    expect(await state.escrow()).toEqual(originalHolds);
    expect((await booking(requestId)).ledger).toEqual([hold]);
  } finally {
    await db.query(sql);
  }
});
