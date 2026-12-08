import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, scenario } from './s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

test('TF-PUBLIC-04 the API homepage directs consultation to the existing Help Center without claiming simulated results', async () => {
  const { context, page, requests } = await scenario(browser, { role: 'guest' });
  try {
    await page.goto('/');
    const main = page.getByRole('main');
    await expect(main).not.toContainText(/1\.200\+|15\.000\+|4\.9\/5|100% bảo vệ quyền lợi/i);
    const support = main.locator('#consult');
    await expect(support.getByRole('textbox')).toHaveCount(0);
    await expect(support.getByRole('button', { name: 'Gửi yêu cầu tư vấn' })).toHaveCount(0);
    await support.getByRole('link', { name: 'Mở Trung tâm trợ giúp' }).click();
    await expect(page).toHaveURL(url => url.pathname === '/help');
    assert.ok(requests.every(({ method, path }) => method === 'GET' || path === '/api/auth/refresh'));
  } finally { await context.close(); }
});
