import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './v4/s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

const query = 'Trường tích hợp';
const schoolRows = {
  firstPage: { schoolId: '73000000-0000-4000-8000-000000000011', schoolName: 'Trường trang đầu', isSelectable: true },
  secondPage: { schoolId: '73000000-0000-4000-8000-000000000012', schoolName: 'Trường trang hai', isSelectable: true },
  filtered: { schoolId: '73000000-0000-4000-8000-000000000013', schoolName: 'Trường khớp truy vấn', isSelectable: true },
};

async function catalogFixture(context) {
  const schoolRequests = [];
  await context.route('**/api/catalog/**', async route => {
    const url = new URL(route.request().url());
    const catalog = url.pathname.split('/').at(-1);
    if (catalog !== 'schools') {
      const values = {
        disciplines: [{ id: '71000000-0000-4000-8000-000000000011', name: 'Toán', level_scheme: 'academic' }],
        'education-levels': [{ id: '72000000-0000-4000-8000-000000000011', name: 'THCS', is_selectable: true }],
        'skill-levels': [{ id: '74000000-0000-4000-8000-000000000011', name: 'Cơ bản' }],
      };
      return route.fulfill({ json: values[catalog] ?? [] });
    }

    const q = url.searchParams.get('q');
    const page = Number(url.searchParams.get('page'));
    schoolRequests.push({ method: route.request().method(), q, page, limit: url.searchParams.get('limit') });
    const rows = q === query ? [schoolRows.filtered] : page === 2 ? [schoolRows.secondPage] : [schoolRows.firstPage];
    return route.fulfill({
      json: { data: rows, meta: { page, limit: 20, hasMore: q === null && page === 1 }, groups: [] },
    });
  });
  return schoolRequests;
}

for (const [role, path] of [['learner', '/learner'], ['tutor', '/tutor']]) {
  test(`public ${role} school search sends exact query and resets server page`, async () => {
    const { context, page } = await scenario(browser, { role: 'guest' });
    try {
      const requests = await catalogFixture(context);
      await page.goto(path);
      const filters = page.getByRole('region', { name: 'Danh mục học tập' });
      const schools = filters.getByRole('list', { name: 'Trường học' });
      await expect(schools).toContainText(schoolRows.firstPage.schoolName);

      await filters.getByRole('button', { name: 'Trang sau' }).click();
      await expect(schools).toContainText(schoolRows.secondPage.schoolName);
      assert.ok(requests.some(call => call.q === null && call.page === 2), 'the second page must be loaded before searching');

      const filteredResponse = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/api/catalog/schools' && url.searchParams.get('q') === query;
      });
      await filters.getByRole('searchbox', { name: 'Tên trường' }).fill(query);
      await filters.getByRole('button', { name: 'Tìm trường' }).click();
      const response = await filteredResponse;
      const searchUrl = new URL(response.url());
      assert.equal(response.request().method(), 'GET');
      assert.equal(searchUrl.searchParams.get('q'), query);
      assert.equal(searchUrl.searchParams.get('page'), '1');
      assert.equal(searchUrl.searchParams.get('limit'), '20');

      await expect(schools).toContainText(schoolRows.filtered.schoolName);
      await expect(schools).not.toContainText(schoolRows.secondPage.schoolName);
      assert.ok(requests.some(call => call.method === 'GET' && call.q === query && call.page === 1 && call.limit === '20'));
    } finally {
      await context.close();
    }
  });
}
