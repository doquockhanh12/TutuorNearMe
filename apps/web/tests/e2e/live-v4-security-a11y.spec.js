import { expect, test } from '@playwright/test';

import { browserFixture, scenario } from '../v4/s0-browser-fixture.js';

const learner = { id: '10000000-0000-4000-8000-000000000001', role: 'learner' };
const pinned = { accountId: learner.id, context: '20000000-0000-4000-8000-000000000001' };

const routes = [
  { redirect: '/help', expected: '/help' },
  { redirect: 'https://unrelated.example.test/help', expected: '/learner/search' },
];

for (const { redirect, expected } of routes) {
  test(`CC-SEC-02 browser checkpoint: login resolves ${redirect} to ${expected}`, async () => {
    const browser = await browserFixture();
    try {
      const state = { role: 'guest' };
      const { context, page } = await scenario(browser, state);
      await context.route('**/api/auth/login', route => {
        state.role = 'learner';
        return route.fulfill({ json: { state: 'authenticated', user: learner, context: pinned, accessScope: 'business' } });
      });

      await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
      const origin = new URL(page.url()).origin;
      await page.getByLabel('Email hoặc số điện thoại chính *').fill('learner@example.test');
      await page.getByLabel('Mật khẩu *', { exact: true }).fill('synthetic-password');
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page).toHaveURL(url => url.origin === origin && url.pathname === expected);
    } finally {
      await browser.close();
    }
  });
}
