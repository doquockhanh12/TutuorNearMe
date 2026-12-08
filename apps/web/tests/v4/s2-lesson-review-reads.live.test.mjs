import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const nativeFetch = globalThis.fetch;
const ownReviews = '/api/tutors/me/reviews';
const notes = [
  'Gia sư giải thích rõ cách lập phương trình trong buổi đầu.',
  'Buổi sau ôn tập đúng những bài còn vướng.',
  'Nhận xét buổi học chưa qua kiểm duyệt.',
];
const reviewTimes = ['2026-12-05T08:00:00.000Z', '2026-12-06T08:00:00.000Z', '2026-12-07T08:00:00.000Z'];
const contexts = [];
let live, browser, learner, tutor, otherTutor, offeringId, reviews;

async function session(role, name, phone) {
  const actor = await seedAccount(live.profile.operator, role, name, phone);
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, actor, role, role === 'learner' ? '/learner/my-classes' : '/tutor/dashboard');
  await expect(page.getByRole('main')).toBeVisible();
  return { ...actor, page, headers };
}

const read = (actor, path) => actor.page.request.get(path, { headers: actor.headers });
async function post(actor, path, data) {
  const response = await read(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  const { csrfToken } = await response.json();
  return actor.page.request.post(path, { headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken }, data });
}

async function createCourse(db) {
  const { rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES('Toán nhận xét','s2-lesson-review','academic') RETURNING id",
  );
  const { rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES('Cấp nhận xét','S2_REVIEW_LEVEL') RETURNING id",
  );
  offeringId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES($1,$2,$3,'Gói học từ lớp có đánh giá','Lớp tổng hợp dùng để đọc đánh giá từ buổi học.',45,'active')`, [offeringId, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offeringId]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, levelId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])', [[learner.id, tutor.id]]);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [learner.id]);
  const deposit = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [learner.id, deposit, 's2-review-fixture-' + deposit]);
  const classResponse = await post(learner, '/api/classes', {
    operationId: randomUUID(), title: 'Lớp giải phương trình theo tuần', disciplineId, educationLevelIds: [levelId],
    format: 'online', feePerSessionMinor: '180000', sessionMinutes: 45,
    schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:00' }] },
    learningGoal: 'Ôn tập bài toán tổng hợp và củng cố các bước giải phương trình.',
  });
  expect(classResponse.status()).toBe(201);
  const classPost = await classResponse.json();
  expect(classPost).toMatchObject({ status: 'open', moderation_status: 'approved' });
  const path = `/api/classes/${classPost.id}/applications`;
  const applied = await post(tutor, path, { operationId: randomUUID(), offeringId });
  expect(applied.status()).toBe(201);
  const { id: applicationId } = await applied.json();
  const matched = await post(learner, path + '/' + applicationId + '/accept', { operationId: randomUUID(), paymentConsent: true });
  expect(matched.status()).toBe(200);
  const { requestId } = await matched.json();
  const currentLessons = () => db.query('SELECT id,status FROM public.lessons WHERE request_id=$1 ORDER BY starts_at', [requestId]);
  await expect.poll(async () => (await currentLessons()).rows.length, { timeout: 25_000 }).toBe(4);
  return (await currentLessons()).rows;
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('Review fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  learner = await session('learner', 'Học viên gửi nhận xét tổng hợp', 415);
  tutor = await session('tutor', 'Gia sư nhận đánh giá từ lớp', 416);
  otherTutor = await session('tutor', 'Gia sư chưa có nhận xét', 417);
  const lessons = await createCourse(db);
  expect((await post(learner, `/api/lessons/${lessons[0].id}/review`, { operationId: randomUUID(), rating: 8 })).status()).toBe(409);
  reviews = [];
  for (const [index, lesson] of lessons.slice(0, notes.length).entries()) {
    // Prepare historical completion in the isolated fixture. Rating itself uses the normal API.
    await db.query("UPDATE public.lessons SET status='completed',completed_at=clock_timestamp() WHERE id=$1", [lesson.id]);
    const response = await post(learner, `/api/lessons/${lesson.id}/review`, {
      operationId: randomUUID(), rating: 8 + index, comment: notes[index],
    });
    expect(response.status(), response.ok() ? 'review created' : (await response.json()).code).toBe(201);
    const written = await response.json();
    expect(written).toMatchObject({ moderation_status: 'pending', lesson_id: lesson.id });
    const moderation = index < 2 ? 'approved' : 'pending';
    await db.query('UPDATE public.lesson_reviews SET created_at=$2,moderation_status=$3 WHERE id=$1', [written.id, reviewTimes[index], moderation]);
    reviews.push({ id: written.id, rating: 8 + index, comment: notes[index], created_at: reviewTimes[index] });
  }
}, { timeout: 110_000 });

after(async () => {
  try { await Promise.all(contexts.map(context => context.close())); }
  finally {
    try { await browser?.close(); }
    finally {
      try { await live?.stop(); }
      finally { globalThis.fetch = nativeFetch; }
    }
  }
});

test('T-API-125-CONTRACT T-API-125-AUTH-RBAC T-API-125-SCOPE-ID T-API-125-QUERY-EDGE T-API-136-CONTRACT T-API-136-AUTH-RBAC T-API-136-QUERY-EDGE return approved, scoped reviews', async () => {
  const publicReviews = `/api/tutors/${tutor.tutorId}/reviews`;
  for (const [actor, wrongActor, path] of [[learner, tutor, publicReviews], [tutor, learner, ownReviews]]) {
    expect((await nativeFetch(new URL(path, live.origin))).status).toBe(401);
    expect((await read(wrongActor, path)).status()).toBe(403);
    const result = await read(actor, path + '?page=1&limit=1&order=desc');
    expect(result.status()).toBe(200);
    expect(result.headers()['cache-control']).toBe('private, no-store');
    expect(result.headers()['content-type']).toMatch(/^application\/json/);
    expect(await result.json()).toEqual({ data: [reviews[1]], meta: { page: 1, limit: 1, hasMore: true } });
    expect(await (await read(actor, path + '?page=2&limit=1&order=desc')).json()).toEqual({
      data: [reviews[0]], meta: { page: 2, limit: 1, hasMore: false },
    });
    expect((await (await read(actor, path + '?order=asc')).json()).data).toEqual(reviews.slice(0, 2));
    const exactTime = '?from=2026-12-05T15:00:00%2B07:00&to=' + reviewTimes[0];
    expect((await (await read(actor, path + exactTime)).json()).data).toEqual([reviews[0]]);
    for (const invalid of ['page=0','limit=51','order=last','from=2026-02-30T00:00:00Z',
      'from=2026-12-07T08:00:00Z&to=2026-12-05T08:00:00Z', 'from=2025-01-01T00:00:00Z&to=2026-12-01T00:00:00Z', 'unknown=true']) {
      expect((await read(actor, path + '?' + invalid)).status()).toBe(400);
    }
  }
  expect(await (await read(otherTutor, ownReviews)).json()).toEqual({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
  expect(await (await read(learner, `/api/tutors/${otherTutor.tutorId}/reviews`)).json()).toEqual({
    data: [], meta: { page: 1, limit: 20, hasMore: false },
  });
  expect((await read(learner, `/api/tutors/${otherTutor.id}/reviews`)).status()).toBe(404);
  expect((await read(learner, `/api/tutors/${randomUUID()}/reviews`)).status()).toBe(404);
});

test('T-API-125-WEB-LIVE renders classroom ratings and can retry rather than showing empty after a read error', async () => {
  const { page } = learner;
  const path = `/api/tutors/${tutor.tutorId}/reviews`;
  await page.goto(`/tutors/${tutor.tutorId}?offering=${offeringId}`);
  await expect(page.getByText('8.5/10', { exact: true })).toBeVisible();
  const section = page.locator('#profile-reviews');
  await page.route('**' + path + '?*', route => route.fulfill({
    status: 500, headers: { 'x-request-id': 's2-learner-review-fixture' }, json: { message: 'Không tải được nhận xét.' },
  }), { times: 1 });
  await section.getByRole('button', { name: 'Xem nhận xét đã duyệt' }).click();
  await expect(section.getByRole('alert')).toContainText('s2-learner-review-fixture');
  await expect(section.getByText('Chưa có nhận xét trong trang này.')).toHaveCount(0);
  await section.getByRole('button', { name: 'Thử lại' }).click();
  for (const note of notes.slice(0, 2)) await expect(section.getByText(note, { exact: true })).toBeVisible();
  await expect(section.getByText(notes[2], { exact: true })).toHaveCount(0);
});

test('T-API-136-WEB-LIVE reads the Tutor session’s approved reviews in the desktop profile preview', async () => {
  const { page } = tutor;
  await page.goto('/tutor/profile');
  await page.route('**' + ownReviews + '?*', route => route.fulfill({
    status: 500, headers: { 'x-request-id': 's2-tutor-review-fixture' }, json: { message: 'Không tải được nhận xét.' },
  }), { times: 1 });
  await page.goto('/tutor/profile?view=preview');
  const section = page.getByRole('region', { name: 'Đánh giá & phản hồi' });
  await expect(section.getByRole('alert')).toContainText('s2-tutor-review-fixture');
  await expect(section.getByText('Chưa có phản hồi công khai')).toHaveCount(0);
  await section.getByRole('button', { name: 'Thử lại' }).click();
  for (const note of notes.slice(0, 2)) await expect(section.getByText(note, { exact: true })).toBeVisible();
  await expect(section.getByText(notes[2], { exact: true })).toHaveCount(0);
});

test('T-API-125-AUTH-RBAC T-API-136-AUTH-RBAC deny expired access tokens', async ({ mock }) => {
  const targets = [[learner, `/api/tutors/${tutor.tutorId}/reviews`], [tutor, ownReviews]];
  for (const [actor, path] of targets) expect((await read(actor, path)).status()).toBe(200);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 2 * 60 * 60_000 });
  try {
    for (const [actor, path] of targets) expect((await read(actor, path)).status()).toBe(401);
  } finally { mock.timers.reset(); }
});
