import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const offerings = '/api/tutors/me/offerings';
const availability = '/api/tutors/me/availability';
const subjectPath = '/api/tutors/me/subjects/';
const disciplineName = 'Đại số vòng đời Offering';
const levelName = 'Cấp học Offering tổng hợp';
const initialTitle = 'Gói đại số bản nháp tổng hợp';
const updatedTitle = 'Gói đại số sau khi sửa bản nháp';
const tuition = '9007199254740993';
const contexts = [];
const sessions = new Map();
const nativeFetch = globalThis.fetch;
let live, browser, tutor, learner, disciplineId, levelId, ownedSubject, unrelatedSubject;

before(async () => {
  globalThis.fetch = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname !== '127.0.0.1') throw new Error('S2 Offering fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  tutor = await seedAccount(db, 'tutor', 'Gia sư kiểm vòng đời Offering', 461);
  learner = await seedAccount(db, 'learner', 'Học viên kiểm vòng đời Offering', 462);
  disciplineId = (await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-offer-lifecycle','academic') RETURNING id", [disciplineName],
  )).rows[0].id;
  levelId = (await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ($1,'S2_OFFER_LIFECYCLE') RETURNING id", [levelName],
  )).rows[0].id;
  [ownedSubject, unrelatedSubject] = (await db.query(
    "INSERT INTO public.subjects(name,slug,discipline_id) VALUES ('Môn cũ sở hữu','s2-old-owned',$1),('Môn cũ khác','s2-old-other',$1) RETURNING id",
    [disciplineId],
  )).rows.map(row => row.id);
  await db.query('INSERT INTO public.tutor_subjects(tutor_id,subject_id) VALUES ($1,$2)', [tutor.tutorId, ownedSubject]);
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

async function openAccount(account, role) {
  const target = role === 'tutor' ? '/tutor/post-class' : '/learner/search';
  const existing = sessions.get(account.id);
  if (existing) {
    existing.calls.length = 0;
    existing.errors.length = 0;
    await existing.page.goto(target);
    return existing;
  }
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const calls = [], errors = [];
  page.on('request', request => calls.push({ method: request.method(), path: new URL(request.url()).pathname }));
  page.on('pageerror', error => errors.push(error.message));
  const headers = await signIn(page, account, role, target);
  const session = { page, headers, calls, errors };
  sessions.set(account.id, session);
  return session;
}

async function apiChange(actor, method, path, data) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  return actor.page.request.fetch(path, {
    method, data, headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
  });
}

async function legacySnapshot() {
  const db = live.profile.operator;
  return {
    subjects: (await db.query('SELECT subject_id FROM public.tutor_subjects WHERE tutor_id=$1 ORDER BY subject_id', [tutor.tutorId])).rows,
    slots: (await db.query('SELECT id FROM public.tutor_availability_slots WHERE tutor_id=$1 ORDER BY id', [tutor.tutorId])).rows,
    revision: (await db.query('SELECT availability_revision::text AS revision FROM public.tutor_profiles WHERE id=$1', [tutor.tutorId])).rows,
    ledger: (await db.query('SELECT id,status FROM public.ledger_transactions ORDER BY id')).rows,
  };
}

test('T-API-129-GUARD T-API-168-GUARD T-API-299-GUARD retire global availability and protect legacy subject storage', { timeout: 180_000 }, async () => {
  const actor = await openAccount(tutor, 'tutor');
  const snapshot = await legacySnapshot();
  const range = { from: '2035-01-01T00:00:00Z', to: '2035-01-02T00:00:00Z' };
  const retiredRead = await actor.page.request.get(availability, { params: range, headers: actor.headers });
  expect(retiredRead.status()).toBe(410);
  expect(await retiredRead.json()).toMatchObject({ code: 'GLOBAL_AVAILABILITY_REMOVED' });
  const retiredWrite = await apiChange(actor, 'PUT', availability, { expectedRevision: '0', ...range, slots: [] });
  expect(retiredWrite.status()).toBe(410);
  expect(await retiredWrite.json()).toMatchObject({ code: 'GLOBAL_AVAILABILITY_REMOVED' });
  const empty = await apiChange(actor, 'PATCH', subjectPath + ownedSubject, {});
  expect(empty.status()).toBe(400);
  expect(await empty.json()).toMatchObject({ code: 'EMPTY_TUTOR_SUBJECT_UPDATE' });
  expect((await apiChange(actor, 'PATCH', subjectPath + unrelatedSubject, {})).status()).toBe(404);
  expect(await legacySnapshot()).toEqual(snapshot);

  await actor.page.goto('/tutor/availability');
  await expect(actor.page).toHaveURL(url => url.pathname === '/tutor/timetable');
  await expect(actor.page.getByRole('heading', { name: /Thời khóa biểu giảng dạy/i }).first()).toBeVisible();
  await actor.page.goto('/tutor/profile');
  await expect(actor.page.getByRole('main')).toBeVisible();
  assert.deepEqual(actor.calls.filter(call => call.path === availability || (call.method === 'PATCH' && call.path.startsWith(subjectPath))), []);
  assert.deepEqual(actor.errors, []);
});

test('T-API-129-WEB-0CALL T-API-168-WEB-0CALL T-API-299-WEB-0CALL save and publish an Offering with its own schedule and fixed VND fee', { timeout: 180_000 }, async () => {
  const teacher = await openAccount(tutor, 'tutor');
  const view = await openAccount(learner, 'learner');
  const { page } = teacher;
  const snapshot = await legacySnapshot();
  const reply = (method, path) => page.waitForResponse(response => response.request().method() === method && new URL(response.url()).pathname === path);
  await page.getByRole('button', { name: 'Thêm gói môn dạy mới', exact: true }).click();
  const create = page.getByRole('dialog', { name: 'Thêm gói môn dạy mới' });
  await create.getByLabel('Tên gói môn dạy *').fill(initialTitle);
  await create.getByRole('combobox', { name: 'Môn học *', exact: true }).selectOption(disciplineId);
  await create.getByLabel('Thời lượng mỗi buổi (phút) *').fill('45');
  await create.getByLabel('Học phí mỗi buổi (VNĐ) *').fill(tuition);
  await create.getByRole('checkbox', { name: /Trực tuyến|Online/i }).check();
  await create.getByRole('checkbox', { name: levelName, exact: true }).check();
  const proposed = create.getByRole('group', { name: 'Lịch đề xuất hằng tuần' });
  if (!(await proposed.getByLabel('Giờ bắt đầu buổi 1', { exact: true }).count())) {
    await proposed.getByRole('button', { name: 'Thêm buổi mỗi tuần' }).click();
  }
  await proposed.getByLabel('Ngày học buổi 1', { exact: true }).selectOption('2');
  await proposed.getByLabel('Giờ bắt đầu buổi 1', { exact: true }).fill('17:30');
  await create.getByRole('checkbox', { name: /Công bố gói môn ngay/ }).uncheck();
  const created = reply('POST', offerings);
  await create.getByRole('button', { name: 'Tạo gói môn dạy', exact: true }).click();
  const creation = await created;
  const draft = await creation.json();
  expect({ status: creation.status(), code: draft.code }).toEqual({ status: 201, code: undefined });
  expect(creation.request().postDataJSON()).toMatchObject({
    disciplineId, educationLevelIds: [levelId], status: 'draft', feePerSessionMinor: tuition,
    sessionMinutes: 45, formats: ['online'], schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '17:30' }] },
  });
  const path = offerings + '/' + draft.id;
  const publicPath = '/api/tutors/' + tutor.tutorId + '/offerings/' + draft.id;
  const card = page.locator('.tutor-offering-card').filter({ hasText: initialTitle });
  await expect(card).toContainText('9.007.199.254.740.993');
  expect((await view.page.request.get(publicPath, { headers: view.headers })).status()).toBe(404);
  await card.getByRole('button', { name: 'Chỉnh sửa gói môn dạy' }).click();
  const edit = page.getByRole('dialog', { name: 'Chỉnh sửa gói môn dạy' });
  await expect(edit.getByLabel('Học phí mỗi buổi (VNĐ) *')).toBeDisabled();
  await edit.getByLabel('Tên gói môn dạy *').fill(updatedTitle);
  await edit.getByLabel('Giờ bắt đầu buổi 1', { exact: true }).fill('18:15');
  const saved = page.waitForResponse(response => {
    const url = new URL(response.url());
    return ['PATCH', 'POST'].includes(response.request().method()) && (url.pathname === path || url.pathname.startsWith(path + '/'));
  });
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
  const actual = await saved;
  expect({ method: actual.request().method(), path: new URL(actual.url()).pathname, status: actual.status() })
    .toEqual({ method: 'PATCH', path, status: 200 });
  expect(actual.request().postDataJSON()).toMatchObject({ title: updatedTitle, schedule: { slots: [{ weekday: 2, startsAt: '18:15' }] } });
  expect(actual.request().postDataJSON()).not.toHaveProperty('feePerSessionMinor');
  const updated = page.locator('.tutor-offering-card').filter({ hasText: updatedTitle });
  await expect(updated).toContainText('Bản nháp');

  const published = reply('POST', path + '/publish');
  await updated.getByRole('button', { name: 'Công bố gói môn' }).click();
  const publication = await published;
  expect(publication.status()).toBe(200);
  await expect(updated).toContainText('Đang mở tuyển sinh');
  const visible = await view.page.request.get(publicPath, { headers: view.headers });
  expect(visible.status()).toBe(200);
  expect(await visible.json()).toMatchObject({ id: draft.id, title: updatedTitle, feePerSessionMinor: tuition });

  const archived = reply('POST', path + '/archive');
  await updated.getByRole('button', { name: 'Lưu trữ gói môn' }).click();
  expect((await archived).status()).toBe(200);
  await expect(updated).toContainText('Đã lưu trữ');
  expect((await view.page.request.get(publicPath, { headers: view.headers })).status()).toBe(404);
  const record = await live.profile.operator.query(
    'SELECT o.status,o.title,p.fee_per_session_minor::text AS fee FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id WHERE o.id=$1',
    [draft.id],
  );
  expect(record.rows).toEqual([{ status: 'archived', title: updatedTitle, fee: tuition }]);
  expect(await legacySnapshot()).toEqual(snapshot);
  assert.deepEqual(teacher.calls.filter(call => call.path === availability || (call.method === 'PATCH' && call.path.startsWith(subjectPath))), []);
  assert.deepEqual(teacher.errors, []);
});

test('TUT-05 desktop reports a duplicate Offering as awaiting moderation and leaves it unpublished', { timeout: 180_000 }, async () => {
  const tutorSession = await openAccount(tutor, 'tutor');
  const { page } = tutorSession;
  const title = 'Gói luyện đại số có nội dung giống nhau';
  const db = live.profile.operator;
  const active = randomUUID();
  const id = randomUUID();
  await db.query('BEGIN');
  try {
    for (const [offeringId, status] of [[active, 'active'], [id, 'draft']]) {
      await db.query(
        "INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status) VALUES($1,$2,$3,$4,'Ôn phương trình và giải bài tập cùng gia sư.',45,$5)",
        [offeringId, tutor.tutorId, disciplineId, title, status],
      );
      await db.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,180000)', [offeringId]);
      await db.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [offeringId, levelId]);
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [offeringId]);
      await db.query("INSERT INTO tnm_private.offering_schedule_proposals(offering_id,weekday,starts_local,timezone,revision) VALUES($1,4,'16:00','Asia/Ho_Chi_Minh',1)", [offeringId]);
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  const path = offerings + '/' + id + '/publish';
  await page.reload();
  const draft = page.locator('.tutor-offering-card').filter({ hasText: title }).filter({ hasText: 'Bản nháp' });
  const reviewed = page.waitForResponse(response => new URL(response.url()).pathname === path);
  await draft.getByRole('button', { name: 'Công bố gói môn' }).click();
  const receipt = await reviewed;
  expect(receipt.status()).toBe(200);
  expect(await receipt.json()).toMatchObject({ id, status: 'draft', moderation_status: 'pending' });
  await expect(page.getByText('Gói môn dạy đang chờ kiểm duyệt.', { exact: true })).toBeVisible();
  await expect(draft.getByRole('button', { name: 'Công bố gói môn' })).toBeVisible();
  const stored = await db.query('SELECT status FROM public.tutor_offerings WHERE id=$1', [id]);
  expect(stored.rows).toEqual([{ status: 'draft' }]);
  assert.deepEqual(tutorSession.errors, []);
});

test('TUT-05 creates a draft without a schedule from Profile and adds the schedule before publishing', { timeout: 180_000 }, async () => {
  const profileActor = await seedAccount(live.profile.operator, 'tutor', 'Gia sư quản lý gói môn từ hồ sơ', 464);
  const { page, headers, errors } = await openAccount(profileActor, 'tutor');
  const title = 'Gói luyện đại số từ hồ sơ tổng hợp';
  await page.goto('/tutor/profile');
  await page.getByRole('button', { name: 'Thêm gói môn dạy mới' }).click();
  const create = page.getByRole('dialog', { name: 'Thêm gói môn dạy mới' });
  await create.getByLabel('Tên gói môn dạy *').fill(title);
  await create.getByRole('combobox', { name: 'Môn học *', exact: true }).selectOption(disciplineId);
  await create.getByRole('checkbox', { name: levelName, exact: true }).check();
  await create.getByLabel('Thời lượng mỗi buổi (phút) *').fill('45');
  await create.getByLabel('Học phí mỗi buổi (VNĐ) *').fill('180000');
  await expect(create.getByRole('alert')).toHaveCount(0);
  const save = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === offerings);
  await create.getByRole('button', { name: 'Tạo gói môn dạy', exact: true }).click();
  const receipt = await save;
  expect(receipt.status()).toBe(201);
  expect(receipt.request().postDataJSON()).not.toHaveProperty('schedule');
  const { id } = await receipt.json();
  const path = offerings + '/' + id;
  await page.reload();
  const card = page.locator('.tutor-offering-card').filter({ hasText: title });
  await expect(card).toContainText('Bản nháp');
  const denied = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path + '/publish');
  await card.getByRole('button', { name: 'Công bố gói môn' }).click();
  expect((await denied).status()).toBe(409);
  await expect(page.getByRole('alert').filter({ hasText: 'Thêm lịch dạy hằng tuần trước khi công bố gói môn.' })).toBeVisible();
  await expect(card).toContainText('Bản nháp');
  expect(await (await page.request.get(path, { headers })).json()).toMatchObject({ id, status: 'draft', schedule: null, feePerSessionMinor: '180000' });

  await card.getByRole('button', { name: 'Chỉnh sửa gói môn dạy' }).click();
  const edit = page.getByRole('dialog', { name: 'Chỉnh sửa gói môn dạy' });
  const weekly = edit.getByRole('group', { name: 'Lịch đề xuất hằng tuần' });
  await weekly.getByRole('button', { name: 'Thêm buổi mỗi tuần' }).click();
  await weekly.getByLabel('Ngày học buổi 1').selectOption('3');
  await weekly.getByLabel('Giờ bắt đầu buổi 1').fill('17:20');
  const updated = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === path);
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
  expect((await updated).status()).toBe(200);
  await expect(edit).toHaveCount(0);
  const published = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path + '/publish');
  await card.getByRole('button', { name: 'Công bố gói môn' }).click();
  expect((await published).status()).toBe(200);
  await expect(card).toContainText('Đang mở tuyển sinh');

  await page.goto('/tutor/post-class');
  await expect(card).toContainText('Đang mở tuyển sinh');
  const archived = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path + '/archive');
  await card.getByRole('button', { name: 'Lưu trữ gói môn' }).click();
  expect((await archived).status()).toBe(200);
  await page.reload();
  await expect(card).toContainText('Đã lưu trữ');
  expect(await (await page.request.get(path, { headers })).json()).toMatchObject({
    id, status: 'archived', feePerSessionMinor: '180000', schedule: { weeklySlots: [{ weekday: 3, startsAt: '17:20' }] },
  });
  assert.deepEqual(errors, []);
});

test('Offering contracts API-133/134/166/288/289/290 use owner scope, DTO, revision guards and idempotent replay', { timeout: 180_000 }, async () => {
  const ownerAccount = await seedAccount(live.profile.operator, 'tutor', 'Gia sư kiểm hợp đồng gói môn', 465);
  const owner = await openAccount(ownerAccount, 'tutor');
  const outsider = await openAccount(await seedAccount(live.profile.operator, 'tutor', 'Gia sư độc lập kiểm gói môn', 463), 'tutor');
  const viewer = await openAccount(learner, 'learner');
  const operationId = randomUUID();
  const input = { operationId, title: 'Gói tổng hợp kiểm hợp đồng', educationLevelIds: [levelId],
    disciplineId, description: 'Luyện đại số theo nhóm.', sessionMinutes: 60, formats: ['online'],
    feePerSessionMinor: '180000', status: 'draft' };
  const headersFor = async actor => {
    const response = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    expect(response.status()).toBe(200);
    return { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await response.json()).csrfToken };
  };
  const [owned, foreign, wrongRole] = await Promise.all([owner, outsider, viewer].map(headersFor));
  const get = (actor, path, params) => actor.page.request.get(path, { params, headers: actor.headers });
  const write = (actor, headers, method, path, data) => actor.page.request.fetch(path, { method, data, headers });
  const guest = (path, method = 'GET') => nativeFetch(new URL(path, live.origin), { method });
  expect((await guest(offerings, 'POST')).status).toBe(401);
  expect((await write(viewer, wrongRole, 'POST', offerings, input)).status()).toBe(403);
  expect((await write(owner, owner.headers, 'POST', offerings, input)).status()).toBe(403);
  const crossed = await write(outsider, { ...foreign, 'X-Account-Id': ownerAccount.id }, 'POST', offerings, input);
  expect(crossed.status()).toBe(409);
  expect(await crossed.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  for (const bad of [{ operationId: 'bad' }, { feePerSessionMinor: 1 }, { sessionMinutes: 14 }, { formats: ['unknown'] }, { ownerId: ownerAccount.id }]) {
    expect((await write(owner, owned, 'POST', offerings, { ...input, ...bad })).status()).toBe(400);
  }
  const create = () => write(owner, owned, 'POST', offerings, input);
  const parallel = await Promise.all([create(), create()]);
  expect(parallel.map(value => value.status())).toEqual([201, 201]);
  const [first, second] = await Promise.all(parallel.map(value => value.json()));
  expect(second).toEqual(first);
  expect(first).toMatchObject({ status: 'draft', feePerSessionMinor: input.feePerSessionMinor, currency: 'VND' });
  expect((await write(owner, owned, 'POST', offerings, { ...input, title: 'Không thay được replay' })).status()).toBe(409);
  const path = offerings + '/' + first.id;
  const publishPath = path + '/publish', archivePath = path + '/archive';
  expect((await guest(offerings)).status).toBe(401);
  expect((await guest(path)).status).toBe(401);
  expect((await get(viewer, offerings)).status()).toBe(403);
  expect((await get(viewer, path)).status()).toBe(403);
  expect((await get(outsider, path)).status()).toBe(404);
  expect((await get(owner, offerings + '/' + randomUUID())).status()).toBe(404);
  expect((await get(owner, path, { unsupported: '1' })).status()).toBe(400);
  const receipt = await get(owner, path);
  expect(receipt.headers()['content-type']).toMatch(/^application\/json/);
  const detail = await receipt.json();
  expect(detail).toMatchObject({ id: first.id, title: input.title, status: 'draft', schedule: null });
  expect(detail).not.toHaveProperty('tutor_profiles');
  const when = Date.parse(detail.created_at);
  const edge = 86_400_000;
  const from = new Date(when - edge).toISOString(), to = new Date(when + edge).toISOString();
  const filters = { status: 'draft', q: input.title, from, to, page: '1', limit: '1', order: 'asc' };
  const list = await get(owner, offerings, filters);
  expect(list.status()).toBe(200);
  expect(list.headers()['content-type']).toMatch(/^application\/json/);
  expect(await list.json()).toMatchObject({ data: [{ id: first.id, title: input.title }], meta: { page: 1, limit: 1, hasMore: false } });
  for (const params of [{ ...filters, page: '2' }, { ...filters, status: 'active' }, { ...filters, q: 'Từ khóa không xuất hiện' }]) {
    expect(await (await get(owner, offerings, params)).json()).toMatchObject({ data: [] });
  }
  expect(await (await get(outsider, offerings, filters)).json()).toMatchObject({ data: [] });
  for (const params of [{ status: 'hidden' }, { q: 'a'.repeat(101) }, { page: '0' }, { limit: '51' }, { order: 'random' }, { from: to, to: from }, { to: '2026-11-21' }]) {
    expect((await get(owner, offerings, params)).status()).toBe(400);
  }

  for (const [method, resource, valid] of [['PATCH', path, { title: 'Sửa mô tả gói tổng hợp' }], ['POST', publishPath, {}], ['POST', archivePath, {}]]) {
    expect((await guest(resource, method)).status).toBe(401);
    expect((await write(viewer, wrongRole, method, resource, valid)).status()).toBe(403);
    expect((await write(owner, owner.headers, method, resource, valid)).status()).toBe(403);
    expect((await write(outsider, foreign, method, resource, valid)).status()).toBe(404);
    expect((await write(owner, owned, method, resource, { ...valid, unexpected: true })).status()).toBe(400);
    expect((await write(owner, owned, method, resource + '?unexpected=true', valid)).status()).toBe(400);
  }
  expect((await write(owner, owned, 'PATCH', path, { feePerSessionMinor: '1' })).status()).toBe(400);
  expect((await write(owner, owned, 'POST', publishPath, {})).status()).toBe(409);
  expect(await (await get(owner, path)).json()).toMatchObject({ status: 'draft', title: input.title, feePerSessionMinor: input.feePerSessionMinor });
  const schedule = { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 3, startsAt: '10:00' }] };
  const patch = () => write(owner, owned, 'PATCH', path, { title: 'Đại số tổng hợp sau khi sửa', schedule });
  expect((await Promise.all([patch(), patch()])).map(value => value.status())).toEqual([200, 200]);
  const publish = () => write(owner, owned, 'POST', publishPath, {});
  expect((await Promise.all([publish(), publish()])).map(value => value.status())).toEqual([200, 200]);
  expect(await (await get(owner, path)).json()).toMatchObject({ status: 'active', title: 'Đại số tổng hợp sau khi sửa', feePerSessionMinor: input.feePerSessionMinor });
  expect((await patch()).status()).toBe(409);
  const archive = () => write(owner, owned, 'POST', archivePath, {});
  expect((await Promise.all([archive(), archive()])).map(value => value.status())).toEqual([200, 200]);
  expect((await publish()).status()).toBe(409);
  const { rows } = await live.profile.operator.query(
    'SELECT o.status, p.fee_per_session_minor::text AS fee FROM public.tutor_offerings o JOIN public.class_listing_prices p ON p.tutor_offering_id=o.id WHERE o.id=$1', [first.id],
  );
  expect(rows).toEqual([{ status: 'archived', fee: input.feePerSessionMinor }]);
});

test('T-API-133-WEB-LIVE T-API-134-WEB-LIVE preserve request IDs when an Offering read fails and recover without demo rows', { timeout: 180_000 }, async () => {
  const owner = await openAccount(tutor, 'tutor');
  const title = 'Gói môn kiểm lỗi nguồn';
  const receipt = await apiChange(owner, 'POST', offerings, {
    operationId: randomUUID(), title, description: 'Ôn tập đại số', disciplineId, educationLevelIds: [levelId],
    sessionMinutes: 45, formats: ['online'], feePerSessionMinor: '180000', status: 'draft',
  });
  expect(receipt.status()).toBe(201);
  const { id } = await receipt.json();
  const { page } = owner;
  const card = page.locator('.tutor-offering-card').filter({ hasText: title });
  const renderError = kind => route => route.fulfill({ status: 500, json: {
    statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Không tải được gói môn dạy.', requestId: 's2-offering-' + kind + '-500',
  } });
  const listPath = url => url.pathname === offerings;
  const listError = renderError('list');
  await page.route(listPath, listError);
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 's2-offering-list-500' })).toBeVisible();
  await expect(page.locator('.tutor-offering-card')).toHaveCount(0);
  await expect(page.getByText('Chưa có gói môn dạy nào', { exact: true })).toHaveCount(0);
  await page.unroute(listPath, listError);
  await page.reload();
  await expect(card).toBeVisible();

  const detailPath = url => url.pathname === offerings + '/' + id;
  const detailError = renderError('detail');
  await page.route(detailPath, detailError);
  await card.getByRole('button', { name: 'Chỉnh sửa gói môn dạy' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 's2-offering-detail-500' })).toBeVisible();
  const edit = page.getByRole('dialog', { name: 'Chỉnh sửa gói môn dạy' });
  await expect(edit).toHaveCount(0);
  await page.unroute(detailPath, detailError);
  await card.getByRole('button', { name: 'Chỉnh sửa gói môn dạy' }).click();
  await expect(edit.getByLabel('Tên gói môn dạy *')).toHaveValue(title);
  await expect(page.getByRole('alert').filter({ hasText: 's2-offering-detail-500' })).toHaveCount(0);
  assert.deepEqual(owner.errors, []);
});

test('API-007 API-291 compatibility mutations preserve ownership, validation and one durable effect', { timeout: 180000 }, async () => {
  const db = live.profile.operator;
  const otherTutor = await seedAccount(db, 'tutor', 'Gia sư kiểm phạm vi môn cũ', 466);
  const [owner, outsider, wrongRole] = await Promise.all([
    openAccount(tutor, 'tutor'), openAccount(otherTutor, 'tutor'), openAccount(learner, 'learner'),
  ]);
  await Promise.all([owner, outsider, wrongRole].map(actor => actor.page.goto('about:blank')));
  const base = subjectPath.slice(0, -1);
  const own = `${base}/${ownedSubject}`;
  const add = { subjectId: unrelatedSubject };
  const headersFor = async actor => {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    expect(csrf.status()).toBe(200);
    return { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken };
  };
  const learnerHeaders = await headersFor(wrongRole);
  const write = (actor, headers, method, path, data) => actor.page.request.fetch(path, { method, data, headers });
  const linked = () => db.query(`SELECT tutor_id,subject_id FROM public.tutor_subjects
    WHERE tutor_id=ANY($1::uuid[]) ORDER BY tutor_id,subject_id`, [[tutor.tutorId, otherTutor.tutorId]]).then(result => result.rows);
  const before = await linked();
  const snapshot = await legacySnapshot();

  for (const [method, path, data] of [['POST', base, add], ['DELETE', own, undefined]]) {
    expect((await nativeFetch(new URL(path, live.origin), { method })).status).toBe(401);
    expect((await write(owner, { ...owner.headers, Origin: live.origin }, method, path, data)).status()).toBe(403);
    expect((await write(wrongRole, learnerHeaders, method, path, data)).status()).toBe(403);
  }
  for (const input of [{}, { subjectId: 'bad-id' }, { ...add, tutorId: tutor.tutorId }]) {
    const denied = await write(owner, await headersFor(owner), 'POST', base, input);
    const error = await denied.json();
    expect(denied.status(), JSON.stringify({ code: error.code, message: error.message })).toBe(400);
    expect(error).toMatchObject({
      statusCode: 400, code: expect.any(String), message: expect.arrayContaining([expect.any(String)]), requestId: expect.any(String),
    });
  }
  const owned = await headersFor(owner);
  const unknown = await write(owner, owned, 'POST', base, { subjectId: randomUUID() });
  expect(unknown.status()).toBe(400);
  expect(await unknown.json()).toMatchObject({ code: 'SUBJECT_NOT_AVAILABLE' });
  const invalid = await write(owner, owned, 'DELETE', `${base}/bad-id`);
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toMatchObject({ statusCode: 400, code: expect.any(String), message: expect.any(String), requestId: expect.any(String) });
  const foreign = await headersFor(outsider);
  const deniedDelete = await write(outsider, foreign, 'DELETE', own);
  expect(deniedDelete.status(), deniedDelete.ok() ? 'unexpected deletion' : (await deniedDelete.json()).message).toBe(404);
  expect(await deniedDelete.json()).toMatchObject({ code: 'TUTOR_SUBJECT_NOT_FOUND' });
  expect(await linked()).toEqual(before);

  const creations = await Promise.all([write(owner, owned, 'POST', base, add), write(owner, owned, 'POST', base, add)]);
  expect(creations.map(result => result.status()).sort()).toEqual([201, 409]);
  const created = creations.find(result => result.status() === 201);
  expect(created.headers()['cache-control']).toBe('private, no-store');
  expect(await created.json()).toEqual({ subjectId: unrelatedSubject, subjectName: 'Môn cũ khác', createdAt: expect.any(String) });
  expect(await creations.find(result => result.status() === 409).json()).toMatchObject({ code: 'TUTOR_SUBJECT_ALREADY_EXISTS' });
  expect(await linked()).toEqual(expect.arrayContaining([...before, { tutor_id: tutor.tutorId, subject_id: unrelatedSubject }]));
  expect(await linked()).toHaveLength(2);
  expect((await write(outsider, foreign, 'POST', base, add)).status()).toBe(201);

  const removalPath = `${base}/${unrelatedSubject}`;
  const removals = await Promise.all([write(owner, owned, 'DELETE', removalPath), write(owner, owned, 'DELETE', removalPath)]);
  expect(removals.map(result => result.status()).sort()).toEqual([204, 404]);
  const removed = removals.find(result => result.status() === 204);
  expect(removed.headers()['cache-control']).toBe('private, no-store');
  expect(await removed.text()).toBe('');
  expect(await removals.find(result => result.status() === 404).json()).toMatchObject({ code: 'TUTOR_SUBJECT_NOT_FOUND' });
  expect(await linked()).toEqual(expect.arrayContaining([...before, { tutor_id: otherTutor.tutorId, subject_id: unrelatedSubject }]));
  expect(await linked()).toHaveLength(2);
  expect(await legacySnapshot()).toEqual(snapshot);
  for (const [method, path, data] of [['POST', base, add], ['DELETE', own, undefined]]) {
    const mismatched = await write(outsider, { ...foreign, ...owner.headers }, method, path, data);
    expect(mismatched.status()).toBe(409);
    expect(await mismatched.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  }
});

test('API-007 API-291 Website calls Offering only when creating and editing a teaching package', { timeout: 90000 }, async () => {
  const actor = await openAccount(tutor, 'tutor');
  const { page } = actor;
  const title = 'Gói đại số kiểm tương thích môn cũ';
  const nextTitle = 'Gói đại số đã sửa qua Offering';
  const before = await legacySnapshot();
  await page.goto('/tutor/profile');
  await page.getByRole('button', { name: 'Thêm gói môn dạy mới' }).click();
  const create = page.getByRole('dialog', { name: 'Thêm gói môn dạy mới' });
  await create.getByLabel('Tên gói môn dạy *').fill(title);
  await create.getByRole('combobox', { name: 'Môn học *', exact: true }).selectOption(disciplineId);
  await create.getByRole('checkbox', { name: levelName, exact: true }).check();
  await create.getByLabel('Thời lượng mỗi buổi (phút) *').fill('45');
  await create.getByLabel('Học phí mỗi buổi (VNĐ) *').fill('180000');
  const responseFor = (method, path) => page.waitForResponse(response => response.request().method() === method
    && new URL(response.url()).pathname === path);
  const creating = responseFor('POST', offerings);
  await create.getByRole('button', { name: 'Tạo gói môn dạy', exact: true }).click();
  const created = await creating;
  expect(created.status()).toBe(201);
  expect(created.request().postDataJSON()).toMatchObject({ disciplineId, title, status: 'draft', feePerSessionMinor: '180000' });
  const { id } = await created.json();
  const path = `${offerings}/${id}`;
  const card = page.locator('.tutor-offering-card').filter({ hasText: title });
  await card.getByRole('button', { name: 'Chỉnh sửa gói môn dạy' }).click();
  const edit = page.getByRole('dialog', { name: 'Chỉnh sửa gói môn dạy' });
  await edit.getByLabel('Tên gói môn dạy *').fill(nextTitle);
  const saving = responseFor('PATCH', path);
  await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
  const updated = await saving;
  expect(updated.status()).toBe(200);
  expect(updated.request().postDataJSON()).toMatchObject({ title: nextTitle });
  await page.reload();
  await expect(page.locator('.tutor-offering-card').filter({ hasText: nextTitle })).toContainText('Bản nháp');
  const latest = await page.request.get(path, { headers: actor.headers });
  expect(latest.status()).toBe(200);
  expect(await latest.json()).toMatchObject({ id, title: nextTitle, status: 'draft' });
  const base = subjectPath.slice(0, -1);
  expect(actor.calls.filter(call => call.path === base || call.path.startsWith(subjectPath))).toEqual([]);
  expect(actor.errors).toEqual([]);
  expect(await legacySnapshot()).toEqual(before);
});
