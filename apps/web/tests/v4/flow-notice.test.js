import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, oldMessageUrl, scenario } from './s0-browser-fixture.js';

const created = '2026-12-07T00:00:00.000Z';
const read = '2026-12-07T00:01:00.000Z';
const learnerNotice = {
  id: '55000000-0000-4000-8000-000000000011', type: 'lesson', title: 'Lịch học đã được cập nhật',
  body: 'Buổi học đã có lịch mới.', created_at: created, read_at: null, action_url: '/learner/profile',
};
const legacyNotice = {
  ...learnerNotice, id: '55000000-0000-4000-8000-000000000012', title: 'Liên kết cũ',
  action_url: oldMessageUrl,
};
const tutorNotice = {
  ...learnerNotice, id: '55000000-0000-4000-8000-000000000013', title: 'Thông báo riêng của gia sư',
  action_url: '/tutor/dashboard',
};

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

function bell(page) {
  const trigger = page.getByRole('button', { name: 'Thông báo', exact: true }).filter({ visible: true });
  return {
    trigger,
    badge: trigger.locator('.u408-notif-badge'),
    panel: page.getByRole('region', { name: 'Thông báo của bạn' }).filter({ visible: true }),
  };
}

async function notificationFixture(rowsByRole, { role = 'learner', ...options } = {}) {
  const state = { role, notificationsError: false };
  const result = await scenario(browser, state, options);
  const { page } = result;
  const traffic = [];
  await page.route('**/api/notifications**', async route => {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    const rows = rowsByRole[state.role] ?? [];
    const row = rows.find(item => pathname === `/api/notifications/${item.id}/read`);
    traffic.push({ method: request.method(), pathname, role: state.role });
    if (request.method() === 'PATCH' && row) {
      row.read_at ??= read;
      return route.fulfill({ json: { id: row.id, read_at: row.read_at } });
    }
    if (state.notificationsError) return route.fulfill({ status: 500, json: {
      statusCode: 500, code: 'INTERNAL_ERROR', message: 'Không tải được thông báo', requestId: 'notice-fixture-500',
    } });
    const filter = searchParams.get('status');
    const data = rows.filter(item => filter === 'read' ? item.read_at
      : filter === 'unread' ? !item.read_at : true);
    return route.fulfill({ json: { data, meta: { page: 1, limit: 20, hasMore: false } } });
  });
  return { ...result, state, traffic };
}

test('TF-NOTICE-01 and TF-NOTICE-03 browser fixture: push, reconnect and read update the bell without reload', async () => {
  const rows = { learner: [], tutor: [] };
  const { page, context, traffic, requests } = await notificationFixture(rows);
  const reconnect = Promise.withResolvers();
  let connections = 0;
  await page.route('**/api/auth/realtime', async route => {
    const headers = route.request().headers();
    if (!headers['x-account-id'] || !headers['x-account-context']) {
      return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
    }
    connections++;
    if (connections === 2) await reconnect.promise;
    const events = connections >= 2 ? ['ready', 'notifications.changed', 'notifications.changed'] : ['ready'];
    return route.fulfill({
      contentType: 'text/event-stream',
      body: 'retry: 1000\n\n' + events.map(event => `event: ${event}\ndata: {}\n\n`).join(''),
    });
  });
  try {
    await page.goto('/learner/dashboard');
    const { trigger, badge, panel } = bell(page);
    await expect(trigger).toBeVisible();
    await expect.poll(() => connections, { timeout: 5000, message: 'API mode opens GET /api/auth/realtime before opening the bell' }).toBeGreaterThan(0);
    await expect(badge).toHaveCount(0);
    rows.learner.unshift({ ...learnerNotice });
    reconnect.resolve();
    await expect.poll(() => connections, { timeout: 10_000, message: 'Stream reconnects after the first response ends' }).toBeGreaterThan(1);
    await expect(badge).toHaveText('1', { timeout: 5000 });
    await trigger.click();
    const notice = panel.getByRole('button', { name: /Lịch học đã được cập nhật/ });
    await expect(notice).toHaveCount(1);
    await notice.click();
    await expect(page).toHaveURL(/\/learner\/profile$/);
    await expect(bell(page).badge).toHaveCount(0);
    assert.equal(rows.learner[0].read_at, read);
    assert.deepEqual(traffic.filter(item => item.method === 'PATCH'), [
      { method: 'PATCH', pathname: `/api/notifications/${learnerNotice.id}/read`, role: 'learner' },
    ]);
    assertNoChat(requests);
  } finally {
    reconnect.resolve();
    await context.close();
  }
});

const layouts = [['desktop', 1440]];
if (process.env.S1_DESKTOP_ONLY !== '1') layouts.push(['mobile', 390]);

for (const [layout, width] of layouts) {
  test(`TF-NOTICE-04 browser fixture: initial badge is consistent across ${layout} routes`, async () => {
    const rows = { learner: [{ ...learnerNotice }, { ...legacyNotice }], tutor: [{ ...tutorNotice }] };
    const { page, context, traffic } = await notificationFixture(rows, { width });
    try {
      for (const path of ['/learner/dashboard', '/learner/profile']) {
        await page.goto(path);
        const { trigger, badge, panel } = bell(page);
        await expect(trigger).toBeVisible();
        await expect(badge).toHaveText('2', { timeout: 5000 });
        await trigger.click();
        await expect(panel.getByText(learnerNotice.title, { exact: true })).toBeVisible();
        await expect(panel.getByText(tutorNotice.title, { exact: true })).toHaveCount(0);
      }
      assert.ok(traffic.some(item => item.method === 'GET' && item.role === 'learner'));
    } finally {
      await context.close();
    }
  });
}

test('TF-NOTICE-02 browser fixture: an old message link lands on the role dashboard without Chat calls', async () => {
  const rows = { learner: [{ ...legacyNotice }], tutor: [] };
  const { page, context, requests } = await notificationFixture(rows);
  try {
    await page.goto('/learner/dashboard');
    const { trigger, panel } = bell(page);
    await trigger.click();
    await panel.getByRole('button', { name: /Liên kết cũ/ }).click();
    await expect(page).toHaveURL(/\/learner\/dashboard$/);
    await expect(panel).toHaveCount(0);
    assertNoChat(requests);
  } finally {
    await context.close();
  }
});

test('TF-NOTICE-03 reopens a stream after the browser refreshes a session that expired', async () => {
  const rows = { learner: [] };
  const { page, context } = await notificationFixture(rows);
  const pinned = { accountId: '10000000-0000-4000-8000-000000000001', context: '20000000-0000-4000-8000-000000000001' };
  let expireNextRead = false;
  let streams = 0;
  let refreshes = 0;
  await page.route('**/api/notifications?**', route => {
    if (!expireNextRead) return route.fallback();
    expireNextRead = false;
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_EXPIRED' } });
  });
  await page.route('**/api/auth/refresh', route => {
    refreshes++;
    assert.equal(route.request().headers()['x-account-context'], pinned.context);
    return route.fulfill({ json: { context: pinned, csrfToken: 'rotated-s1-fixture' } });
  });
  await page.route('**/api/auth/realtime', route => {
    streams++;
    assert.equal(route.request().headers()['x-account-id'], pinned.accountId);
    if (streams === 1) return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_EXPIRED' } });
    rows.learner.push({ ...learnerNotice });
    return route.fulfill({ contentType: 'text/event-stream', body: 'event: ready\ndata: {}\n\nevent: notifications.changed\ndata: {}\n\n' });
  });
  const isStream = response => new URL(response.url()).pathname === '/api/auth/realtime';
  try {
    const rejected = page.waitForResponse(response => isStream(response) && response.status() === 401);
    await page.goto('/learner/dashboard');
    await rejected;
    const reconnected = page.waitForResponse(response => isStream(response) && response.status() === 200, { timeout: 12_000 });
    expireNextRead = true;
    try {
      await Promise.all([bell(page).trigger.click(), expect.poll(() => refreshes).toBe(1), reconnected]);
    } catch (error) {
      assert.equal(refreshes, 1, 'The browser must finish refreshing the same account before checking SSE');
      throw error;
    }
    assert.equal(refreshes, 1);
    assert.equal(streams, 2);
    await expect(bell(page).badge).toHaveText('1');
    await expect(bell(page).panel.getByText(learnerNotice.title, { exact: true })).toHaveCount(1);
  } finally { await context.close(); }
});

test('TF-NOTICE-04 browser fixture: changing role replaces the previous role notification list', async () => {
  const rows = { learner: [{ ...learnerNotice }, { ...legacyNotice }], tutor: [{ ...tutorNotice }] };
  const { page, context, state } = await notificationFixture(rows);
  try {
    await page.goto('/learner/dashboard');
    await bell(page).trigger.click();
    await expect(bell(page).panel.getByText(learnerNotice.title, { exact: true })).toBeVisible();
    await page.goto('/account/security');
    const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Chuyển tài khoản' }) });
    await form.getByRole('combobox').selectOption({ label: 'Gia sư' });
    await form.getByRole('button', { name: 'Xác thực và chuyển', exact: true }).click();
    await expect.poll(() => state.role).toBe('tutor');
    await expect(page).toHaveURL(/\/tutor\/dashboard$/);
    await expect(bell(page).badge).toHaveText('1');
    await bell(page).trigger.click();
    await expect(bell(page).panel.getByText(tutorNotice.title, { exact: true })).toBeVisible();
    await expect(bell(page).panel.getByText(learnerNotice.title, { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('DV-30 discards a learner response released after the tutor notification list is visible', async () => {
  const { page, context } = await notificationFixture({ tutor: [{ ...tutorNotice }] });
  const release = Promise.withResolvers();
  const learnerId = '10000000-0000-4000-8000-000000000001';
  const isLearnerRead = request => new URL(request.url()).pathname === '/api/notifications' && request.headers()['x-account-id'] === learnerId;
  await page.route('**/api/notifications?**', async route => {
    if (!isLearnerRead(route.request())) return route.fallback();
    await release.promise;
    return route.fulfill({ json: { data: [learnerNotice, legacyNotice], meta: { page: 1, limit: 20, hasMore: false } } });
  });
  try {
    const requested = page.waitForRequest(isLearnerRead);
    await page.goto('/account/security');
    await requested;
    const form = page.locator('form').filter({ has: page.getByRole('heading', { name: 'Chuyển tài khoản' }) });
    await form.getByRole('combobox').selectOption({ label: 'Gia sư' });
    await form.getByRole('button', { name: 'Xác thực và chuyển', exact: true }).click();
    await expect(page).toHaveURL(/\/tutor\/dashboard$/);
    const { trigger, badge, panel } = bell(page);
    await trigger.click();
    await expect(panel.getByText(tutorNotice.title, { exact: true })).toBeVisible();
    const stale = page.waitForResponse(response => isLearnerRead(response.request()));
    release.resolve();
    await (await stale).finished();
    await expect(badge).toHaveText('1');
    await expect(panel.getByText(tutorNotice.title, { exact: true })).toBeVisible();
    await expect(panel.getByText(learnerNotice.title, { exact: true })).toHaveCount(0);
  } finally {
    release.resolve();
    await context.close();
  }
});

test('T-API-100-WEB-LIVE browser fixture variant: a list error includes its request ID and no substituted notifications', async () => {
  for (const role of ['learner', 'tutor', 'admin']) {
    const { page, context, state, traffic } = await notificationFixture({ [role]: [] }, { role });
    if (role === 'admin') await page.route('**/api/admin/dashboard', route => route.fulfill({ json: { counts: {}, months: [] } }));
    try {
      await page.goto(`/${role}/dashboard`);
      const { trigger, panel, badge } = bell(page);
      await expect(trigger).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      state.notificationsError = true;
      await trigger.click();
      await expect.poll(() => traffic.some(item => item.method === 'GET' && item.pathname === '/api/notifications')).toBe(true);
      await expect(panel.getByRole('alert')).toContainText('Không tải được thông báo');
      await expect(panel.getByRole('alert')).toContainText('notice-fixture-500');
      await expect(panel.locator('.u408-notif-item')).toHaveCount(0);
      await expect(badge).toHaveCount(0);
    } finally { await context.close(); }
  }
});

test('T-API-151-WEB-LIVE reports a stream 500 and keeps the authenticated notification list', async () => {
  for (const role of ['learner', 'tutor', 'admin']) {
    const requestId = `s1-${role}-stream-500`;
    const row = { ...learnerNotice, title: `Thông báo kiểm thử ${role}` };
    const { page, context } = await notificationFixture({ [role]: [row] }, { role });
    if (role === 'admin') await page.route('**/api/admin/dashboard', route => route.fulfill({ json: { counts: {}, months: [] } }));
    await page.route('**/api/auth/realtime', route => route.fulfill({
      status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId },
    }));
    try {
      await page.goto(`/${role}/dashboard`);
      const { trigger, panel, badge } = bell(page);
      await expect(badge).toHaveText('1');
      await trigger.click();
      await expect(panel.getByText(/Không thể cập nhật thông báo theo thời gian thực/)).toContainText(requestId);
      await expect(panel.getByText(row.title, { exact: true })).toBeVisible();
    } finally { await context.close(); }
  }
});
