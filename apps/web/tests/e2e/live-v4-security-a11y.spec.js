import { expect, test } from '@playwright/test';

import { browserFixture, scenario } from '../v4/s0-browser-fixture.js';
import { safeRedirect } from '../../src/features/auth/authUtils.js';

const learner = { id: '10000000-0000-4000-8000-000000000001', role: 'learner' };
const pinned = { accountId: learner.id, context: '20000000-0000-4000-8000-000000000001' };
const flowId = 'c39d5883-2578-49c2-80aa-cb098a918706';
const selection = { state: 'account_selection_required', flowId, accounts: [{ ...learner, selectable: true }] };

const routes = [
  { redirect: '/help', expected: '/help' },
  { redirect: 'https://unrelated.example.test/help', expected: '/learner/search' },
  { redirect: '/he\tlp', expected: '/learner/search' },
];

for (const { redirect, expected } of routes) {
  test(`CC-SEC-02 browser checkpoint: login resolves ${JSON.stringify(redirect)} to ${expected}`, async () => {
    const browser = await browserFixture();
    try {
      const state = { role: 'guest' };
      const { context, page } = await scenario(browser, state);
      await context.route('**/api/auth/login', route => route.fulfill({ json: selection }));
      await context.route('**/api/auth/flows/*', route => route.fulfill({ json: selection }));
      await context.route('**/api/auth/account/select', route => {
        state.role = 'learner';
        return route.fulfill({ json: { state: 'authenticated', user: learner, context: pinned, accessScope: 'business' } });
      });

      await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
      const origin = new URL(page.url()).origin;
      await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill('learner@example.test');
      await page.getByLabel('Mật khẩu *', { exact: true }).fill('synthetic-password');
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await page.getByTestId('role-card-learner').click();
      await page.getByTestId('role-select-submit').click();
      await expect(page).toHaveURL(url => url.origin === origin && url.pathname === expected);
      expect(safeRedirect(redirect)).toBe(expected === '/help' ? '/help' : null);
    } finally {
      await browser.close();
    }
  });
}

test('CC-SEC-02 OAuth callback ignores a foreign return location stored for the flow', async () => {
  const browser = await browserFixture();
  try {
    const state = { role: 'guest' };
    const { context, page } = await scenario(browser, state);
    const destination = 'https://unrelated.example.test/foreign';
    await context.addInitScript(({ key, value }) => {
      if (location.pathname === '/auth/callback') sessionStorage.setItem(key, value);
    }, { key: `tnm.auth.return.${flowId}`, value: JSON.stringify({ redirect: destination }) });
    await context.route('**/api/auth/flows/*', route => route.fulfill({ json: { kind: 'oauth' } }));
    await context.route('**/api/auth/providers/callback', route => route.fulfill({ json: selection }));
    await context.route('**/api/auth/account/select', route => {
      state.role = 'learner';
      return route.fulfill({ json: { state: 'authenticated', user: learner, context: pinned, accessScope: 'business' } });
    });
    await page.goto(`/auth/callback?flow=${flowId}&code=synthetic-oauth-code`);
    await page.getByTestId('role-card-learner').click();
    await page.getByTestId('role-select-submit').click();
    await expect(page).toHaveURL(url => url.hostname === '127.0.0.1' && url.pathname === '/learner/search');
  } finally { await browser.close(); }
});
