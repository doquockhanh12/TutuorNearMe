import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { expect } from '@playwright/test';
import { browserFixture, fixtureRequest, scenario } from './s0-browser-fixture.js';

let browser;
before(async () => { browser = await browserFixture(); });
after(async () => browser?.close());

test('CC-429-05: throttled structured browser mutation displays localized feedback and never retries', async () => {
  const state = { role: 'learner', requestStatus: 'pending', cancelResponse: { status: 429, contentType: 'text/plain', body: 'Too Many Requests' } };
  const { page, context, requests, pageErrors } = await scenario(browser, state);
  try {
    await page.goto(fixtureRequest);
    await page.getByRole('button', { name: 'Hủy yêu cầu', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Bạn đã gửi quá nhiều yêu cầu');
    await new Promise(resolve => setTimeout(resolve, 5000));
    assert.equal(requests.filter(({ method, path }) => method === 'POST' && path === '/api' + fixtureRequest + '/cancel').length, 1);
    assert.equal(state.requestStatus, 'pending');
    assert.equal(await page.evaluate(() => Boolean(localStorage.getItem('tutornearme.demo-auth.v1'))), false);
    await expect(page).toHaveURL(url => url.pathname === fixtureRequest);
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('TF-OPS-02 Web: server unavailable is localized and no demo session appears', async () => {
  const { page, context, requests } = await scenario(browser, { role: 'guest', loginResponse: { status: 503, json: { code: 'AUTH_UPSTREAM_UNAVAILABLE' } } });
  try {
    await page.goto('/login');
    await page.getByLabel('Email hoặc số điện thoại chính *').fill('learner@example.test');
    await page.getByLabel('Mật khẩu *', { exact: true }).fill('fixture-password');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('tạm thời gián đoạn');
    assert.equal(requests.filter(({ method, path, status }) => method === 'POST' && path === '/api/auth/login' && status === 503).length, 1);
    assert.equal(await page.evaluate(() => Boolean(localStorage.getItem('tutornearme.demo-auth.v1'))), false);
    await expect(page).toHaveURL(/\/login$/);
  } finally { await context.close(); }
});

test('TF-OPS-04 Web: unavailable pages contain Vietnamese recovery text and no internals', async () => {
  const { page, context, pageErrors } = await scenario(browser, { role: 'guest' });
  try {
    for (const [path, title] of [['/error/500', 'Có vẻ máy chủ vừa bị tuột dây kết nối'], ['/error/505', 'Hệ thống đang bảo trì & nâng cấp']]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
      await expect(page.locator('body')).not.toContainText(/prisma|DATABASE_URL|TypeError|SELECT |stacktrace/i);
    }
    assert.deepEqual(pageErrors, []);
  } finally { await context.close(); }
});

test('CORE-03 uses the API identity and never writes DEMO account or wallet state during a source outage', async () => {
  const { page, context, requests } = await scenario(browser, { role: 'learner' });
  const fixture = { user: { id: 'demo-learner', role: 'learner', fullName: 'Tên tài khoản DEMO tổng hợp' }, accounts: [] };
  const domain = { wallets: { 'demo-learner': { availableBalance: 875312345, escrowBalance: 0, ledger: [] } } };
  await context.addInitScript(({ fixture, domain }) => {
    if (!localStorage.getItem('tutornearme.demo-auth.v1')) {
      localStorage.setItem('tutornearme.demo-auth.v1', JSON.stringify(fixture));
      localStorage.setItem('tnm.demo.domain.v1', JSON.stringify(domain));
    }
  }, { fixture, domain });
  let available = false;
  await context.route('**/api/wallet/me', route => route.fulfill(available
    ? { json: { data: [{ currency: 'VND', balance_minor: '0' }], held_balance_minor: '0', pending_balance_minor: '0' } }
    : { status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: 'Không tải được ví lúc này.' } }));
  try {
    await page.goto('/learner/wallet');
    await expect(page.getByText('Không tải được dữ liệu API.', { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ví của tôi' })).toHaveCount(0);
    await expect(page.getByText(fixture.user.fullName, { exact: true })).toHaveCount(0);
    await expect(page.getByText(/875[.,]312[.,]345/)).toHaveCount(0);
    available = true;
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ví của tôi' })).toBeVisible();
    await expect(page.locator('.wallet-card--available .wallet-card-amount')).toHaveText('0 đ');
    await expect(page.locator('.wallet-card--available').getByRole('button', { name: 'Nạp tiền', exact: true })).toBeDisabled();
    const stores = await page.evaluate(() => ({
      auth: JSON.parse(localStorage.getItem('tutornearme.demo-auth.v1')),
      domain: JSON.parse(localStorage.getItem('tnm.demo.domain.v1')),
      sessionDemoAuth: sessionStorage.getItem('tutornearme.demo-auth.v1'),
    }));
    assert.deepEqual(stores, { auth: fixture, domain, sessionDemoAuth: null });
    assert.equal(requests.some(({ method, path }) => method === 'POST' && path.startsWith('/api/wallet')), false);
  } finally { await context.close(); }
});
