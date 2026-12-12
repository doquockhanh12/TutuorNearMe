import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

const routes = [
  ['WEB-001', '/khong-ton-tai', 1, /Có vẻ như bạn đã đi lạc/],
  ['WEB-002', '/', 1],
  ['WEB-022', '/error/403', 1, /Bạn chưa có quyền truy cập/],
  ['WEB-023', '/error/500', 2, /máy chủ vừa bị tuột dây/],
  ['WEB-024', '/error/505', 1, /bảo trì/],
  ['WEB-025', '/help', 1],
  ['WEB-026', '/learner', 1],
  ['WEB-049', '/tutor', 1],
];

for (const [id, path, level, name] of routes) {
  test(`${id} guest desktop direct navigation and reload`, { timeout: 30000 }, async () => {
    const { context, page, requests, pageErrors, consoleErrors } = await scenario(browser, { role: 'guest' });
    try {
      for (const reload of [false, true]) {
        const response = reload ? await page.reload() : await page.goto(path);
        assert.equal(response.status(), 200);
        await expect(page).toHaveURL(url => url.pathname === path);
        await expect(page.getByRole('heading', { level, ...(name && { name }) }).first()).toBeVisible();
        await expect(page.getByRole('main')).not.toContainText(/INTERNAL_DRAFT_NOTICE|AUTH_SESSION_INVALID|DATABASE_URL|stacktrace/i);
        await expect(page.getByRole('alert')).toHaveCount(0);
        assert.deepEqual(await page.evaluate(() => ({ width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth })), { width: 1440, overflow: false });
      }
      assert.equal(requests.some(({ path: api }) => api.startsWith('/api/admin/')), false);
      assert.deepEqual(pageErrors, []);
      assert.deepEqual(consoleErrors, []);
      assertNoChat(requests);
    } finally { await context.close(); }
  });
}
