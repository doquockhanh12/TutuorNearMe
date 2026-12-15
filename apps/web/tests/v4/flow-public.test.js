import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

const disciplineId = '71000000-0000-4000-8000-000000000001';
const levelId = '72000000-0000-4000-8000-000000000001';
const discipline = { id: disciplineId, name: 'Môn tích hợp V4', level_scheme: 'academic' };
const level = { id: levelId, name: 'Cấp học tích hợp V4', is_selectable: true };
const skill = { id: '74000000-0000-4000-8000-000000000001', name: 'Kỹ năng tích hợp V4' };
const school = { schoolId: '73000000-0000-4000-8000-000000000001', schoolName: 'Trường tích hợp V4', isSelectable: true };

async function catalogFixture(context, state) {
  const paths = [];
  await context.route('**/api/catalog/**', route => {
    const url = new URL(route.request().url());
    const catalog = url.pathname.split('/').at(-1);
    paths.push([catalog, url.searchParams.get('q')]);
    if (state.unavailable) return route.fulfill({ status: 500, json: { code: 'INTERNAL', requestId: 's2-catalog-source' } });
    const values = {
      disciplines: state.archived ? [] : [discipline],
      'education-levels': [level, { id: 'group', name: 'Nhóm cấp học', is_selectable: false }],
      'skill-levels': [skill],
      schools: { data: state.archived || url.searchParams.get('q') === 'Trường đã lưu trữ' ? [] : [school], meta: { page: 1, limit: 20, hasMore: false }, groups: [] },
    };
    return route.fulfill({ json: values[catalog] });
  });
  return paths;
}

for (const [role, path, detail] of [
  ['learner', '/learner/search', '/tutors/71000000-0000-4000-8000-000000000002?offering=71000000-0000-4000-8000-000000000003'],
  ['tutor', '/tutor/find-students', '/tutor/classes/71000000-0000-4000-8000-000000000002'],
]) {
  test(`TF-PUBLIC-01 discovers the active catalog as a guest on /${role}`, async () => {
    const { context, page, requests, pageErrors } = await scenario(browser, { role: 'guest' });
    try {
      const catalogCalls = await catalogFixture(context, {});
      await page.goto(`/${role}`);
      const filters = page.getByRole('region', { name: 'Danh mục học tập' });
      await expect(filters.getByRole('option', { name: discipline.name })).toHaveCount(1);
      await filters.getByLabel('Môn học', { exact: true }).selectOption(disciplineId);
      await filters.getByLabel('Cấp học', { exact: true }).selectOption(levelId);
      await expect(filters.getByRole('option', { name: 'Nhóm cấp học' })).toHaveCount(0);
      await expect(filters.getByRole('list', { name: 'Trình độ kỹ năng' })).toContainText(skill.name);
      const schoolSearch = filters.getByRole('searchbox', { name: 'Tên trường' });
      await schoolSearch.click();
      await schoolSearch.fill('Trường tích hợp');
      await expect(schoolSearch).toHaveValue('Trường tích hợp');
      await filters.getByRole('button', { name: 'Tìm trường' }).click();
      await expect(filters.getByRole('list', { name: 'Trường học' })).toContainText(school.schoolName);
      // The list can already show the same school from the initial, unfiltered request.
      await expect.poll(() => catalogCalls.some(([catalog, q]) =>
        catalog === 'schools' && q === 'Trường tích hợp')).toBe(true);
      assert.deepEqual(new Set(catalogCalls.map(([catalog]) => catalog)), new Set(['disciplines', 'education-levels', 'skill-levels', 'schools']));

      await filters.getByRole('link', { name: 'Xem kết quả' }).click();
      const intent = `${path}?disciplineId=${disciplineId}&educationLevelId=${levelId}`;
      await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === intent);
      await page.getByRole('link', { name: role === 'learner' ? 'Đăng ký người học' : 'Đăng ký gia sư' }).click();
      await expect(page).toHaveURL(url => url.pathname === '/register/start' && url.searchParams.get('redirect') === intent);
      await page.goto(detail);
      await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === detail);
      assert.equal(requests.some(({ path: api }) => /^\/api\/(?:tutors|classes|admin)(?:\/|$)/.test(api)), false);
      assert.deepEqual(pageErrors, []);
      assertNoChat(requests);
    } finally { await context.close(); }
  });

  test(`TF-PUBLIC-01 /${role} search honors catalog intent after the matching business role is selected`, async () => {
    const { context, page, pageErrors } = await scenario(browser, { role });
    try {
      await catalogFixture(context, {});
      const endpoint = role === 'learner' ? '/api/tutors' : '/api/classes';
      const criteria = page.waitForRequest(req => {
        const url = new URL(req.url());
        return url.pathname === endpoint && url.searchParams.get('disciplineIds') === disciplineId && url.searchParams.get('educationLevelIds') === levelId;
      }, { timeout: 5000 });
      await Promise.all([criteria, page.goto(`${path}?disciplineId=${disciplineId}&educationLevelId=${levelId}`)]);
      assert.deepEqual(pageErrors, []);
    } finally { await context.close(); }
  });
}

test('TF-PUBLIC-04 refreshes archived catalog entries and distinguishes empty data from an unavailable source', async () => {
  const { context, page } = await scenario(browser, { role: 'guest' });
  const state = {};
  try {
    await catalogFixture(context, state);
    await page.goto('/learner');
    await expect(page.getByRole('option', { name: discipline.name })).toHaveCount(1);
    state.archived = true;
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: 'Danh mục chưa có môn học' })).toBeVisible();
    await expect(page.getByRole('option', { name: discipline.name })).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'Không tìm thấy trường' })).toBeVisible();
    state.unavailable = true;
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: 'Không tải được danh mục' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Không tải được danh mục' })).toContainText('s2-catalog-source');
    await expect(page.getByRole('status').filter({ hasText: 'Danh mục chưa có môn học' })).toHaveCount(0);
  } finally { await context.close(); }
});

test('TF-PUBLIC-03 PUB-08 the public desktop routes stay accessible across hard navigation and reload', async () => {
  const { context, page, requests, pageErrors } = await scenario(browser, { role: 'guest' });
  const paths = ['/', '/learner', '/tutor', '/help', '/policies', '/charity'];
  try {
    for (const path of paths) {
      await page.goto(path);
      const heading = page.getByRole('heading', { level: 1 }).first();
      await expect(heading).toBeVisible();
      const title = await heading.textContent();
      await page.reload();
      await expect(heading).toHaveText(title);
      await expect(page).toHaveURL(url => url.pathname === path);
      await expect(page.getByRole('alert')).toHaveCount(0);
    }
    assert.equal(await page.evaluate(() => window.innerWidth), 1440);
    assert.deepEqual(pageErrors, []);
    assertNoChat(requests);
  } finally { await context.close(); }
});

test('TF-PUBLIC-02 PUB-04 public navigation distinguishes 403, 404 and service failures', async () => {
  const { context, page, requests, pageErrors } = await scenario(browser, { role: 'guest' });
  try {
    const pages = [
      ['/khong-ton-tai', 1, /Có vẻ như bạn đã đi lạc/],
      ['/error/403', 1, /Bạn chưa có quyền truy cập/],
      ['/error/500', 2, /máy chủ vừa bị tuột dây/],
      ['/error/505', 1, /bảo trì/],
    ];
    for (const [path, level, heading] of pages) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level, name: heading })).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText(/INTERNAL_DRAFT_NOTICE|AUTH_SESSION_INVALID|test\.invalid/i);
    }
    await page.getByRole('link', { name: 'Trung tâm trợ giúp' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/help');
    await expect(page.locator('a[href="/policies"]').first()).toBeVisible();
    assert.equal(requests.some(({ path }) => path.startsWith('/api/admin/')), false);
    assert.deepEqual(pageErrors, []);
    assertNoChat(requests);
  } finally { await context.close(); }
});
