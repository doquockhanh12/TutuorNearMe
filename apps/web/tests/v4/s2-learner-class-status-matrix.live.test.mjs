import { randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { createDemoState, DOMAIN_STORAGE_KEY } from '../../src/features/domain/demoDomain.js';
import { browserFixture, scenario } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const id = index => `30000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const learnerId = '10000000-0000-4000-8000-000000000001';
const tutorName = 'Gia sư kiểm lịch tổng hợp';
const now = new Date('2026-12-09T12:00:00+07:00');
const proposalStart = '2026-12-11T19:00:00+07:00';
const names = {
  tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: tutorName } },
  tutor_id: id(2), learner_id: learnerId,
};
const lessonsPath = '/api/lessons';
const listPath = '/learner/my-classes';
const schedulePath = '/learner/schedule';
const classPath = target => `/learner/classes/${target}`;
const theme = process.env.S2_CLASS_MATRIX_THEME || 'light';

function makeClass(index, title, status, label, schedule) {
  const subject = `${title} đối chiếu học tập`;
  const post = {
    id: id(index), title, status, disciplines: { name: subject }, moderation_status: 'approved',
    learning_goal: `Mục tiêu tổng hợp của ${title}`, learner_id: learnerId, format: 'online',
    feePerSessionMinor: '180000', session_minutes: 45, request_id: schedule.length ? id(index + 100) : null,
    class_post_schedule_slots: [{ starts_at: proposalStart, ends_at: '2026-12-11T19:45:00+07:00' }],
    schedule: { timezone: 'Asia/Ho_Chi_Minh', sessionsPerWeek: 1, totalLessons: 4,
      weeklySlots: [{ id: id(index + 200), weekday: 5, startsAt: '19:00', sessionMinutes: 45 }] },
  };
  const request = {
    id: post.request_id, disciplines: post.disciplines, ...names, completed: status === 'closed',
    source_type: 'class_application', status: 'accepted', goal: post.learning_goal, fee_per_session_minor: '180000',
    request_formats: [{ format: 'online' }],
  };
  const lessons = schedule.map(([day, begin, end, lessonStatus, statusLabel], position) => ({
    id: id(index * 100 + position + 1), request_id: request.id, ...names, disciplines: post.disciplines,
    starts_at: `2026-12-${day}T${begin}:00+07:00`, ends_at: `2026-12-${day}T${end}:00+07:00`,
    fee_per_session_minor: '180000', status: lessonStatus, format: 'online', statusLabel,
  }));
  return { post, request, lessons, label, subject };
}

const open = makeClass(11, 'Tin tổng hợp đang tuyển', 'open', 'Đang tìm gia sư', []);
const matched = makeClass(12, 'Lớp tổng hợp đã ghép', 'matched', 'Đang diễn ra', [
  ['07', '17:00', '17:45', 'completed', 'Hoàn tất'],
  ['08', '17:00', '17:45', 'scheduled', 'Đã xác nhận'],
  ['09', '11:45', '12:30', 'in_progress', 'Đang diễn ra'],
  ['10', '17:00', '17:45', 'cancelled', 'Đã hủy'],
  ['11', '17:00', '17:45', 'scheduled', 'Đã xác nhận'],
]);
const closed = makeClass(13, 'Lớp tổng hợp đã hoàn tất', 'closed', 'Hoàn tất', [
  ['07', '18:00', '18:45', 'completed', 'Hoàn tất'],
  ['08', '18:00', '18:45', 'completed', 'Hoàn tất'],
]);
const classes = [open, matched, closed];
const allLessons = classes.flatMap(({ lessons }) => lessons);
const lessonForReview = matched.lessons[2];
const assessment = 'Gia sư đã giải thích rõ bài tập kiểm tra tiến độ.';
const byLessonTime = (left, right) => left.starts_at.localeCompare(right.starts_at);
const pageResult = (data, page = 1, hasMore = false) => ({ data, meta: { page, limit: 50, hasMore } });

test('LRN-27 ClassesReadService projects only owned accepted relationships on matched and closed posts', async () => {
  expect(process.env.S1_API_DIST, 'Set the pinned Nest artifact for the class read run').toBeTruthy();
  const dist = resolve(process.env.S1_API_DIST);
  const { ClassesReadService } = await import(pathToFileURL(resolve(dist, 'classes/classes-read.service.js')).href);
  const actor = { role: 'learner', userId: learnerId };
  const seen = [];
  const rows = [
    { status: 'open', id: open.post.id, requests: [{ id: id(81), learner_id: learnerId }] },
    { status: 'matched', id: matched.post.id, requests: [{ id: matched.request.id, learner_id: learnerId }] },
    { status: 'closed', id: closed.post.id, requests: [{ id: closed.request.id, learner_id: learnerId }] },
    { status: 'closed', id: id(99), requests: [{ id: id(100), learner_id: id(101) }] },
    { status: 'closed', id: id(98), requests: [] },
  ].map(({ status, id, requests }) => ({ status, id, tutoring_requests: requests,
    class_listing_prices: { fee_per_session_minor: 180000n, currency: 'VND' } }));
  const tx = {
    $executeRaw: async () => 1,
    $queryRaw: async () => rows.map(item => ({ id: item.id, schedule: null })),
    class_posts: {
      findMany: async query => { seen.push(query); return rows; },
      findFirst: async query => { seen.push(query); return rows.find(item => item.id === query.where.id); },
    },
  };
  const service = new ClassesReadService({ $transaction: work => work(tx) }, {});
  const list = await service.list(actor, { page: 1, limit: 20, order: 'asc' });
  const details = await Promise.all(rows.map(row => service.detail(actor, row.id)));
  for (const query of seen) {
    expect(query.select.tutoring_requests.where).toEqual({ status: 'accepted', learner_id: learnerId });
    expect(query.where.AND?.[0] ?? query.where).toMatchObject({ learner_id: learnerId });
  }
  expect(details.map(row => row.request_id)).toEqual(list.data.map(row => row.request_id));
  expect(details.map(row => row.request_id)).toEqual([null, matched.request.id, closed.request.id, null, null]);
  for (const item of [...details, ...list.data]) expect(item).not.toHaveProperty('tutoring_requests');
});

test('LRN-27 native owner reads a closed class and its bound Lesson history', { timeout: 130_000 }, async () => {
  const browser = await browserFixture();
  const nativeFetch = globalThis.fetch;
  let live;
  try {
    globalThis.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.hostname !== '127.0.0.1') throw new Error('Closed-class fixture denied outbound request');
      return nativeFetch(input, options);
    };
    live = await startLiveBackend(startPortableAuthProfile);
    const db = live.profile.operator;
    await seedPolicies(db);
    const owner = await seedAccount(db, 'learner', 'Học viên kiểm lịch sử lớp', 761);
    const tutor = await seedAccount(db, 'tutor', tutorName, 762);
    async function openAccount(account, role, url) {
      const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 },
        timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const page = await context.newPage();
      return { page, headers: await signIn(page, account, role, url) };
    }
    const learnerActor = await openAccount(owner, 'learner', listPath);
    const tutorActor = await openAccount(tutor, 'tutor', '/tutor/find-students');
    const get = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
    const post = async (actor, path, data) => {
      const csrf = await get(actor, '/api/auth/csrf/session');
      expect(csrf.status()).toBe(200);
      const response = await actor.page.request.post(path, { data: { ...data, operationId: randomUUID() },
        headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken } });
      const result = await response.json();
      expect(response.ok(), result.code).toBe(true);
      return result;
    };
    const { rows: [{ id: disciplineId }] } = await db.query(`INSERT INTO public.disciplines (name,slug,level_scheme)
      VALUES ('Lịch sử lớp tổng hợp','s2-class-history','academic') RETURNING id`);
    const { rows: [{ id: levelId }] } = await db.query(`INSERT INTO public.education_levels(name,code)
      VALUES ('Cấp học tổng hợp','S2_CLASS_HISTORY') RETURNING id`);
    const offeringId = randomUUID();
    await db.query('BEGIN');
    try {
      await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status)
        VALUES($1,$2,$3,'Gói đối chiếu lịch sử lớp',45,'active')`, [offeringId, tutor.tutorId, disciplineId]);
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)', [offeringId]);
      await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [offeringId, levelId]);
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [offeringId]);
      await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
        VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    const title = 'Lớp tổng hợp có lịch sử hoàn tất';
    const listing = await post(learnerActor, '/api/classes', { title, disciplineId, educationLevelIds: [levelId], format: 'online',
      feePerSessionMinor: '180000', sessionMinutes: 45, learningGoal: 'Luyện bốn bài toán tổng hợp theo lịch đồng ý.',
      schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:00' }] },
      studentDeclaration: { fullName: 'Học viên kiểm lịch sử lớp', ageCategory: 'adult', schoolAttendance: 'not_enrolled',
        educationLevelId: levelId, authorizedToEnroll: true, voluntaryParticipation: true },
    });
    await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1),($2)', [owner.id, tutor.id]);
    await db.query("INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND')", [owner.id]);
    const deposit = randomUUID();
    await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
      (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
      (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
      720000,$3)`, [owner.id, deposit, 's2-class-history-' + deposit]);
    const applications = `/api/classes/${listing.id}/applications`;
    const application = await post(tutorActor, applications, { offeringId });
    const { requestId } = await post(learnerActor, `${applications}/${application.id}/accept`, { paymentConsent: true });
    const loadLessons = async () => (await db.query(`SELECT id,starts_at,status FROM public.lessons
      WHERE request_id=$1 ORDER BY starts_at,id`, [requestId])).rows;
    await expect.poll(async () => (await loadLessons()).length, { timeout: 25_000 }).toBe(4);
    const bound = await loadLessons();
    expect(bound.map(lesson => lesson.status)).toEqual(Array(4).fill('scheduled'));

    // Seed the historical snapshot whose read semantics S2 covers; settlement transitions have their own slice.
    await db.query("UPDATE public.lessons SET status='completed',completed_at=ends_at WHERE request_id=$1", [requestId]);
    await db.query("UPDATE public.class_posts SET status='closed' WHERE id=$1", [listing.id]);
    const detail = await get(learnerActor, '/api/classes/' + listing.id);
    const list = await get(learnerActor, '/api/classes?status=closed');
    expect([detail.status(), list.status()]).toEqual([200, 200]);
    expect.soft(await detail.json()).toMatchObject({ id: listing.id, status: 'closed', request_id: requestId });
    expect.soft((await list.json()).data).toEqual([expect.objectContaining({ id: listing.id, status: 'closed', request_id: requestId })]);
    expect((await get(tutorActor, '/api/classes/' + listing.id)).status()).toBe(404);
    const history = await get(learnerActor, `/api/lessons?requestId=${requestId}&order=asc`);
    expect(history.status()).toBe(200);
    expect((await history.json()).data.map(({ id, status }) => ({ id, status }))).toEqual(bound.map(lesson => ({ id: lesson.id, status: 'completed' })));
    await learnerActor.page.reload();
    const card = learnerActor.page.locator('.learner-owned-card').filter({ hasText: title });
    await expect(card.getByText('Hoàn tất', { exact: true })).toBeVisible();
    await expect(card.getByRole('progressbar')).toHaveAttribute('value', '4');
    await card.getByRole('link', { name: title, exact: true }).click();
    await expect(learnerActor.page.locator('.session-scrubber-badge')).toContainText('4 / 4 buổi hoàn tất');
    await capture(learnerActor.page, 'native-closed-history');
  } finally {
    try { await browser.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});

async function withApiMatrix(run, { repeatAcrossPages = false, allowCompletionReview = false } = {}) {
  const browser = await browserFixture();
  try {
    const fixture = await scenario(browser, { role: 'learner' }, { theme });
    const { context, page } = fixture;
    const reads = [];
    const reviews = [];
    await context.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const entry = classes.find(item => url.pathname === `/api/classes/${item.post.id}`);
      const requestEntry = classes.find(item => item.request.id && url.pathname === `/api/requests/${item.request.id}`);
      let json;
      if (url.pathname === '/api/classes') {
        const filter = [...url.searchParams.getAll('status'), ...url.searchParams.getAll('statuses')].flatMap(value => value.split(','));
        json = pageResult(classes.map(item => item.post).filter(post => !filter.length || filter.includes(post.status)));
      }
      else if (entry) json = entry.post;
      else if (requestEntry) json = requestEntry.request;
      else if (url.pathname === '/api/classes/' + open.post.id + '/applications') {
        json = pageResult([{ id: id(81), class_post_id: open.post.id, status: 'submitted',
          proposed_fee_minor: '180000', ...names }, { id: id(82), class_post_id: open.post.id, status: 'submitted',
          proposed_fee_minor: '180000', tutor_id: id(3), tutor_profiles: { users_tutor_profiles_user_idTousers:
            { display_name: 'Ứng viên Gia sư thứ hai' } } }]);
      } else if (classes.some(item => item.request.id && url.pathname === `/api/classes/${item.request.id}`)) {
        return route.fulfill({ status: 404, json: { message: 'Class not found' } });
      } else if (allowCompletionReview && url.pathname === `${lessonsPath}/${lessonForReview.id}/completion-review`) {
        expect(request.method()).toBe('POST');
        const body = request.postDataJSON();
        expect(body).toEqual({ decision: 'approve', assessment, rating: 8,
          operationId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
        expect(request.headers()['x-csrf-token']).toBe('fixture');
        reviews.push(body);
        return route.fulfill({ json: { lessonId: lessonForReview.id, status: 'completion_confirmed' } });
      } else if (url.pathname === lessonsPath) {
        const requestId = url.searchParams.get('requestId');
        const start = Date.parse(url.searchParams.get('from') || 0);
        const end = Date.parse(url.searchParams.get('to') || 0);
        const pageNumber = Number(url.searchParams.get('page') || 1);
        const rows = allLessons.filter(lesson => requestId ? lesson.request_id === requestId
          : Date.parse(lesson.starts_at) >= start && Date.parse(lesson.starts_at) < end).sort(byLessonTime)
          .map(lesson => reviews.length && lesson.id === lessonForReview.id ? { ...lesson, status: 'completed' } : lesson);
        if (repeatAcrossPages && requestId === matched.request.id) {
          json = pageNumber === 1 ? pageResult(rows.slice(0, 3), 1, true) : pageResult(rows.slice(2), 2);
        } else json = pageResult(rows, pageNumber);
      } else {
        const lesson = allLessons.find(item => url.pathname === `${lessonsPath}/${item.id}/completion`);
        if (lesson) {
          const reviewable = allowCompletionReview && lesson.id === lessonForReview.id;
          const review = reviewable && reviews.at(-1);
          json = { lessonId: lesson.id, status: review ? 'completion_confirmed' : reviewable ? 'awaiting_learner_confirmation' : 'scheduled',
            report: reviewable ? 'Báo cáo tổng hợp đã thực hiện bài kiểm tra và giải thích từng bước.' : null, evidence: [],
            assessment: review ? { assessment: review.assessment, rating: review.rating } : null,
            dispute: null, canonicalAppeal: null, escrow: null, financialWindow: null,
            completionWindow: null, teachingOutcome: null, attendance: null };
        }
      }
      if (json === undefined) return route.fallback();
      expect(request.method()).toBe('GET');
      reads.push(url);
      return route.fulfill({ json });
    });
    await page.clock.setFixedTime(now);
    await run({ ...fixture, reads, reviews });
    expect(fixture.pageErrors).toEqual([]);
  } finally {
    await browser.close();
  }
}

async function capture(page, name) {
  if (!process.env.S2_CLASS_MATRIX_ARTIFACTS) return;
  const directory = resolve(process.env.S2_CLASS_MATRIX_ARTIFACTS);
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, `${theme}-${name}.png`), animations: 'disabled' });
}

const cardFor = (page, entry) => page.locator('.learner-owned-card').filter({
  has: page.locator(`a[href="${classPath(entry.post.id)}"]`),
});
const progressFor = entry => {
  const active = entry.lessons.filter(lesson => lesson.status !== 'cancelled');
  return { completed: active.filter(lesson => lesson.status === 'completed').length, total: active.length };
};
const listFilters = [
  ['Đang tìm / Chờ phản hồi', open],
  ['Đã chốt / Đang học', matched],
  ['Hoàn tất / Đã đóng', closed],
];

async function checkListFilters(page) {
  for (const [name, entry] of listFilters) {
    await page.getByRole('button', { name: new RegExp(`^${name}(?: \\(1\\))?$`) }).click();
    await expect(page.locator('.learner-owned-card')).toHaveCount(1);
    await expect(cardFor(page, entry)).toBeVisible();
  }
  await page.getByRole('button', { name: /^Tất cả( \(3\))?$/ }).click();
  await expect(page.locator('.learner-owned-card')).toHaveCount(classes.length);
}

test('LRN-27 DF-01 DF-06 desktop API contract matches open, matched and closed class cards to their detail', { timeout: 55_000 }, async () => {
  await withApiMatrix(async ({ page, reads }) => {
    await page.goto(listPath);
    await expect(page.locator('.learner-owned-card')).toHaveCount(classes.length);
    await checkListFilters(page);
    await capture(page, 'api-class-list');
    for (const entry of classes) {
      const { post, label } = entry;
      const card = cardFor(page, entry);
      await expect(card.getByText(label, { exact: true })).toBeVisible();
      if (!post.request_id) {
        await expect(card).toContainText('Chưa chốt gia sư');
        await expect(card).not.toContainText(tutorName);
        await expect(card.getByRole('progressbar')).toHaveCount(0);
        await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toContainText(tutorName);
        await expect(dialog).toContainText('Ứng viên Gia sư thứ hai');
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      } else {
        const { completed, total } = progressFor(entry);
        await expect(card).toContainText(tutorName);
        await expect(card.getByRole('progressbar')).toHaveAttribute('max', String(total));
        await expect(card.getByRole('progressbar')).toHaveAttribute('value', String(completed));
      }
      await card.getByRole('link', { name: post.title, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${classPath(post.id)}$`));
      const summary = page.locator('.learner-class-detail-identity');
      await expect(summary.getByRole('heading', { name: post.title, exact: true })).toBeVisible();
      await expect(summary.getByText(label, { exact: true })).toBeVisible();
      const milestones = page.locator('.session-milestone-node');
      await expect(milestones).toHaveCount(entry.lessons.length);
      if (!post.request_id) {
        await expect(summary).toContainText('Chưa chốt gia sư');
        await expect(summary).not.toContainText(tutorName);
        await expect(page.getByText(post.learning_goal, { exact: true })).toBeVisible();
        await expect(page.getByText('19:00', { exact: false }).first()).toBeVisible();
        expect(reads.some(url => url.pathname === lessonsPath && url.searchParams.get('requestId') === post.id)).toBe(false);
      } else {
        await expect.soft(summary).toContainText(tutorName, { timeout: 500 });
        await expect(page.locator('.session-scrubber-badge')).toContainText(`${progressFor(entry).completed} / ${progressFor(entry).total} buổi hoàn tất`);
      }
      await capture(page, `api-class-${post.status}`);
      await page.getByRole('link', { name: 'Lớp học của tôi', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${listPath}$`));
    }
  });
});

test('LRN-28 DF-02 DF-06 desktop API contract aligns unique mixed-status lesson IDs, dates and totals in class and calendar', { timeout: 65_000 }, async () => {
  await withApiMatrix(async ({ page, reads }) => {
    await page.goto(schedulePath);
    const timeline = page.locator('.weekly-timeline');
    const blocks = timeline.locator('.weekly-timeline-block-content');
    await expect(blocks).toHaveCount(allLessons.length);
    await expect(page.locator('.stitch-schedule-metrics > div').nth(0)).toContainText('6Buổi học tuần này');
    await expect(page.locator('.stitch-schedule-metrics > div').nth(2)).toContainText('3Buổi hoàn tất');
    await expect(timeline.getByRole('button', { name: new RegExp(open.subject) })).toHaveCount(0);
    await capture(page, 'api-timetable');
    const visited = [];
    for (const entry of [matched, closed]) {
      const { post, request, lessons, label } = entry;
      for (const [index, lesson] of lessons.entries()) {
        const day = lesson.starts_at.slice(0, 10);
        const begin = lesson.starts_at.slice(11, 16);
        const event = timeline.getByRole('button', { name: new RegExp(`${entry.subject}.*${lesson.statusLabel}.*${day} ${begin}`) });
        await expect(event).toHaveCount(1);
        if (Date.parse(lesson.ends_at) < now.getTime()) {
          await expect(event).not.toHaveAccessibleName(/Sắp diễn ra/);
        }
        await event.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(lesson.statusLabel, { exact: true }).first()).toBeVisible();
        await expect(dialog).toContainText(tutorName);
        const link = dialog.getByRole('link', { name: 'Mở chi tiết lớp học' });
        await expect(link).toHaveAttribute('href', `/learner/classes/${request.id}?lesson=${lesson.id}&source=request`);
        await link.click();
        await expect(page).toHaveURL(url => url.searchParams.get('lesson') === lesson.id);
        const summary = page.locator('.learner-class-detail-identity');
        await expect(summary.getByText(label, { exact: true })).toBeVisible();
        await expect(page.locator('.session-scrubber-current-label')).toContainText(`Buổi ${index + 1} / ${lessons.length}`);
        await expect(page.getByRole('button', { name: `Buổi ${index + 1}`, exact: true })).toContainText(lesson.statusLabel);
        await expect(page.locator('.session-time-meta')).toContainText(day);
        await expect(page.locator('.session-time-meta')).toContainText(begin);
        visited.push(lesson.id);
        await page.getByRole('link', { name: 'Xem lịch học', exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${schedulePath}$`));
      }
    }
    expect(visited).toHaveLength(new Set(visited).size);
    expect(visited).toEqual(allLessons.map(lesson => lesson.id));
    expect(reads.some(url => url.pathname === lessonsPath && url.searchParams.has('from') && url.searchParams.has('to'))).toBe(true);
  });
});

test('LRN-28 desktop API contract keeps a unique lesson when adjacent paginated responses overlap', { timeout: 25_000 }, async () => {
  await withApiMatrix(async ({ page, reads }) => {
    await page.goto(classPath(matched.post.id));
    await expect(page.getByRole('heading', { name: matched.post.title, exact: true })).toBeVisible();
    expect(reads.some(url => url.pathname === lessonsPath && url.searchParams.get('page') === '2')).toBe(true);
    await expect(page.locator('.session-milestone-node')).toHaveCount(matched.lessons.length, { timeout: 1500 });
    const { completed, total } = progressFor(matched);
    await expect(page.locator('.session-scrubber-badge')).toContainText(`${completed} / ${total} buổi hoàn tất`);
  }, { repeatAcrossPages: true });
});

test('LRN-38 DF-03 DF-04 DF-06 desktop API contract checks completion assessment and independent appeals', { timeout: 25_000 }, async () => {
  await withApiMatrix(async ({ page, reviews }) => {
    const { id: lessonId } = lessonForReview;
    await page.goto(`${classPath(matched.post.id)}?lesson=${lessonId}`);
    const completion = page.getByRole('region', { name: 'Xác nhận hoàn thành và minh chứng' });
    const submit = completion.getByRole('button', { name: 'Xác nhận hoàn thành', exact: true });
    await expect(completion).toContainText('Báo cáo tổng hợp đã thực hiện bài kiểm tra');
    await expect(submit).toBeDisabled();
    const appeal = page.getByRole('link', { name: 'Gửi kháng cáo / khiếu nại', exact: true });
    await expect(appeal).toHaveAttribute('href', '/appeals');
    await expect(completion.getByRole('button', { name: 'Báo vắng', exact: true })).toHaveCount(0);
    await completion.getByLabel('Đánh giá việc hoàn thành').fill(assessment);
    await completion.getByLabel('Điểm chất lượng (không bắt buộc)').selectOption('8');
    await completion.getByRole('checkbox').check();
    await submit.click();
    await expect(completion).toContainText('Đã xác nhận hoàn thành');
    await expect(completion).toContainText(`${assessment} · 8 / 10`);
    await expect(page.locator('.session-scrubber-badge')).toContainText('2 / 4 buổi hoàn tất');
    await page.reload();
    await expect(completion).toContainText(`${assessment} · 8 / 10`);
    await expect(submit).toHaveCount(0);
    expect(reviews).toHaveLength(1);
    await capture(page, 'api-completion-assessment');
    await page.getByRole('link', { name: 'Xem lịch học', exact: true }).click();
    await expect(page.locator('.stitch-schedule-metrics > div').nth(2)).toContainText('4Buổi hoàn tất');
    const calendarEvent = page.locator('.weekly-timeline').getByRole('button',
      { name: new RegExp(`${matched.subject}.*Hoàn tất.*2026-12-09 11:45`) });
    await calendarEvent.click();
    await expect(page.getByRole('dialog')).toContainText('Hoàn tất');
    expect(reviews).toHaveLength(1);
  }, { allowCompletionReview: true });
});

const toMinute = time => Number(time.slice(11, 13)) * 60 + Number(time.slice(14, 16));

function demoState() {
  const base = createDemoState(now);
  const tutor = base.profiles[0];
  return {
    ...base,
    classPosts: classes.map(({ post, subject }) => ({ id: post.id, requestId: post.request_id, learnerId,
      tutorId: post.request_id ? tutor.id : null, subject, status: post.status,
      learningGoal: post.learning_goal, scheduleDesc: 'Thứ Sáu 19:00', format: 'online',
      budgetMode: 'fixed', budgetAmount: 180000 })),
    lessons: classes.flatMap(({ post, subject, lessons }) => lessons.map((lesson, index) => ({
      sessionIndex: index + 1, totalSessions: lessons.length,
      id: lesson.id, tutorId: tutor.id, learnerId, requestId: post.request_id, classPostId: post.id,
      subject, startsAt: lesson.starts_at, endsAt: lesson.ends_at, date: lesson.starts_at.slice(0, 10),
      start: toMinute(lesson.starts_at), end: toMinute(lesson.ends_at), status: lesson.status,
      format: 'online', sessionFee: 180000, tutorConfirmedCompletedAt: null,
    }))),
    requests: classes.filter(entry => entry.request.id).map(({ post, request, subject }) => ({ id: request.id,
      classPostId: post.id, tutorId: tutor.id, learnerId, subject, status: 'accepted',
      goal: post.learning_goal, sessionFee: 180000, format: 'Trực tuyến' })),
    proposals: [{ id: id(81), classPostId: open.post.id, tutorId: tutor.id, status: 'pending' }],
  };
}

async function withDemoMatrix(run) {
  expect(process.env.S2_CLASS_MATRIX_DEMO_DIST, 'Set the pinned DEMO artifact for the desktop parity run').toBeTruthy();
  const artifact = resolve(process.env.S2_CLASS_MATRIX_DEMO_DIST);
  const browser = await browserFixture();
  try {
    const origin = 'http://127.0.0.1:47550';
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce', colorScheme: theme, serviceWorkers: 'block', timezoneId: 'Asia/Ho_Chi_Minh' });
    const page = await context.newPage();
    const errors = [];
    const apiCalls = [];
    await page.clock.setFixedTime(now);
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.fulfill({ status: 204 });
      if (url.pathname.startsWith('/api/')) {
        apiCalls.push(url.pathname);
        return route.fulfill({ status: 500 });
      }
      const path = request.isNavigationRequest() ? resolve(artifact, 'index.html') : resolve(artifact, '.' + url.pathname);
      if (!path.startsWith(artifact + sep)) return route.fulfill({ status: 404 });
      try {
        const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
        return route.fulfill({ body: await readFile(path), contentType: types[extname(path)] });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return route.fulfill({ status: 204 });
      }
    });
    const state = demoState();
    const user = { id: learnerId, role: 'learner', accountType: 'learner', status: 'active',
      fullName: 'Học viên đối chiếu lịch tổng hợp', username: 'schedule-fixture', email: 'schedule-fixture@example.test' };
    await page.addInitScript(({ state, user, domainKey, theme }) => {
      if (sessionStorage.getItem('tnm.class-matrix.ready')) return;
      localStorage.setItem(domainKey, JSON.stringify(state));
      localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({ user, accounts: [user] }));
      localStorage.setItem('tnm.theme', theme);
      sessionStorage.setItem('tnm.class-matrix.ready', '1');
    }, { state, user, domainKey: DOMAIN_STORAGE_KEY, theme });
    await run(page, state.profiles[0].name);
    expect(apiCalls).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}

test('LRN-38 DF-01..DF-06 desktop DEMO traverses every class and lesson then checks completion, rating and separate absence', { timeout: 70_000 }, async () => {
  await withDemoMatrix(async (page, assignedTutor) => {
    await page.goto(listPath);
    await expect(page.locator('.learner-owned-card')).toHaveCount(classes.length);
    await checkListFilters(page);
    await capture(page, 'demo-class-list');
    for (const entry of classes) {
      const card = cardFor(page, entry);
      await expect(card.getByText(entry.label, { exact: true })).toBeVisible();
      await card.getByRole('link', { name: entry.subject, exact: true }).click();
      const summary = page.locator('.learner-class-detail-identity');
      await expect(summary.getByText(entry.label, { exact: true })).toBeVisible();
      await expect(page.locator('.session-milestone-node')).toHaveCount(entry.lessons.length);
      if (entry === open) await expect(summary).toContainText('Chưa chốt gia sư');
      else {
        await expect(summary).toContainText(assignedTutor);
        const { completed, total } = progressFor(entry);
        await expect(page.locator('.session-scrubber-badge')).toContainText(`${completed} / ${total} buổi hoàn tất`);
      }
      await capture(page, `demo-class-${entry.post.status}`);
      await page.getByRole('link', { name: 'Lớp học của tôi', exact: true }).click();
    }

    await page.getByRole('navigation', { name: 'Menu điều hướng học viên' }).getByRole('link', { name: 'Thời khóa biểu', exact: true }).click();
    const timeline = page.locator('.weekly-timeline');
    await expect(timeline.locator('.weekly-timeline-block-content')).toHaveCount(allLessons.length);
    await capture(page, 'demo-timetable');
    const visited = [];
    for (const entry of [matched, closed]) {
      for (const [index, lesson] of entry.lessons.entries()) {
        const day = lesson.starts_at.slice(0, 10);
        const begin = lesson.starts_at.slice(11, 16);
        const label = lesson.status === 'scheduled' && Date.parse(lesson.starts_at) > now.getTime() ? 'Sắp diễn ra' : lesson.statusLabel;
        const event = timeline.getByRole('button', { name: new RegExp(`${entry.subject}.*${label}.*${day} ${begin}`) });
        await expect(event).toHaveCount(1);
        await event.click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(label, { exact: true }).first()).toBeVisible();
        const link = dialog.getByRole('link', { name: 'Mở chi tiết lớp học' });
        await expect(link).toHaveAttribute('href', `${classPath(entry.post.id)}?lesson=${lesson.id}`);
        await link.click();
        await expect(page.locator('.session-scrubber-current-label')).toContainText(`Buổi ${index + 1} / ${entry.lessons.length}`);
        await expect(page.getByRole('button', { name: `Buổi ${index + 1}`, exact: true })).toContainText(label);
        visited.push(lesson.id);
        await page.getByRole('link', { name: 'Xem lịch học', exact: true }).click();
      }
    }
    expect(visited).toEqual(allLessons.map(lesson => lesson.id));

    const ongoing = matched.lessons[2];
    await page.goto(`${classPath(matched.post.id)}?lesson=${ongoing.id}`);
    const confirmCompletion = page.getByRole('button', { name: 'Xác nhận hoàn thành buổi học', exact: true });
    await expect(page.locator('.session-scrubber-current-label')).toContainText('Buổi 3 / 5');
    await expect(confirmCompletion).toHaveCount(0);
    await page.clock.setFixedTime(new Date(Date.parse(ongoing.ends_at) + 60_000));
    await page.reload();
    await confirmCompletion.click();
    await expect(page.locator('.session-scrubber-badge')).toContainText('2 / 4 buổi hoàn tất');
    await page.getByRole('button', { name: '5 sao', exact: true }).click();
    const review = 'Gia sư giải thích rõ các bước làm bài tổng hợp.';
    await page.getByLabel('Nhận xét buổi học').fill(review);
    await page.getByRole('button', { name: 'Gửi đánh giá buổi học' }).click();
    await expect(page.getByText(review, { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText(review, { exact: true })).toBeVisible();
    await expect(page.locator('.session-scrubber-badge')).toContainText('2 / 4 buổi hoàn tất');

    await page.getByRole('button', { name: 'Buổi 5', exact: true }).click();
    const absence = page.locator('.session-absence-card');
    const appeal = page.getByRole('link', { name: 'Gửi kháng cáo / khiếu nại', exact: true });
    await expect(appeal).toHaveAttribute('href', '/appeals');
    await absence.getByRole('button', { name: 'Báo vắng', exact: true }).click();
    await absence.locator('textarea').fill('Trùng lịch ôn tập vào buổi đã lên lịch.');
    await absence.getByRole('button', { name: 'Gửi báo vắng', exact: true }).click();
    await expect(absence).toContainText('Trùng lịch ôn tập vào buổi đã lên lịch.');
    await expect(appeal).toHaveAttribute('href', '/appeals');
    await capture(page, 'demo-absence-separated-from-appeal');
  });
});
