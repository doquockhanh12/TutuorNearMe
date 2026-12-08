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
let live, browser, owner, independent, tutor, otherTutor, post, submitted, withdrawn;

const classApplications = id => `/api/classes/${id}/applications`;
const get = (actor, path) => actor.page.request.get(path, { headers: actor.headers });

async function mutate(actor, path, data) {
  const response = await get(actor, '/api/auth/csrf/session');
  expect(response.status()).toBe(200);
  return actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await response.json()).csrfToken },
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

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') {
      throw new Error('Application read fixture denied outbound request');
    }
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  const db = live.profile.operator;
  browser = await browserFixture();
  await seedPolicies(db);
  owner = await open(await seedAccount(db, 'learner', 'Người học có đơn ứng tuyển', 451), 'learner', '/learner/my-classes');
  independent = await open(await seedAccount(db, 'learner', 'Người học khác kiểm ứng tuyển', 452), 'learner', '/learner/my-classes');
  tutor = await open(await seedAccount(db, 'tutor', 'Gia sư nộp đơn tổng hợp', 453), 'tutor', '/tutor/find-students');
  otherTutor = await open(await seedAccount(db, 'tutor', 'Gia sư ngoài phạm vi ứng tuyển', 454), 'tutor', '/tutor/find-students');
  const { rows: [{ id: disciplineId }] } = await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ('Đại số ứng tuyển','s2-applications-read','academic') RETURNING id",
  );
  const { rows: [{ id: levelId }] } = await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ('Cấp học ứng tuyển','S2_APPLICATIONS_LEVEL') RETURNING id",
  );
  const offeringId = randomUUID();
  await db.query('BEGIN');
  try {
    await db.query(`INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,session_minutes,status)
      VALUES($1,$2,$3,'Đại số ứng tuyển',45,'active')`, [offeringId, tutor.tutorId, disciplineId]);
    await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES ($1,$2)', [offeringId, fee]);
    await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES ($1,$2)', [offeringId, levelId]);
    await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES ($1,'online')", [offeringId]);
    await db.query(`INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision)
      VALUES ($1,2,'17:00','Asia/Ho_Chi_Minh',1)`, [offeringId]);
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  async function create(classTitle) {
    const result = await mutate(owner, '/api/classes', {
      operationId: randomUUID(), title: classTitle, disciplineId, educationLevelIds: [levelId], format: 'online',
      learningGoal: 'Giải phương trình theo các bài tập tổng hợp để kiểm phạm vi hồ sơ ứng tuyển.',
      feePerSessionMinor: fee, sessionMinutes: 45, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:00' }] },
    });
    expect(result.status()).toBe(201);
    return (await result.json()).id;
  }
  async function apply(classId) {
    const result = await mutate(tutor, classApplications(classId), {
      operationId: randomUUID(), offeringId, coverNote: 'Kế hoạch luyện đại số được gửi từ tài khoản gia sư tổng hợp.',
    });
    expect(result.status()).toBe(201);
    return (await result.json()).id;
  }
  post = await create(title);
  submitted = await apply(post);
  const second = await create('Lớp có đơn đã rút trong fixture');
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
