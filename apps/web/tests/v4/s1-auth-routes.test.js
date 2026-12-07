import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

const routes = [
  ['WEB-003', '/account/security', 'learner', /Bảo mật — (Người học|Học viên)/],
  ['WEB-019', '/auth/callback', 'guest', 'Đang hoàn tất xác thực'],
  ['WEB-020', '/auth/onboarding', 'learner', /Hoàn tất hồ sơ Học viên/],
  ['WEB-037', '/login', 'guest', 'Đăng nhập tài khoản'],
  ['WEB-039', '/policies', 'guest', /Điều khoản sử dụng, Chính sách/],
  ['WEB-040', '/register', 'guest', /Bạn đã từng đăng ký tài khoản/],
  ['WEB-044', '/reset-password', 'guest', 'Đặt lại mật khẩu'],
];

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

for (const [id, path, role, heading] of routes) {
  test(`${id} API Website loads and reloads at desktop browser widths 1440 and 390`, async () => {
    for (const width of [1440, 390]) {
      const state = { role };
      const { context, page, pageErrors, consoleErrors, requests } = await scenario(browser, state, { width });
      if (id === 'WEB-020') {
        const accountId = '10000000-0000-4000-8000-000000000001';
        const identity = { user: { id: accountId, role, status: 'onboarding' }, accessScope: 'onboarding',
          context: { accountId, context: '20000000-0000-4000-8000-000000000001' } };
        await context.route('**/api/auth/me', route => route.fulfill({ json: identity }));
        await context.route('**/api/users/me/profile', route => route.fulfill({ json: identity.user }));
        await context.route('**/api/auth/role-policies', route => route.fulfill({ json: { role, documents: [] } }));
      }
      try {
        await page.goto(path);
        const panel = page.getByRole('heading', { name: heading, exact: typeof heading === 'string' });
        await expect(panel).toBeVisible();
        await page.reload();
        await expect(panel).toBeVisible();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${id} has horizontal page overflow at ${width}`);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(consoleErrors, []);
        assertNoChat(requests);
      } finally { await context.close(); }
    }
  });
}

test('WEB-003 redirects guests before loading protected methods or accounts', async () => {
  const { context, page, requests } = await scenario(browser, { role: 'guest' });
  try {
    await page.goto('/account/security');
    await expect(page).toHaveURL(url => url.pathname === '/login');
    assert.equal(requests.some(({ path }) => ['/api/auth/accounts', '/api/auth/methods'].includes(path)), false);
  } finally { await context.close(); }
});
