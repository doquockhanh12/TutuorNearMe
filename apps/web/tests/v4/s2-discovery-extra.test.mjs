import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = 'f4100000-0000-4000-8000-000000000001';
const offeringA = 'f4100000-0000-4000-8000-000000000002';
const offeringB = 'f4100000-0000-4000-8000-000000000003';
const disciplineId = 'f4100000-0000-4000-8000-000000000004';
const titles = ['Đại số nhóm A', 'Đại số nhóm B'];
const bookmarkPath = '/api/users/me/saved-offerings';
const searchPath = /\/api\/tutors\?/;
const meta = (page = 1, hasMore = false) => ({ page, limit: 20, hasMore });

function searchRow(offeringId, title, format, fee, distance = {}) {
  return {
    id: tutorId, offeringId,
    users_tutor_profiles_user_idTousers: { display_name: 'Gia sư kiểm thử ký hiệu S2' },
    tutor_offerings: [{ id: offeringId, title, discipline_id: disciplineId, session_minutes: 45,
      disciplines: { name: 'Đại số' }, tutor_offering_formats: [{ format }],
      class_listing_prices: fee === undefined ? null : { fee_per_session_minor: fee, currency: 'VND' } }],
    ...distance,
  };
}

const first = searchRow(offeringA, titles[0], 'in_person', '180000', { distanceKm: 3.5, travelMinutes: 12, distanceStatus: 'available' });
const alternate = searchRow(offeringB, titles[1], 'online', '260000', { distanceStatus: 'online' });

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function tutorSearch(context, reply) {
  await context.route(searchPath, route => reply(route, Object.fromEntries(new URL(route.request().url()).searchParams)));
}

async function learnerScenario() {
  const fixture = await scenario(browser, { role: 'learner' });
  await fixture.context.route('**/api/catalog/disciplines', route => route.fulfill({ json: [] }));
  await fixture.context.route('**/api/catalog/education-levels', route => route.fulfill({ json: [] }));
  fixture.page.setDefaultTimeout(8000);
  return fixture;
}

function searchControls(page) {
  const form = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
  return { form, text: form.locator('#tutor-search'), submit: form.getByRole('button', { name: 'Tìm gia sư' }) };
}

test('LRN-01 desktop drafts do not query, page changes preserve applied filters, resubmission resets to page 1', async () => {
  const { context, page } = await learnerScenario();
  const queries = [];
  await tutorSearch(context, (route, params) => {
    queries.push(params);
    return route.fulfill({ json: { data: [params.page === '2' ? alternate : first], meta: meta(Number(params.page), params.page !== '2') } });
  });
  try {
    await page.goto('/learner/search');
    const { form, text, submit } = searchControls(page);
    await text.fill('Đại số');
    await form.getByLabel(/Học phí/).fill('200000');
    await page.getByLabel('Sắp xếp').selectOption('price');
    assert.deepEqual(queries, []);
    await submit.click();
    await expect(page.getByRole('heading', { name: titles[0] })).toBeVisible();
    assert.deepEqual(queries, [{ q: 'Đại số', maxFee: '200000', sort: 'price_asc', page: '1', limit: '20' }]);
    await text.fill('Toán nâng cao');
    await form.getByLabel(/Học phí/).fill('260000');
    await page.getByLabel('Sắp xếp').selectOption('recommended');
    assert.equal(queries.length, 1);
    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect(page.getByRole('heading', { name: titles[1] })).toBeVisible();
    assert.deepEqual(queries[1], { ...queries[0], page: '2' });
    await submit.click();
    await expect(page.getByRole('heading', { name: titles[0] })).toBeVisible();
    assert.deepEqual(queries[2], { q: 'Toán nâng cao', maxFee: '260000', sort: 'recent', page: '1', limit: '20' });
  } finally { await context.close(); }
});

test('LRN-01 desktop changing the category dropdown keeps it as a draft until submit', async () => {
  const { context, page } = await learnerScenario();
  const queries = [];
  await tutorSearch(context, (route, params) => {
    queries.push(params);
    return route.fulfill({ json: { data: [first], meta: meta() } });
  });
  try {
    await page.goto('/learner/search');
    const { form, text, submit } = searchControls(page);
    await form.getByRole('combobox', { name: 'Danh mục' }).selectOption('toan');
    await expect(page.getByText('Bạn chưa thiết lập bộ lọc gia sư')).toBeVisible();
    await text.fill('Đại số');
    assert.deepEqual(queries, []);
    await submit.click();
    await expect(page.getByRole('heading', { name: titles[0] })).toBeVisible();
    assert.deepEqual(queries, [{ q: 'Đại số', category: 'toan', sort: 'recent', page: '1', limit: '20' }]);
  } finally { await context.close(); }
});

test('LRN-03 desktop isolates loading, 503 and empty results, and retry keeps the submitted query', async () => {
  const { context, page } = await learnerScenario();
  const requested = Promise.withResolvers();
  const release = Promise.withResolvers();
  const queries = [];
  await tutorSearch(context, async (route, params) => {
    queries.push(params);
    if (queries.length === 2) {
      requested.resolve();
      await release.promise;
      return route.fulfill({ status: 503, json: { requestId: 'fixture-find-retry-s2' } });
    }
    return route.fulfill({ json: { data: queries.length === 1 ? [first] : [], meta: meta() } });
  });
  try {
    await page.goto('/learner/search');
    const { text, submit } = searchControls(page);
    await text.fill('đã tìm');
    await submit.click();
    await expect(page.getByRole('heading', { name: titles[0] })).toBeVisible();
    await text.fill('kiểm thử khôi phục');
    await submit.click();
    await requested.promise;
    const main = page.getByRole('main');
    await expect(main.getByRole('status').filter({ hasText: 'Đang tìm gia sư' })).toBeVisible();
    await expect(main.locator('.tutor-card')).toHaveCount(0);
    release.resolve();
    await expect(main.getByText(/không tải được.*kết quả/i)).toBeVisible();
    await expect(main.getByText('fixture-find-retry-s2')).toBeVisible();
    await expect(main.locator('.tutor-card')).toHaveCount(0);
    await expect(main.getByRole('heading', { name: 'Chưa tìm thấy gia sư phù hợp' })).toHaveCount(0);
    await main.getByRole('button', { name: 'Thử lại' }).click();
    await expect(main.getByRole('heading', { name: 'Chưa tìm thấy gia sư phù hợp' })).toBeVisible();
    assert.deepEqual(queries[2], queries[1]);
    assert.equal(queries[2].q, 'kiểm thử khôi phục');
  } finally {
    release.resolve();
    await context.close();
  }
});

test('LRN-05 desktop save and removal only change after ACK for the selected Offering, including F5', async () => {
  const { context, page } = await learnerScenario();
  await tutorSearch(context, route => route.fulfill({ json: { data: [first, alternate], meta: meta() } }));
  const saved = new Set();
  const put = { requested: Promise.withResolvers(), release: Promise.withResolvers() };
  const remove = { requested: Promise.withResolvers(), release: Promise.withResolvers() };
  await context.route('**/api/users/me/saved-offerings**', async route => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { data: [...saved].map(offeringId => ({ offeringId })), meta: meta() } });
    assert.equal(new URL(request.url()).pathname, `${bookmarkPath}/${offeringA}`);
    assert.deepEqual(request.postDataJSON(), {});
    assert.equal(request.headers()['x-account-id'], '10000000-0000-4000-8000-000000000001');
    assert.ok(['PUT', 'DELETE'].includes(request.method()));
    const step = request.method() === 'PUT' ? put : remove;
    step.requested.resolve();
    await step.release.promise;
    if (request.method() === 'PUT') saved.add(offeringA);
    else saved.delete(offeringA);
    return route.fulfill({ status: 204 });
  });
  try {
    await page.goto('/learner/search');
    const { submit } = searchControls(page);
    await submit.click();
    const a = page.locator('.tutor-card').filter({ hasText: titles[0] }).getByRole('button', { name: /lưu/i });
    const b = page.locator('.tutor-card').filter({ hasText: titles[1] }).getByRole('button', { name: /lưu/i });
    await a.click();
    await put.requested.promise;
    await expect(a).toHaveAttribute('aria-pressed', 'false');
    await expect(b).toHaveAttribute('aria-pressed', 'false');
    put.release.resolve();
    await expect(a).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await submit.click();
    await expect(a).toHaveAttribute('aria-pressed', 'true');
    await a.click();
    await remove.requested.promise;
    await expect(a).toHaveAttribute('aria-pressed', 'true');
    remove.release.resolve();
    await expect(a).toHaveAttribute('aria-pressed', 'false');
    await expect(b).toHaveAttribute('aria-pressed', 'false');
  } finally {
    put.release.resolve();
    remove.release.resolve();
    await context.close();
  }
});

test('LRN-04 WEB-030 desktop map without a public location source falls back to working search and renders server distance labels', async () => {
  const { context, page, pageErrors, consoleErrors } = await learnerScenario();
  const unknown = searchRow('f4100000-0000-4000-8000-000000000008', 'Đại số chưa xác định khoảng cách', 'in_person', '300000');
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await tutorSearch(context, route => route.fulfill({ json: { data: [first, alternate, unknown], meta: meta() } }));
  try {
    await page.goto('/learner/map');
    await expect(page.getByRole('heading', { name: 'Bản đồ đang chờ dữ liệu khu vực công khai' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Bản đồ đang chờ dữ liệu khu vực công khai' })).toBeVisible();
    assert.equal(requests.filter(path => path === '/api/tutors').length, 0);
    await page.getByRole('link', { name: 'Tìm gia sư', exact: true }).click();
    await expect(page).toHaveURL(/\/learner\/search$/);
    await searchControls(page).submit.click();
    await expect(page.locator('.tutor-card').filter({ hasText: titles[0] })).toContainText('3,5 km · khoảng 12 phút');
    await expect(page.locator('.tutor-card').filter({ hasText: titles[1] })).toContainText('Trực tuyến');
    await expect(page.locator('.tutor-card').filter({ hasText: unknown.tutor_offerings[0].title })).toContainText('Chưa xác định khoảng cách');
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  } finally { await context.close(); }
});

test('TF-FIND-01 WEB-030 desktop map route uses server filters and pagination without coordinates', async () => {
  const { context, page } = await learnerScenario();
  const levelId = 'f4100000-0000-4000-8000-000000000010';
  const queries = [];
  await context.route('**/api/catalog/disciplines', route => route.fulfill({ json: [{ id: disciplineId, name: 'Đại số danh mục', is_active: true }] }));
  await context.route('**/api/catalog/education-levels', route => route.fulfill({ json: [{ id: levelId, name: 'Cấp học bản đồ', is_selectable: true }] }));
  await tutorSearch(context, (route, params) => {
    queries.push(params);
    return route.fulfill({ json: { data: [params.page === '2' ? alternate : first], meta: meta(Number(params.page), params.page !== '2') } });
  });
  try {
    await page.goto('/learner/map');
    await expect(page.getByRole('heading', { name: 'Bản đồ đang chờ dữ liệu khu vực công khai' })).toBeVisible();
    const { form, submit } = searchControls(page);
    await expect(form).toBeVisible();
    await form.getByRole('combobox', { name: 'Hình thức', exact: true }).selectOption('Tại nhà');
    await form.getByRole('combobox', { name: 'Bán kính', exact: true }).selectOption('5');
    await form.getByLabel(/Học phí/).fill('200000');
    await page.getByRole('button', { name: 'Bộ lọc', exact: true }).click();
    const filters = page.getByRole('dialog', { name: 'Bộ lọc gia sư' });
    await filters.getByRole('checkbox', { name: 'Đại số danh mục' }).check();
    await filters.getByRole('checkbox', { name: 'Cấp học bản đồ' }).check();
    await filters.getByRole('button', { name: 'Đóng bộ lọc' }).last().click();
    assert.deepEqual(queries, []);
    await submit.click();
    const result = page.locator('.tutor-card').filter({ hasText: titles[0] });
    await expect(result).toContainText('3,5 km · khoảng 12 phút');
    await expect(result.getByRole('link', { name: 'Xem chi tiết lớp' })).toHaveAttribute('href', `/tutors/${tutorId}?offering=${offeringA}`);
    assert.deepEqual(queries[0], { disciplineIds: disciplineId, educationLevelIds: levelId, format: 'in_person', maxFee: '200000', maxDistanceKm: '5', sort: 'recent', page: '1', limit: '20' });
    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect(page.locator('.tutor-card').filter({ hasText: titles[1] })).toBeVisible();
    assert.deepEqual(queries[1], { ...queries[0], page: '2' });
    await expect(page).toHaveURL(/\/learner\/map$/);
  } finally { await context.close(); }
});

test('LRN-06 desktop keeps two Offerings by the same Tutor separate and does not turn absent fees, schedules or ratings into values', async () => {
  const { context, page } = await learnerScenario();
  const noFee = searchRow(offeringB, titles[1], 'online', undefined);
  await tutorSearch(context, route => route.fulfill({ json: { data: [first, noFee], meta: meta() } }));
  try {
    await page.goto('/learner/search');
    await searchControls(page).submit.click();
    const a = page.locator('.tutor-card').filter({ hasText: titles[0] });
    const b = page.locator('.tutor-card').filter({ hasText: titles[1] });
    await expect(a.getByRole('link', { name: 'Xem chi tiết lớp' })).toHaveAttribute('href', `/tutors/${tutorId}?offering=${offeringA}`);
    await expect(b.getByRole('link', { name: 'Xem chi tiết lớp' })).toHaveAttribute('href', `/tutors/${tutorId}?offering=${offeringB}`);
    await expect(a.locator('.tutor-card__fee')).toContainText('180.000');
    await expect(b).toContainText('Chưa có đánh giá');
    await expect(b.locator('.tutor-card__fee')).toContainText(/chưa có học phí/i);
    await expect(b.locator('.tutor-card__fee')).not.toContainText(/\b0\b/);
    await expect(b.getByText(/xem lịch trong gói dạy/i)).toBeVisible();
  } finally { await context.close(); }
});
