import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

const requestsPath = '/api/requests';
const learnerId = '10000000-0000-4000-8000-000000000001';
const tutorId = 'f9200000-0000-4000-8000-000000000001';
const tutorName = 'Gia sư tổng hợp đối chiếu yêu cầu';
const subject = 'Toán luyện tập tổng hợp';
const closedStates = ['rejected', 'cancelled', 'expired', 'schedule_conflict'];
const source = [
  { key: 'waiting', status: 'pending', title: 'Gói căn thức đang chờ', label: 'Chờ phản hồi' },
  { key: 'upcoming', status: 'accepted', title: 'Gói đa thức có lịch', label: 'Đã xác nhận' },
  { key: 'complete', status: 'accepted', title: 'Gói phương trình đã học xong', label: 'Hoàn tất', completed: true },
  { key: 'rejected', status: 'rejected', title: 'Gói hình học đã từ chối', label: 'Đã từ chối' },
  { key: 'cancelled', status: 'cancelled', title: 'Gói xác suất đã hủy', label: 'Đã hủy' },
  { key: 'expired', status: 'expired', title: 'Gói cấp số đã quá hạn', label: 'Hết hạn' },
  { key: 'conflict', status: 'schedule_conflict', title: 'Gói hàm số bị trùng lịch', label: 'Không xếp được lịch' },
].map((fixture, i) => {
  const index = String(i + 1).padStart(2, '0');
  return { ...fixture, row: {
    id: `f9200000-0000-4000-8000-0000000001${index}`,
    learner_id: learnerId, tutor_id: tutorId, offering_id: `f9200000-0000-4000-8000-0000000002${index}`,
    offering_title: fixture.title, source_type: 'direct', status: fixture.status, completed: Boolean(fixture.completed),
    goal: `Mục tiêu tổng hợp riêng của yêu cầu ${fixture.key}.`, fee_per_session_minor: '180000', currency: 'VND',
    disciplines: { name: subject }, tutor_profiles: { users_tutor_profiles_user_idTousers: { display_name: tutorName } },
    request_formats: [{ format: 'online' }], request_subjects: [], request_levels: [],
    request_schedule_slots: [14, 21, 28, 35].map((day, week) => ({
      id: `f9200000-0000-4000-8000-00000000${index}0${week}`,
      starts_at: new Date(Date.UTC(2026, 11, day, 12)).toISOString(),
      ends_at: new Date(Date.UTC(2026, 11, day, 12, 45)).toISOString(), status: 'proposed',
    })),
  } };
});

async function fixture(browser) {
  const { context, page, pageErrors } = await scenario(browser, { role: 'learner' }, { width: 1440 });
  const calls = [];
  await page.clock.setFixedTime(new Date('2026-12-09T04:00:00.000Z'));
  await context.route(url => url.pathname === requestsPath, route => {
    const request = route.request();
    assert.equal(request.method(), 'GET');
    assert.equal(request.headers()['x-account-id'], learnerId);
    const params = new URL(request.url()).searchParams;
    calls.push(Object.fromEntries(params));
    const status = params.get('status');
    const completion = params.get('completion');
    // Preserve the existing meaning of completion for existing API clients.
    const data = source.map(value => value.row).filter(row =>
      (!status || row.status === status) && (!completion || row.completed === (completion === 'completed')) &&
      (params.get('statusGroup') !== 'closed' || row.completed || closedStates.includes(row.status)));
    return route.fulfill({ json: { data, meta: { page: 1, limit: 20, hasMore: false } } });
  });
  await context.route(url => url.pathname.startsWith(`${requestsPath}/`), route => {
    assert.equal(route.request().method(), 'GET');
    const { row } = source.find(value => new URL(route.request().url()).pathname.endsWith(`/${value.row.id}`));
    return route.fulfill({ json: row });
  });
  return { page, pageErrors, calls };
}

test('LRN-23 desktop closed requests include all terminal outcomes and completed classes without active rows', { timeout: 30_000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, pageErrors, calls } = await fixture(browser);
    const openList = () => page.goto('/requests');
    for (const load of [openList, () => page.reload()]) {
      await load();
      await expect(page.getByRole('article')).toHaveCount(7);
      const changed = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === requestsPath && (url.searchParams.has('statusGroup') || url.searchParams.has('completion'));
      });
      await page.getByRole('button', { name: 'Hoàn tất / Đã đóng', exact: true }).click();
      const response = await changed;
      assert.equal(response.status(), 200);
      const { data } = await response.json();
      assert.deepEqual(data.map(row => source.find(item => item.row.id === row.id).key),
        ['complete', 'rejected', 'cancelled', 'expired', 'conflict']);
      assert.equal(calls.at(-1).statusGroup, 'closed');
      assert.equal(calls.at(-1).completion, undefined);
      const rows = page.getByRole('article');
      await expect(rows).toHaveCount(5);
      for (const { row, label } of source.slice(2)) {
        await expect(rows.filter({ hasText: row.goal })).toContainText(label);
      }
    }
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); }
});

for (const value of source.filter(item => ['expired', 'conflict'].includes(item.key))) {
  test(`LRN-23 desktop projects the distinct ${value.key} terminal state in list and detail after reload`, { timeout: 25_000 }, async () => {
    const browser = await browserFixture();
    try {
      const { page, pageErrors } = await fixture(browser);
      await page.goto('/requests');
      const card = page.getByRole('article').filter({ hasText: value.row.goal });
      await expect(card).toBeVisible();
      await expect(card).toContainText(value.label, { timeout: 3000 });
      await card.getByRole('link', { name: 'Xem chi tiết yêu cầu' }).click();
      await page.reload();
      const main = page.getByRole('main');
      await expect(main).toContainText(value.label);
      await expect(main.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
      assert.deepEqual(pageErrors, []);
    } finally { await browser.close(); }
  });
}

test('LRN-23 desktop displays the exact Offering in the card and detail and retains its original schedule', { timeout: 25_000 }, async () => {
  const browser = await browserFixture();
  try {
    const { page, pageErrors } = await fixture(browser);
    const value = source[0];
    await page.goto('/requests');
    const card = page.getByRole('article').filter({ hasText: value.row.goal });
    await expect(card).toBeVisible();
    await expect(card).toContainText(value.title, { timeout: 3000 });
    await expect(card).toContainText('2026-12-14');
    await card.getByRole('link', { name: 'Xem chi tiết yêu cầu' }).click();
    await page.reload();
    const main = page.getByRole('main');
    await expect(main).toContainText(value.title);
    await expect(main.locator('.learner-post-slot-badge')).toHaveCount(4);
    await expect(main.getByRole('link', { name: 'Tạo yêu cầu mới' }))
      .toHaveAttribute('href', `/requests/new?tutor=${tutorId}&offering=${value.row.offering_id}`);
    assert.deepEqual(pageErrors, []);
  } finally { await browser.close(); }
});
