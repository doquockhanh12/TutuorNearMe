import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const ownerId = '10000000-0000-4000-8000-000000000001';
const classId = 'fc600000-0000-4000-8000-000000000002';
const requestId = 'fc600000-0000-4000-8000-000000000003';
const tutorId = 'fc600000-0000-4000-8000-000000000004';
const name = 'Phụ huynh kiểm thử chỉ số';
const title = 'Lớp thật dùng cho chỉ số';
const suggestions = 'Lớp học gợi ý';
const courseId = 'fc600000-0000-4000-8000-000000000005';
const pendingId = 'fc600000-0000-4000-8000-000000000006';
const suggestionTitle = 'Lớp được chọn từ danh mục API';
const meta = { page: 1, limit: 20, hasMore: false };
const account = { id: ownerId, role: 'learner', status: 'active', display_name: name, username: 'phuhuynh_s2', learner_profiles: { account_type: 'parent' } };
const classPost = { id: classId, learner_id: ownerId, request_id: requestId, title, status: 'matched', format: 'online', feePerSessionMinor: '180000' };
const request = { id: requestId, learner_id: ownerId, tutor_id: tutorId, status: 'accepted', format: 'online', disciplines: { name: title } };
const pending = { ...request, id: pendingId, source_type: 'direct', status: 'pending', goal: 'Mục tiêu yêu cầu trực tiếp mới', disciplines: { name: 'Gói học mới gửi' } };
const lessons = [
  { id: 'fc600000-0000-4000-8000-000000000011', starts_at: '2025-12-06T09:00:00Z', ends_at: '2025-12-06T09:45:00Z', status: 'completed' },
  { id: 'fc600000-0000-4000-8000-000000000012', starts_at: '2026-12-07T10:00:00Z', ends_at: '2026-12-07T10:45:00Z', status: 'completed' },
  { id: 'fc600000-0000-4000-8000-000000000013', starts_at: '2026-12-10T10:00:00Z', ends_at: '2026-12-10T10:45:00Z', status: 'scheduled' },
].map(entry => ({ ...entry, request_id: requestId, learner_id: ownerId, tutor_id: tutorId, disciplines: { name: title }, format: 'online' }));

test('LRN-26 desktop dashboard displays API catalog recommendations and distinct empty and failed states', { timeout: 50000 }, async () => {
  const browser = await browserFixture();
  try {
    const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
    let catalogMode = 'loaded', calls = 0;
    await context.route(url => url.pathname === '/api/tutors', route => {
      calls += 1;
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      expect(request.headers()['x-account-id']).toBe(ownerId);
      expect(params.get('limit')).toBe('3');
      if (catalogMode === 'failed') return route.fulfill({ status: 503, json: { requestId: 's2-dashboard-catalog-outage' } });
      const profiles = catalogMode === 'empty' ? [] : [{ id: tutorId, users_tutor_profiles_user_idTousers: { display_name: 'Gia sư từ nguồn API' }, tutor_offerings: [{
        id: courseId, title: suggestionTitle, disciplines: { name: 'Toán' }, tutor_offering_formats: [{ format: 'online' }],
        class_listing_prices: { fee_per_session_minor: '180000', currency: 'VND' }, session_minutes: 45,
      }] }];
      return route.fulfill({ json: { data: profiles, meta: { ...meta, limit: 3 } } });
    });
    await page.goto('/learner/dashboard');
    const section = page.getByRole('region', { name: suggestions });
    await expect(section.getByRole('heading', { level: 3 })).toHaveText([suggestionTitle]);
    await expect(section.getByRole('link', { name: new RegExp(suggestionTitle) })).toHaveAttribute('href', `/tutors/${tutorId}?offering=${courseId}`);
    await expect(section).toContainText('180.000');
    catalogMode = 'empty';
    await page.reload();
    await expect(section.getByRole('heading', { level: 3 })).toHaveCount(0);
    await expect(section).not.toContainText('s2-dashboard-catalog-outage');
    catalogMode = 'failed';
    await page.reload();
    await expect(section.getByRole('status')).toContainText('s2-dashboard-catalog-outage');
    await expect(section.getByRole('heading', { level: 3 })).toHaveCount(0);
    expect(calls).toBe(3);
    expect(pageErrors).toEqual([]);
  } finally { await browser.close(); }
});

test('LRN-37 desktop dashboard states the lesson and class counter scopes and uses the account wallet source', { timeout: 50000 }, async () => {
  const browser = await browserFixture();
  try {
    const { context, page, pageErrors } = await scenario(browser, { role: 'learner' });
    await page.clock.setFixedTime(new Date('2026-12-09T10:00:00Z'));
    const dates = [];
    await context.route(url => url.pathname === '/api/users/me/profile', route => route.fulfill({ json: account }));
    await context.route(url => url.pathname === '/api/classes', route => {
      expect(new URL(route.request().url()).searchParams.get('status')).toBe('matched');
      return route.fulfill({ json: { data: [classPost], meta } });
    });
    await context.route(url => url.pathname === `/api/requests/${requestId}`, route => route.fulfill({ json: request }));
    await context.route(url => url.pathname === '/api/requests', route => {
      expect(route.request().headers()['x-account-id']).toBe(ownerId);
      expect(new URL(route.request().url()).searchParams.get('limit')).toBe('3');
      return route.fulfill({ json: { data: [pending, request], meta: { ...meta, limit: 3 } } });
    });
    await context.route(url => url.pathname === '/api/lessons', route => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('requestId') === requestId) return route.fulfill({ json: { data: lessons, meta: { ...meta, limit: 50 } } });
      dates.push({ from: params.get('from'), to: params.get('to') });
      return route.fulfill({ json: { data: lessons.slice(1), meta } });
    });
    await context.route(url => url.pathname === '/api/wallet/me', route => {
      expect(route.request().headers()['x-account-id']).toBe(ownerId);
      return route.fulfill({ json: { data: [{ currency: 'VND', balance_minor: '1200000' }], held_balance_minor: '0', pending_balance_minor: '0' } });
    });
    await page.goto('/learner/dashboard');
    await expect(page.getByRole('heading', { name: `Bảng học tập · ${name}` })).toBeVisible();
    await expect(page.locator('.bento-greeting').getByText('@phuhuynh_s2 · Phụ huynh')).toBeVisible();
    const dashboard = page.getByRole('main');
    const stats = dashboard.locator('.bento-kpi-strip');
    const completed = stats.getByRole('link', { name: /Buổi hoàn tất/ });
    await expect(completed.locator('strong')).toHaveText('2');
    await expect.soft(completed).toContainText('Buổi hoàn tất trong lớp đang hiển thị');
    const confirmed = stats.getByRole('link', { name: /Đã xác nhận|Lớp đã chốt/ });
    await expect(confirmed.locator('strong')).toHaveText('1');
    await expect.soft(confirmed).toContainText('Lớp đã chốt đang hiển thị');
    const recent = dashboard.getByRole('region', { name: 'Yêu cầu học gần đây' });
    await expect.soft(recent.getByRole('link', { name: /Gói học mới gửi/ })).toHaveAttribute('href', `/requests/${pendingId}`);
    await expect(dashboard.getByRole('alert')).toHaveCount(0);
    const wallet = stats.getByRole('link', { name: /Số dư ví/ });
    await expect(wallet).toHaveAttribute('href', '/learner/wallet');
    await expect(wallet).toContainText('1.200.000');
    await wallet.click();
    await expect(page.locator('.wallet-card--available .wallet-card-amount')).toHaveText('1.200.000 đ');
    await page.goto('/learner/dashboard');
    await completed.click();
    await expect(page).toHaveURL(/\/learner\/schedule$/);
    await expect.poll(() => dates.some(range => range.from && range.to)).toBe(true);
    expect(pageErrors).toEqual([]);
  } finally { await browser.close(); }
});
