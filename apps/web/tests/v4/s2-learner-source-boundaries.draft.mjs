import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const tutorId = 'f4100000-0000-4000-8000-000000000001';
const offeringId = 'f4100000-0000-4000-8000-000000000002';
const offeringPath = `/api/tutors/${tutorId}/offerings/${offeringId}`;
const detailRoute = `/tutors/${tutorId}?offering=${offeringId}`;
const ownerId = '10000000-0000-4000-8000-000000000001';
const discipline = { id: 'f4100000-0000-4000-8000-000000000004', name: 'Toán kiểm dữ liệu nguồn' };
const title = 'Offering chỉ có ở API kiểm thử';
const teacher = 'Gia sư chỉ có ở API kiểm thử';
const marker = 'Tên dữ liệu cục bộ chỉ dành cho DEMO';
const meta = { page: 1, limit: 20, hasMore: false };

async function populateLocalDemo(context) {
  await context.addInitScript(name => {
    const user = { id: 'demo-learner-source-test', role: 'learner', fullName: name };
    const domain = { classPosts: [{ id: 'demo-class-source-test', learnerId: user.id, title: name, status: 'open' }] };
    localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify({ user, accounts: [user] }));
    localStorage.setItem('tnm.demo.domain.v1', JSON.stringify(domain));
  }, marker);
}

test('LRN-26 desktop search uses the scoped live page and separates a source outage from empty results', { timeout: 30000 }, async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests, pageErrors } = await scenario(browser, { role: 'learner' });
    await populateLocalDemo(context);
    const calls = [];
    await context.route(url => url.pathname === '/api/catalog/disciplines', route => route.fulfill({ json: [discipline] }));
    await context.route(url => url.pathname === '/api/catalog/education-levels', route => route.fulfill({ json: [] }));
    await context.route(url => url.pathname === '/api/tutors', route => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      calls.push({ query: params.get('q'), page: params.get('page'), limit: params.get('limit'), owner: request.headers()['x-account-id'] });
      if (params.get('q') === 'Nguồn lỗi') return route.fulfill({ status: 503, json: { requestId: 's2-lrn26-search-outage' } });
      const data = params.get('q') === 'Toán kiểm dữ liệu nguồn' ? [{
        id: tutorId, users_tutor_profiles_user_idTousers: { display_name: teacher }, tutor_offerings: [{
          id: offeringId, title, disciplines: discipline, session_minutes: 45, tutor_offering_formats: [{ format: 'online' }],
          class_listing_prices: { fee_per_session_minor: '180000', currency: 'VND' },
        }],
      }] : [];
      return route.fulfill({ json: { data, meta } });
    });
    await page.goto('/learner/search');
    const search = page.getByRole('search', { name: 'Tìm kiếm gia sư' });
    const query = search.locator('#tutor-search');
    const submit = search.getByRole('button', { name: 'Tìm gia sư' });
    const card = page.locator('.tutor-card');
    await query.fill('Toán kiểm dữ liệu nguồn');
    await submit.click();
    await expect(card).toHaveCount(1);
    await expect(card).toContainText(title);
    await expect(card.getByRole('link', { name: /Xem chi tiết/ }).first()).toHaveAttribute('href', detailRoute);
    await query.fill('Không có dữ liệu');
    const empty = page.waitForResponse(response => new URL(response.url()).searchParams.get('q') === 'Không có dữ liệu');
    await submit.click();
    expect((await empty).status()).toBe(200);
    await expect(card).toHaveCount(0);
    await query.fill('Nguồn lỗi');
    await submit.click();
    await expect(page.getByRole('main')).toContainText('s2-lrn26-search-outage');
    await expect(card).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(marker);
    expect(calls).toEqual(['Toán kiểm dữ liệu nguồn', 'Không có dữ liệu', 'Nguồn lỗi'].map(query => ({ query, page: '1', limit: '20', owner: ownerId })));
    expect(requests.filter(({ path }) => /^\/api\/(?:wallet|classes|lessons|requests)(?:\/|$)/.test(path))).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally { await browser.close(); }
});

test('LRN-26 desktop API profile request and empty account pages stay independent of local Demo data', { timeout: 45000 }, async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests, pageErrors } = await scenario(browser, { role: 'learner' });
    await populateLocalDemo(context);
    let failDetail = false;
    await context.route(url => url.pathname === offeringPath, route => {
      expect(route.request().headers()['x-account-id']).toBe(ownerId);
      return route.fulfill(failDetail ? { status: 503, json: { requestId: 's2-lrn26-detail-outage' } } : { json: {
        id: offeringId, title, description: 'Hồ sơ cung cấp qua API', tutor: { id: tutorId, displayName: teacher, rating: { average: null, count: 0 } },
        discipline, educationLevels: [], formats: ['online'], feePerSessionMinor: '180000', currency: 'VND', sessionMinutes: 45, schedule: null,
      } });
    });
    await page.goto(detailRoute);
    await expect(page.getByRole('heading', { name: teacher })).toBeVisible();
    await expect.soft(page.locator('#profile-request')).not.toContainText(/DEMO|chưa gửi tới API/i);
    failDetail = true;
    await page.reload();
    await expect(page.getByRole('main')).toContainText('s2-lrn26-detail-outage');
    await expect(page.getByRole('heading', { name: teacher })).toHaveCount(0);
    await expect(page.locator('#profile-request')).toHaveCount(0);
    expect(requests.filter(({ path }) => /^\/api\/(?:wallet|classes|lessons|requests)(?:\/|$)/.test(path))).toEqual([]);
    await page.goto('/learner/my-classes');
    await expect(page.getByRole('heading', { name: 'Chưa có lớp hoặc yêu cầu trong nhóm này' })).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(marker);
    await page.goto('/learner/dashboard');
    await expect(page.locator('#saved-tutors').getByRole('heading', { level: 2 })).toContainText('0');
    await expect(page.getByRole('main')).not.toContainText(marker);
    expect(requests.some(({ path }) => path === '/api/classes')).toBe(true);
    expect(requests.filter(({ path }) => /^\/api\/requests\//.test(path))).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally { await browser.close(); }
});
