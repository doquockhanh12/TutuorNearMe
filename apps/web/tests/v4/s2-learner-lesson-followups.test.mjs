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

async function withLesson(run, { clock = inWindow, stage = awaiting, owned = true, upcoming = false,
  needsAnswers = false, reviewWithoutReport = false } = {}) {
  const browser = await browserFixture();
  try {
    const { page, context, pageErrors } = await scenario(browser, { role: 'learner' });
    const reads = [];
    const posts = [];
    const teachingOutcome = { outcome: null, recordedAt: null, assessment: null, rating: null,
      tutorOnTime: null, tutorTaughtFullDuration: null, attendanceQuestionsRequired: needsAnswers };
    const hasReport = !reviewWithoutReport && !upcoming;
    const completion = { lessonId, status: stage, report: hasReport ? report : null,
      submittedAt: hasReport ? opens : null, evidence: [], assessment: null, dispute: null,
      escrow: { id: escrowId, amount_minor: '180000', status: 'held' },
      financialWindow: stage === confirmed ? { classTeachingEndedAt: opens, disputeDeadline: deadline } : null,
      completionWindow: { opensAt: opens, deadlineAt: deadline, groupLessonIds: [lessonId], revision },
      canonicalAppeal: null, teachingOutcome, attendance: null };
    let notice = null;
    let review = null;
    const reviewReceipts = new Map();
    const absenceApi = `${lessonApi}/absence-notices`;
    const openingTime = upcoming ? '2026-12-10T03:00:00.000Z' : '2026-12-09T03:00:00.000Z';
    const endingTime = upcoming ? '2026-12-10T03:45:00.000Z' : end;
    const lesson = () => ({ id: lessonId, request_id: requestId, ...subject, ...participants, ...tutor,
      starts_at: openingTime, ends_at: endingTime, fee_per_session_minor: '180000', format: 'online',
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
        if (path === `${lessonApi}/completion`) return reply(completion);
        if (path === `${lessonApi}/no-show`) return reply({ lessonId, requestId, decisions: [], appeals: [] });
        if (path === absenceApi) return reply({ lessonId, lessonStatus: 'scheduled',
          cancellationStatus: notice ? 'pending' : 'none', notices: notice ? [notice] : [] });
        if (path === '/api/appeals/issues') return reply(list(url.searchParams.get('lessonId') === lessonId
          ? [{ id: lessonId, lessonId, requestId, category: 'teaching_outcome', expectedRevision: revision,
            completionOpensAt: opens, completionDeadlineAt: deadline, classAppealDeadlineAt: null }] : []));
        if (path === '/api/appeals') return reply(list([]));
        return route.fallback();
      }
      const body = request.postDataJSON();
      if (path !== `${lessonApi}/review` && path !== `${lessonApi}/completion-review` && path !== `${lessonApi}/disputes` && path !== absenceApi && path !== '/api/appeals') return route.fallback();
      posts.push({ path, body, csrf: request.headers()['x-csrf-token'] });
      if (!owned) return reply({ statusCode: 404, message: 'Lesson not found' }, 404);
      if (path === `${lessonApi}/review`) {
        const fingerprint = JSON.stringify({ rating: body.rating, comment: body.comment });
        const receipt = reviewReceipts.get(body.operationId);
        if (receipt && receipt.fingerprint !== fingerprint) return reply({ statusCode: 409, code: 'AUTH_OPERATION_CONFLICT' }, 409);
        if (receipt) return reply(receipt.review, 201);
        review = { id: review?.id || appealId, lesson_id: lessonId, rating: body.rating,
          comment: body.comment?.trim() || null, created_at: opens, moderation_status: 'pending' };
        reviewReceipts.set(body.operationId, { fingerprint, review });
        return reply(review, 201);
      }
      if (path === absenceApi) {
        if (Date.parse(clock) > Date.parse(endingTime)) return reply({ statusCode: 409, code: 'ABSENCE_REPORT_WINDOW_CLOSED' }, 409);
        notice = { noticeId: appealId, actorRole: 'learner', serverReportedAt: clock, isTimely: true,
          reasonCode: body.reasonCode, note: body.note, evidenceRefs: [], revision: 1,
          status: 'reported', response: null, withdrawnAt: null };
        return reply({ lessonId, lessonStatus: 'scheduled', cancellationStatus: 'pending', notices: [notice] }, 201);
      }
      if (body.expectedRevision !== revision) return reply({ statusCode: 400, message: 'Completion window revision is required' }, 400);
      if (Date.parse(clock) >= Date.parse(deadline)) return reply({ statusCode: 409, code: 'DISPUTE_WINDOW_CLOSED' }, 409);
      if (body.decision === 'approve' || body.decision === 'decline') {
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

test('LRN-33 LRN-34 desktop has no assessment, rating or dispute action for an unrelated lesson', { timeout: 15_000 }, async () => {
  await withLesson(async ({ page, posts, reads }) => {
    await page.goto(classPath);
    await expect(page.getByRole('heading', { name: 'Không tìm thấy lớp học' })).toBeVisible();
    await expect(completionRegion(page)).toHaveCount(0);
    expect(reads.some(url => url.pathname === `${lessonApi}/completion`)).toBe(false);
    expect(posts).toEqual([]);
  }, { owned: false });
});

test('LRN-34 desktop class-derived completed lesson creates and updates its review', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, posts }) => {
    await page.goto(classPath);
    const review = page.getByRole('button', { name: 'Gửi đánh giá buổi học', exact: true });
    await expect(review).toBeVisible({ timeout: 2500 });
    await page.getByLabel('Nhận xét buổi học').fill(assessment);
    await review.click();
    await expect.poll(() => posts.filter(post => post.path === `${lessonApi}/review`)).toHaveLength(1);
    expect(posts[0]).toEqual({ path: `${lessonApi}/review`, csrf: 'fixture',
      body: { operationId, rating: 5, comment: assessment } });
    await page.getByLabel('Nhận xét buổi học').fill(`${assessment} Đã cập nhật.`);
    await review.click();
    await expect.poll(() => posts.filter(post => post.path === `${lessonApi}/review`)).toHaveLength(2);
    const reviews = posts.filter(post => post.path === `${lessonApi}/review`);
    expect(reviews[0].body.operationId).not.toBe(reviews[1].body.operationId);
    expect(reviews[1].body.comment).toBe(`${assessment} Đã cập nhật.`);
  }, { stage: confirmed });
});

test('LRN-35 desktop keeps upcoming absence notice separate from the teaching appeal', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, posts }) => {
    await page.goto(classPath);
    await expect(page.getByRole('link', { name: 'Gửi kháng cáo / khiếu nại' })).toHaveAttribute('href', '/appeals');
    const notice = page.getByRole('button', { name: 'Báo vắng', exact: true });
    await expect(notice).toBeVisible({ timeout: 2500 });
    await notice.click();
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'Gửi báo vắng' }) });
    await form.locator('textarea').fill(reason);
    await form.getByRole('button', { name: 'Gửi báo vắng' }).click();
    await expect.poll(() => posts).toEqual([{ path: `${lessonApi}/absence-notices`, csrf: 'fixture',
      body: { operationId, reasonCode: expect.any(String), note: reason } }]);
    await expect(page.getByRole('link', { name: 'Gửi kháng cáo / khiếu nại' })).toHaveAttribute('href', '/appeals');
  }, { clock: '2026-12-09T03:00:00.000Z', stage: 'scheduled', upcoming: true });
});

test('LRN-35 desktop carries the incident Lesson into a scoped canonical appeal lookup', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, reads, posts }) => {
    await page.goto(`${classPath}&action=incident&reason=${encodeURIComponent(reason)}`);
    await page.getByRole('link', { name: 'Gửi phản ánh tại Hỗ trợ & Kháng cáo' }).click();
    const target = page.getByTestId('appeal-target-context');
    await expect(target).toContainText(subject.disciplines.name);
    await expect(target).not.toContainText(lessonId);
    await expect.poll(() => reads.some(url => url.pathname === '/api/appeals/issues'
      && url.searchParams.get('lessonId') === lessonId), { timeout: 2500 }).toBe(true);
    expect(posts).toEqual([]);
  });
});

test('LRN-35 desktop routes an incident after the lesson ends to appeal instead of absence notice', { timeout: 20_000 }, async () => {
  await withLesson(async ({ page, posts }) => {
    await page.goto(`${classPath}&action=incident&reason=${encodeURIComponent(reason)}`);
    await expect(page.getByRole('button', { name: 'Báo vắng', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Gửi phản ánh tại Hỗ trợ & Kháng cáo' })).toBeVisible();
    expect(posts.filter(post => post.path === `${lessonApi}/absence-notices`)).toEqual([]);
  }, { clock: '2026-12-09T03:45:00.001Z', stage: confirmed });
});
