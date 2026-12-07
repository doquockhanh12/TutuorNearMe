import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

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
