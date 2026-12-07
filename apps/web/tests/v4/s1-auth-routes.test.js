import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { assertNoChat, browserFixture, scenario } from './s0-browser-fixture.js';

const flowId = 'c39d5883-2578-49c2-80aa-cb098a918706';
const routes = [
  ['WEB-003', '/account/security', 'learner', /Bảo mật — (Người học|Học viên)/],
  ['WEB-019', '/auth/callback', 'guest', 'Đang hoàn tất xác thực'],
  ['WEB-020', '/auth/onboarding', 'learner', /Hoàn tất hồ sơ Học viên/],
  ['WEB-037', '/login', 'guest', 'Đăng nhập tài khoản'],
  ['WEB-039', '/policies', 'guest', /Điều khoản sử dụng, Chính sách/],
  ['WEB-040', '/register', 'guest', /Bạn đã từng đăng ký tài khoản/],
  ['WEB-044', '/reset-password', 'guest', 'Đặt lại mật khẩu'],
  ['WEB-069', '/register/start?role=tutor', 'guest', /Bạn đã từng đăng ký tài khoản/],
  ['WEB-070', `/auth/select-role?flow=${flowId}`, 'guest', 'Chọn hồ sơ để tiếp tục'],
  ['WEB-071', `/auth/create-role?target=learner&flow=${flowId}`, 'guest', 'Tạo hồ sơ Học viên'],
];

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => { await browser?.close(); });

const widths = process.env.S1_DESKTOP_ONLY === '1' ? [1440] : [1440, 390];

for (const [id, path, role, heading] of routes) {
  test(`${id} API Website loads and reloads at widths ${widths.join(', ')}`, async () => {
    for (const width of widths) {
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
      if (id === 'WEB-070' || id === 'WEB-071') {
        await context.route(`**/api/auth/flows/${flowId}`, route => route.fulfill({ json: {
          state: 'account_selection_required', flowId, requiresPassword: true,
          accounts: [{ id: '10000000-0000-4000-8000-000000000002', role: 'tutor', selectable: true }],
          creatableRole: 'learner', missingRole: 'learner', availableMethods: ['email_password'],
        } }));
      }
      try {
        await page.goto(path);
        const panel = page.getByRole('heading', { name: heading, exact: typeof heading === 'string' });
        await expect(panel).toBeVisible();
        await page.reload();
        await expect(panel).toBeVisible();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${id} has horizontal page overflow at ${width}`);
        if (id === 'WEB-069') {
          await page.getByTestId('register-entry-new').click();
          await page.getByTestId('register-entry-continue').click();
          await expect(page.getByRole('heading', { name: 'Tạo tài khoản gia sư' })).toBeVisible();
          await page.reload();
          await expect(page.getByRole('heading', { name: 'Tạo tài khoản gia sư' })).toBeVisible();
          await expect(page.getByRole('alert')).toHaveCount(0);
        }
        if (id === 'WEB-070') {
          await expect(page.getByTestId('role-card-tutor')).toBeVisible();
          await page.getByTestId('role-card-create-learner').click();
          await page.getByTestId('role-select-submit').click();
          await expect(page).toHaveURL(url => url.pathname === '/auth/create-role' && url.searchParams.get('target') === 'learner');
        }
        if (id === 'WEB-071') {
          await expect(page.getByLabel('Nhập lại mật khẩu TutorNearMe')).toBeVisible();
          await expect(page.getByLabel('Phương thức mở hồ sơ Học viên')).toHaveValue('email_password');
        }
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

test('WEB-070 requires a role choice and orders, locks and offers roles using the current flow', async () => {
  const learner = { id: '10000000-0000-4000-8000-000000000001', role: 'learner', selectable: true };
  const tutor = { id: '10000000-0000-4000-8000-000000000002', role: 'tutor', selectable: true };
  const rows = [
    [[learner], 'tutor', ['role-card-learner', 'role-card-create-tutor']],
    [[tutor], 'learner', ['role-card-tutor', 'role-card-create-learner']],
    [[learner, tutor], null, ['role-card-tutor', 'role-card-learner']],
    [[{ ...learner, selectable: false }, tutor], null, ['role-card-tutor', 'role-card-learner-locked']],
  ];
  for (const [accounts, missingRole, expected] of rows) {
    const flow = { state: 'account_selection_required', flowId, accounts, missingRole };
    const { page, context, requests } = await scenario(browser, { role: 'guest', loginResponse: { json: flow } });
    await context.route(`**/api/auth/flows/${flowId}`, route => route.fulfill({ json: flow }));
    try {
      await page.goto('/login');
      await page.getByLabel('Tên đăng nhập, email hoặc số điện thoại chính *').fill('fixture@example.test');
      await page.getByLabel('Mật khẩu *', { exact: true }).fill('Fixture-password-only');
      await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await expect(page).toHaveURL(url => url.pathname === '/auth/select-role');
      await page.reload();
      const cards = page.locator('[data-testid^="role-card-"]');
      await expect(cards).toHaveCount(expected.length);
      assert.deepEqual(await cards.evaluateAll(items => items.map(item => item.getAttribute('data-testid'))), expected);
      assert.equal(requests.some(request => request.path === '/api/auth/account/select'), false);
      if (expected.includes('role-card-learner-locked')) {
        await page.getByTestId('role-card-learner-locked').click();
        await page.getByRole('button', { name: 'Xác thực bằng phương thức khác' }).click();
        await expect(page).toHaveURL(url => url.pathname === '/login');
        assert.equal(requests.some(request => request.path === '/api/auth/account/select'), false);
      }
      assertNoChat(requests);
    } finally { await context.close(); }
  }
});
