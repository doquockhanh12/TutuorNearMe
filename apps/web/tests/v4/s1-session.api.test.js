import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

test('TF-SESSION-04 keeps Super Admin out of Learner and Tutor navigation and data', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'super_admin' });
    try {
      await page.goto('/super-admin');
      await expect(page.getByRole('navigation', { name: 'Các phân hệ Super Admin' })).toBeVisible();
      for (const destination of ['/learner/search', '/tutor/dashboard']) {
        await page.goto(destination);
        await expect(page.getByRole('heading', { name: 'Có vẻ như bạn đã đi lạc' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Thông báo', exact: true })).toHaveCount(0);
      }
      assert.deepEqual(requests.filter(({ path }) => /\/api\/(?:wallet|requests|tutors\/me|auth\/realtime|notifications|identity\/verification)\b/.test(path)), []);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('T-API-064-WEB-LIVE stops login on nonce outage, shows request ID and retries through the role selector', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'guest' });
    let outage = true;
    let mutations = 0;
    const requestId = 'c39d5883-2578-49c2-80aa-cb098a918706';
    const account = { id: '10000000-0000-4000-8000-000000000001', role: 'learner', selectable: true };
    const selection = { flowId: requestId, state: 'account_selection_required', accounts: [account], missingRole: 'tutor' };
    await context.route('**/api/auth/csrf', route => route.fulfill(outage ? {
      status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId },
    } : { json: { csrfToken: 's1-fixture' } }));
    await context.route('**/api/auth/login', route => {
      mutations++;
      assert.equal(route.request().headers()['x-csrf-token'], 's1-fixture');
      return route.fulfill({ json: selection });
    });
    await context.route('**/api/auth/flows/*', route => route.fulfill({ json: selection }));
    try {
      await page.goto('/login');
      const identity = page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *');
      await identity.fill('fixture@example.test');
      await page.getByLabel('Mật khẩu *', { exact: true }).fill('Synthetic-login-password');
      const login = page.getByRole('button', { name: 'Đăng nhập', exact: true });
      await login.click();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(identity).toHaveValue('fixture@example.test');
      assert.equal(mutations, 0);
      outage = false;
      await login.click();
      await expect(page).toHaveURL(url => url.pathname === '/auth/select-role');
      await expect(page.getByTestId('role-card-learner')).toBeVisible();
      assert.equal(mutations, 1);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('T-API-063/067/068-WEB-LIVE display server-backed account data or the correlated source error', async () => {
  const browser = await browserFixture();
  const requestId = '23a9c61e-55a8-4ed7-98f1-a2f266cb3220';
  const email = 's1-account-settings@example.test';
  const pairs = [['accounts', 'T-API-063'], ['me', 'T-API-067'], ['methods', 'T-API-068']];
  try {
    for (const [endpoint, id] of pairs) {
      const { context, page, requests } = await scenario(browser, { role: 'learner' });
      let fail = false;
      await context.route('**/api/auth/methods', route => route.fulfill({ json: { primary: { email }, methods: [], secondary: [] } }));
      await context.route(`**/api/auth/${endpoint}`, route => fail ? route.fulfill({
        status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId },
      }) : route.fallback());
      try {
        await page.goto('/account/security');
        await expect(page.getByText(email, { exact: true }), id).toBeVisible();
        await expect(page.getByLabel('Tài khoản có grant tương ứng')).toContainText('Gia sư');
        await expect(page.getByRole('alert')).toHaveCount(0);
        fail = true;
        await page.reload();
        await expect(page.getByRole('alert')).toContainText(requestId);
        await expect(page.getByText(email, { exact: true })).toHaveCount(0);
        assertNoChat(requests);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});

test('T-API-066-WEB-LIVE restores the role chooser and displays a correlated service error on reload', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'guest' });
    const flowId = '539c4843-5e37-4f78-9255-ca59bda16440';
    const requestId = '23a9c61e-55a8-4ed7-98f1-a2f266cb3220';
    const endpoint = '/api/auth/flows/' + flowId;
    const uiPath = '/auth/select-role?flow=' + flowId;
    let outage = false;
    await context.route('**' + endpoint, route => route.fulfill(outage ? {
      status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId },
    } : { json: { state: 'account_selection_required', flowId, missingRole: 'learner', accounts: [
      { id: '10000000-0000-4000-8000-000000000002', role: 'tutor', selectable: true },
    ] } }));
    try {
      await page.goto(uiPath);
      await expect(page.getByTestId('role-card-tutor')).toBeVisible();
      await expect(page.getByTestId('role-card-learner')).toHaveCount(0);
      outage = true;
      await page.reload();
      await expect(page.getByRole('alert')).toContainText(requestId);
      await expect(page.getByTestId('role-card-tutor')).toHaveCount(0);
      outage = false;
      await page.reload();
      await expect(page.getByTestId('role-card-tutor')).toBeVisible();
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('T-API-065-WEB-LIVE stops a protected action when its nonce is unavailable and retries with the pinned context', async () => {
  const browser = await browserFixture();
  try {
    const { context, page, requests } = await scenario(browser, { role: 'learner' });
    const requestId = '23a9c61e-55a8-4ed7-98f1-a2f266cb3220';
    let outage = true;
    let mutations = 0;
    await context.route('**/api/auth/methods', route => route.fulfill({ json: { primary: {}, methods: [], secondary: [] } }));
    await context.route('**/api/auth/csrf/session', route => route.fulfill(outage ? {
      status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId },
    } : { json: { csrfToken: 's1-session-fixture' } }));
    await context.route('**/api/auth/logout-all', route => {
      mutations++;
      assert.equal(route.request().headers()['x-csrf-token'], 's1-session-fixture');
      assert.equal(route.request().headers()['x-account-id'], '10000000-0000-4000-8000-000000000001');
      return route.fulfill({ json: { state: 'signed_out' } });
    });
    try {
      await page.goto('/account/security');
      const logout = page.getByRole('button', { name: 'Đăng xuất tất cả phiên của vai trò này' });
      await logout.click();
      await expect(page.getByRole('region', { name: /Bảo mật/ }).getByRole('alert')).toContainText(requestId);
      await expect(logout).toBeEnabled();
      assert.equal(mutations, 0);
      outage = false;
      await logout.click();
      await expect(page).toHaveURL(url => url.pathname === '/login');
      assert.equal(mutations, 1);
      assertNoChat(requests);
    } finally { await context.close(); }
  } finally { await browser.close(); }
});

test('T-API-069-WEB-LIVE shows the current role history and its correlated source failure in appeals', async () => {
  const browser = await browserFixture();
  try {
    for (const [role, scope] of [['learner', 'business'], ['tutor', 'limited']]) {
      const { context, page, requests } = await scenario(browser, { role });
      const suffix = role === 'learner' ? '1' : '2';
      const id = `10000000-0000-4000-8000-00000000000${suffix}`;
      const contextId = `20000000-0000-4000-8000-00000000000${suffix}`;
      const requestId = '23a9c61e-55a8-4ed7-98f1-a2f266cb3220';
      const stamp = '2026-12-07T12:00:00.000Z';
      const reason = `Hạn chế lưu trong hồ sơ ${role === 'learner' ? 'Học viên' : 'Gia sư'}`;
      const warning = 'Cảnh cáo đã được gửi tới tài khoản hiện tại';
      let fail = false;
      let seen = 0;
      await context.route('**/api/auth/me', route => route.fulfill({ json: {
        user: { id, role }, accessScope: scope, context: { accountId: id, context: contextId },
      } }));
      await context.route('**/api/auth/restrictions', route => {
        seen++;
        assert.equal(route.request().method(), 'GET');
        assert.equal(route.request().headers()['x-account-id'], id);
        assert.equal(route.request().headers()['x-account-context'], contextId);
        return route.fulfill(fail ? { status: 500, headers: { 'X-Request-Id': requestId }, json: { code: 'INTERNAL_ERROR', requestId } }
          : { json: { restrictions: [{ id: contextId, reason, type: 'cannot_accept_classes', startsAt: stamp, endsAt: null, liftedAt: null }],
            warnings: [{ id, reason: warning, issuedAt: stamp, revokedAt: null }] } });
      });
      try {
        await page.goto('/appeals');
        const history = page.getByRole('region', { name: 'Lịch sử vi phạm' });
        await expect(history.getByText(reason, { exact: true })).toBeVisible();
        await expect(history.getByText(warning, { exact: true })).toBeVisible();
        await expect(history.getByRole('alert')).toHaveCount(0);
        fail = true;
        await page.reload();
        await expect(history.getByRole('alert')).toContainText(requestId);
        await expect(history.getByText(reason, { exact: true })).toHaveCount(0);
        assert.equal(seen, 2);
        assertNoChat(requests);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
});
