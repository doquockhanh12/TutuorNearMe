import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve, booking, create, createClockFreezer, db, deposit, expectBound, get, hold, ineligibleTutor,
  launchedOfferings, learner, openAdmin, pathFor, post, prepare, total, tutor,
} from './v4/s4-e07-fixture.mjs';

const intakeFn = 'tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)';
const isResponse = (path, method) => (response) => new URL(response.url()).pathname === path && response.request().method() === method;

test('TE-E06-02/04: a lesson appeal is visible to its parties and Admin and retains both responses under HOLD', { timeout: 240_000 }, async () => {
  await prepare();
  const admin = await openAdmin();
  const clock = createClockFreezer();
  try {
    await deposit(Number(total), learner.id);
    const requestId = await create(launchedOfferings[0], 'Kiểm tra kháng cáo buổi học và lịch sử phản hồi của hai bên.');
    await approve(requestId);
    await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
    await expectBound(requestId);
    const { rows: [window] } = await db.query(`SELECT lesson_id,opens_at FROM tnm_private.lesson_completion_windows
      WHERE request_id=$1 ORDER BY original_ordinal LIMIT 1`, [requestId]);
    const lessonId = window.lesson_id;
    const instant = new Date(window.opens_at.getTime() + 9000);
    await clock.freeze(intakeFn, instant);
    await learner.page.clock.setFixedTime(instant);
    await learner.page.goto('/requests');
    await learner.page.locator(`a[href^="/learner/classes/${requestId}?source=request"]`).first().click();
    await learner.page.waitForURL(url => url.pathname === `/learner/classes/${requestId}`);

    const initial = 'Buổi học bị gián đoạn và cần đối chiếu thời lượng đã thỏa thuận.';
    const tutorResponse = 'Gia sư bổ sung thời điểm kết nối lại để đối chiếu thời lượng buổi học.';
    const learnerResponse = 'Học viên bổ sung thời điểm gián đoạn đã trao đổi với gia sư.';
    const disputePath = `/api/lessons/${lessonId}/disputes`;
    const reason = learner.page.getByLabel(/Lý do tranh chấp . khiếu nại buổi học/);
    const absence = learner.page.getByRole('region', { name: 'Báo vắng buổi học' }).first();
    await expect(absence).toBeVisible();
    await expect(absence.getByLabel(/Lý do tranh chấp . khiếu nại buổi học/)).toHaveCount(0);
    await reason.fill(initial);
    const [opened] = await Promise.all([
      learner.page.waitForResponse(isResponse(disputePath, 'POST')),
      reason.locator('xpath=ancestor::form').getByRole('button', { name: /Tranh chấp|Khiếu nại/i }).click(),
    ]);
    expect(opened.status()).toBe(201);
    const { canonicalCaseId: caseId } = await opened.json();
    expect(caseId).toBeTruthy();
    await learner.page.clock.setFixedTime(new Date());
    const { rows: [classification] } = await db.query(`SELECT c.issue_kind,
      (SELECT count(*)::int FROM tnm_private.lesson_absence_notices n WHERE n.lesson_id=c.lesson_id) AS notices
      FROM tnm_private.class_appeal_cases c WHERE c.id=$1`, [caseId]);
    expect(classification).toEqual({ issue_kind: 'teaching_outcome', notices: 0 });

    const cardFor = (actor) => actor.page.locator(`[data-appeal-id="${caseId}"]`);
    await learner.page.goto('/appeals');
    await expect(cardFor(learner)).toBeVisible();
    await admin.page.goto('/admin/finance');
    const queue = admin.page.locator('article.finance-dispute-card').filter({ hasText: caseId });
    await expect(queue.getByText(initial, { exact: true })).toBeVisible();

    const assertHeld = async () => {
      const { rows: [state] } = await db.query(`SELECT o.status,o.final_transaction_id,
        tnm_private.lesson_settlement_has_appeal_hold($1,$2) AS appeal_hold
        FROM tnm_private.request_tuition_allocations a
        JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id WHERE a.request_id=$1 AND a.lesson_id=$2`, [requestId, lessonId]);
      expect(state).toEqual({ status: 'held', final_transaction_id: null, appeal_hold: true });
      expect((await booking(requestId)).ledger).toEqual([hold]);
    };
    await assertHeld();

    const detailPath = `/api/appeals/${caseId}`;
    const submitResponse = async (actor, content) => {
      await actor.page.goto('/appeals');
      const card = cardFor(actor);
      await card.getByRole('button', { name: 'Xem chi tiết & phán quyết' }).click();
      const form = card.locator('form').filter({ has: actor.page.getByRole('heading', { name: 'Bổ sung giải trình cho hồ sơ' }) });
      await form.getByRole('textbox', { name: 'Nội dung giải trình' }).fill(content);
      await form.getByRole('checkbox', { name: /^Tôi cam kết/ }).check();
      const [sent] = await Promise.all([
        actor.page.waitForResponse(isResponse(`${detailPath}/responses`, 'POST')),
        form.getByRole('button', { name: 'Gửi giải trình bổ sung' }).click(),
      ]);
      expect(sent.status()).toBe(201);
      expect(sent.request().postDataJSON()).toMatchObject({ canonicalAction: 'respond', truthful: true });
      expect(await sent.json()).toMatchObject({ canonicalCaseId: caseId });
    };
    await submitResponse(tutor, tutorResponse);
    await submitResponse(learner, learnerResponse);

    const detail = await get(learner, detailPath);
    const history = (rows) => rows.map(({ kind, actorRole, reason }) => ({ kind, actorRole, reason }));
    const expectedHistory = [
      { kind: 'initial', actorRole: 'learner', reason: initial },
      { kind: 'response', actorRole: 'tutor', reason: tutorResponse },
      { kind: 'response', actorRole: 'learner', reason: learnerResponse },
    ];
    expect(history(detail.submissions)).toEqual(expect.arrayContaining(expectedHistory));
    expect(detail.submissions).toHaveLength(expectedHistory.length);
    expect((await get(tutor, detailPath)).submissions).toEqual(detail.submissions);
    expect((await get(admin, `/api/admin/finance/disputes/${caseId}`)).canonicalAppeal.submissions).toEqual(detail.submissions);
    const record = cardFor(learner);
    await record.locator('summary').filter({ hasText: 'Diễn biến giải trình & xem xét lại (3)' }).click();
    await expect(record.getByText(tutorResponse, { exact: true })).toBeVisible();
    await expect(record.getByText(learnerResponse, { exact: true })).toBeVisible();

    const missing = await get(ineligibleTutor, detailPath, 404);
    expect(JSON.stringify(missing)).not.toContain(initial);
    expect((await get(ineligibleTutor, '/api/appeals')).data.some(row => row.id === caseId)).toBe(false);
    await post(ineligibleTutor, `${detailPath}/responses`, {
      operationId: randomUUID(), expectedRevision: detail.revision, canonicalAction: 'respond', truthful: true,
      content: 'Một yêu cầu ngoài phạm vi hồ sơ không được phép thay đổi lịch sử.', evidenceIds: [],
    }, 404);
    await get(tutor, '/api/admin/finance/disputes', 403);
    expect((await get(learner, detailPath)).submissions).toEqual(detail.submissions);
    await assertHeld();
  } finally {
    await learner.page.clock.setFixedTime(new Date());
    await clock.restore();
  }
});
