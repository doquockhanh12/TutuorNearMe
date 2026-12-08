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
const contexts = [];
let owner, qualified, restricted, tutorC, discipline, level;

test.beforeEach(async ({ browser }) => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('S2 live fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  await seedPolicies(db);
  const learner = await seedAccount(db, 'learner', 'Người học E04 tổng hợp', 411);
  const tutorA = await seedAccount(db, 'tutor', 'Gia sư A E04 tổng hợp', 412);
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
  owner = await authenticated(browser, 'learner', learner);
  qualified = await authenticated(browser, 'tutor', tutorA);
  restricted = await authenticated(browser, 'tutor', tutorC);
});

test.afterEach(async () => {
  try { await Promise.all(contexts.splice(0).map(context => context.close())); }
  finally {
    try { await live?.stop(); }
    finally { globalThis.fetch = nativeFetch; }
  }
});

async function authenticated(browser, role, actor) {
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const headers = await signIn(page, actor, role, role === 'learner' ? '/learner/search' : '/tutor/find-students');
  return { page, headers };
}

async function sendMutation({ page, headers }, path, data, method = 'POST') {
  const csrf = await page.request.get('/api/auth/csrf/session', { headers });
  expect(csrf.status()).toBe(200);
  return page.request.fetch(path, { method, data, headers: { ...headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken } });
}

async function ledgerSnapshot() {
  const { rows } = await live.profile.operator.query('SELECT id,status FROM public.ledger_transactions ORDER BY id');
  return rows;
}

async function createClass(actor, title) {
  const result = await sendMutation(actor, '/api/classes', {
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

test('TE-E04-02 DF-01 open class details and timetable share zero sessions, and submitted applications keep tuition fixed', async () => {
  const originalText = 'Luyện căn thức bậc hai mỗi tuần';
  const nextTitle = 'Tính toán căn thức bậc hai';
  const example = await createClass(owner, originalText);
  const classId = await createClass(owner, originalText);
  const resource = '/api/classes/' + classId;
  const uiPath = '/learner/classes/' + classId;
  const db = live.profile.operator;
  const page = owner.page;
  const control = await db.query('SELECT id,moderation_status FROM public.class_posts WHERE id IN ($1,$2)', [example, classId]);
  expect(control.rows).toEqual(expect.arrayContaining([
    { id: example, moderation_status: 'approved' },
    { id: classId, moderation_status: 'pending' },
  ]));

  for (const id of [example, classId]) {
    const href = '/learner/classes/' + id;
    await page.goto('/learner/my-classes');
    const card = page.locator('.learner-owned-card').filter({ has: page.locator('a[href="' + href + '"]') });
    await expect(card).toContainText('Chưa chốt gia sư');
    await card.getByRole('link', { name: 'Xem chi tiết lớp' }).click();
    await expect(page).toHaveURL(url => url.pathname === href);
    await expect(page.getByRole('heading', { name: 'Lớp đang chờ chọn gia sư' })).toBeVisible();
    await expect(page.locator('.learner-class-detail-identity')).toContainText('Chưa chốt gia sư');
    await expect(page.locator('.session-milestone-node')).toHaveCount(0);
  }

  const title = page.getByLabel('Tiêu đề lớp', { exact: true });
  await expect(title).toHaveValue(originalText);
  await title.fill(nextTitle);
  const revision = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === resource);
  await page.getByRole('button', { name: 'Lưu nội dung lớp' }).click();
  const saved = await revision;
  expect(saved.status()).toBe(200);
  expect(saved.request().postDataJSON()).toMatchObject({ title: nextTitle });
  expect(await saved.json()).toMatchObject({ title: nextTitle, status: 'open', moderation_status: 'approved' });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: nextTitle, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Lớp học của tôi', exact: true }).click();
  const updatedCard = page.locator('.learner-owned-card').filter({ has: page.locator('a[href="' + uiPath + '"]') });
  await expect(updatedCard.getByRole('heading', { name: nextTitle, exact: true })).toBeVisible();
  await updatedCard.getByRole('link', { name: 'Xem chi tiết lớp' }).click();

  await page.getByRole('link', { name: 'Xem lịch học', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/learner/schedule');
  await expect(page.getByText('Trang hiện tại không có buổi học.', { exact: true })).toBeVisible();

  await qualified.page.goto('/tutor/find-students');
  const postCard = await findClass(qualified.page, nextTitle, classId);
  await postCard.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
  const application = qualified.page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === resource + '/applications');
  await qualified.page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
  expect((await application).status()).toBe(201);

  await page.goto(uiPath);
  await expect(page.getByRole('heading', { name: 'Lớp đang chờ chọn gia sư' })).toBeVisible();
  await expect(page.locator('.learner-class-detail-identity')).toContainText('Chưa chốt gia sư');
  await expect(page.getByRole('button', { name: 'Lưu nội dung lớp' })).toHaveCount(0);
  const immutable = await sendMutation(owner, resource, { feePerSessionMinor: '190000' }, 'PATCH');
  expect(immutable.status()).toBe(400);
  expect((await sendMutation(owner, resource, { title: 'Tiêu đề không được lưu' }, 'PATCH')).status()).toBe(409);
  expect((await db.query('SELECT fee_per_session_minor::text AS fee FROM public.class_listing_prices WHERE class_post_id=$1', [classId])).rows)
    .toEqual([{ fee: '180000' }]);
  expect((await db.query('SELECT title,selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
    .toEqual([{ title: nextTitle, selected_application_id: null }]);
  expect((await db.query('SELECT l.id FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id WHERE r.class_post_id=$1', [classId])).rows)
    .toEqual([]);
});

test('TE-E04-03 desktop rejects a restricted tutor and a withdrawn application without selecting or funding', async () => {
  const classId = await createClass(owner, name);
  const applicationPath = `/api/classes/${classId}/applications`;

  await qualified.page.goto('/tutor/find-students');
  const cardA = await findClass(qualified.page, name, classId);
  await cardA.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
  const submission = qualified.page.waitForResponse(response => new URL(response.url()).pathname === applicationPath && response.request().method() === 'POST');
  await qualified.page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
  const applied = await submission;
  expect({ status: applied.status(), code: (await applied.json()).code }).toEqual({ status: 201, code: undefined });
  const { id: applicationId } = await applied.json();
  await expect(qualified.page).toHaveURL(url => url.searchParams.get('tab') === 'applications');

  await owner.page.goto('/learner/my-classes');
  const ownerCard = owner.page.getByRole('article').filter({ has: owner.page.locator(`a[href="/learner/classes/${classId}"]`) });
  await ownerCard.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
  const comparison = owner.page.getByRole('dialog', { name: /Ứng viên gia sư/ });
  await comparison.getByRole('checkbox', { name: /Tôi đồng ý giữ toàn bộ học phí/ }).check();
  const choose = comparison.getByRole('button', { name: 'Xác nhận giữ học phí & chọn gia sư', exact: true });
  await expect(choose).toBeEnabled();
  const beforeLedger = await ledgerSnapshot();
  const withdrawPath = `${applicationPath}/${applicationId}/withdraw`;
  const withdrawn = qualified.page.waitForResponse(response => new URL(response.url()).pathname === withdrawPath);
  const submittedCard = qualified.page.getByRole('article').filter({ hasText: applicationId });
  await submittedCard.getByRole('button', { name: 'Rút đơn ứng tuyển' }).click();
  expect((await withdrawn).status()).toBe(200);

  const rejectSelection = owner.page.waitForResponse(response => new URL(response.url()).pathname === `${applicationPath}/${applicationId}/accept`);
  await choose.click();
  const rejected = await rejectSelection;
  expect(rejected.status()).toBe(409);
  await expect(comparison.getByRole('status')).toContainText('Đơn ứng tuyển không còn hiệu lực. Vui lòng tải lại danh sách ứng viên.');
  expect(await rejected.json()).toMatchObject({ code: 'CLASS_APPLICATION_NOT_SELECTABLE' });
  const db = live.profile.operator;
  expect((await db.query('SELECT status FROM public.class_applications WHERE id=$1', [applicationId])).rows).toEqual([{ status: 'withdrawn' }]);
  expect((await db.query('SELECT selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows).toEqual([{ selected_application_id: null }]);
  expect((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows).toEqual([]);
  expect(await ledgerSnapshot()).toEqual(beforeLedger);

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
});

test('API-226 T-API-226-WEB-SYNC posts the shown revision of a class and persists the report without a legacy caller', async () => {
  const tutor = qualified;
  await tutor.page.goto('/tutor/find-students');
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
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const path = `/api/classes/${id}/reports`;
  await tutor.page.route(`**${path}`, route => route.fulfill({
    status: 400, json: { statusCode: 400, code: 'VALIDATION_FAILED', message: ['expectedRevision must be a string'] },
  }), { times: 1 });
  await dialog.getByRole('button', { name: 'Gửi báo cáo' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Báo cáo chưa hợp lệ.');
  await expect(dialog.getByRole('alert')).not.toContainText('expectedRevision');
  await dialog.getByRole('button', { name: 'Hủy' }).click();
  await card.getByRole('button', { name: 'Báo cáo tin đáng ngờ' }).click();
  const replyPromise = tutor.page.waitForResponse(response => new URL(response.url()).pathname === path);
  await dialog.getByRole('button', { name: 'Gửi báo cáo' }).click();
  const reply = await replyPromise;
  expect(reply.status()).toBe(200);
  expect(reply.request().postDataJSON()).toEqual({ operationId: expect.stringMatching(/^[a-f0-9-]{36}$/), expectedRevision: publicRevision });
  expect(await reply.json()).toMatchObject({ revision: publicRevision, state: 'queued' });
  await expect(card.getByRole('button', { name: 'Đã gửi báo cáo' })).toBeDisabled();
  const hide = await sendMutation(restricted, path, { operationId: randomUUID(), expectedRevision: publicRevision });
  expect(hide.status()).toBe(200);
  expect(await hide.json()).toMatchObject({ state: 'hidden' });
  await tutor.page.reload();
  await expect(tutor.page.getByRole('form', { name: 'Bộ lọc tìm lớp' })).toBeVisible();
  await expect(tutor.page.getByRole('article').filter({ hasText: id })).toHaveCount(0);
  expect((await tutor.page.request.get(`/api/classes/${id}`, { headers: tutor.headers })).status()).toBe(404);
});

test('T-API-226-MUTATION T-API-226-AUTH-CSRF T-API-226-DTO-400 T-API-226-SCOPE-OWN T-API-226-RACE-STATE enforces the public revision and isolates report writes', async () => {
  const first = qualified;
  const second = restricted;
  const id = await createClass(owner, 'Thực hành hệ phương trình');
  const resource = `/api/classes/${id}`;
  const path = `${resource}/reports`;
  const detail = await first.page.request.get(resource, { headers: first.headers });
  expect(detail.status()).toBe(200);
  const { publicRevision } = await detail.json();
  const input = { operationId: randomUUID(), expectedRevision: publicRevision };
  const beforeLedger = await ledgerSnapshot();
  const reportCount = async () => (await live.profile.operator.query(
    'SELECT count(*)::int AS count FROM tnm_private.class_post_revision_reports WHERE class_post_id=$1', [id],
  )).rows[0].count;

  const guest = await nativeFetch(new URL(path, live.origin), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  expect(guest.status).toBe(401);
  const noCsrf = await first.page.request.post(path, { data: input, headers: { ...first.headers, Origin: live.origin } });
  expect(noCsrf.status()).toBe(403);
  expect((await sendMutation(owner, path, input)).status()).toBe(403);
  for (const invalid of [{ operationId: input.operationId }, { ...input, expectedRevision: Number(publicRevision) },
    { ...input, expectedRevision: '9'.repeat(21) }, { ...input, reason: 'Trường ngoài hợp đồng' }]) {
    const response = await sendMutation(first, path, invalid);
    expect(response.status()).toBe(400);
    const rejected = await response.json();
    expect(rejected).toMatchObject({ statusCode: 400, code: expect.any(String), requestId: expect.stringMatching(/^[a-f0-9-]{36}$/) });
    const messages = [rejected.message].flat();
    expect(messages.length > 0 && messages.every(message => typeof message === 'string' && message.length)).toBe(true);
  }
  expect((await sendMutation(first, path, { ...input, expectedRevision: (BigInt(publicRevision) + 1n).toString() })).status()).toBe(409);
  expect(await reportCount()).toBe(0);
  expect(await ledgerSnapshot()).toEqual(beforeLedger);

  const csrf = await first.page.request.get('/api/auth/csrf/session', { headers: first.headers });
  expect(csrf.status()).toBe(200);
  const headers = { ...first.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
  const raced = await Promise.all([0, 1].map(() => first.page.request.post(path, { data: input, headers })));
  for (const response of raced) {
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ classId: id, revision: publicRevision, state: 'queued' });
  }
  expect((await sendMutation(first, path, { ...input, operationId: randomUUID() })).status()).toBe(200);
  expect(await reportCount()).toBe(1);

  const independent = await sendMutation(second, path, { ...input, operationId: randomUUID() });
  expect(independent.status()).toBe(200);
  expect(await independent.json()).toMatchObject({ classId: id, revision: publicRevision, state: 'hidden' });
  expect(await reportCount()).toBe(2);
  expect((await first.page.request.get(resource, { headers: first.headers })).status()).toBe(404);
  const replay = await sendMutation(first, path, input);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ state: 'queued' });
  expect(await reportCount()).toBe(2);
  expect(await ledgerSnapshot()).toEqual(beforeLedger);
});
