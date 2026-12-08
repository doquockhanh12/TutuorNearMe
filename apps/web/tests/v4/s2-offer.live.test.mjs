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
  const context = await browser.newContext({ baseURL: live.origin, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  contexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const calls = [], errors = [];
  page.on('request', request => calls.push({ method: request.method(), path: new URL(request.url()).pathname }));
  page.on('pageerror', error => errors.push(error.message));
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/post-class' : '/learner/search');
  return { page, headers, calls, errors };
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
