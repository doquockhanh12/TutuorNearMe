import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture } from './s0-browser-fixture.js';
import { startPortableAuthProfile } from './s1-live/gotrue-profile.mjs';
import { startLiveBackend } from './s1-live/harness.mjs';
import { seedAccount, seedPolicies, signIn } from './s2-live/marketplace-fixture.mjs';

const classes = '/api/classes';
const subject = 'Toán tin lớp S2 tổng hợp';
const level = 'Bậc học tin lớp tổng hợp';
const fee = '180000';
const contexts = [];
const nativeFetch = globalThis.fetch;
let live, browser, owner, other, tutor, disciplineId, levelId, retryOwner;

before(async () => {
  globalThis.fetch = (input, options) => {
    if (new URL(input instanceof Request ? input.url : input).hostname !== '127.0.0.1') throw new Error('S2 class post fixture denied outbound request');
    return nativeFetch(input, options);
  };
  live = await startLiveBackend(startPortableAuthProfile);
  browser = await browserFixture();
  const db = live.profile.operator;
  await seedPolicies(db);
  const learner = await seedAccount(db, 'learner', 'Học viên tạo tin tổng hợp', 471);
  const independent = await seedAccount(db, 'learner', 'Học viên độc lập với tin', 472);
  const teacher = await seedAccount(db, 'tutor', 'Gia sư tìm tin tổng hợp', 473);
  disciplineId = (await db.query(
    "INSERT INTO public.disciplines(name,slug,level_scheme) VALUES ($1,'s2-post-http','academic') RETURNING id", [subject],
  )).rows[0].id;
  levelId = (await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ($1,'S2_POST_HTTP') RETURNING id", [level],
  )).rows[0].id;
  owner = await openAccount(learner, 'learner');
  other = await openAccount(independent, 'learner');
  tutor = await openAccount(teacher, 'tutor');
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
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const headers = await signIn(page, account, role, role === 'tutor' ? '/tutor/find-students' : '/learner/my-classes');
  await expect(page.getByRole('main')).toBeVisible();
  return { account, context, page, headers, errors };
}

async function publicationRetryActor() {
  // Keep retry scenarios on an independent actor without overloading the login or publication limits.
  retryOwner ??= await openAccount(
    await seedAccount(live.profile.operator, 'learner', 'Học viên thử lại đăng tin tổng hợp', 479),
    'learner',
  );
  return retryOwner;
}

async function mutationHeaders(actor) {
  const token = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(token.status()).toBe(200);
  return { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await token.json()).csrfToken };
}

function classInput(title) {
  return {
    operationId: randomUUID(), title, disciplineId, educationLevelIds: [levelId], format: 'online',
    learningGoal: 'Luyện tập đại số và trình bày cách giải với ví dụ trong fixture.',
    sessionMinutes: 45, feePerSessionMinor: fee, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '16:00' }] },
  };
}

async function create(actor, input) {
  const response = await actor.page.request.post(classes, { data: input, headers: await mutationHeaders(actor) });
  const body = await response.json();
  expect(response.status(), `Class creation fixture received ${body.code ?? 'the creation receipt'}${body.message === 'Invalid CSRF token' ? ' (CSRF)' : ''}`).toBe(201);
  expect(body.code).toBeUndefined();
  return body;
}

const get = (actor, path, params) => actor.page.request.get(path, { params, headers: actor.headers });

test('LRN-15 a committed class survives a lost response, F5, and retry from a second desktop tab', { timeout: 90000 }, async () => {
  const title = 'Luyện phương trình thử lại sau mất mạng';
  const goal = 'Luyện tập cách trình bày lời giải từng bước với dữ liệu tổng hợp.';
  async function review(page) {
    await page.getByLabel('Tên lớp học', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: subject });
    await page.getByRole('combobox', { name: /Khối lớp học viên/ }).selectOption({ label: level });
    await page.getByLabel(/Họ tên học viên thực tế/).fill('Học viên tổng hợp thử lại');
    await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
    await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
    await page.getByLabel(/Học phí cố định/).fill(fee);
    await page.getByLabel(/Mục tiêu học tập cụ thể/).fill(goal);
    await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
    const modal = page.getByRole('dialog').filter({ hasText: title });
    await modal.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
    return modal.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' });
  }
  const isClassPost = request => request.method() === 'POST' && new URL(request.url()).pathname === classes;
  const { page, context, account: retryAccount } = await publicationRetryActor();
  await page.goto('/learner/post-class');
  const firstSubmit = await review(page);
  let release;
  let observe;
  const held = new Promise(resolve => { release = resolve; });
  const captured = new Promise(resolve => { observe = resolve; });
  let pendingCalls = 0;
  const count = request => { if (isClassPost(request)) pendingCalls++; };
  page.on('request', count);
  await page.route('**/api/classes', async route => {
    if (!isClassPost(route.request())) return route.fallback();
    try {
      const response = await route.fetch();
      observe({ payload: route.request().postDataJSON(), status: response.status(), receipt: await response.json() });
      await held;
    } finally { await route.abort('connectionreset'); }
  }, { times: 1 });
  let original;
  try {
    await firstSubmit.click();
    original = await captured;
    expect(original.status).toBe(201);
    const saving = page.getByRole('button', { name: 'Đang lưu...', exact: true });
    await expect(saving).toBeDisabled();
    await saving.focus();
    await page.keyboard.press('Enter');
    expect(pendingCalls).toBe(1);
  } finally {
    release();
    page.off('request', count);
  }
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/learner/post-class');
  await expect(page.getByLabel('Tên lớp học', { exact: true })).toHaveValue(title);
  await expect(page.getByLabel(/Mục tiêu học tập cụ thể/)).toHaveValue(goal);
  await page.reload();

  const second = await context.newPage();
  try {
    await second.goto('/learner/post-class');
    const retry = await review(second);
    const response = second.waitForResponse(item => isClassPost(item.request()));
    await retry.click();
    const result = await response;
    expect(result.status()).toBe(201);
    expect(result.request().postDataJSON()).toEqual(original.payload);
    expect(await result.json()).toEqual(original.receipt);
    await expect(second).toHaveURL(url => url.pathname === '/learner/classes/' + original.receipt.id);
    const { rows } = await live.profile.operator.query('SELECT id FROM public.class_posts WHERE learner_id=$1 AND title=$2', [retryAccount.id, title]);
    expect(rows).toEqual([{ id: original.receipt.id }]);
  } finally { await second.close(); }
});

test('T-API-075 WEB-LIVE and T-API-076 WEB-LIVE keep owned posts and the tutor catalog scoped after a real desktop submission', { timeout: 180_000 }, async () => {
  const page = owner.page;
  const name = 'Luyện hệ phương trình qua Website';
  await page.goto('/learner/post-class');
  await page.getByLabel('Tên lớp học', { exact: true }).fill(name);
  await page.getByRole('combobox', { name: /Môn học cần tìm gia sư/ }).selectOption({ label: subject });
  await page.getByRole('combobox', { name: /Khối lớp học viên/ }).selectOption({ label: level });
  await page.getByLabel(/Họ tên học viên thực tế/).fill('Học viên tổng hợp');
  await page.getByRole('checkbox', { name: /Tôi xác nhận đăng ký cho bản thân/ }).check();
  await page.getByRole('button', { name: /Trực tuyến \(Online\)/ }).click();
  await page.getByRole('button', { name: 'Chỉnh sửa buổi học' }).click();
  const schedule = page.getByRole('dialog', { name: 'Thời khóa biểu học tập' });
  const suggestedSlots = schedule.getByRole('button', { name: /^Xóa buổi / });
  while (await suggestedSlots.count()) await suggestedSlots.first().click();
  await schedule.getByLabel('Thời lượng buổi học (phút):', { exact: true }).fill('45');
  await schedule.getByRole('button', { name: 'Thêm lịch rảnh Thứ 3', exact: true }).click();
  await schedule.getByRole('button', { name: 'Xác nhận lịch học' }).click();
  await page.getByLabel(/Học phí cố định/).fill(fee);
  await page.getByLabel(/Mục tiêu học tập cụ thể/).fill('Giải bài tập hệ phương trình và trình bày đáp án từng bước trong fixture.');
  await page.getByRole('button', { name: 'Tiếp tục: Kiểm tra & Đăng tin', exact: true }).click();
  const confirm = page.getByRole('dialog').filter({ hasText: name });
  await confirm.getByRole('checkbox', { name: /Tôi đã kiểm tra thông tin/ }).check();
  const posted = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === classes);
  await confirm.getByRole('button', { name: 'Xác nhận & Đăng tin ngay' }).click();
  const created = await posted;
  expect(created.status()).toBe(201);
  expect(created.headers()['content-type']).toMatch(/^application\/json/);
  expect(created.request().postDataJSON()).toMatchObject({
    title: name, disciplineId, educationLevelIds: [levelId], feePerSessionMinor: fee, format: 'online', sessionMinutes: 45,
    schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 2, startsAt: '08:00' }] },
  });
  const { id } = await created.json();
  const resource = classes + '/' + id;
  const href = '/learner/classes/' + id;
  await expect(page).toHaveURL(url => url.pathname === href);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.locator('.session-milestone-node')).toHaveCount(0);
  await page.getByRole('main').getByRole('link', { name: 'Lớp học của tôi', exact: true }).click();
  const card = page.locator('.learner-owned-card').filter({ has: page.locator('a[href="' + href + '"]') });
  await expect(card.getByRole('heading', { name, exact: true })).toBeVisible();
  const receipt = await get(owner, resource);
  expect(receipt.status()).toBe(200);
  expect(receipt.headers()['cache-control']).toBe('private, no-store');
  expect(receipt.headers()['content-type']).toMatch(/^application\/json/);
  expect(await receipt.json()).toMatchObject({ id, title: name, status: 'open', request_id: null, feePerSessionMinor: fee, currency: 'VND' });
  expect((await nativeFetch(new URL(resource, live.origin))).status).toBe(401);
  expect((await nativeFetch(new URL(classes, live.origin))).status).toBe(401);
  const otherView = await get(other, resource);
  expect(otherView.status()).toBe(404);
  expect((await get(owner, classes + '/' + randomUUID())).status()).toBe(404);
  expect((await get(owner, classes + '/invalid')).status()).toBe(400);
  expect((await get(owner, resource, { unexpected: 'true' })).status()).toBe(400);
  const otherSearch = await get(other, classes, { q: name });
  expect(otherSearch.status()).toBe(200);
  expect((await otherSearch.json()).data).toEqual([]);
  const { rows: [stored] } = await live.profile.operator.query(
    'SELECT learner_id, title, created_at FROM public.class_posts WHERE id=$1', [id],
  );
  expect(stored).toMatchObject({ learner_id: owner.account.id, title: name });
  const createdAt = new Date(stored.created_at).getTime();
  const from = new Date(createdAt - 86_400_000).toISOString();
  const to = new Date(createdAt + 86_400_000).toISOString();
  const filters = { q: name, limit: '1', page: '1', format: 'online', status: 'open',
    statuses: 'open,matched', disciplineIds: disciplineId, educationLevelIds: levelId,
    minFee: fee, maxFee: fee, maxDistanceKm: '200', sort: 'price_desc', order: 'asc', from, to };
  const learnerSearch = await get(owner, classes, filters);
  expect(learnerSearch.status()).toBe(200);
  expect(learnerSearch.headers()['content-type']).toMatch(/^application\/json/);
  expect(await learnerSearch.json()).toMatchObject({ data: [{ id, title: name }], meta: { page: 1, limit: 1, hasMore: false } });
  const secondPage = await get(owner, classes, { ...filters, page: '2' });
  expect(secondPage.status()).toBe(200);
  expect(await secondPage.json()).toEqual({ data: [], meta: { page: 2, limit: 1, hasMore: false } });
  for (const params of [{ q: 'x'.repeat(101) }, { page: '0' }, { limit: '51' }, { order: 'random' },
    { disciplineIds: disciplineId + ',' + disciplineId }, { educationLevelIds: 'invalid' }, { format: 'video' },
    { minFee: '18.5' }, { minFee: fee, maxFee: '1' }, { status: 'private' }, { statuses: 'open,open' },
    { sort: 'invalid' }, { maxDistanceKm: '201' }, { from: to, to: from }, { to: '2026-11-23' },
  ]) expect((await get(owner, classes, params)).status()).toBe(400);
  const tutorView = await get(tutor, resource);
  expect(tutorView.status()).toBe(200);
  const projection = await tutorView.json();
  expect(projection).toMatchObject({ id, title: name, status: 'open', moderation_status: 'approved' });
  expect(projection).not.toHaveProperty('address_id');
  expect(projection).not.toHaveProperty('learner_id');
  const tutorSearch = tutor.page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
  await tutorSearch.getByRole('searchbox', { name: 'Tìm lớp học', exact: true }).fill(name);
  await tutorSearch.locator('button[type="submit"]').click();
  await expect(tutor.page.getByRole('article').filter({ hasText: id })).toBeVisible();
  await card.getByRole('link', { name: 'Xem chi tiết lớp' }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  assert.deepEqual(owner.errors, []);
  assert.deepEqual(tutor.errors, []);
});

test('T-API-221 T-API-157 reject invalid inputs and keep create replay and stale text edits consistent', { timeout: 180_000 }, async () => {
  const initial = classInput('Class Post kiểm replay và phạm vi');
  const headers = await mutationHeaders(owner);
  const foreign = await mutationHeaders(other);
  const teacher = await mutationHeaders(tutor);
  const request = (actor, headers, method, path, body) => actor.page.request.fetch(path, { method, data: body, headers });
  expect((await nativeFetch(new URL(classes, live.origin), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(initial) })).status).toBe(401);
  expect((await request(tutor, teacher, 'POST', classes, initial)).status()).toBe(403);
  expect((await request(owner, { ...owner.headers, Origin: live.origin }, 'POST', classes, initial)).status()).toBe(403);
  const wrongContext = await request(other, { ...foreign, 'X-Account-Id': owner.account.id }, 'POST', classes, initial);
  expect(wrongContext.status()).toBe(409);
  expect(await wrongContext.json()).toMatchObject({ code: 'AUTH_ACCOUNT_CONTEXT_CHANGED' });
  for (const invalid of [
    { ...initial, feePerSessionMinor: 1 }, { ...initial, operationId: 'invalid' },
    { ...initial, schedule: { timezone: 'Asia/Ho_Chi_Minh', slots: [{ weekday: 8, startsAt: '16:00' }] } },
    { ...initial, unexpected: true },
  ]) expect((await request(owner, headers, 'POST', classes, invalid)).status()).toBe(400);

  const concurrent = await Promise.all([request(owner, headers, 'POST', classes, initial), request(owner, headers, 'POST', classes, initial)]);
  expect(concurrent.map(value => value.status())).toEqual([201, 201]);
  const [a, b] = await Promise.all(concurrent.map(value => value.json()));
  expect(b.id).toEqual(a.id);
  const changed = await request(owner, headers, 'POST', classes, { ...initial, title: 'Nội dung replay không được thay thế' });
  expect(changed.status()).toBe(409);

  const pending = await create(owner, { ...initial, operationId: randomUUID() });
  expect(pending).toMatchObject({ status: 'open', moderation_status: 'pending' });
  const path = classes + '/' + pending.id;
  const title = 'Bản sửa đã qua kiểm duyệt tự động';
  expect((await get(tutor, path)).status()).toBe(404);
  expect((await request(tutor, teacher, 'PATCH', path, { title })).status()).toBe(403);
  expect((await request(owner, { ...owner.headers, Origin: live.origin }, 'PATCH', path, { title })).status()).toBe(403);
  expect((await request(other, foreign, 'PATCH', path, { title })).status()).toBe(404);
  for (const invalid of [{ feePerSessionMinor: '1' }, {}, { title: 1 }, { title: 'x' }]) {
    expect((await request(owner, headers, 'PATCH', path, invalid)).status()).toBe(400);
  }
  expect((await nativeFetch(new URL(path, live.origin), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) })).status).toBe(401);
  const concurrentEdit = await Promise.all([request(owner, headers, 'PATCH', path, { title }), request(owner, headers, 'PATCH', path, { title })]);
  expect(concurrentEdit.map(value => value.status())).toEqual([200, 200]);
  for (const response of concurrentEdit) expect(await response.json()).toMatchObject({ id: pending.id, title, status: 'open' });
  expect(await (await get(owner, path)).json()).toMatchObject({ title, feePerSessionMinor: fee, moderation_status: 'approved', status: 'open' });
  expect((await get(tutor, path)).status()).toBe(200);
  const { rows: revisions } = await live.profile.operator.query(
    "SELECT count(*)::int AS count FROM public.audit_logs WHERE entity_id=$1 AND action='class_post.owner_revision'", [pending.id],
  );
  expect(revisions).toEqual([{ count: 1 }]);
  const unchanged = classes + '/' + a.id;
  expect((await request(owner, headers, 'DELETE', unchanged)).status()).toBe(200);
  expect((await request(owner, headers, 'PATCH', unchanged, { title })).status()).toBe(409);
  const { rows } = await live.profile.operator.query('SELECT id FROM public.class_posts WHERE learner_id=$1 AND title=$2', [owner.account.id, initial.title]);
  expect(rows).toEqual([{ id: a.id }]);
});

test('T-API-004 desktop cancellation validates scope and safely retries after losing the response', { timeout: 180_000 }, async () => {
  const input = classInput('Tin lớp kiểm hủy và thử lại');
  const row = await create(owner, input);
  const path = classes + '/' + row.id;
  const otherHeaders = await mutationHeaders(other);
  const headers = await mutationHeaders(owner);
  expect((await nativeFetch(new URL(path, live.origin), { method: 'DELETE' })).status).toBe(401);
  expect((await tutor.page.request.delete(path, { headers: await mutationHeaders(tutor) })).status()).toBe(403);
  expect((await owner.page.request.delete(path, { headers: { ...owner.headers, Origin: live.origin } })).status()).toBe(403);
  expect((await other.page.request.delete(path, { headers: otherHeaders })).status()).toBe(404);
  expect((await owner.page.request.delete(classes + '/invalid', { headers })).status()).toBe(400);
  const badQuery = await owner.page.request.delete(path + '?unexpected=true', { headers });
  const badBody = await owner.page.request.delete(path, { headers, data: { unexpected: true } });
  const { rows: [beforeCancel] } = await live.profile.operator.query('SELECT status FROM public.class_posts WHERE id=$1', [row.id]);
  expect({ query: badQuery.status(), body: badBody.status(), status: beforeCancel.status }).toEqual({ query: 400, body: 400, status: 'open' });

  const page = owner.page;
  await page.goto('/learner/classes/' + row.id);
  const cancel = page.getByRole('button', { name: 'Hủy tin trước xác nhận' });
  await expect(cancel).toBeVisible();
  let firstCount = 0;
  const responseLost = async route => {
    if (route.request().method() !== 'DELETE' || firstCount) return route.fallback();
    firstCount++;
    const committed = await route.fetch();
    expect(committed.status()).toBe(200);
    expect(await committed.json()).toMatchObject({ id: row.id, status: 'cancelled' });
    await route.abort('timedout');
  };
  await page.route('**' + path, responseLost);
  page.once('dialog', dialog => dialog.accept());
  await cancel.click();
  await expect(page.getByRole('status').filter({ hasText: 'Không kết nối được API' })).toBeVisible();
  expect(firstCount).toBe(1);
  expect(await (await get(owner, path)).json()).toMatchObject({ status: 'cancelled' });

  const retry = page.waitForResponse(response => response.request().method() === 'DELETE' && new URL(response.url()).pathname === path);
  page.once('dialog', dialog => dialog.accept());
  await cancel.click();
  expect((await retry).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tin đăng lớp đã hủy' })).toBeVisible();
  expect((await get(tutor, path)).status()).toBe(404);
  const replay = await Promise.all([
    owner.page.request.delete(path, { headers }), owner.page.request.delete(path, { headers }),
  ]);
  expect(replay.map(result => result.status())).toEqual([200, 200]);
  for (const response of replay) expect(await response.json()).toEqual({ id: row.id, status: 'cancelled' });
  const db = live.profile.operator;
  const committed = await db.query(`SELECT status,
    (SELECT count(*)::int FROM public.escrows WHERE class_post_id=$1) AS escrows,
    (SELECT count(*)::int FROM public.ledger_transactions WHERE reference_id=$1) AS ledger
    FROM public.class_posts WHERE id=$1`, [row.id]);
  expect(committed.rows).toEqual([{ status: 'cancelled', escrows: 0, ledger: 0 }]);
  const expired = await create(other, classInput('Tin tổng hợp đã hết hạn'));
  await db.query("UPDATE public.class_posts SET status='expired' WHERE id=$1", [expired.id]);
  expect((await other.page.request.delete(classes + '/' + expired.id, { headers: otherHeaders })).status()).toBe(409);
});

for (const [id, kind] of [['075', 'list'], ['076', 'detail']]) {
  test(`T-API-${id}-WEB-LIVE shows a request code when the ${kind} source fails`, { timeout: 45_000 }, async () => {
    const page = other.page;
    const name = 'Tin tổng hợp thử lỗi nguồn ' + id;
    const existing = await create(other, classInput(name));
    const webPath = kind === 'list' ? '/learner/my-classes' : '/learner/classes/' + existing.id;
    const apiPath = kind === 'list' ? classes : classes + '/' + existing.id;
    const requestId = 's2-post-' + kind + '-500';
    const pattern = url => url.pathname === apiPath;
    const error = route => route.fulfill({ status: 500, json: {
      statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Không tải được tin lớp.', requestId,
    } });
    await page.route(pattern, error);
    await page.goto(webPath);
    const alert = page.getByRole('alert').filter({ hasText: requestId });
    try {
      await expect(alert).toContainText('Không tải được tin lớp.');
      await expect(page.getByRole('heading', { name, exact: true })).toHaveCount(0);
    } finally { await page.unroute(pattern, error); }
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  });
}

test('T-API-075-QUERY-EDGE applies actual filters and page order across the Tutor catalog', { timeout: 100_000 }, async () => {
  const label = 'Đại số lọc nhiều tin';
  const db = live.profile.operator;
  const fixture = await openAccount(await seedAccount(db, 'learner', 'Học viên fixture lọc lớp', 474), 'learner');
  const first = await create(fixture, { ...classInput(label + ' A'), feePerSessionMinor: '180000' });
  const rich = await create(fixture, { ...classInput(label + ' B'), feePerSessionMinor: '230000' });
  const unrelatedLevel = (await db.query(
    "INSERT INTO public.education_levels(name,code) VALUES ('Cấp học kiểm loại trừ','S2_POST_FILTER') RETURNING id",
  )).rows[0].id;
  const unrelated = await create(fixture, { ...classInput(label + ' C'), feePerSessionMinor: '320000', educationLevelIds: [unrelatedLevel] });
  for (const [id, hour] of [[first.id, '05'], [rich.id, '06'], [unrelated.id, '07']]) {
    await db.query('UPDATE public.class_posts SET created_at=$2::timestamptz WHERE id=$1', [id, `2026-11-24T${hour}:00:00Z`]);
  }
  const base = { q: label, format: 'online', statuses: 'open,matched', educationLevelIds: levelId, disciplineIds: disciplineId };
  const query = async params => {
    const response = await get(tutor, classes, { ...base, ...params });
    expect(response.status()).toBe(200);
    const { data, meta } = await response.json();
    return { ids: data.map(row => row.id), meta };
  };
  expect(await query({ limit: '1', sort: 'price_desc' })).toEqual({ ids: [rich.id], meta: { page: 1, limit: 1, hasMore: true } });
  expect(await query({ limit: '1', page: '2', sort: 'price_desc' })).toEqual({ ids: [first.id], meta: { page: 2, limit: 1, hasMore: false } });
  expect((await query({ sort: 'recent', order: 'asc' })).ids).toEqual([first.id, rich.id]);
  expect((await query({ maxFee: '190000', maxDistanceKm: '0.1', sort: 'distance_asc' })).ids).toEqual([first.id]);
  expect((await query({ from: '2026-11-24T05:30:00Z', to: '2026-11-24T07:30:00Z', minFee: '220000' })).ids).toEqual([rich.id]);
  expect((await query({ statuses: 'matched' })).ids).toEqual([]);
  expect((await query({ format: 'in_person' })).ids).toEqual([]);
});

test('T-API-075-WEB-LIVE Tutor sees a failed catalog read with its request ID and can search again', { timeout: 90_000 }, async () => {
  const title = 'Tin thử tìm lớp khi mất nguồn';
  const existing = await create(await publicationRetryActor(), classInput(title));
  expect(existing).toMatchObject({ status: 'open', moderation_status: 'approved' });
  const page = tutor.page;
  const pattern = url => url.pathname === classes;
  const requestId = 's2-tutor-class-list-500';
  const status = route => route.fulfill({ status: 500, json: {
    statusCode: 500, code: 'INTERNAL_SERVER_ERROR', message: 'Không tải được danh sách lớp.', requestId,
  } });
  await page.goto('/tutor/find-students');
  const search = page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
  await expect(search).toBeVisible();
  await page.route(pattern, status);
  const card = page.getByRole('article').filter({ hasText: existing.id });
  const empty = page.getByRole('heading', { name: 'Chưa có lớp phù hợp với bộ lọc' });
  const box = search.getByRole('searchbox', { name: 'Tìm lớp học', exact: true });
  await box.fill(title);
  await search.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  const alert = page.getByRole('alert').filter({ hasText: requestId });
  try {
    await expect(alert).toContainText('Không tải được danh sách lớp.');
    await expect(card).toHaveCount(0);
    await expect(empty).toHaveCount(0);
  } finally { await page.unroute(pattern, status); }
  const [recovered] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'GET' && pattern(new URL(response.url()))),
    page.getByRole('button', { name: 'Thử lại', exact: true }).click(),
  ]);
  expect(recovered.status()).toBe(200);
  expect((await recovered.json()).data).toEqual(expect.arrayContaining([expect.objectContaining({ id: existing.id, title })]));
  await expect(card).toBeVisible();
  await expect(alert).toHaveCount(0);
  await box.fill('Tin lớp không phù hợp 20261208');
  await search.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  await expect(empty).toBeVisible();
  await expect(card).toHaveCount(0);
});
