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
