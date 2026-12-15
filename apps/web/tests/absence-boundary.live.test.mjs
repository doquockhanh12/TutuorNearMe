import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { expect } from '@playwright/test';
import * as fixture from './v4/s4-e07-fixture.mjs';

const commandFn = 'tnm_private.lesson_absence_notice_command(uuid,uuid,text,uuid,jsonb)';
const workerFn = 'tnm_private.expire_next_lesson_absence()';
const day = 24 * 60 * 60 * 1000;

test('DV-19/20 and LES-18: both participants at and after the absence cutoff', { timeout: 300_000 }, async () => {
  await fixture.prepare();
  const { db, learner, tutor, total, create, approve, deposit, expectBound, launchedOfferings, pathFor, post, get } = fixture;
  const clock = fixture.createClockFreezer();
  const courses = [];
  const panel = actor => actor.page.getByRole('region', { name: 'Báo vắng buổi học', exact: true });
  const base = lesson => `/api/lessons/${lesson}/absence-notices`;
  const list = (actor, lesson) => get(actor, base(lesson));

  const snapshot = async requestId => {
    const { rows } = await db.query(`SELECT l.id,l.request_id,l.starts_at,l.ends_at,l.status,l.confirmed_schedule_slot_id,
      w.original_ordinal,s.status AS slot_status,s.learner_id,s.tutor_id,
      a.escrow_id,a.amount_minor::text AS amount_minor,o.status AS escrow_status,o.final_transaction_id
      FROM public.lessons l JOIN tnm_private.lesson_completion_windows w ON w.lesson_id=l.id
      JOIN public.confirmed_schedule_slots s ON s.id=l.confirmed_schedule_slot_id
      JOIN tnm_private.request_tuition_allocations a ON a.lesson_id=l.id AND a.request_id=l.request_id
      JOIN tnm_private.wallet_sandbox_operations o ON o.id=a.escrow_id
      WHERE l.request_id=$1 ORDER BY w.original_ordinal`, [requestId]);
    expect(rows).toHaveLength(4);
    return rows;
  };
  const assertCourse = async (course, cancelled = false) => {
    const current = await snapshot(course.id);
    for (let index = 0; index < current.length; index++) {
      const previous = course.before[index];
      const expected = index === 0 && cancelled ? { ...previous, status: 'cancelled', slot_status: 'cancelled' } : previous;
      expect(current[index]).toEqual(expected);
    }
    const reservation = (await db.query('SELECT status,session_count FROM tnm_private.request_tuition_reservations WHERE request_id=$1', [course.id])).rows;
    expect(reservation).toEqual([{ status: 'bound', session_count: 4 }]);
    expect((await db.query('SELECT count(*)::int AS n FROM tnm_private.class_appeal_cases WHERE request_id=$1', [course.id])).rows[0].n).toBe(0);
  };
  const openLesson = async (actor, course) => {
    const destination = actor === learner
      ? `/learner/classes/${course.id}?source=request&lesson=${course.lesson.id}`
      : `/tutor/classes/${course.id}`;
    await actor.page.goto(destination);
    await expect(panel(actor)).toHaveAttribute('data-absence-panel', 'true');
    await expect(panel(actor)).toHaveAttribute('data-absence-lesson-status', 'scheduled');
    await expect(panel(actor).getByRole('link', { name: /Kháng cáo/ })).toHaveCount(0);
  };
  const uiAction = async (actor, lessonId, button, suffix = '', expected = 200) => {
    const [response] = await Promise.all([
      actor.page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${base(lessonId)}${suffix}`),
      panel(actor).getByRole('button', { name: button, exact: true }).click(),
    ]);
    expect(response.status()).toBe(expected);
    return response.json();
  };

  try {
    await deposit(Number(total) * 4, learner.id);
    for (const [index, offering] of launchedOfferings.entries()) {
      const id = await create(offering, `Kiểm tra báo vắng và lịch học của lớp ${index + 1}.`);
      await approve(id);
      await post(learner, pathFor(id, 'fund'), { operationId: randomUUID() }, 200);
      const bound = await expectBound(id);
      const before = await snapshot(id);
      courses.push({ id, lesson: bound.lessons[0], before });
    }
    expect(courses).toHaveLength(4);
    const cutoff = course => new Date(course.lesson.starts_at.getTime() - day);
    const timelyCourses = courses.slice(0, 2).sort((a, b) => cutoff(a) - cutoff(b));
    const earliest = Math.min(...courses.map(course => cutoff(course).getTime()));
    // Freeze only the isolated worker before all cutoffs, so it cannot race the exact-boundary assertions.
    await clock.freeze(workerFn, new Date(earliest - day));
    for (const actor of [learner, tutor]) {
      const { rows: [session] } = await db.query('SELECT expires_at FROM tnm_private.account_session_contexts WHERE context_id=$1 AND account_id=$2',
        [actor.headers['X-Account-Context'], actor.id]);
      expect(session.expires_at.getTime()).toBeGreaterThan(Math.max(...courses.map(course => cutoff(course).getTime() + 1)));
    }

    // At exactly the cutoff each role can report, the other can decline, and the owner can withdraw.
    for (const [index, owner] of [learner, tutor].entries()) {
      const other = owner === learner ? tutor : learner;
      const course = timelyCourses[index], atCutoff = cutoff(course);
      await clock.freeze(commandFn, atCutoff);
      await owner.page.clock.setFixedTime(atCutoff);
      await other.page.clock.setFixedTime(atCutoff);
      await openLesson(owner, course);
      await panel(owner).getByRole('button', { name: 'Báo vắng', exact: true }).click();
      await panel(owner).getByLabel('Lý do báo vắng').fill('Có việc đột xuất cần báo trước cho buổi học.');
      const reported = await uiAction(owner, course.lesson.id, 'Gửi báo vắng', '', 201);
      const notice = reported.notices.find(item => item.actorRole === (owner === learner ? 'learner' : 'tutor'));
      expect(reported).toMatchObject({ lessonStatus: 'scheduled', cancellationStatus: 'pending' });
      expect(notice).toMatchObject({ isTimely: true, status: 'reported', revision: 1 });
      expect(Date.parse(notice.serverReportedAt)).toBe(atCutoff.getTime());
      await assertCourse(course);
      await post(other, `${base(course.lesson.id)}/${notice.noticeId}/withdraw`,
        { operationId: randomUUID(), expectedRevision: notice.revision }, 403);

      await openLesson(other, course);
      await expect(panel(other)).toHaveAttribute('data-absence-cancellation-status', 'pending');
      await panel(other).getByRole('button', { name: 'Không đồng ý', exact: true }).click();
      const replied = await uiAction(other, course.lesson.id, 'Xác nhận không đồng ý', `/${notice.noticeId}/respond`);
      const afterReply = replied.notices.find(item => item.noticeId === notice.noticeId);
      expect(replied).toMatchObject({ lessonStatus: 'scheduled', cancellationStatus: 'pending' });
      expect(afterReply.response.agreed).toBe(false);
      await assertCourse(course);

      await owner.page.reload();
      await expect(panel(owner)).toHaveAttribute('data-absence-cancellation-status', 'pending');
      await panel(owner).getByRole('button', { name: 'Thu hồi báo vắng', exact: true }).click();
      const withdrawn = await uiAction(owner, course.lesson.id, 'Xác nhận thu hồi', `/${notice.noticeId}/withdraw`);
      expect(withdrawn).toMatchObject({ lessonStatus: 'scheduled', cancellationStatus: 'none' });
      expect(withdrawn.notices.find(item => item.noticeId === notice.noticeId).status).toBe('withdrawn');
      await assertCourse(course);
      await other.page.reload();
      await expect(panel(other).getByText(/Đã rút|Đã thu hồi/).first()).toBeVisible();
      const persisted = await list(other, course.lesson.id);
      expect(persisted.notices.find(item => item.noticeId === notice.noticeId)).toMatchObject({ status: 'withdrawn', response: { agreed: false } });
    }

    // The earlier Learner withdrawal and two more on a different class use the
    // same account/role window. A fourth attempt leaves the notice pending.
    const quotaCourse = timelyCourses[1], quotaCutoff = cutoff(quotaCourse);
    await clock.freeze(commandFn, quotaCutoff);
    const quotaRows = async () => (await db.query(`SELECT opened_at,ends_at,timezone,withdrawals
      FROM tnm_private.absence_withdrawal_windows WHERE account_id=$1 AND role='learner' ORDER BY opened_at`, [learner.id])).rows;
    const firstWindow = await quotaRows();
    expect(firstWindow).toHaveLength(1);
    expect(firstWindow[0].withdrawals).toBe(1);
    expect(firstWindow[0].opened_at.getTime()).toBe(cutoff(timelyCourses[0]).getTime());
    expect(firstWindow[0].timezone).toBe('Asia/Ho_Chi_Minh');
    for (const count of [2, 3]) {
      const report = await post(learner, base(quotaCourse.lesson.id), {
        operationId: randomUUID(), reasonCode: 'other', note: `Kiểm tra hạn mức thu hồi lần ${count}.`,
      }, 201);
      const notice = report.notices.find(item => item.actorRole === 'learner' && item.status === 'reported');
      expect(report).toMatchObject({ lessonStatus: 'scheduled', cancellationStatus: 'pending' });
      const body = { operationId: randomUUID(), expectedRevision: notice.revision };
      const path = `${base(quotaCourse.lesson.id)}/${notice.noticeId}/withdraw`;
      const withdrawn = await post(learner, path, body, 200);
      expect(withdrawn.withdrawal.quota.withdrawals).toBe(count);
      expect(await post(learner, path, body, 200)).toEqual(withdrawn);
      expect((await quotaRows())[0].withdrawals).toBe(count);
      await assertCourse(quotaCourse);
    }
    const fourthReport = await post(learner, base(quotaCourse.lesson.id), {
      operationId: randomUUID(), reasonCode: 'other', note: 'Kiểm tra giới hạn thu hồi lần thứ tư.',
    }, 201);
    const fourthNotice = fourthReport.notices.find(item => item.actorRole === 'learner' && item.status === 'reported');
    const rejectedOperation = randomUUID();
    const fourth = await post(learner, `${base(quotaCourse.lesson.id)}/${fourthNotice.noticeId}/withdraw`,
      { operationId: rejectedOperation, expectedRevision: fourthNotice.revision }, 409);
    expect(fourth.code).toBe('ABSENCE_WITHDRAWAL_LIMIT_REACHED');
    const windowAfter = await quotaRows();
    expect(windowAfter).toHaveLength(1);
    expect(windowAfter[0]).toEqual({ ...firstWindow[0], withdrawals: 3 });
    expect((await db.query('SELECT count(*)::int AS n FROM public.core_api_mutation_receipts WHERE actor_user_id=$1 AND operation_id=$2',
      [learner.id, rejectedOperation])).rows[0].n).toBe(0);
    expect((await list(learner, quotaCourse.lesson.id))).toMatchObject({ lessonStatus: 'scheduled', cancellationStatus: 'pending' });
    await assertCourse(quotaCourse);

    // The Tutor can explicitly agree to this timely pending Learner notice.
    // Agreement cancels immediately, releases the shared slot and does not post funds.
    await tutor.page.clock.setFixedTime(quotaCutoff);
    await openLesson(tutor, quotaCourse);
    await expect(panel(tutor)).toHaveAttribute('data-absence-cancellation-status', 'pending');
    await expect(panel(tutor).locator(`[data-notice-id="${fourthNotice.noticeId}"]`)).toHaveCount(1);
    await panel(tutor).getByRole('button', { name: 'Đồng ý nghỉ & hủy buổi', exact: true }).click();
    const accepted = await uiAction(tutor, quotaCourse.lesson.id, 'Xác nhận đồng ý & hủy buổi', `/${fourthNotice.noticeId}/respond`);
    expect(accepted).toMatchObject({ lessonStatus: 'cancelled', cancellationStatus: 'cancelled' });
    expect(accepted.notices.find(item => item.noticeId === fourthNotice.noticeId).response.agreed).toBe(true);
    const noWithdraw = await post(learner, `${base(quotaCourse.lesson.id)}/${fourthNotice.noticeId}/withdraw`,
      { operationId: randomUUID(), expectedRevision: accepted.notices.find(item => item.noticeId === fourthNotice.noticeId).revision }, 409);
    expect(noWithdraw.code).toBe('LESSON_CANCELLED');
    await assertCourse(quotaCourse, true);
    expect((await db.query('SELECT reason FROM public.lesson_cancellations WHERE lesson_id=$1', [quotaCourse.lesson.id])).rows)
      .toEqual([{ reason: 'absence_agreed' }]);
    for (const actor of [learner, tutor]) {
      const lessons = await get(actor, `/api/lessons?requestId=${quotaCourse.id}&order=asc`);
      expect(lessons.data.find(row => row.id === quotaCourse.lesson.id)?.status).toBe('cancelled');
      expect((await list(actor, quotaCourse.lesson.id))).toMatchObject({ lessonStatus: 'cancelled', cancellationStatus: 'cancelled' });
    }
    // A request route selects the next active lesson after cancellation. Open the
    // exact lesson route before reloading so this checks the cancelled session.
    await tutor.page.goto(`/tutor/classes/${quotaCourse.lesson.id}`);
    await expect(panel(tutor).locator(`[data-notice-id="${fourthNotice.noticeId}"]`)).toHaveCount(1);
    const [reloadedNotices] = await Promise.all([
      tutor.page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === base(quotaCourse.lesson.id)),
      tutor.page.reload(),
    ]);
    expect(reloadedNotices.status()).toBe(200);
    expect(await reloadedNotices.json()).toMatchObject({ lessonId: quotaCourse.lesson.id, lessonStatus: 'cancelled', cancellationStatus: 'cancelled' });
    await expect(panel(tutor)).toHaveAttribute('data-absence-lesson-status', 'cancelled');
    await expect(panel(tutor)).toHaveAttribute('data-absence-cancellation-status', 'cancelled');
    await expect(panel(tutor).locator(`[data-notice-id="${fourthNotice.noticeId}"]`)).toHaveCount(1);
    await expect(panel(tutor).getByRole('link', { name: /Kháng cáo/ })).toHaveAttribute('href', '/appeals');

    // The real CSRF endpoint allows 30 requests per minute. Let its window
    // expire before the remaining writes; never retry an absence mutation.
    for (const actor of [learner, tutor]) {
      const { rows: [session] } = await db.query('SELECT expires_at FROM tnm_private.account_session_contexts WHERE context_id=$1 AND account_id=$2',
        [actor.headers['X-Account-Context'], actor.id]);
      expect(session.expires_at.getTime()).toBeGreaterThan(Date.now() + 65_000);
    }
    await delay(61_000);

    // A timely notice without agreement stays reserved through the cutoff,
    // then the real expiry worker cancels it once the cutoff has passed.
    const expiring = timelyCourses[0], atExpiry = cutoff(expiring);
    await clock.freeze(commandFn, atExpiry);
    const pending = await post(learner, base(expiring.lesson.id), {
      operationId: randomUUID(), reasonCode: 'other', note: 'Báo vắng đúng hạn chờ phản hồi.',
    }, 201);
    expect(pending).toMatchObject({ lessonStatus: 'scheduled', cancellationStatus: 'pending' });
    expect(pending.notices.find(item => item.status === 'reported')).toMatchObject({ isTimely: true });
    await assertCourse(expiring);
    await clock.freeze(workerFn, new Date(atExpiry.getTime() + 1));
    await db.query('SELECT tnm_private.expire_next_lesson_absence()');
    await expect.poll(async () => (await list(learner, expiring.lesson.id)).cancellationStatus).toBe('cancelled');
    await assertCourse(expiring, true);
    const cancellation = (await db.query('SELECT reason FROM public.lesson_cancellations WHERE lesson_id=$1', [expiring.lesson.id])).rows;
    expect(cancellation).toEqual([{ reason: 'absence_withdrawal_deadline' }]);
    await clock.freeze(workerFn, new Date(earliest - day));

    // One millisecond after the cutoff immediately cancels and cannot be withdrawn, for both roles.
    for (const [index, owner] of [learner, tutor].entries()) {
      const course = courses[index + 2], afterCutoff = new Date(cutoff(course).getTime() + 1);
      await clock.freeze(commandFn, afterCutoff);
      const result = await post(owner, base(course.lesson.id), { operationId: randomUUID(), reasonCode: 'other', note: 'Báo vắng sau mốc thu hồi.' }, 201);
      const notice = result.notices.find(item => item.actorRole === (owner === learner ? 'learner' : 'tutor'));
      expect(result).toMatchObject({ lessonStatus: 'cancelled', cancellationStatus: 'cancelled' });
      expect(notice).toMatchObject({ isTimely: false, status: 'reported' });
      expect(Date.parse(notice.serverReportedAt)).toBe(afterCutoff.getTime());
      await assertCourse(course, true);
      const rejected = await post(owner, `${base(course.lesson.id)}/${notice.noticeId}/withdraw`,
        { operationId: randomUUID(), expectedRevision: notice.revision }, 409);
      expect(rejected.code).toBe('LESSON_CANCELLED');
      const persisted = await list(owner, course.lesson.id);
      expect(persisted).toMatchObject({ lessonStatus: 'cancelled', cancellationStatus: 'cancelled' });
      expect(persisted.notices.find(item => item.noticeId === notice.noticeId).status).toBe('reported');
      await assertCourse(course, true);
    }
    expect(fixture.pageErrors).toEqual([]);
  } finally {
    await clock.restore();
    for (const actor of [learner, tutor]) await actor.page.clock.setFixedTime(new Date()).catch(() => {});
  }
});
