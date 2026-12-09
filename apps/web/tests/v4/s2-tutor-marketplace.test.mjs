import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const origin = 'http://127.0.0.1:47550';
const accountId = '10000000-0000-4000-8000-000000000002';
const accountContext = '20000000-0000-4000-8000-000000000002';
const id = number => `f8080000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const classesPath = '/api/classes';
const applicationsPath = '/api/tutors/me/applications';
const math = { id: id(1), name: 'Hình học không gian', slug: 'hinh-hoc-khong-gian', level_scheme: 'academic' };
const physics = { id: id(2), name: 'Vật lý thực hành', slug: 'vat-ly-thuc-hanh', level_scheme: 'academic' };
const level = { id: id(3), name: 'Lớp 11', code: 'TUT08_G11', is_selectable: true, parent_id: null };
const otherLevel = { id: id(4), name: 'Lớp 10', code: 'TUT08_G10', is_selectable: true, parent_id: null };
const missing = { distanceKm: null, travelMinutes: null, distanceStatus: 'missing_coordinates' };
const online = { distanceKm: null, travelMinutes: null, distanceStatus: 'online' };
const hereUnavailable = 'Chưa tính được tuyến đường. Vui lòng thử lại sau hoặc bỏ lọc khoảng cách.';
const note = 'Tôi sẽ dùng mô hình hạt và hình khối để giải thích các bài tập.';
const otherNote = 'Hồ sơ đã nộp cho lớp vật lý thực hành.';

const listing = (number, values = {}) => {
  const { discipline = math, educationLevel = level, ...overrides } = values;
  return {
    id: id(number), title: `Lớp hình học tổng hợp ${number}`, discipline_id: discipline.id,
    disciplines: { id: discipline.id, name: discipline.name }, status: 'open', moderation_status: 'approved',
    learning_goal: `Mục tiêu giảng dạy lớp ${number}`, feePerSessionMinor: '178000', currency: 'VND',
    format: 'in_person', request_id: null, session_minutes: 45, created_at: '2026-12-08T03:00:00Z',
    class_post_education_levels: [{ education_level_id: educationLevel.id, education_levels: { name: educationLevel.name } }],
    class_post_schedule_slots: [{ starts_at: '2026-12-11T11:00:00Z', ends_at: '2026-12-11T11:45:00Z' }],
    schedule: { totalLessons: 4 }, viewerHasActiveApplication: false, ...missing, ...overrides,
  };
};
const rows = Array.from({ length: 20 }, (_, i) => listing(100 + i));
rows[0] = listing(100, { distanceKm: 7.4, travelMinutes: 23, distanceStatus: 'available' });
rows[2] = listing(102, { distanceStatus: 'unavailable' });
const pageTwo = listing(120, { feePerSessionMinor: '191000' });
const onlineClass = listing(121, { format: 'online', feePerSessionMinor: '136000', ...online });
const otherClass = listing(122, { discipline: physics, educationLevel: otherLevel, feePerSessionMinor: '247000' });
const ownApplicationId = id(11);
const otherApplicationId = id(12);
const application = (applicationId, classPost, coverNote) => ({
  id: applicationId, class_post_id: classPost.id, classPost, status: 'submitted', cover_note: coverNote,
  proposed_fee_minor: classPost.feePerSessionMinor, submitted_at: '2026-12-08T05:00:00Z',
});
const paginate = (data, page = 1, hasMore = false) => ({ data, meta: { page, limit: 20, hasMore } });

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

async function marketplaceFixture() {
  const state = await scenario(browser, { role: 'tutor' }, { width: 1440 });
  const trace = [];
  let submitted;
  await state.context.route(url => url.origin === origin && url.pathname.startsWith('/api/'), route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const query = Object.fromEntries(url.searchParams);
    const method = request.method();
    const headers = request.headers();
    const scoped = headers['x-account-id'] === accountId && headers['x-account-context'] === accountContext;
    const record = { path, method, query, scoped };
    trace.push(record);
    if (path === '/api/catalog/disciplines') return route.fulfill({ json: [math, physics] });
    if (path === '/api/catalog/education-levels') return route.fulfill({ json: [level, otherLevel] });
    if (path === '/api/users/me/avatar') return route.fulfill({ json: { userId: accountId, avatar: null } });
    if (path === classesPath && method === 'GET' && query.maxDistanceKm === '10') {
      record.status = 503;
      return route.fulfill({ status: 503, json: { code: 'DISTANCE_SERVICE_UNAVAILABLE', message: hereUnavailable } });
    }
    if (path === classesPath && method === 'GET') {
      const result = query.format === 'online' ? paginate([onlineClass]) : query.page === '2' ? paginate([pageTwo], 2) : paginate(rows, 1, true);
      return route.fulfill({ json: result });
    }
    if (path === `${classesPath}/${onlineClass.id}/applications` && method === 'POST') {
      record.body = request.postDataJSON();
      submitted = application(ownApplicationId, onlineClass, record.body.coverNote);
      return route.fulfill({ status: 201, json: submitted });
    }
    if (path === applicationsPath && method === 'GET') {
      const existing = application(otherApplicationId, otherClass, otherNote);
      return route.fulfill({ json: paginate(submitted ? [submitted, existing] : [existing]) });
    }
    return route.fallback();
  });
  return { ...state, trace };
}

const classCalls = trace => trace.filter(({ path, method }) => path === classesPath && method === 'GET');
const filters = page => page.getByRole('form', { name: 'Bộ lọc tìm lớp' });
const classCards = page => page.getByRole('region', { name: 'Danh sách lớp học mở' }).getByRole('article');
const byId = (cards, classId) => cards.filter({ hasText: classId });
const submitSearch = form => form.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();

test('TUT-08 desktop scopes exact filters, resets paging, shows HERE values and binds the reviewed class and Tutor application', { timeout: 45_000 }, async () => {
  const { page, context, trace, pageErrors, consoleErrors } = await marketplaceFixture();
  try {
    await page.goto('/tutor/find-students');
    const form = filters(page);
    const search = form.getByRole('searchbox', { name: 'Tìm lớp học', exact: true });
    const subject = form.getByRole('combobox', { name: 'Môn học', exact: true });
    const grade = form.getByRole('combobox', { name: 'Cấp học', exact: true });
    const format = form.getByRole('combobox', { name: 'Hình thức', exact: true });
    const maxFee = form.getByRole('combobox', { name: 'Học phí tối đa / buổi', exact: true });
    const cards = classCards(page);
    const nav = page.getByRole('navigation', { name: 'Phân trang lớp học' });

    await subject.selectOption(math.id);
    await grade.selectOption(level.id);
    await format.selectOption('offline');
    await maxFee.selectOption('200000');
    await search.fill('  Hình học  ');
    await form.getByText('Bộ lọc nâng cao · Chọn nhiều môn và khu vực', { exact: true }).click();
    await form.getByRole('slider', { name: 'Học phí tối thiểu' }).press('ArrowRight');
    expect(classCalls(trace)).toEqual([]);
    await submitSearch(form);

    const initialQuery = { q: 'Hình học', disciplineIds: math.id, educationLevelIds: level.id,
      format: 'in_person', minFee: '10000', maxFee: '200000', sort: 'recent', page: '1', limit: '20' };
    await expect(cards).toHaveCount(20);
    expect(classCalls(trace)).toEqual([{ path: classesPath, method: 'GET', scoped: true, query: initialQuery }]);
    await expect(byId(cards, rows[0].id).getByText('7,4 km · khoảng 23 phút', { exact: true })).toBeVisible();
    for (const row of [rows[1], rows[2]]) {
      const card = byId(cards, row.id);
      await expect(card.getByText('Chưa xác định khoảng cách', { exact: true })).toBeVisible();
      await expect(card.getByText(/km · khoảng|0 km/)).toHaveCount(0);
    }
    await expect(nav.getByText('Trang 1', { exact: true })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
    await nav.getByRole('button', { name: 'Trang sau' }).click();
    await expect(nav.getByText('Trang 2', { exact: true })).toBeVisible();
    await expect(cards).toHaveCount(1);
    await expect(byId(cards, pageTwo.id)).toContainText('191.000');
    expect(classCalls(trace)[1].query).toEqual({ ...initialQuery, page: '2' });
    await expect(nav.getByRole('button', { name: 'Trang sau' })).toBeDisabled();

    await format.selectOption('online');
    await maxFee.selectOption('150000');
    expect(classCalls(trace)).toHaveLength(2);
    await submitSearch(form);
    await expect(nav.getByText('Trang 1', { exact: true })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
    await expect(byId(cards, onlineClass.id)).toContainText('136.000');
    await expect(byId(cards, pageTwo.id)).toHaveCount(0);
    expect(classCalls(trace)).toEqual([
      { path: classesPath, method: 'GET', scoped: true, query: initialQuery },
      { path: classesPath, method: 'GET', scoped: true, query: { ...initialQuery, page: '2' } },
      { path: classesPath, method: 'GET', scoped: true, query: { ...initialQuery, maxFee: '150000', format: 'online' } },
    ]);
    const target = byId(cards, onlineClass.id);
    await expect(target.locator('.tutor-find__distance')).toHaveText('Trực tuyến');
    await target.getByRole('button', { name: 'Ứng tuyển nhận lớp', exact: true }).click();
    const detail = page.getByRole('dialog', { name: `${math.name} – ${level.name}` });
    await expect(detail.getByText('136.000 đ / buổi', { exact: true })).toBeVisible();
    await expect(detail.getByText(/Lịch khóa 4 tuần: .+\(4 buổi\)/)).toBeVisible();
    expect(trace.filter(({ method }) => method === 'POST').filter(({ path }) => !path.startsWith('/api/auth/'))).toEqual([]);
    await detail.getByRole('textbox', { name: /Lời nhắn gửi phụ huynh/ }).fill(note);
    await detail.getByRole('button', { name: 'Gửi hồ sơ ứng tuyển', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === '/tutor/find-students' && url.searchParams.get('tab') === 'applications');
    const applicationCards = page.getByRole('region', { name: 'Đơn ứng tuyển của tôi', exact: true }).getByRole('article');
    const submitted = byId(applicationCards, ownApplicationId);
    const unrelated = byId(applicationCards, otherApplicationId);
    await expect(applicationCards).toHaveCount(2);
    await expect(submitted.getByRole('heading', { name: `${math.name} – ${level.name}` })).toBeVisible();
    await expect(submitted).toContainText('Đang chờ phụ huynh phản hồi');
    await expect(submitted).toContainText(note);
    await expect(submitted).toContainText('136.000');
    await expect(unrelated.getByRole('heading', { name: `${physics.name} – ${otherLevel.name}` })).toBeVisible();
    await expect(unrelated).toContainText(otherNote);
    await expect(unrelated).toContainText('247.000');
    await expect(unrelated.getByText(note, { exact: true })).toHaveCount(0);
    expect(trace.filter(({ method }) => method === 'POST').filter(({ path }) => !path.startsWith('/api/auth/'))).toEqual([
      { path: `${classesPath}/${onlineClass.id}/applications`, method: 'POST', query: {}, scoped: true,
        body: { coverNote: note, operationId: expect.stringMatching(/^[\da-f-]{36}$/) } },
    ]);
    const applicationReads = trace.filter(({ path }) => path === applicationsPath);
    expect(applicationReads.length).toBeGreaterThan(0);
    for (const call of applicationReads) {
      expect(call).toMatchObject({ method: 'GET', scoped: true, query: { page: '1', limit: '20' } });
    }
    expect(await page.evaluate(() => ({ width: innerWidth, height: innerHeight, fits: document.documentElement.scrollWidth <= innerWidth })))
      .toEqual({ width: 1440, height: 900, fits: true });
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    console.log('TUT-08 desktop HTTP fixture PASS. Exact page 1→2→1; HERE available 7.4 km / 23 min, missing and outage rows unknown; correct class reviewed and application joined by server IDs');
  } finally { await context.close(); }
});

test('TUT-08 desktop reports unavailable HERE radius source and recovers after removing radius', { timeout: 35_000 }, async () => {
  const { page, context, trace, pageErrors } = await marketplaceFixture();
  try {
    await page.goto('/tutor/find-students');
    const form = filters(page);
    await form.getByRole('combobox', { name: 'Hình thức', exact: true }).selectOption('offline');
    await form.getByText('Bộ lọc nâng cao · Chọn nhiều môn và khu vực', { exact: true }).click();
    const radius = form.getByRole('combobox', { name: 'Bán kính di chuyển', exact: true });
    await radius.selectOption('10');
    await submitSearch(form);
    const main = page.getByRole('main');
    await expect(main.getByRole('alert')).toContainText(hereUnavailable);
    await expect(classCards(page)).toHaveCount(0);
    expect(classCalls(trace)).toEqual([{ path: classesPath, method: 'GET', scoped: true, status: 503,
      query: { format: 'in_person', minFee: '0', maxFee: '500000', maxDistanceKm: '10', sort: 'recent', page: '1', limit: '20' } }]);
    await radius.selectOption('');
    await submitSearch(form);
    await expect(main.getByRole('alert')).toHaveCount(0);
    await expect(byId(classCards(page), rows[0].id)).toContainText('7,4 km · khoảng 23 phút');
    expect(classCalls(trace).at(-1).query).toEqual({ format: 'in_person', minFee: '0', maxFee: '500000', sort: 'recent', page: '1', limit: '20' });
    expect(pageErrors).toEqual([]);
    console.log('TUT-08 desktop HTTP fixture PASS. HERE radius 503 exposes source error; remove radius and recover, with no fabricated route');
  } finally { await context.close(); }
});
