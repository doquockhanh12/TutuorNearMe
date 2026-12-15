import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve, booking, create, createClockFreezer, db, deposit, expectBound, get, hold,
  launchedOfferings, learner, live, openAdmin, pageErrors, pathFor, post, prepare, total, tutor,
} from './v4/s4-e07-fixture.mjs';

const appealFn = 'tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)';
const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
const settleFn = 'tnm_private.class_settlement_post_clean(uuid)';
let settledCourse;

test('TE-E07-03: appeal HOLD, bilateral closure and eligible class settlement', { timeout: 240_000 }, async () => {
  await prepare();
  const admin = await openAdmin();
  const clock = createClockFreezer();
  let defaultChanged = false;
  try {
    await deposit(Number(total), learner.id);
    const requestId = await create(launchedOfferings[0], 'Kiểm tra đối soát học phí khi có khiếu nại buổi học.');
    await approve(requestId);
    await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
    await expectBound(requestId);
    const { rows: windows } = await db.query(`SELECT lesson_id, opens_at, deadline_at, revision
      FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal`, [requestId]);
    expect(windows).toHaveLength(4);
    const { rows: [fee] } = await db.query('SELECT platform_fee_bps FROM tnm_private.class_fee_snapshots WHERE request_id=$1', [requestId]);
    expect(Number.isInteger(fee.platform_fee_bps)).toBe(true);
    const gross = BigInt(total);
    const feeHundredths = (gross * 100n * BigInt(fee.platform_fee_bps) + 5000n) / 10000n;
    expect(feeHundredths % 100n).toBe(0n);
    const expectedTutor = gross - feeHundredths / 100n;
    const earningsBefore = await get(tutor, '/api/wallet/me/earnings');

    const assertHeld = async () => {
      const { rows } = await db.query(`SELECT o.status, o.amount_minor::text AS amount, o.final_transaction_id AS tx
        FROM tnm_private.request_tuition_allocations a
        JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id WHERE a.request_id=$1`, [requestId]);
      expect(rows).toHaveLength(4);
      expect(rows.every(row => row.status === 'held' && row.tx === null)).toBe(true);
      expect(rows.reduce((sum, row) => sum + BigInt(row.amount), 0n)).toBe(gross);
      expect((await booking(requestId)).ledger).toEqual([hold]);
    };
    const hasAppealHold = async () => (await db.query(
      'SELECT tnm_private.lesson_settlement_has_appeal_hold($1,$2) AS held', [requestId, windows[0].lesson_id],
    )).rows[0].held;
    const settle = async () => (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [requestId])).rows[0].id;
    await assertHeld();

    // Open the dispute through the actual Learner class workspace.
    const first = windows[0];
    const appealPath = `/api/lessons/${first.lesson_id}/disputes`;
    const instant = new Date(first.opens_at.getTime() + 9000);
    await clock.freeze(appealFn, instant);
    await learner.page.clock.setFixedTime(instant);
    await learner.page.goto('/requests');
    await learner.page.locator(`a[href^="/learner/classes/${requestId}?source=request"]`).first().click();
    await learner.page.waitForURL(url => url.pathname === `/learner/classes/${requestId}`);
    const reason = learner.page.getByLabel(/Lý do tranh chấp . khiếu nại buổi học/);
    await reason.fill('Buổi học bị gián đoạn và kết thúc sớm hơn thỏa thuận.');
    const [opened] = await Promise.all([
      learner.page.waitForResponse(response => new URL(response.url()).pathname === appealPath && response.request().method() === 'POST'),
      reason.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
    ]);
    expect(opened.status()).toBe(201);
    const receipt = await opened.json();
    expect(receipt.canonicalCaseId).toBeTruthy();
    await learner.page.clock.setFixedTime(new Date());
    await assertHeld();
    expect(await hasAppealHold()).toBe(true);

    // The early lesson window has ended; the separate class closeout window hasn't started.
    const late = windows[1];
    await clock.freeze(appealFn, new Date(late.deadline_at.getTime() + 1));
    const rejected = await post(learner, `/api/lessons/${late.lesson_id}/disputes`, {
      operationId: randomUUID(), expectedRevision: late.revision,
      reason: 'Phản ánh được gửi sau thời hạn xử lý của buổi học.',
    }, 409);
    expect(rejected.code).toBe('FINANCIAL_STATE_CONFLICT');
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.class_appeal_cases WHERE request_id=$1', [requestId])).rows[0].n).toBe(1);
    await assertHeld();

    // Admin assigns and publishes a release decision via the canonical finance UI.
    const adminPage = admin.page;
    await adminPage.goto('/admin/finance');
    const caseCard = adminPage.locator('article.finance-dispute-card').filter({ hasText: receipt.canonicalCaseId });
    await caseCard.getByRole('button', { name: 'Xem bằng chứng và xử lý' }).click();
    const button = name => adminPage.getByRole('button', { name, exact: true });
    const confirmAdmin = async action => {
      await adminPage.getByRole('checkbox', { name: /Tôi đã kiểm tra đầy đủ/ }).check();
      const [response] = await Promise.all([
        adminPage.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/admin/finance/disputes/${receipt.canonicalCaseId}/resolve`),
        button('Xác nhận gửi máy chủ').click(),
      ]);
      expect(response.ok()).toBe(true);
      expect(response.request().postDataJSON().action).toBe(action);
    };
    await button('Nhận thụ lý hồ sơ').click();
    await confirmAdmin('assign');
    await expect(button('Xem lại phán quyết ban đầu')).toBeVisible();
    await adminPage.getByLabel(/Kết quả phán quyết/).selectOption('release');
    await adminPage.getByLabel(/Lý do . căn cứ phán quyết/).fill('Đối chiếu hồ sơ xác nhận buổi học đã hoàn thành theo thỏa thuận.');
    await button('Xem lại phán quyết ban đầu').click();
    await confirmAdmin('initial');
    await assertHeld();
    expect(await hasAppealHold()).toBe(true);

    const openDecision = async actor => {
      await actor.page.goto('/appeals');
      const [response] = await Promise.all([
        actor.page.waitForResponse(r => new URL(r.url()).pathname === `/api/appeals/${receipt.canonicalCaseId}`),
        actor.page.getByRole('button', { name: 'Xem chi tiết & phán quyết', exact: true }).first().click(),
      ]);
      expect(response.status()).toBe(200);
      return response.json();
    };
    for (const [index, actor] of [learner, tutor].entries()) {
      const detail = await openDecision(actor);
      expect(detail.id).toBe(receipt.canonicalCaseId);
      await actor.page.getByRole('button', { name: 'Chấp nhận phán quyết hiện hành', exact: true }).click();
      await actor.page.getByRole('checkbox', { name: /Tôi đã xem kỹ phán quyết hiện hành/ }).check();
      const [response] = await Promise.all([
        actor.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/appeals/${receipt.canonicalCaseId}/decision/accept`),
        actor.page.getByRole('button', { name: 'Xác nhận chấp nhận', exact: true }).click(),
      ]);
      expect(response.ok()).toBe(true);
      await assertHeld();
      if (index === 0) expect(await hasAppealHold()).toBe(true);
    }
    const final = await openDecision(learner);
    expect(final.status).toBe('finalized');
    expect(final.decisionAcceptance.finalizedByAgreement).toBe(true);
    expect([...final.decisionAcceptance.acceptedRoles].sort()).toEqual(['learner', 'tutor']);
    expect(await hasAppealHold()).toBe(false);

    // Agreement alone does not settle incomplete class obligations.
    await clock.freeze(closeoutFn, new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000));
    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [requestId])).rows[0].marked).toBe(false);
    await clock.freeze(settleFn, new Date(windows.at(-1).deadline_at.getTime() + 72 * 3_600_000));
    expect(await settle()).toBeNull();
    await assertHeld();

    for (const window of windows.slice(1)) {
      await clock.freeze(confirmFn, new Date(window.opens_at.getTime() + 1));
      const result = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
        operationId: randomUUID(), expectedRevision: window.revision, decision: 'approve',
        assessment: 'Buổi học hoàn thành đúng lịch và đầy đủ nội dung đã thỏa thuận.',
        tutorOnTime: true, tutorTaughtFullDuration: true,
      }, 200);
      expect(result.status).toBe('completed');
    }
    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
    await clock.freeze(closeoutFn, closeout);
    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [requestId])).rows[0].marked).toBe(true);
    const deadline = closeout.getTime() + 24 * 3_600_000;
    const { rows: [recordedCloseout] } = await db.query(
      'SELECT closed_at FROM tnm_private.class_financial_closeouts WHERE request_id=$1', [requestId],
    );
    expect(recordedCloseout.closed_at.getTime()).toBe(closeout.getTime());

    // A recorded operation can still replay at the class-wide deadline.
    await clock.freeze(appealFn, new Date(deadline));
    const originalRequest = opened.request().postDataJSON();
    expect(await post(learner, appealPath, originalRequest, 201)).toEqual(receipt);
    const { rows: [firstWindow] } = await db.query(
      'SELECT revision FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [first.lesson_id],
    );
    const decidedCaseAttempt = await post(learner, appealPath, {
      ...originalRequest, operationId: randomUUID(), expectedRevision: firstWindow.revision,
    }, 409);
    expect(decidedCaseAttempt.code).toBe('FINANCIAL_STATE_CONFLICT');
    const lateClassPath = `/api/lessons/${late.lesson_id}/disputes`;
    const { rows: [updatedWindow] } = await db.query(
      'SELECT revision FROM tnm_private.lesson_completion_windows WHERE lesson_id=$1', [late.lesson_id],
    );
    const lateRequest = {
      operationId: randomUUID(), expectedRevision: updatedWindow.revision,
      reason: 'Phản ánh mới ở thời điểm kết thúc cửa sổ khiếu nại của lớp.',
    };
    const staleClassRequest = await post(learner, lateClassPath, {
      ...lateRequest, operationId: randomUUID(), expectedRevision: updatedWindow.revision + 1,
    }, 409);
    expect(staleClassRequest.code).toBe('FINANCIAL_STATE_CONFLICT');

    // The late but otherwise valid new dispute cannot write a case, receipt or ledger entry.
    const lateClassDispute = await post(learner, lateClassPath, lateRequest, 409);
    expect(lateClassDispute.code).toBe('DISPUTE_WINDOW_CLOSED');
    await clock.freeze(appealFn, new Date(deadline + 1));
    const genericOperationId = randomUUID();
    const lateGenericAppeal = await post(tutor, '/api/appeals', {
      operationId: genericOperationId, issueId: late.lesson_id, expectedRevision: updatedWindow.revision,
      kind: 'teaching_outcome', reason: 'other', content: lateRequest.reason, truthful: true,
    }, 409);
    expect(lateGenericAppeal.code).toBe('DISPUTE_WINDOW_CLOSED');
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.class_appeal_cases WHERE request_id=$1', [requestId])).rows[0].n).toBe(1);
    expect((await db.query('SELECT count(*)::int AS n FROM public.core_api_mutation_receipts WHERE operation_id=ANY($1::uuid[])',
      [[lateRequest.operationId, genericOperationId]])).rows[0].n).toBe(0);
    await assertHeld();

    // A finalized appeal permits settlement once all class obligations are met,
    // without waiting for the ordinary 24-hour closeout window.
    const settlementTime = new Date(closeout.getTime() + 1000);
    await clock.freeze(settleFn, settlementTime);
    await db.query(`ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementTime.toISOString()}'`);
    defaultChanged = true;
    const tx = await settle();
    await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
    defaultChanged = false;
    expect(tx).toBeTruthy();
    expect(await settle()).toBe(tx);
    await clock.freeze(settleFn, new Date(deadline));
    expect(await settle()).toBe(tx);
    await clock.freeze(settleFn, new Date(deadline + 1));
    expect(await settle()).toBe(tx);
    const { rows: [transaction] } = await db.query(`SELECT t.status,t.transaction_type,count(e.id)::int AS entries,
      coalesce(sum(e.amount_exact),0)::text AS exact_sum,coalesce(sum(e.amount_minor),0)::text AS minor_sum
      FROM public.ledger_transactions t JOIN public.ledger_entries e ON e.transaction_id=t.id
      WHERE t.id=$1 GROUP BY t.id`, [tx]);
    expect(transaction).toMatchObject({ status: 'posted', transaction_type: 'class_settlement', minor_sum: '0' });
    expect(Number(transaction.exact_sum)).toBe(0);
    expect(transaction.entries).toBeGreaterThanOrEqual(2);
    const { rows: [single] } = await db.query(`SELECT count(*)::int AS n FROM public.ledger_transactions
      WHERE reference_type='class_financial_closeout' AND reference_id=$1 AND transaction_type='class_settlement' AND status='posted'`, [requestId]);
    expect(single.n).toBe(1);
    const { rows: [entry] } = await db.query(`SELECT sum(e.amount_minor)::text AS amount FROM public.ledger_entries e
      JOIN public.financial_accounts a ON a.id=e.financial_account_id
      WHERE e.transaction_id=$1 AND a.owner_user_id=$2 AND a.account_type='user_available'`, [tx, tutor.id]);
    expect(entry.amount).toBe(expectedTutor.toString());
    const earningsAfter = await get(tutor, '/api/wallet/me/earnings');
    expect(BigInt(earningsAfter.settledEarningsMinor) - BigInt(earningsBefore.settledEarningsMinor)).toBe(expectedTutor);
    const { rows: [drift] } = await db.query(`SELECT count(*) FILTER (WHERE exact_sum<>0 OR minor_sum<>0 OR entries<2)::int AS bad
      FROM (SELECT t.id,coalesce(sum(e.amount_exact),0) AS exact_sum,coalesce(sum(e.amount_minor),0) AS minor_sum,count(e.id) AS entries
        FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id
        WHERE t.status='posted' GROUP BY t.id) posted`);
    expect(drift.bad).toBe(0);
    expect(pageErrors).toEqual([]);
    settledCourse = { requestId, admin };
  } finally {
    if (defaultChanged) await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
    await clock.restore();
    await learner.page.clock.setFixedTime(new Date()).catch(() => {});
  }
});

test('FIN-21: settled course reward review is audited once without creating a draw or cash movement', { timeout: 60_000 }, async () => {
  expect(settledCourse, 'The prior closeout must complete before reviewing this same course').toBeTruthy();
  const { requestId, admin } = settledCourse;
  const path = `/api/admin/tutor-rewards/tutors/${tutor.id}/courses/${requestId}/decisions`;
  const snapshot = async () => (await db.query(`SELECT
    (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.cycle_id),'[]'::jsonb) FROM tnm_private.tutor_rewards_draws d) AS draws,
    (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.cycle_id),'[]'::jsonb) FROM tnm_private.tutor_rewards_funding f) AS funding,
    (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.cycle_id),'[]'::jsonb) FROM tnm_private.tutor_rewards_closeouts c) AS closeouts,
    (SELECT coalesce(jsonb_agg(jsonb_build_array(t.id,t.status,t.transaction_type) ORDER BY t.id),'[]'::jsonb)
       FROM public.ledger_transactions t) AS ledger`)).rows[0];
  const before = await snapshot();
  const operation = { operationId: randomUUID(), state: 'hold',
    reason: 'Tạm giữ lớp để đối chiếu chứng từ phí nền tảng đã quyết toán.',
    evidence: 'FIN-21-COURSE-FEE-REVIEW' };
  const wrongActor = { ...operation, operationId: randomUUID() };
  const wrongCourse = { ...operation, operationId: randomUUID() };
  await post(tutor, path, wrongActor, 403);
  await post(admin, `/api/admin/tutor-rewards/tutors/${tutor.id}/courses/${randomUUID()}/decisions`, wrongCourse, 404);
  const first = await post(admin, path, operation, 200);
  const replay = await post(admin, path, operation, 200);
  expect(first.state).toBe('hold');
  expect(first.decisionId).toBeTruthy();
  expect(replay).toEqual(first);
  await post(admin, path, { ...operation, state: 'cleared' }, 409);

  const { rows: decisions } = await db.query(`SELECT id,operation_id,tutor_user_id,request_id,actor_user_id,state,reason,evidence_reference
    FROM tnm_private.tutor_rewards_course_decisions WHERE request_id=$1 OR operation_id=ANY($2::uuid[])`,
  [requestId, [operation.operationId, wrongActor.operationId, wrongCourse.operationId]]);
  expect(decisions).toHaveLength(1);
  expect(decisions[0]).toMatchObject({ id: first.decisionId, operation_id: operation.operationId,
    tutor_user_id: tutor.id, request_id: requestId, actor_user_id: admin.id, state: operation.state,
    reason: operation.reason, evidence_reference: operation.evidence });
  const { rows: audits } = await db.query(`SELECT actor_user_id,action,entity_type,entity_id,metadata
    FROM public.audit_logs WHERE action='tutor_rewards.course_evidence'
      AND (entity_id=$1 OR metadata->>'operationId'=ANY($2::text[]))`,
  [requestId, [operation.operationId, wrongActor.operationId, wrongCourse.operationId]]);
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({ actor_user_id: admin.id, action: 'tutor_rewards.course_evidence',
    entity_type: 'tutoring_requests', entity_id: requestId });
  expect(audits[0].metadata).toEqual({ operationId: operation.operationId, decisionId: first.decisionId,
    state: operation.state, tutorAccountId: tutor.id, reason: operation.reason, evidenceReference: operation.evidence });
  expect(await snapshot()).toEqual(before);
});
