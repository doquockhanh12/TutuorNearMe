import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startPortableAuthProfile } from '../v4/s1-live/gotrue-profile.mjs';
import { startLiveBackend } from '../v4/s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from '../v4/s2-live/marketplace-fixture.mjs';

let live;
const nativeFetch = globalThis.fetch;
const name = 'Luyện đại số theo tuần';
const subject = 'Toán ứng dụng E04';
const schedule = { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '16:00' }] };
let learner, tutorA, tutorC, discipline, level;

test.beforeAll(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('S2 live fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  learner = await seedAccount(db, 'learner', 'Người học E04 tổng hợp', 411);
  tutorA = await seedAccount(db, 'tutor', 'Gia sư A E04 tổng hợp', 412);
  tutorC = await seedAccount(db, 'tutor', 'Gia sư C E04 tổng hợp', 413);
  discipline = (await db.query("INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-e04-math','academic') RETURNING id", [subject])).rows[0].id;
  level = (await db.query("INSERT INTO public.education_levels(name,code) VALUES ('Cấp học E04 tổng hợp','S2_E04_LEVEL') RETURNING id")).rows[0].id;
  await db.query(`INSERT INTO public.account_restrictions(user_id,restriction_type,reason,starts_at)
    VALUES ($1,'cannot_accept_classes','Quyết định giới hạn lớp fixture','2026-12-07T00:00:00Z')`, [tutorC.id]);
  await db.query('BEGIN');
  try {
    const offering = randomUUID();
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
      VALUES ($1,$2,$3,'Đại số trực tuyến cho học viên','Cùng luyện bài tập đại số theo tuần',45,'active')`, [offering, tutorA.tutorId, discipline]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,180000)', [offering]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offering, level]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offering]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,2,'16:00','Asia/Ho_Chi_Minh',1)`, [offering]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
});

test.afterAll(async () => {
  try { await live?.stop(); }
  finally { globalThis.fetch = nativeFetch; }
});

async function authenticated(browser, role, actor, contexts) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const headers = await signIn(page, actor, role, role === 'learner' ? '/learner/search' : '/tutor/find-students');
  return { page, headers };
}

async function post({ page, headers }, path, data) {
  const csrf = await page.request.get('/api/auth/csrf/session', { headers });
  expect(csrf.status()).toBe(200);
  return page.request.post(path, { data, headers: { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken } });
}

async function createClass(actor, title) {
  const result = await post(actor, '/api/classes', {
    operationId: randomUUID(), schedule, disciplineId: discipline, educationLevelIds: [level], title,
    learningGoal: 'Củng cố phương pháp giải phương trình và luyện bài tập đại số phù hợp với cấp học.',
    feePerSessionMinor: '180000', sessionMinutes: 45, format: 'online',
  });
  expect({ status: result.status(), code: (await result.json()).code }).toEqual({ status: 201, code: undefined });
  const row = await result.json();
  expect(row).toMatchObject({ status: 'open' });
  return row.id;
}

async function findClass(page, title, id) {
  const search = page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
  await search.getByRole('searchbox', { name: 'Tìm lớp học', exact: true }).fill(title);
  await search.locator('button[type="submit"]').click();
  const card = page.getByRole('article').filter({ hasText: id });
  await expect(card).toBeVisible();
  return card;
}

test('TE-E04-03 desktop rejects a restricted tutor and a withdrawn application without selecting or funding', async ({ browser }) => {
  const contexts = [];
  try {
    const owner = await authenticated(browser, 'learner', learner, contexts);
    const qualified = await authenticated(browser, 'tutor', tutorA, contexts);
    const restricted = await authenticated(browser, 'tutor', tutorC, contexts);
    const classId = await createClass(owner, name);
    const applicationPath = `/api/classes/${classId}/applications`;

    const cardA = await findClass(qualified.page, name, classId);
    await cardA.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
    const submission = qualified.page.waitForResponse(response => new URL(response.url()).pathname === applicationPath && response.request().method() === 'POST');
    await qualified.page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
    const applied = await submission;
    expect({ status: applied.status(), code: (await applied.json()).code }).toEqual({ status: 201, code: undefined });
    const { id: applicationId } = await applied.json();
    await expect(qualified.page).toHaveURL(url => url.searchParams.get('tab') === 'applications');
    const withdrawPath = `${applicationPath}/${applicationId}/withdraw`;
    const withdrawn = qualified.page.waitForResponse(response => new URL(response.url()).pathname === withdrawPath);
    await qualified.page.getByRole('button', { name: 'Rút đơn ứng tuyển' }).click();
    expect((await withdrawn).status()).toBe(200);

    const accept = await post(owner, `${applicationPath}/${applicationId}/accept`, { operationId: randomUUID(), paymentConsent: true });
    expect(accept.status()).toBe(409);
    const db = live.profile.operator;
    expect((await db.query('SELECT status FROM public.class_applications WHERE id=$1', [applicationId])).rows).toEqual([{ status: 'withdrawn' }]);
    expect((await db.query('SELECT selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows).toEqual([{ selected_application_id: null }]);
    expect((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows).toEqual([]);

    const cardC = await findClass(restricted.page, name, classId);
    await cardC.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
    const denial = restricted.page.waitForResponse(response => new URL(response.url()).pathname === applicationPath && response.request().method() === 'POST');
    await restricted.page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
    const denied = await denial;
    expect(denied.status()).toBe(409);
    expect((await denied.json()).code).toBe('TUTOR_NEW_CLASSES_RESTRICTED');
    const dialog = restricted.page.getByRole('dialog');
    await expect(dialog.getByText('Tài khoản gia sư đang bị hạn chế nhận lớp mới.', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Gửi kháng cáo' })).toHaveAttribute('href', '/appeals');
    await expect(dialog).not.toContainText('TUTOR_NEW_CLASSES_RESTRICTED');
    expect((await db.query('SELECT id FROM public.class_applications WHERE class_post_id=$1 AND tutor_id=$2', [classId, tutorC.tutorId])).rows).toEqual([]);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('API-226 T-API-226-WEB-SYNC posts the shown revision of a class and persists the report without a legacy caller', async ({ browser }) => {
  const contexts = [];
  try {
    const owner = await authenticated(browser, 'learner', learner, contexts);
    const tutor = await authenticated(browser, 'tutor', tutorA, contexts);
    const title = 'Ôn phương trình bậc nhất';
    const id = await createClass(owner, title);
    const detail = await tutor.page.request.get(`/api/classes/${id}`, { headers: tutor.headers });
    expect(detail.status()).toBe(200);
    const { publicRevision } = await detail.json();
    const card = await findClass(tutor.page, title, id);
    await card.getByRole('button', { name: 'Báo cáo tin đáng ngờ' }).click();
    const dialog = tutor.page.getByRole('dialog');
    await expect(dialog.getByText(title, { exact: true })).toBeVisible();
    await expect(dialog.getByRole('textbox')).toHaveCount(0);
    const replyPromise = tutor.page.waitForResponse(response => new URL(response.url()).pathname === `/api/classes/${id}/reports`);
    await dialog.getByRole('button', { name: 'Gửi báo cáo' }).click();
    const reply = await replyPromise;
    expect(reply.status()).toBe(200);
    expect(reply.request().postDataJSON()).toEqual({ operationId: expect.stringMatching(/^[a-f0-9-]{36}$/), expectedRevision: publicRevision });
    expect(await reply.json()).toMatchObject({ revision: publicRevision, state: 'queued' });
    await expect(card.getByRole('button', { name: 'Đã gửi báo cáo' })).toBeDisabled();
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
