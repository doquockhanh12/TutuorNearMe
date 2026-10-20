// TUTOR-DASHBOARD-503-01: real Staging session/reads, no API interception or demo fallback.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const root = new URL('../../../../', import.meta.url);
const manifest = JSON.parse(fs.readFileSync(new URL('artifacts/staging-test/full-run.local.json', root)));
assert.equal(manifest.projectRef, 'axluynjbepziayabjlnv');
const account = manifest.accounts.find(row => row.email === 'tnm-stage-tutor02@example.test');
assert.ok(account?.password);
const dir = new URL('artifacts/staging-test/tutor-dashboard-503-20261019-0840/', root);
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage(), responses = [], errors = [];
page.on('response', response => {
  const path = new URL(response.url()).pathname;
  if (path.startsWith('/api/')) responses.push({ path, status: response.status(), requestId: response.headers()['x-request-id'] });
});
page.on('pageerror', error => errors.push(error.name));
let stage = 'login form', result = 'FAIL';
try {
  await page.goto('http://127.0.0.1:5173/login');
  await page.getByPlaceholder('Nhập địa chỉ email').fill(account.email);
  await page.getByPlaceholder('Nhập mật khẩu', { exact: true }).fill(account.password);
  const paths = ['/api/tutors/me/profile', '/api/requests', '/api/lessons', '/api/wallet/me'];
  const reads = paths.map(path => page.waitForResponse(response =>
    new URL(response.url()).pathname === path && response.request().method() === 'GET', { timeout: 60000 }));
  stage = 'authenticated dashboard';
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.waitForURL('**/tutor/dashboard', { timeout: 60000 });
  for (const response of await Promise.all(reads)) {
    const path = new URL(response.url()).pathname;
    assert.equal(response.status(), 200, path);
    if (path === '/api/requests') {
      const requestId = (await response.json()).data[0]?.id;
      if (requestId) {
        const detail = await context.request.get(`http://127.0.0.1:5173/api/requests/${requestId}`);
        assert.equal(detail.status(), 200, 'Owned request detail');
        responses.push({ path: '/api/requests/:requestId', status: detail.status(), requestId: detail.headers()['x-request-id'] });
      }
    }
  }
  await expect(page.locator('.auth-message--error')).toHaveCount(0, { timeout: 10000 });
  await expect(page.locator('body')).not.toContainText('Service temporarily unavailable');
  assert.equal(errors.length, 0);
  await page.screenshot({ path: new URL('dashboard-after.png', dir).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: true });
  result = 'PASS';
  console.log('PASS real UI login, four dashboard APIs, no 503 alert or browser exception');
} catch (error) {
  console.log(JSON.stringify({ result, stage, error: error.name }));
  process.exitCode = 1;
} finally {
  try {
    const csrf = await context.request.get('http://127.0.0.1:5173/api/auth/csrf/session');
    if (csrf.ok()) {
      const { csrfToken } = await csrf.json();
      const logout = await context.request.post('http://127.0.0.1:5173/api/auth/logout', {
        headers: { Origin: 'http://127.0.0.1:5173', 'X-CSRF-Token': csrfToken },
      });
      assert.equal(logout.status(), 204);
      console.log('PASS browser session logout 204');
    }
  } catch { console.log('FAIL browser session cleanup unconfirmed'); result = 'FAIL'; process.exitCode = 1; }
  fs.writeFileSync(new URL(`browser-${Date.now()}.json`, dir), JSON.stringify({ result, stage, responses, errors }, null, 2));
  await context.close();
  await browser.close();
}
