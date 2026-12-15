import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve, booking, create, createClockFreezer, db, deposit, expectBound, get, hold,
  launchedOfferings, learner, openAdmin, pathFor, post, prepare, total, tutor,
} from './v4/s4-e07-fixture.mjs';

const intakeFn = 'tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)';
const decisionFn = 'tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)';
const expiryFn = 'tnm_private.finalize_due_teaching_appeals()';
const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
const settlementFn = 'tnm_private.class_settlement_post_clean(uuid)';
const day = 24 * 3_600_000;

test('TE-E07-03: expiry closes a silent appeal but preserves HOLD for a pending reconsideration', { timeout: 240_000 }, async () => {
  await prepare();
  const admin = await openAdmin();
  const clock = createClockFreezer();
  const { rows: [{ source: decisionSource }] } = await db.query('SELECT pg_get_functiondef($1::regprocedure) AS source', [decisionFn]);
  const eventClock = 'event_time := clock_timestamp();';
  expect(decisionSource.split(eventClock)).toHaveLength(2);
  // Freeze the decision event clock while the authenticated session still uses real time.
  const freezeDecision = (instant) => db.query(decisionSource.replace(eventClock, `event_time := TIMESTAMPTZ '${instant.toISOString()}';`));
  try {
    await deposit(Number(total), learner.id);
    const requestId = await create(launchedOfferings[0], 'Kiểm tra tự chốt khiếu nại và giữ học phí khi chờ xem xét lại.');
    await approve(requestId);
    await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
    await expectBound(requestId);
    const { rows: windows } = await db.query(`SELECT lesson_id,opens_at,deadline_at,revision
      FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal`, [requestId]);
    expect(windows).toHaveLength(4);

    const caseDetail = (id) => get(learner, `/api/appeals/${id}`);
    const adminDecision = async (id, fields) => {
      const detail = await get(admin, `/api/admin/finance/disputes/${id}`);
      return post(admin, `/api/admin/finance/disputes/${id}/resolve`, {
        operationId: randomUUID(), expectedRevision: detail.canonicalAppeal.revision, ...fields,
      }, 201);
    };
    const expiry = async () => {
      await db.query('BEGIN');
      try {
        await db.query('SET LOCAL ROLE tnm_backend');
        const { rows: [result] } = await db.query('SELECT tnm_private.finalize_due_teaching_appeals() AS written');
        await db.query('COMMIT');
        return result.written;
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }
    };
    const held = async () => (await db.query(
      'SELECT tnm_private.lesson_settlement_has_appeal_hold($1,NULL) AS held', [requestId],
    )).rows[0].held;
    const settle = async () => (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [requestId])).rows[0].id;

    const cases = [];
    for (const { lesson_id: lessonId, opens_at: opensAt, revision } of windows.slice(0, 2)) {
      await clock.freeze(intakeFn, new Date(opensAt.getTime() + 1));
      const result = await post(learner, `/api/lessons/${lessonId}/disputes`, {
        operationId: randomUUID(), expectedRevision: revision,
        reason: 'Buổi học cần đối chiếu nội dung và chứng cứ đã được ghi nhận.',
      }, 201);
      cases.push(result.canonicalCaseId);
    }
    const [silentId, pendingId] = cases;
    const publishAt = new Date(windows[1].opens_at.getTime() + 60_000);
    await freezeDecision(publishAt);
    for (const caseId of cases) {
      await adminDecision(caseId, { action: 'assign' });
      await adminDecision(caseId, {
        action: 'initial', outcome: 'release', reason: 'Đối chiếu ban đầu xác nhận buổi học đã thực hiện đủ nội dung.',
      });
      const detail = await caseDetail(caseId);
      expect(Date.parse(detail.resolvedAt)).toBe(publishAt.getTime());
      expect(detail.finalizedAt).toBeNull();
      expect(Date.parse(detail.reconsiderationDeadlineAt)).toBe(publishAt.getTime() + day);
    }

    const evidenceId = randomUUID();
    const lessonId = windows[1].lesson_id;
    // Seed only a synthetic ready image's metadata. Storage admission has separate integration coverage.
    const fixtureHash = createHash('sha256').update(evidenceId).digest('hex');
    await db.query(`INSERT INTO tnm_private.lesson_evidence (id,lesson_id,owner_user_id,purpose,object_path,status,sha256,size_bytes,mime_type,uploaded_at)
      VALUES($1,$2,$3,'response',$4,'ready',$5,67,'image/png',$6)`,
    [evidenceId, lessonId, tutor.id, `${lessonId}/${evidenceId}.png`, fixtureHash, publishAt]);
    const deadline = publishAt.getTime() + day;
    await freezeDecision(new Date(deadline - 1));
    const pending = await caseDetail(pendingId);
    const response = await post(tutor, `/api/appeals/${pendingId}/responses`, {
      operationId: randomUUID(), expectedRevision: pending.revision, canonicalAction: 'reconsider', truthful: true,
      content: 'Minh chứng mới làm rõ thời lượng thực tế của buổi học trong phán quyết.', evidenceIds: [evidenceId],
    }, 201);
    expect(response.canonicalCaseId).toBe(pendingId);
    expect((await caseDetail(pendingId)).submissions).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: response.submissionId, kind: 'reconsideration', evidenceIds: [evidenceId] }),
    ]));

    await clock.freeze(expiryFn, new Date(deadline - 1));
    expect(await expiry()).toBe(0);
    expect(await held()).toBe(true);
    await clock.freeze(expiryFn, new Date(deadline));
    await expiry();
    expect(await expiry()).toBe(0);
    expect(await caseDetail(silentId)).toMatchObject({
      status: 'finalized', decisionAcceptance: { finalizedByAgreement: false, acceptedRoles: [] },
    });
    expect(Date.parse((await caseDetail(silentId)).finalizedAt)).toBe(deadline);
    const { rows: [audit] } = await db.query(`SELECT count(*)::int AS n FROM public.audit_logs
      WHERE entity_id=$1 AND action='lesson.teaching_appeal.finalize_original'`, [silentId]);
    expect(audit.n).toBe(1);
    expect(await caseDetail(pendingId)).toMatchObject({ status: 'decided', finalizedAt: null, reopenedAt: null });
    expect(await held()).toBe(true);
    expect(await settle()).toBeNull();
    expect((await booking(requestId)).ledger).toEqual([hold]);

    // Complete the other lessons. The lesson with the pending appeal has no independent teaching outcome.
    for (const window of windows.slice(2)) {
      await clock.freeze(confirmFn, new Date(window.opens_at.getTime() + 1));
      await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
        operationId: randomUUID(), expectedRevision: window.revision, decision: 'approve',
        assessment: 'Buổi học hoàn thành đúng lịch và đầy đủ nội dung đã thỏa thuận.',
        tutorOnTime: true, tutorTaughtFullDuration: true,
      }, 200);
    }
    const liability = async () => (await db.query(`SELECT lesson_id,state
      FROM tnm_private.class_absence_liability_rows($1) ORDER BY lesson_id,actor_role`, [requestId])).rows;
    const markCloseout = async () => (await db.query(
      'SELECT tnm_private.class_financial_closeout_try($1) AS marked', [requestId],
    )).rows[0].marked;
    const closeout = async () => (await db.query(
      'SELECT closed_at FROM tnm_private.class_financial_closeouts WHERE request_id=$1', [requestId],
    )).rows[0];
    expect((await liability()).filter((row) => row.state !== 'clear')).toEqual([
      { lesson_id: lessonId, state: 'pending' }, { lesson_id: lessonId, state: 'pending' },
    ]);
    const reviewAt = new Date(windows.at(-1).deadline_at.getTime() + 3 * day);
    await clock.freeze(closeoutFn, reviewAt);
    await clock.freeze(settlementFn, reviewAt);
    await clock.freeze(expiryFn, reviewAt);
    expect(await expiry()).toBe(0);
    expect(await markCloseout()).toBe(false);
    expect(await closeout()).toBeUndefined();
    expect(await settle()).toBeNull();
    expect((await booking(requestId)).ledger).toEqual([hold]);

    await freezeDecision(reviewAt);
    await adminDecision(pendingId, {
      action: 'review_reconsideration', submissionId: response.submissionId, accepted: true,
      reason: 'Chứng cứ mới liên quan trực tiếp và đủ điều kiện xem xét lại.',
    });
    expect((await caseDetail(pendingId)).status).toBe('reopened');
    expect(await expiry()).toBe(0);
    expect(await held()).toBe(true);
    expect(await markCloseout()).toBe(false);
    expect(await settle()).toBeNull();
    await adminDecision(pendingId, {
      action: 'final', outcome: 'release', reason: 'Đã xem xét chứng cứ mới và chốt phán quyết cuối cùng.',
    });
    expect((await caseDetail(pendingId)).status).toBe('finalized');
    expect(await held()).toBe(false);
    expect((await liability()).filter((row) => row.state !== 'clear')).toEqual([]);
    expect(await markCloseout()).toBe(true);
    expect((await closeout()).closed_at).toEqual(reviewAt);
    expect((await booking(requestId)).ledger).toEqual([hold]);
  } finally {
    try { await clock.restore(); } finally { await db.query(decisionSource); }
  }
});
