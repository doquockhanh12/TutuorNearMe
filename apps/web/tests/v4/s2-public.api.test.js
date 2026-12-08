import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

const balancePath = '/api/charity-fund/balance';
const amountTestId = 'charity-total-allocated';
let browser;

before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

for (const scope of ['guest', 'onboarding', 'limited']) {
  test(`PUB-03 charity introduction keeps the balance private in scope ${scope}`, async () => {
    const { page, context, requests } = await scenario(browser, { role: 'guest' });
    const user = { id: '10000000-0000-4000-8000-000000000001', role: 'learner', status: 'active' };
    if (scope !== 'guest') {
      await context.route('**/api/auth/me', route => route.fulfill({ json: {
        user,
        accessScope: scope,
        context: { accountId: user.id, context: '20000000-0000-4000-8000-000000000001' },
      } }));
    }
    try {
      await page.goto('/charity');
      await expect(page.getByRole('heading', { level: 1, name: /Quỹ.*Trẻ Em/i })).toBeVisible();
      await expect(page.getByTestId(amountTestId)).toHaveCount(0);
      await expect(page.getByTestId('charity-accounting-breakdown')).toHaveCount(0);
      assert.deepEqual(requests.filter(({ path }) => path === balancePath), []);
      if (scope === 'guest') {
        await page.getByRole('link', { name: 'Đăng nhập để xem số dư quỹ' }).click();
        await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('redirect') === '/charity');
      }
      assertNoChat(requests);
    } finally { await context.close(); }
  });
}

for (const role of ['learner', 'tutor']) {
  test(`PUB-03 ${role} reads the posted VND value and handles unavailable balance separately`, async () => {
    const { page, context, requests } = await scenario(browser, { role });
    let status = 200;
    let balanceExact = '9007199254740993.25';
    const calls = [];
    await context.route(`**${balancePath}`, route => {
      const headers = route.request().headers();
      calls.push({ method: route.request().method(), account: headers['x-account-id'], context: headers['x-account-context'] });
      return route.fulfill({
        status,
        json: status === 200 ? { currency: 'VND', balanceExact } : {
          code: 'CHARITY_FUND_BALANCE_UNAVAILABLE', requestId: 's2-fund-unavailable-fixture',
        },
      });
    });
    try {
      await page.goto(`/${role}/charity`);
      const amount = page.getByTestId(amountTestId);
      await expect(amount).toHaveText('9.007.199.254.740.993,25 đ');
      balanceExact = '0.00';
      await page.reload();
      await expect(amount).toHaveText('0 đ');
      status = 503;
      await page.reload();
      await expect(page.getByRole('status').filter({ hasText: 'Không tải được số dư quỹ' })).toContainText('s2-fund-unavailable-fixture');
      await expect(amount).toHaveCount(0);
      assert.equal(calls.length, 3);
      assert.ok(calls.every(call => call.method === 'GET' && call.account && call.context));
      assert.equal(new Set(calls.map(call => call.account)).size, 1);
      assertNoChat(requests);
    } finally { await context.close(); }
  });
}
