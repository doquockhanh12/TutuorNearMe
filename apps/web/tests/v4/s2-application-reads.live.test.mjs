import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const applications = '/api/tutors/me/applications';
const nativeFetch = globalThis.fetch;
const contexts = [];
const fee = '180000';
const title = 'Luyện đại số kiểm hồ sơ ứng tuyển';
let live, browser, owner, independent, tutor, otherTutor, post, submitted, withdrawn, disciplineId, levelId;

const classApplications = id => `/api/classes/${id}/applications`;
const get = (actor, path) => actor.page.request.get(path, { headers: actor.headers });

async function sessionCsrf(actor) {
  const response = await get(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  return (await response.json()).csrfToken;
}

async function mutate(actor, path, data) {
  actor.csrf ??= sessionCsrf(actor);
  return actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': await actor.csrf },
    data,
  });
}

async function open(account, role, target) {
  const context = await browser.newContext({
    baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const headers = await signIn(page, account, role, target);
  await expect(page.getByRole('main')).toBeVisible();
  return { page, headers, id: account.id, tutorId: account.tutorId };
}

async function createClass(classTitle, slot = { weekday: 2, startsAt: '17:00' }) {
  const result = await mutate(owner, '/api/classes', {
    operationId: randomUUID(), title: classTitle, disciplineId, educationLevelIds: [levelId], format: 'online',
    learningGoal: 'Giải phương trình theo các bài tập tổng hợp để kiểm phạm vi hồ sơ ứng tuyển.',
    feePerSessionMinor: fee, sessionMinutes: 45, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [slot] },
  });
  expect(result.status()).toBe(201);
  const post = await result.json();
  expect(post).toMatchObject({ status: 'open', moderation_status: 'approved' });
  // Give each independent case a clean submission window without bypassing screening.
  await live.profile.operator.query(`UPDATE tnm_private.listing_publication_screenings
    SET checked_at='2026-12-06T00:00:00Z' WHERE listing_kind='class_post' AND listing_id=$1`, [post.id]);
  return post.id;
}

async function apply(classId, actor = tutor) {
  const result = await mutate(actor, classApplications(classId), {
    operationId: randomUUID(), offeringId: actor.offeringId, coverNote: 'Kế hoạch luyện đại số được gửi từ tài khoản gia sư tổng hợp.',
  });
  const body = await result.json();
  expect(result.status(), String(body.code || body.message || 'application result')).toBe(201);
  return body.id;
}

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Application read fixture denied outbound request');
    }
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile, undefined, undefined, undefined, { controlScheduling: true });
  const db = live.profile.operator;
  browser = await browserFixture();
  await seedPolicies(db);
  owner = await open(await seedAccount(db, 'learner', 'Người học có đơn ứng tuyển', 451), 'learner', '/learner/my-classes');
  independent = await open(await seedAccount(db, 'learner', 'Người học khác kiểm ứng tuyển', 452), 'learner', '/learner/my-classes');
  tutor = await open(await seedAccount(db, 'tutor', 'Gia sư nộp đơn tổng hợp', 453), 'tutor', '/tutor/find-students');
  otherTutor = await open(await seedAccount(db, 'tutor', 'Gia sư ngoài phạm vi ứng tuyển', 454), 'tutor', '/tutor/find-students');
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) SELECT unnest($1::uuid[])',
    [[owner.id, tutor.id, otherTutor.id]]);
  ({ rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ('Đại số ứng tuyển','s2-applications-read','academic') RETURNING id",
  ));
  ({ rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ('Cấp học ứng tuyển','S2_APPLICATIONS_LEVEL') RETURNING id",
  ));
  await db.query('BEGIN');
  try {
    for (const actor of [tutor, otherTutor]) {
      const offeringId = actor.offeringId = randomUUID();
      await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status)
        VALUES($1,$2,$3,'Đại số ứng tuyển',45,'active')`, [offeringId, actor.tutorId, disciplineId]);
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,$2)', [offeringId, fee]);
      await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, levelId]);
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
      await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
        VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  post = await createClass(title);
  submitted = await apply(post);
  const second = await createClass('Lớp có đơn đã rút trong fixture');
  withdrawn = await apply(second);
  expect((await mutate(tutor, classApplications(second) + '/' + withdrawn + '/withdraw', {})).status()).toBe(200);
  await db.query("UPDATE public.class_applications SET created_at='2026-12-06T01:00:00Z' WHERE id=$1", [submitted]);
  await db.query("UPDATE public.class_applications SET created_at='2026-12-07T01:00:00Z' WHERE id=$1", [withdrawn]);
});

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

test('API-077 and API-128 return the authorized application projection and validate pagination', { timeout: 60_000 }, async () => {
  const path = classApplications(post);
  for (const target of [path, applications]) {
    expect((await nativeFetch(new URL(target, live.origin))).status).toBe(401);
    for (const query of [
      'page=0', 'page=10001', 'limit=0', 'limit=51', 'order=unrecognized', 'status=unrecognized',
      'from=invalid', 'to=invalid', 'from=2026-12-07T00:00:00Z&to=2026-12-06T00:00:00Z',
      'from=2020-01-01T00:00:00Z&to=2030-01-01T00:00:00Z', 'tutorId=' + tutor.tutorId,
    ]) {
      expect((await get(tutor, target + '?' + query)).status()).toBe(400);
    }
    const exact = new URLSearchParams({
      status: 'submitted', from: '2026-12-06T08:00:00+07:00', to: '2026-12-06T01:00:00Z',
      page: '1', limit: '50', order: 'desc',
    });
    const response = await get(tutor, target + '?' + exact);
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      data: [{ id: submitted, status: 'submitted' }], meta: { page: 1, limit: 50, hasMore: false },
    });
    for (const param of ['to=2026-12-06T00:59:59Z', 'from=2026-12-08T00:00:00Z', 'status=selected',
      'status=rejected', 'status=schedule_conflict', 'status=cancelled', 'page=10000']) {
      const filtered = await get(tutor, target + '?' + param);
      expect(filtered.status()).toBe(200);
      expect((await filtered.json()).data).toEqual([]);
    }
  }
  expect((await get(independent, path)).status()).toBe(404);
  expect((await get(owner, applications)).status()).toBe(403);
  expect((await get(owner, classApplications('invalid'))).status()).toBe(400);
  expect((await get(owner, classApplications(randomUUID()))).status()).toBe(404);
  for (const caller of [owner, tutor]) {
    const response = await get(caller, path + '?status=submitted');
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    expect(response.headers()['content-type']).toMatch(/^application\/json/);
    const value = await response.json();
    expect(value).toMatchObject({ data: [{
      id: submitted, class_post_id: post, tutor_id: tutor.tutorId, status: 'submitted', proposed_fee_minor: fee, currency: 'VND',
      classPost: { id: post, title, feePerSessionMinor: fee },
    }], meta: { page: 1, limit: 20, hasMore: false } });
    expect(value.data).toHaveLength(1);
    expect(value.data[0].classPost).not.toHaveProperty('address_id');
  }
  expect((await (await get(owner, path + '?status=withdrawn')).json()).data).toEqual([]);
  const ownEmpty = await get(otherTutor, applications);
  expect(ownEmpty.status()).toBe(200);
  expect((await ownEmpty.json()).data).toEqual([]);
  const pages = [];
  for (const page of [1, 2]) {
    const response = await get(tutor, applications + `?page=${page}&limit=1&order=asc`);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('private, no-store');
    const value = await response.json();
    expect(value.data).toHaveLength(1);
    expect(value.meta).toMatchObject({ page, limit: 1, hasMore: page === 1 });
    pages.push(value.data[0].id);
  }
  expect(pages).toEqual([submitted, withdrawn]);
  expect((await (await get(tutor, applications + '?status=withdrawn')).json()).data).toMatchObject([{ id: withdrawn, status: 'withdrawn' }]);
});

test('T-API-077-SCOPE-ID returns the same denial for an unrelated class and an unknown class', { timeout: 45_000 }, async () => {
  let denied;
  for (const id of [post, randomUUID()]) {
    const response = await get(otherTutor, classApplications(id));
    expect(response.status()).toBe(404);
    const { requestId, ...body } = await response.json();
    expect(requestId).toEqual(expect.any(String));
    expect(body).not.toHaveProperty('data');
    if (denied) expect(body).toEqual(denied);
    denied = body;
  }
});

async function failApplicationRead(page, endpoint) {
  const matches = url => url.pathname === endpoint;
  const requestId = randomUUID();
  const failure = route => route.fulfill({
    status: 500, json: { statusCode: 500, message: 'Không tải được hồ sơ ứng tuyển.', requestId },
  });
  await page.route(matches, failure);
  return { requestId, recover: () => page.unroute(matches, failure) };
}

test('T-API-077-WEB-LIVE distinguishes a rejected source from an empty class and can retry in the same view', { timeout: 70_000 }, async () => {
  const { page } = owner;
  const target = '/learner/classes/' + post;
  const { requestId, recover } = await failApplicationRead(page, classApplications(post));
  try {
    await page.goto(target);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(page.getByText(new RegExp(requestId))).toBeVisible();
    await expect(page.getByText('Gia sư nộp đơn tổng hợp', { exact: true })).toHaveCount(0);
  } finally { await recover(); }
  await page.getByRole('button', { name: 'Thử tải lại ứng tuyển', exact: true }).click({ timeout: 5_000 });
  await expect(page).toHaveURL(url => url.pathname === target);
  await expect(page.getByText('Gia sư nộp đơn tổng hợp', { exact: true })).toBeVisible();
});

test('T-API-077-WEB-LIVE retries the same class in the desktop application dialog', { timeout: 70_000 }, async () => {
  const { page } = owner;
  const { requestId, recover } = await failApplicationRead(page, classApplications(post));
  const dialog = page.getByRole('dialog', { name: /Ứng viên gia sư/ });
  try {
    await page.goto('/learner/my-classes');
    const card = page.getByRole('article').filter({ has: page.locator(`a[href="/learner/classes/${post}"]`) });
    await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
    await expect(dialog.getByText(new RegExp(requestId))).toBeVisible();
    await expect(dialog.getByText('Chưa có gia sư nào ứng tuyển vào lớp này.')).toHaveCount(0);
  } finally { await recover(); }
  await dialog.getByRole('button', { name: 'Thử tải lại ứng tuyển', exact: true }).click({ timeout: 5_000 });
  await expect(dialog.getByRole('heading', { name: 'Gia sư nộp đơn tổng hợp', exact: true })).toBeVisible();
  await expect(dialog).not.toContainText(requestId);
});

test('T-API-128-WEB-LIVE keeps application errors distinct from an empty result', { timeout: 70_000 }, async () => {
  const { page } = tutor;
  const target = '/tutor/find-students?tab=applications';
  const { requestId, recover } = await failApplicationRead(page, applications);
  try {
    await page.goto(target);
    await expect(page.getByText(new RegExp(requestId)).first()).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole('heading', { name: /Quản lý hồ sơ ứng tuyển \(0/ })).toHaveCount(0);
    await expect(page.getByText('Bạn chưa nộp đơn ứng tuyển nào')).toHaveCount(0);
  } finally { await recover(); }
  await page.getByRole('button', { name: 'Thử tải lại ứng tuyển', exact: true }).click({ timeout: 5_000 });
  await expect(page).toHaveURL(url => url.searchParams.get('tab') === 'applications');
  await expect(page.getByRole('heading', { name: /Quản lý hồ sơ ứng tuyển \(2/ })).toBeVisible();
  await expect(page.getByRole('article').filter({ hasText: withdrawn })).toContainText('Đã rút đơn');
  await expect(page.getByRole('article').filter({ hasText: submitted })).toContainText('Đang chờ phụ huynh phản hồi');
});

test('T-API-128-WEB-LIVE restores the submitted filter in Tutor Classes without showing a false zero', { timeout: 70_000 }, async () => {
  const { page } = tutor;
  const { requestId, recover } = await failApplicationRead(page, applications);
  const section = page.getByRole('region', { name: /Lớp đang ứng tuyển/ });
  try {
    await page.goto('/tutor/classes?tab=applied');
    await expect(section.getByText(new RegExp(requestId))).toBeVisible({ timeout: 5_000 });
    await expect(section.getByRole('heading', { name: /Chờ phản hồi 0/ })).toHaveCount(0);
  } finally { await recover(); }
  await section.getByRole('button', { name: 'Thử tải lại ứng tuyển', exact: true }).click({ timeout: 5_000 });
  await expect(page).toHaveURL(url => url.searchParams.get('tab') === 'applied');
  await expect(section.getByRole('article')).toHaveCount(1);
  await expect(section.getByRole('heading', { name: title, exact: true })).toBeVisible();
  await expect(section.getByText('Lớp có đơn đã rút trong fixture')).toHaveCount(0);
});

// Append to the application fixture after seeding an Offering for each Tutor.
test('T-API-222 validates the actor and accepts only one durable submission', { timeout: 60_000 }, async () => {
  const classId = await createClass('Tin lớp kiểm nộp ứng tuyển lặp');
  const path = classApplications(classId);
  const input = { operationId: randomUUID(), offeringId: tutor.offeringId, coverNote: 'Tôi sẽ ôn lại từng bước giải.' };
  expect((await nativeFetch(new URL(path, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await mutate(owner, path, input)).status()).toBe(403);
  expect((await tutor.page.request.post(path, { headers: { ...tutor.headers, Origin: live.origin }, data: input })).status()).toBe(403);
  for (const data of [{}, { ...input, operationId: 'invalid' }, { ...input, proposedFeeMinor: '1' },
    { ...input, offeringId: 'invalid' }, { ...input, coverNote: 1 }, { ...input, coverNote: 'x'.repeat(5001) }]) {
    expect((await mutate(tutor, path, data)).status()).toBe(400);
  }
  const foreignOffering = await mutate(tutor, path, { ...input, offeringId: otherTutor.offeringId });
  expect(foreignOffering.status()).toBe(409);
  expect((await mutate(tutor, classApplications(randomUUID()), input)).status()).toBe(404);
  const replay = await Promise.all([mutate(tutor, path, input), mutate(tutor, path, input)]);
  expect(replay.map(result => result.status())).toEqual([201, 201]);
  const [first, second] = await Promise.all(replay.map(response => response.json()));
  expect(second).toEqual(first);
  expect(first).toMatchObject({ status: 'submitted', feePerSessionMinor: fee, currency: 'VND' });
  expect((await mutate(tutor, path, { ...input, operationId: randomUUID() })).status()).toBe(409);
  const { rows } = await live.profile.operator.query(
    'SELECT id,tutor_id,status FROM public.class_applications WHERE class_post_id=$1', [classId],
  );
  expect(rows).toEqual([{ id: first.id, tutor_id: tutor.tutorId, status: 'submitted' }]);
});

test('T-API-224 and T-API-225 enforce actor, resource, DTO and a single terminal application state', { timeout: 60_000 }, async () => {
  const classId = await createClass('Tin lớp kiểm từ chối đơn trái quyền');
  const applicationId = await apply(classId, tutor);
  const path = classApplications(classId) + '/' + applicationId;
  for (const [actor, wrongRole, outsider, action] of [
    [owner, tutor, independent, 'reject'], [tutor, owner, otherTutor, 'withdraw'],
  ]) {
    const url = path + '/' + action;
    expect((await nativeFetch(new URL(url, live.origin), { method: 'POST' })).status).toBe(401);
    expect((await mutate(wrongRole, url, {})).status()).toBe(403);
    expect((await actor.page.request.post(url, { headers: { ...actor.headers, Origin: live.origin }, data: {} })).status()).toBe(403);
    expect((await mutate(actor, url, { applicationId })).status()).toBe(400);
    expect((await mutate(actor, url + '?status=rejected', {})).status()).toBe(400);
    expect((await mutate(actor, classApplications(randomUUID()) + '/' + applicationId + '/' + action, {})).status()).toBe(404);
    expect((await mutate(outsider, url, {})).status()).toBe(404);
  }
  const rejected = await Promise.all([mutate(owner, path + '/reject', {}), mutate(owner, path + '/reject', {})]);
  expect(rejected.map(response => response.status())).toEqual([200, 200]);
  for (const response of rejected) expect(await response.json()).toMatchObject({ id: applicationId, status: 'rejected' });
  expect((await mutate(tutor, path + '/withdraw', {})).status()).toBe(409);
  const { rows } = await live.profile.operator.query('SELECT status FROM public.class_applications WHERE id=$1', [applicationId]);
  expect(rows).toEqual([{ status: 'rejected' }]);
  const otherClass = await createClass('Tin ôn luyện nhiều dạng hàm số');
  const otherApplication = await apply(otherClass, tutor);
  const otherPath = classApplications(otherClass) + '/' + otherApplication;
  const withdrawing = await Promise.all([mutate(tutor, otherPath + '/withdraw', {}), mutate(tutor, otherPath + '/withdraw', {})]);
  expect(withdrawing.map(response => response.status())).toEqual([200, 200]);
  for (const response of withdrawing) expect(await response.json()).toMatchObject({ id: otherApplication, status: 'withdrawn' });
  expect((await mutate(owner, otherPath + '/reject', {})).status()).toBe(409);
  const stored = await live.profile.operator.query('SELECT status,withdrawn_at FROM public.class_applications WHERE id=$1', [otherApplication]);
  expect(stored.rows).toEqual([{ status: 'withdrawn', withdrawn_at: expect.any(Date) }]);
});

test('T-API-222-WEB-SYNC and T-API-225-WEB-SYNC reflect submission and withdrawal in the Tutor desktop views', { timeout: 75_000 }, async () => {
  const title = 'Tin lớp kiểm nút ứng tuyển sau khi gửi';
  const classId = await createClass(title);
  const { page } = tutor;
  const classCard = async () => {
    const search = page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
    await search.getByRole('searchbox', { name: 'Tìm lớp học', exact: true }).fill(title);
    await search.locator('button[type="submit"]').click();
    const card = page.getByRole('article').filter({ hasText: classId });
    await expect(card).toBeVisible();
    return card;
  };
  await page.goto('/tutor/find-students');
  const documentBefore = await page.evaluate(() => performance.timeOrigin);
  const card = await classCard();
  await card.getByRole('button', { name: 'Ứng tuyển nhận lớp' }).click();
  const applyPath = classApplications(classId);
  const submitting = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === applyPath);
  await page.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển' }).click();
  const submitted = await submitting;
  expect(submitted.status()).toBe(201);
  expect(submitted.request().postDataJSON()).not.toHaveProperty('feePerSessionMinor');
  const { id } = await submitted.json();
  await expect(page).toHaveURL(url => url.searchParams.get('tab') === 'applications');
  const application = page.getByRole('article').filter({ hasText: id });
  await expect(application).toContainText('Đang chờ phụ huynh phản hồi');
  await page.getByRole('tab', { name: /Bảng tin Lớp học Mới/ }).click();
  const current = await classCard();
  await expect(current.getByRole('button', { name: 'Đã nộp đơn ứng tuyển' })).toBeDisabled({ timeout: 4_000 });
  await page.getByRole('tab', { name: /Đơn ứng tuyển của tôi/ }).click();
  const withdrawing = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === applyPath + '/' + id + '/withdraw');
  await application.getByRole('button', { name: 'Rút đơn ứng tuyển' }).click();
  expect((await withdrawing).status()).toBe(200);
  await expect(application).toContainText('Đã rút đơn');
  await expect(application.getByRole('button', { name: 'Rút đơn ứng tuyển' })).toHaveCount(0);
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentBefore);
});

test('TF-APP-04 and T-API-224-WEB-SYNC retain the rejected candidate status across desktop screens', { timeout: 70_000 }, async () => {
  const name = 'Tin lớp kiểm cập nhật trạng thái ứng viên';
  const classId = await createClass(name);
  const applicationId = await apply(classId, tutor);
  const { page } = owner;
  await page.goto('/learner/my-classes');
  const card = page.getByRole('article').filter({ has: page.locator(`a[href="/learner/classes/${classId}"]`) });
  await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
  const dialog = page.getByRole('dialog', { name: /Ứng viên gia sư/ });
  const application = dialog.getByRole('article').filter({ hasText: 'Gia sư nộp đơn tổng hợp' });
  await expect(application.getByText('Chờ lựa chọn', { exact: true })).toBeVisible();
  const request = page.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === classApplications(classId) + '/' + applicationId + '/reject');
  await application.getByRole('button', { name: 'Từ chối ứng viên' }).click();
  expect((await request).status()).toBe(200);
  await expect(application.getByText('Không chọn', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Đóng bảng so sánh' }).click();
  const documentBefore = await page.evaluate(() => performance.timeOrigin);
  await card.getByRole('link', { name: 'Xem chi tiết lớp', exact: true }).click();
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentBefore);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByText('Không chọn', { exact: true })).toBeVisible();
});

test('TF-APP-02 and T-API-223-WEB-SYNC require explicit consent and roll back an unfunded choice', { timeout: 60_000 }, async () => {
  const title = 'Lớp luyện đa thức';
  const classId = await createClass(title);
  const applicationId = await apply(classId, tutor);
  const action = classApplications(classId) + '/' + applicationId + '/accept';
  const operationId = randomUUID();
  const accepted = { operationId, paymentConsent: true };
  const db = live.profile.operator;
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [owner.id]);
  const ledgerBefore = (await db.query('SELECT id FROM public.ledger_transactions ORDER BY id')).rows;
  expect((await nativeFetch(new URL(action, live.origin), { method: 'POST' })).status).toBe(401);
  expect((await owner.page.request.post(action, { headers: { ...owner.headers, Origin: live.origin }, data: accepted })).status()).toBe(403);
  expect((await mutate(tutor, action, accepted)).status()).toBe(403);
  expect((await mutate(independent, action, accepted)).status()).toBe(404);
  for (const body of [{ operationId }, { operationId, paymentConsent: false },
    { ...accepted, operationId: 'invalid' }, { ...accepted, feePerSessionMinor: '1' }]) {
    expect((await mutate(owner, action, body)).status()).toBe(400);
  }
  const unavailable = await mutate(owner, action, accepted);
  const error = await unavailable.json();
  expect(unavailable.status(), String(error.code || error.message)).toBe(409);
  expect(error).toMatchObject({ code: 'INSUFFICIENT_BALANCE' });
  const { page } = owner;
  await page.goto('/learner/my-classes');
  const card = page.getByRole('article').filter({ has: page.locator(`a[href="/learner/classes/${classId}"]`) });
  await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
  const dialog = page.getByRole('dialog', { name: /Ứng viên gia sư/ });
  const choose = dialog.getByRole('button', { name: 'Xác nhận giữ học phí & chọn gia sư', exact: true });
  await expect(choose).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /Tôi đồng ý giữ toàn bộ học phí/ }).check();
  const requested = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === action);
  await choose.click();
  const reply = await requested;
  expect(reply.status()).toBe(409);
  expect(reply.request().postDataJSON()).toMatchObject({ operationId: expect.any(String), paymentConsent: true });
  await expect(dialog.getByRole('status').filter({ hasText: /Số dư/i })).toBeVisible();
  expect((await db.query('SELECT status FROM public.class_applications WHERE id=$1', [applicationId])).rows).toEqual([{ status: 'submitted' }]);
  expect((await db.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
    .toEqual([{ status: 'open', selected_application_id: null }]);
  expect((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows).toEqual([]);
  expect((await db.query('SELECT id FROM public.ledger_transactions ORDER BY id')).rows).toEqual(ledgerBefore);
});

test('TF-APP-01 and TF-APP-03 reserve each session once and allow one application to reach BIND', { timeout: 75_000 }, async () => {
  const db = live.profile.operator;
  const classId = await createClass('Tin lớp kiểm hai lựa chọn đồng thời');
  const first = await apply(classId, tutor);
  const second = await apply(classId, otherTutor);
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [owner.id]);
  const depositId = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    1440000,$3)`, [owner.id, depositId, 's2-app-fixture-' + depositId]);

  await live.scheduling.pause();
  let chosenRequest;
  let unselectedApplication;
  try {
    const submissions = [first, second].map(id => ({
      id, path: classApplications(classId) + '/' + id + '/accept', data: { operationId: randomUUID(), paymentConsent: true },
    }));
    const responses = await Promise.all(submissions.map(item => mutate(owner, item.path, item.data)));
    expect(responses.map(response => response.status()).sort()).toEqual([200, 409]);
    const winner = responses.findIndex(response => response.status() === 200);
    unselectedApplication = submissions[1 - winner].id;
    const receipt = await responses[winner].json();
    expect(receipt).toMatchObject({ requestId: expect.any(String), status: 'queued' });
    chosenRequest = receipt.requestId;
    const same = await mutate(owner, submissions[winner].path, submissions[winner].data);
    expect(same.status()).toBe(200);
    expect((await same.json()).requestId).toBe(chosenRequest);
    expect((await db.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
      .toEqual([{ status: 'open', selected_application_id: submissions[winner].id }]);
    expect((await db.query('SELECT id,status FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows)
      .toEqual([{ id: chosenRequest, status: 'pending' }]);
    expect((await db.query('SELECT id FROM public.lessons WHERE request_id=$1', [chosenRequest])).rows).toEqual([]);
    expect((await db.query(`SELECT amount_minor::text AS amount,session_count AS sessions,status
      FROM tnm_private.request_tuition_reservations WHERE request_id=$1`, [chosenRequest])).rows)
      .toEqual([{ amount: '720000', sessions: 4, status: 'reserved' }]);
    expect((await db.query(`SELECT COUNT(*)::int AS count FROM public.ledger_transactions
      WHERE reference_id=$1 AND transaction_type='escrow_hold' AND status='posted'`, [chosenRequest])).rows)
      .toEqual([{ count: 1 }]);
  } finally { await live.scheduling.resume(); }
  await expect.poll(async () => (await db.query('SELECT status FROM public.class_posts WHERE id=$1', [classId])).rows, { timeout: 25_000 })
    .toEqual([{ status: 'matched' }]);
  const afterMatch = await mutate(owner, classApplications(classId) + '/' + unselectedApplication + '/accept',
    { operationId: randomUUID(), paymentConsent: true });
  expect(afterMatch.status()).toBe(409);
  expect((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows)
    .toEqual([{ id: chosenRequest }]);
  const { rows: lessons } = await db.query('SELECT starts_at,ends_at FROM public.lessons WHERE request_id=$1 ORDER BY starts_at', [chosenRequest]);
  expect(lessons).toHaveLength(4);
  expect(lessons.slice(1).map((row, index) => row.starts_at.getTime() - lessons[index].starts_at.getTime())).toEqual(Array(3).fill(7 * 86400_000));
  expect(lessons.map(row => row.ends_at.getTime() - row.starts_at.getTime())).toEqual(Array(4).fill(45 * 60_000));
});

test('T-API-223-WEB-SYNC shows a pending desktop choice and the confirmed schedule after BIND', { timeout: 90_000 }, async () => {
  const title = 'Lớp ôn tập phương trình qua các bài thực hành';
  const classId = await createClass(title, { weekday: 4, startsAt: '17:00' });
  const first = await apply(classId, tutor);
  const declined = await apply(classId, otherTutor);
  const base = classApplications(classId);
  expect((await mutate(owner, base + '/' + declined + '/reject', {})).status()).toBe(200);
  const db = live.profile.operator;
  const deposit = randomUUID();
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [owner.id]);
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [owner.id, deposit, 's2-app-web-fixture-' + deposit]);
  const { page } = owner;
  await page.goto('/learner/my-classes');
  const card = page.getByRole('article').filter({ has: page.locator(`a[href="/learner/classes/${classId}"]`) });
  await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
  const dialog = page.getByRole('dialog', { name: /Ứng viên gia sư/ });
  await expect(dialog.getByRole('article')).toHaveCount(2);
  const discarded = dialog.getByRole('article').filter({ hasText: 'Gia sư ngoài phạm vi ứng tuyển' });
  await expect(discarded.getByText('Không chọn', { exact: true })).toBeVisible();
  const candidate = dialog.getByRole('article').filter({ hasText: 'Gia sư nộp đơn tổng hợp' });
  await dialog.getByRole('checkbox', { name: /Tôi đồng ý giữ toàn bộ học phí/ }).check();
  const documentBefore = await page.evaluate(() => performance.timeOrigin);

  let requestId;
  await live.scheduling.pause();
  try {
    const accepting = page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === base + '/' + first + '/accept');
    await candidate.getByRole('button', { name: 'Xác nhận giữ học phí & chọn gia sư' }).click();
    const reply = await accepting;
    expect(reply.status()).toBe(200);
    ({ requestId } = await reply.json());
    await expect(page.getByRole('status').filter({ hasText: 'Máy chủ đang tối ưu lịch' })).toBeVisible();
    expect((await db.query('SELECT id FROM public.lessons WHERE request_id=$1', [requestId])).rows).toEqual([]);
  } finally { await live.scheduling.resume(); }
  await expect(page.getByRole('status').filter({ hasText: 'Máy chủ đã xác nhận ghép lớp và lịch học.' })).toBeVisible({ timeout: 25_000 });
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentBefore);
  const apps = await (await get(owner, base)).json();
  expect(apps.data.find(row => row.id === declined).status).toBe('rejected');
  const { rows } = await db.query(`SELECT r.status, count(l.id)::int AS lessons
    FROM public.tutoring_requests r JOIN public.lessons l ON l.request_id=r.id
    WHERE r.id=$1 GROUP BY r.status`, [requestId]);
  expect(rows).toEqual([{ status: 'accepted', lessons: 4 }]);
});

test('TF-APP-04 reads the same applications and pending count across Learner and Tutor desktop routes', { timeout: 90_000 }, async () => {
  const title = 'Lớp đọc tình trạng hai hồ sơ ứng tuyển';
  const classId = await createClass(title);
  const kept = await apply(classId, tutor);
  const toWithdraw = await apply(classId, otherTutor);
  const base = classApplications(classId);
  const learner = owner.page;
  const applying = tutor.page;
  const withdrawing = otherTutor.page;
  await Promise.all([
    learner.goto('/learner/my-classes'),
    applying.goto('/tutor/classes?tab=applied'),
    withdrawing.goto('/tutor/find-students?tab=applications'),
  ]);
  const applicants = learner.getByRole('dialog', { name: /Ứng viên gia sư/ });
  const classCard = learner.getByRole('article').filter({ has: learner.locator(`a[href="/learner/classes/${classId}"]`) });
  await classCard.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
  await expect(applicants.getByRole('article')).toHaveCount(2);
  const pending = applying.getByRole('region', { name: /Lớp đang ứng tuyển/ });
  await expect(pending.getByRole('heading', { name: title, exact: true })).toBeVisible();
  const withdrawnCard = withdrawing.getByRole('article').filter({ hasText: toWithdraw });
  const update = withdrawing.waitForResponse(response => response.request().method() === 'POST'
    && new URL(response.url()).pathname === base + '/' + toWithdraw + '/withdraw');
  await withdrawnCard.getByRole('button', { name: 'Rút đơn ứng tuyển' }).click();
  expect((await update).status()).toBe(200);
  await expect(withdrawnCard).toContainText('Đã rút đơn');
  await applicants.getByRole('button', { name: 'Đóng bảng so sánh' }).click();
  await classCard.getByRole('link', { name: 'Xem chi tiết lớp', exact: true }).click();
  await expect(learner.getByText('2 hồ sơ ứng tuyển trong trang từ máy chủ.')).toBeVisible();
  await expect(learner.getByText('Chờ lựa chọn', { exact: true })).toBeVisible();
  await expect(learner.getByText('Đã rút đơn', { exact: true })).toBeVisible();
  const DB = live.profile.operator;
  const { rows } = await DB.query('SELECT id,status FROM public.class_applications WHERE class_post_id=$1 ORDER BY status DESC', [classId]);
  expect(rows).toEqual([{ id: toWithdraw, status: 'withdrawn' }, { id: kept, status: 'submitted' }]);
  expect((await DB.query('SELECT selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
    .toEqual([{ selected_application_id: null }]);
  expect((await DB.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows).toEqual([]);
});

test('T-API-222-SCOPE-OWN keeps two Tutor sessions and Offering ownership independent', { timeout: 60000 }, async () => {
  const classId = await createClass('Lớp tổng hợp kiểm đúng tài khoản ứng tuyển');
  const path = classApplications(classId);
  const first = await apply(classId, tutor);
  const db = live.profile.operator;
  const persisted = () => db.query(`SELECT id,tutor_id,offering_id,status FROM public.class_applications
    WHERE class_post_id=$1 ORDER BY id`, [classId]).then(result => result.rows);
  const ledger = () => db.query('SELECT id,status FROM public.ledger_transactions ORDER BY id').then(result => result.rows);
  const beforeRows = await persisted();
  const beforeLedger = await ledger();
  const input = { operationId: randomUUID(), offeringId: otherTutor.offeringId };
  expect(tutor.id).not.toBe(otherTutor.id);
  expect(tutor.headers['X-Account-Context']).not.toBe(otherTutor.headers['X-Account-Context']);
  const contextMismatch = await otherTutor.page.request.post(path, {
    headers: { ...tutor.headers, Origin: live.origin, 'X-CSRF-Token': await sessionCsrf(otherTutor) },
    data: input,
  });
  expect(contextMismatch.status()).toBe(409);
  expect(await contextMismatch.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  const foreignOffering = await mutate(otherTutor, path, { ...input, offeringId: tutor.offeringId });
  expect(foreignOffering.status()).toBe(409);
  expect((await mutate(otherTutor, classApplications(randomUUID()), input)).status()).toBe(404);
  expect(await persisted()).toEqual(beforeRows);
  expect(await ledger()).toEqual(beforeLedger);

  const second = await mutate(otherTutor, path, input);
  expect(second.status()).toBe(201);
  const application = await second.json();
  expect(application).toMatchObject({ status: 'submitted', feePerSessionMinor: fee, currency: 'VND' });
  expect(await persisted()).toEqual(expect.arrayContaining([
    { id: first, tutor_id: tutor.tutorId, offering_id: tutor.offeringId, status: 'submitted' },
    { id: application.id, tutor_id: otherTutor.tutorId, offering_id: otherTutor.offeringId, status: 'submitted' },
  ]));
  expect(await persisted()).toHaveLength(2);
  expect(await ledger()).toEqual(beforeLedger);
});

test('TF-APP-02 Learner cannot select and fund a Tutor restricted after submission', { timeout: 60000 }, async () => {
  const classId = await createClass('Tin tổng hợp kiểm chọn ứng viên bị hạn chế');
  const applicationId = await apply(classId, tutor);
  const db = live.profile.operator;
  await db.query(`INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
    VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING`, [owner.id]);
  const deposit = randomUUID();
  await db.query(`SELECT tnm_private.wallet_sandbox_post('deposit',$2,
    (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
    (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
    720000,$3)`, [owner.id, deposit, 's2-app-restriction-' + deposit]);
  const financialState = () => db.query(`SELECT
    (SELECT count(*)::int FROM public.ledger_transactions) AS transactions,
    (SELECT count(*)::int FROM public.ledger_entries) AS entries,
    (SELECT count(*)::int FROM tnm_private.request_tuition_reservations) AS reservations,
    (SELECT count(*)::int FROM tnm_private.request_tuition_allocations) AS allocations,
    (SELECT count(*)::int FROM public.lessons) AS lessons`).then(result => result.rows);
  const before = await financialState();
  const { page } = owner;
  await page.goto('/learner/my-classes');
  const card = page.getByRole('article').filter({ has: page.locator(`a[href="/learner/classes/${classId}"]`) });
  await card.getByRole('button', { name: 'Xem hồ sơ ứng tuyển' }).click();
  const dialog = page.getByRole('dialog', { name: /Ứng viên gia sư/ });
  const candidate = dialog.getByRole('article').filter({ hasText: 'Gia sư nộp đơn tổng hợp' });
  await dialog.getByRole('checkbox', { name: /Tôi đồng ý giữ toàn bộ học phí/ }).check();
  const choose = candidate.getByRole('button', { name: 'Xác nhận giữ học phí & chọn gia sư', exact: true });
  await expect(choose).toBeEnabled();
  const { rows: [restriction] } = await db.query(`INSERT INTO public.account_restrictions(user_id,restriction_type,reason,starts_at)
    VALUES ($1,'cannot_accept_classes','Hạn chế nhận lớp theo fixture S2','2026-12-07T00:00:00Z') RETURNING id`, [tutor.id]);
  try {
    const path = `${classApplications(classId)}/${applicationId}/accept`;
    const selecting = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path);
    await choose.click();
    const denied = await selecting;
    expect(denied.request().postDataJSON()).toMatchObject({ operationId: expect.any(String), paymentConsent: true });
    expect(denied.status()).toBe(409);
    expect(await denied.json()).toMatchObject({ code: 'TUTOR_NEW_CLASSES_RESTRICTED' });
    const status = dialog.getByRole('status').filter({ hasText: 'Gia sư đang bị hạn chế nhận nghĩa vụ dạy mới.' });
    await expect(status).toBeVisible();
    await expect(status).not.toContainText('TUTOR_NEW_CLASSES_RESTRICTED');
    expect((await db.query('SELECT status,selected_at FROM public.class_applications WHERE id=$1', [applicationId])).rows)
      .toEqual([{ status: 'submitted', selected_at: null }]);
    expect((await db.query('SELECT status,selected_application_id FROM public.class_posts WHERE id=$1', [classId])).rows)
      .toEqual([{ status: 'open', selected_application_id: null }]);
    expect((await db.query('SELECT id FROM public.tutoring_requests WHERE class_post_id=$1', [classId])).rows).toEqual([]);
    expect(await financialState()).toEqual(before);
  } finally {
    await db.query('UPDATE public.account_restrictions SET lifted_at=clock_timestamp() WHERE id=$1', [restriction.id]);
  }
});
