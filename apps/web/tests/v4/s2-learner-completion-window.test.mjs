import test from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const learnerId = '10000000-0000-4000-8000-000000000001';
const classId = '78000000-0000-4000-8000-000000000001';
const requestId = '78000000-0000-4000-8000-000000000002';
const lessonId = '78000000-0000-4000-8000-000000000003';
const tutorId = '78000000-0000-4000-8000-000000000004';
const escrowId = '78000000-0000-4000-8000-000000000005';
const appealId = '78000000-0000-4000-8000-000000000006';
const end = '2026-12-09T03:45:00.000Z';
const opens = '2026-12-09T03:45:00.000Z';
const deadline = '2026-12-10T03:45:00.000Z';
const inWindow = '2026-12-10T03:44:59.999Z';
const revision = 3;
const assessment = 'Gia sư đã hướng dẫn và giải thích đầy đủ bài tập tổng hợp.';
const reason = 'Vui lòng xem lại kết quả được ghi cho buổi học tổng hợp.';
const report = 'Gia sư đã giải thích từng bước giải bài tập và kiểm tra lại kết quả.';
const classPath = `/learner/classes/${classId}?lesson=${lessonId}`;
const lessonApi = `/api/lessons/${lessonId}`;
const list = data => ({ data, meta: { page: 1, limit: 50, hasMore: false } });
const subject = { disciplines: { name: 'Đại số tổng hợp' } };
const participants = { tutor_id: tutorId, learner_id: learnerId };
const tutor = { tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: 'Gia sư đối chiếu' } } };
const awaiting = 'awaiting_learner_confirmation';
const confirmed = 'completion_confirmed';

async function withLesson(run, { clock = inWindow, stage = awaiting, owned = true,
  needsAnswers = false, reviewWithoutReport = false, windowOverride, outcomeOverride = null } = {}) {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'learner' });
    page.setDefaultTimeout(5500);
    const reads = [];
    const posts = [];
    const teachingOutcome = { outcome: outcomeOverride, recordedAt: null, assessment: null, rating: null,
      tutorOnTime: null, tutorTaughtFullDuration: null, attendanceQuestionsRequired: needsAnswers };
    const hasReport = !reviewWithoutReport;
    const completion = { lessonId, status: stage, report: hasReport ? report : null,
      submittedAt: hasReport ? opens : null, evidence: [], assessment: null, dispute: null,
      escrow: { id: escrowId, amount_minor: '180000', status: 'held' },
      financialWindow: stage === confirmed ? { classTeachingEndedAt: opens, disputeDeadline: deadline } : null,
      completionWindow: windowOverride === undefined ? { opensAt: opens, deadlineAt: deadline, groupLessonIds: [lessonId], revision } : windowOverride,
      canonicalAppeal: null, teachingOutcome, attendance: null };
    const lesson = () => ({ id: lessonId, request_id: requestId, ...subject, ...participants, ...tutor,
      starts_at: '2026-12-09T03:00:00.000Z', ends_at: end, fee_per_session_minor: '180000', format: 'online',
      status: teachingOutcome.outcome || (stage === confirmed ? 'completed' : 'scheduled') });
    await context.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      const reply = (json, status = 200) => route.fulfill({ json, status });
      if (request.method() === 'GET') {
        reads.push(url);
        if (path === `/api/classes/${classId}` || path === `/api/requests/${requestId}` || path.startsWith(lessonApi)) {
          if (!owned) return reply({ statusCode: 404, message: 'Lesson not found' }, 404);
        }
        if (path === `/api/classes/${classId}`) return reply({ id: classId, request_id: requestId,
          title: 'Lớp kiểm tra xác nhận và kháng cáo', ...subject, ...participants, status: 'matched',
          moderation_status: 'approved', format: 'online', feePerSessionMinor: '180000', session_minutes: 45 });
        if (path === `/api/requests/${requestId}`) return reply({ id: requestId, ...subject, ...participants, ...tutor,
          status: 'accepted', source_type: 'class_application', fee_per_session_minor: '180000' });
        if (path === '/api/lessons') return reply(list(owned ? [lesson()] : []));
        if (path === lessonApi) return reply(lesson());
        if (path === `${lessonApi}/completion` || path === `${lessonApi}/disputes`) return reply(completion);
        if (path === `${lessonApi}/no-show`) return reply({ lessonId, requestId, decisions: [], appeals: [] });
        if (path === '/api/appeals') return reply(list([]));
        return route.fallback();
      }
      const body = request.postDataJSON();
      if (path !== `${lessonApi}/completion-review` && path !== `${lessonApi}/disputes`) return route.fallback();
      posts.push({ path, body, csrf: request.headers()['x-csrf-token'] });
      if (!owned) return reply({ statusCode: 404, message: 'Lesson not found' }, 404);
      if (body.expectedRevision !== revision) return reply({ statusCode: 400, message: 'Completion window revision is required' }, 400);
      if (Date.parse(clock) >= Date.parse(deadline)) return reply({ statusCode: 409, code: 'DISPUTE_WINDOW_CLOSED' }, 409);
      if (body.decision === 'approve' || body.decision === 'decline') {
        if (Date.parse(clock) < Date.parse(opens)) return reply({ statusCode: 409, code: 'COMPLETION_WINDOW_UNAVAILABLE' }, 409);
        if (needsAnswers && body.decision === 'approve' && (typeof body.tutorOnTime !== 'boolean' || typeof body.tutorTaughtFullDuration !== 'boolean')) {
          return reply({ statusCode: 400, message: 'Both Learner attendance answers are required' }, 400);
        }
        const outcome = body.decision === 'approve' ? 'completed' : 'not_completed';
        Object.assign(teachingOutcome, { outcome, assessment: body.assessment, rating: body.rating ?? null, recordedAt: clock });
        return reply({ lessonId, status: outcome, recordedAt: clock, completionRevision: revision });
      }
      completion.canonicalAppeal = { id: appealId, lessonId, requestId, issueKind: 'teaching_outcome',
        status: 'queued', reason: body.reason || body.assessment, revision: 1 };
      return reply({ disputeId: appealId, status: 'queued', lessonId }, 201);
    });
    await page.clock.setFixedTime(new Date(clock));
    await run({ page, posts, reads });
    expect(pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
}

const completionRegion = page => page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
const submitCompletion = page => completionRegion(page).getByRole('button', { name: 'Xác nhận hoàn thành', exact: true });
const disputeButton = page => completionRegion(page).getByRole('button', { name: /Mở tranh chấp/ });
const operationId = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);

for (const [name, options, expected] of [
  ['before opening', { clock: '2026-12-09T03:44:59.999Z' }, 'Chưa đến thời gian xác nhận kết quả'],
  ['at opening', { clock: opens }, 'Đang chờ xác nhận kết quả buổi học'],
  ['before deadline', { clock: inWindow }, 'Đang chờ xác nhận kết quả buổi học'],
  ['at deadline', { clock: deadline }, 'Đang cập nhật kết quả buổi học'],
  ['missing window', { windowOverride: null }, 'Chưa có thông tin về thời hạn phản hồi'],
  ['invalid window', { windowOverride: { opensAt: deadline, deadlineAt: opens } }, 'Chưa có thông tin về thời hạn phản hồi'],
  ['completed outcome', { outcomeOverride: 'completed' }, 'Đã xác nhận hoàn thành'],
  ['not completed outcome', { outcomeOverride: 'not_completed' }, 'Đã ghi nhận chưa hoàn thành'],
]) {
  test(`completion status uses server window and outcome: ${name}`, { timeout: 20_000 }, async () => {
    await withLesson(async ({ page, posts }) => {
      await page.goto(classPath);
      const panel = completionRegion(page);
      await expect(panel.getByText(expected, { exact: true })).toBeVisible();
      if (!options.windowOverride && options.windowOverride !== null && !options.outcomeOverride) {
        await expect(panel).toContainText('10:45:00 9/12/2026 – 10:45:00 10/12/2026 (giờ Việt Nam)');
      }
      expect(posts).toEqual([]);
    }, { ...options, stage: 'scheduled', reviewWithoutReport: true });
  });
}

test('LRN-32 desktop uses the bound completion revision and persists assessment against only that lesson', { timeout: 25_000 }, async () => {
  await withLesson(async ({ page, posts }) => {
    await page.goto(classPath);
    const panel = completionRegion(page);
    await expect(panel).toContainText(report);
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(submitCompletion(page)).toBeDisabled();
    await panel.getByLabel('Đánh giá việc hoàn thành').fill(assessment);
    await panel.getByLabel('Điểm chất lượng (không bắt buộc)').selectOption('9');
    await panel.getByRole('checkbox').check();
    await submitCompletion(page).click();
    await expect.poll(() => posts).toEqual([{ path: `${lessonApi}/completion-review`, csrf: 'fixture',
      body: { decision: 'approve', assessment, rating: 9, expectedRevision: revision, operationId } }]);
    await expect(panel).toContainText(`${assessment} · 9 / 10`);
    await expect(panel).toContainText('Đang giữ');
    await page.reload();
    await expect(panel).toContainText(`${assessment} · 9 / 10`);
    await expect(submitCompletion(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Xem đánh giá lớp', exact: true })).toHaveCount(0);
    expect(posts).toHaveLength(1);
  });
});

test('LRN-32 desktop offers confirmation within the server completion window even without a Tutor report', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, posts }) => {
    await page.goto(classPath);
    const panel = completionRegion(page);
    await expect(panel).toBeVisible();
    await expect(submitCompletion(page)).toBeVisible({ timeout: 2500 });
    await panel.getByLabel('Đánh giá việc hoàn thành').fill(assessment);
    await panel.getByRole('checkbox').check();
    await expect(submitCompletion(page)).toBeDisabled();
    await panel.getByRole('group', { name: 'Gia sư có đi dạy đúng giờ không?' }).getByRole('radio', { name: 'Có', exact: true }).check();
    await panel.getByRole('group', { name: 'Gia sư có dạy đủ thời lượng buổi học không?' }).getByRole('radio', { name: 'Không', exact: true }).check();
    await submitCompletion(page).click();
    await expect.poll(() => posts).toEqual([{ path: `${lessonApi}/completion-review`, csrf: 'fixture',
      body: { decision: 'approve', assessment, expectedRevision: revision, tutorOnTime: true, tutorTaughtFullDuration: false, operationId } }]);
    await expect(panel).toContainText('Đã xác nhận hoàn thành');
    await expect(panel).toContainText('Đang giữ');
  }, { stage: 'scheduled', reviewWithoutReport: true, needsAnswers: true });
});

test('LRN-32 desktop sends a distinct teaching decline without opening a dispute', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, posts }) => {
    await page.goto(classPath);
    const panel = completionRegion(page);
    await panel.getByLabel('Đánh giá việc hoàn thành').fill(assessment);
    await panel.getByRole('button', { name: 'Xác nhận chưa hoàn thành' }).click();
    await expect.poll(() => posts).toEqual([{ path: `${lessonApi}/completion-review`, csrf: 'fixture',
      body: { decision: 'decline', assessment, expectedRevision: revision, operationId } }]);
    await expect(panel).toContainText('Đã ghi nhận chưa hoàn thành');
    await expect(panel).toContainText('Đang giữ');
  }, { stage: 'scheduled', reviewWithoutReport: true, needsAnswers: true });
});

test('LRN-33 desktop sends the eligible bound dispute revision one millisecond before cutoff', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, posts, reads }) => {
    await page.goto(classPath);
    const panel = completionRegion(page);
    await expect(panel).toContainText('Hạn tranh chấp');
    await panel.getByLabel(/^Lý do tranh chấp(?: \/ khiếu nại buổi học| trong thời hạn 24 giờ)$/).fill(reason);
    await disputeButton(page).click();
    await expect.poll(() => posts).toEqual([{ path: `${lessonApi}/disputes`, csrf: 'fixture',
      body: { reason, operationId, expectedRevision: revision } }]);
    await expect(panel).toContainText(/chờ.*xem xét/i);
    expect(reads.some(url => url.pathname === `${lessonApi}/disputes`)).toBe(true);
    await expect(panel).not.toContainText('Đã giải ngân');
  }, { stage: confirmed });
});

for (const clock of [deadline, '2026-12-10T03:45:00.001Z']) {
  test(`LRN-33 desktop does not offer the dispute at ${clock}`, { timeout: 20_000 }, async () => {
    await withLesson(async ({ page, posts }) => {
      await page.goto(classPath);
      await expect(completionRegion(page)).toContainText('Cửa sổ tranh chấp 24 giờ đã đóng');
      const action = disputeButton(page);
      const disputeReason = completionRegion(page).getByLabel(/^Lý do tranh chấp(?: \/ khiếu nại buổi học| trong thời hạn 24 giờ)$/);
      if (await disputeReason.isEditable().catch(() => false)) await disputeReason.fill(reason);
      await expect.poll(async () => !(await action.count()) || await action.isDisabled(), { timeout: 2500 }).toBe(true);
      await expect(completionRegion(page)).toContainText('Đang giữ');
      expect(posts).toEqual([]);
    }, { clock, stage: confirmed });
  });
}

test('LRN-33 desktop has no assessment, rating or dispute action for an unrelated lesson', { timeout: 15_000 }, async () => {
  await withLesson(async ({ page, posts, reads }) => {
    await page.goto(classPath);
    await expect(page.getByRole('heading', { name: 'Không tìm thấy lớp học' })).toBeVisible();
    await expect(completionRegion(page)).toHaveCount(0);
    expect(reads.some(url => url.pathname === `${lessonApi}/completion`)).toBe(false);
    expect(posts).toEqual([]);
  }, { owned: false });
});
