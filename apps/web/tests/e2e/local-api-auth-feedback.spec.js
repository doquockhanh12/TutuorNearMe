import { expect, test } from '@playwright/test';

// Browser contract fixtures only. No real credentials, account, API or email delivery.
test('API credential feedback is distinct from outages and account selection', async ({ page }) => {
  const identity = 'motion@example.test';
  const password = 'fixture-password';
  let outcome = 'unavailable';
  let sent;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (path === '/api/auth/login') {
      sent = route.request().postDataJSON();
      if (outcome === 'unavailable') return route.fulfill({ status: 503, json: { code: 'AUTH_UPSTREAM_UNAVAILABLE' } });
      if (outcome === 'rejected') return route.fulfill({ status: 401, json: { code: 'AUTH_INVALID_CREDENTIALS' } });
      return route.fulfill({ json: { state: 'account_selection_required', accounts: [{ id: 'fixture-account', role: 'learner' }] } });
    }
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
  });
  await page.goto('/login');
  const account = page.getByLabel('Email hoặc số điện thoại chính *');
  const secret = page.getByLabel('Mật khẩu *', { exact: true });
  const submit = page.getByRole('button', { name: 'Đăng nhập', exact: true });
  await account.fill(identity);
  await secret.fill(password);
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('tạm thời gián đoạn');
  await expect(secret).toHaveValue(password);
  await expect(secret).not.toHaveAttribute('aria-invalid');

  outcome = 'rejected';
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Tài khoản hoặc mật khẩu đã sai.');
  await expect(account).toHaveValue(identity);
  await expect(secret).toHaveValue('');
  await expect(secret).toHaveAttribute('aria-invalid', 'true');
  expect(sent).toEqual({ email: identity, password });

  outcome = 'choose';
  await secret.fill(password);
  await submit.click();
  await expect(page.getByRole('group', { name: 'Chọn tài khoản đã xác thực' })).toBeVisible();
  await expect(secret).toHaveValue(password);
  await expect(page.locator('.login-field-tick')).toHaveCount(0);
});

test('API registration preserves field validation and sends a valid request to verification, not success', async ({ page }) => {
  const requests = [];
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (path === '/api/auth/signup') {
      requests.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { state: 'email_verification_required', flowId: 'fixture-flow' } });
    }
    if (path === '/api/auth/flows/fixture-flow') return route.fulfill({ json: { state: 'email_verification_required', flowId: 'fixture-flow' } });
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
  });
  await page.goto('/register');
  const submit = page.getByRole('button', { name: 'Tiếp tục xác minh' });
  const summary = page.locator('.register244-summary');
  const email = page.getByLabel('Email chính', { exact: true });
  const password = page.getByLabel('Mật khẩu của vai trò này', { exact: true });
  const confirmation = page.getByLabel('Xác nhận mật khẩu', { exact: true });
  await submit.click();
  await expect(summary.getByRole('status')).toHaveText('!3 mục cần kiểm tra');
  await expect(email).toBeFocused();
  await email.fill('malformed@');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.fill('motion@example.test');
  await password.fill('short');
  await confirmation.fill('something-else');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await submit.click();
  expect(requests).toHaveLength(0);
  await password.fill('fixture-password');
  await confirmation.fill('fixture-password');
  await expect(summary).toHaveAttribute('data-open', 'false');
  await submit.click();
  await expect(page).toHaveURL(/\/auth\/onboarding\?flow=fixture-flow$/);
  expect(requests).toEqual([{ role: 'learner', method: 'email_password', email: 'motion@example.test', password: 'fixture-password', operationId: expect.stringMatching(/[0-9a-f-]{36}/) }]);
});

test('API green ticks start only after an authenticated profile is loaded', async ({ page }) => {
  const context = { accountId: '10000000-0000-4000-8000-000000000001', context: '10000000-0000-4000-8000-000000000002' };
  const user = { id: context.accountId, role: 'learner' };
  let authenticated = false;
  let profileResponded = false;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/csrf') return route.fulfill({ json: { csrfToken: 'fixture' } });
    if (path === '/api/auth/login') {
      authenticated = true;
      return route.fulfill({ json: { state: 'authenticated', context } });
    }
    if (path === '/api/auth/me' && authenticated) return route.fulfill({ json: { user, context } });
    if (path === '/api/users/me/profile' && authenticated) {
      profileResponded = true;
      return route.fulfill({ json: { ...user, display_name: 'Fixture', status: 'active' } });
    }
    if (path === '/api/identity/verification/status' && authenticated) return route.fulfill({ json: { status: 'unverified' } });
    return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
  });
  await page.goto('/login?redirect=%2Fhelp');
  await page.getByLabel('Email hoặc số điện thoại chính *').fill('motion@example.test');
  await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page.locator('.login-field-tick')).toHaveCount(2);
  expect(profileResponded).toBe(true);
  await expect(page).toHaveURL(/\/help$/);
});
