import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

/** Browser UI + Vite proxy + real Nest/Prisma/Staging, with no intercepted/mock business responses. */
export async function verifyBrowserSession({
  root,
  base,
  browserPort,
  account,
  state,
  check,
  checks,
}) {
  const web = path.join(root, 'apps/web');
  const require = createRequire(path.join(web, 'package.json'));
  const { chromium } = require('@playwright/test');
  const vitePath = require.resolve('vite');
  const { createServer } = await import(pathToFileURL(vitePath).href);
  process.env.TNM_LOCAL_API_URL = new URL(base).origin;
  const vite = await createServer({
    root: web,
    configFile: path.join(web, 'vite.config.js'),
    mode: 'development',
    server: { host: '127.0.0.1', port: browserPort, strictPort: true },
    logLevel: 'error',
  });
  let browser, context;
  const origin = `http://127.0.0.1:${browserPort}`;
  try {
    await vite.listen();
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({
      baseURL: origin,
      timezoneId: 'Asia/Ho_Chi_Minh',
    });
    const first = await context.newPage();
    await first.goto('/login');
    await first.locator('#auth-login-identity').fill(account.phone);
    await first
      .locator('input[autocomplete="current-password"]')
      .fill(account.learnerPassword);
    await first.locator('select').selectOption('learner');
    const loginResponse = first.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/auth/login' &&
        r.request().method() === 'POST',
    );
    await first.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    const login = await loginResponse;
    const body = await login.json();
    check(
      'browser-ui-login',
      { status: login.status(), body },
      200,
      (b) => b.state === 'authenticated' && !b.tokens,
    );
    await first.waitForURL(/\/learner\//);
    const cookies = await context.cookies();
    if (
      !cookies.some((c) => c.name === 'tnm_access_dev' && c.httpOnly) ||
      !cookies.some((c) => c.name === 'tnm_refresh_dev' && c.httpOnly)
    )
      throw Error('HTTPONLY_SESSION_COOKIE_MISSING');
    checks.push({
      id: 'browser-http-only-cookies-no-json-tokens',
      result: 'PASS',
    });
    await first.goto('/account/security');
    await first
      .getByRole('heading', { name: 'Chuyển tài khoản', exact: true })
      .waitFor();
    const second = await context.newPage();
    await second.goto('/account/security');
    await second
      .getByRole('heading', { name: 'Chuyển tài khoản', exact: true })
      .waitFor();
    const wrongCsrf = await first.evaluate(async () => {
      const { contextSnapshot } = await import('/src/api/client.js');
      const context = contextSnapshot().context;
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Account-Id': context.accountId,
          'X-Account-Context': context.context,
        },
        body: '{}',
      });
      const body = await response.json();
      return {
        status: response.status,
        body: { code: body.code, requestId: body.requestId },
      };
    });
    check('browser-missing-csrf-denied', wrongCsrf, 403);
    const spoofed = await first.evaluate(async () => {
      const { contextSnapshot } = await import('/src/api/client.js');
      const context = contextSnapshot().context;
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-TNM-Client': 'native',
          'X-Account-Id': context.accountId,
          'X-Account-Context': context.context,
        },
        body: '{}',
      });
      const body = await response.json();
      return {
        status: response.status,
        body: { code: body.code, requestId: body.requestId },
      };
    });
    check('browser-native-marker-cannot-bypass-csrf', spoofed, 403);
    await first
      .getByLabel('Tài khoản có grant tương ứng')
      .selectOption(state.tutor.id);
    await first
      .getByLabel('Mật khẩu của tài khoản đích (nếu đăng nhập bằng mật khẩu)')
      .fill(account.tutorPassword);
    const switchResponse = first.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/auth/account/switch',
    );
    await first
      .getByRole('button', { name: 'Xác thực và chuyển', exact: true })
      .click();
    const switched = await switchResponse;
    check(
      'browser-ui-switch-account',
      { status: switched.status(), body: await switched.json() },
      200,
      (b) => b.user?.id === state.tutor.id && !b.tokens,
    );
    await first.waitForURL(/\/tutor\//);
    await second.waitForFunction(() =>
      document.body.textContent.includes('Tài khoản ở tab khác đã thay đổi'),
    );
    let walletRequests = 0;
    second.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/wallet/me')
        walletRequests++;
    });
    const stale = await second.evaluate(async () => {
      const { apiClient } = await import('/src/api/client.js');
      const r = await apiClient('/api/wallet/me');
      return { status: r.status, body: { code: r.code } };
    });
    check(
      'browser-stale-tab-cannot-send-wallet-query',
      stale,
      409,
      (b) => b.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED',
    );
    if (walletRequests !== 0) throw Error('STALE_TAB_SENT_BUSINESS_QUERY');
    checks.push({
      id: 'browser-multitab-no-stale-network-read',
      result: 'PASS',
    });
    const refreshed = await first.evaluate(async () => {
      const { refreshSession } = await import('/src/api/client.js');
      const r = await refreshSession();
      return {
        status: r.status,
        body: { accountId: r.data?.context?.accountId },
      };
    });
    check(
      'browser-refresh-cookie-session',
      refreshed,
      200,
      (b) => b.accountId === state.tutor.id,
    );
    const denied = await first.evaluate(async () => {
      const { apiClient } = await import('/src/api/client.js');
      const r = await apiClient('/api/admin/dashboard');
      return { status: r.status, body: { code: r.code } };
    });
    check('browser-tutor-admin-denied', denied, 403);
    const logout = await first.evaluate(async () => {
      const { apiClient } = await import('/src/api/client.js');
      const r = await apiClient('/api/auth/logout', {
        method: 'POST',
        body: {},
      });
      return { status: r.status, body: {} };
    });
    check('browser-csrf-protected-logout', logout, 204);
  } finally {
    if (context) {
      // Logout any test session left by an assertion failure. No credentials are extracted to logs.
      const page = context.pages()[0];
      if (page)
        try {
          await page.evaluate(async () => {
            const { apiClient } = await import('/src/api/client.js');
            await apiClient('/api/auth/logout', { method: 'POST', body: {} });
          });
        } catch {
          /* Separate final session reconciliation detects leftovers. */
        }
      await context.close();
    }
    await browser?.close();
    await vite.close();
  }
}
