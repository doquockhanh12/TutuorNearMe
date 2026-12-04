import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { build, preview } from 'vite';

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '22222222-2222-4222-8222-222222222222';
const learnerId = '33333333-3333-4333-8333-333333333333';
const revokedId = '44444444-4444-4444-8444-444444444444';
const timestamp = '2026-12-01T01:00:00Z';
const settings = (platformFeeBps, revision) => ({
  platformFeeBps, revision, updatedAt: timestamp, accountSafety: { editable: false },
});

test('SA Web uses confirmed fee state, revision conflicts and server-side audit filters under the Super Admin guard', { timeout: 120_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'tnm-super-admin-ui-'));
  let browser, server;
  try {
    const config = { mode: 'production', define: { 'import.meta.env.VITE_DATA_MODE': '"API"' }, build: { outDir, reportCompressedSize: false }, logLevel: 'error' };
    await build(config);
    server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
    const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Ho_Chi_Minh' });
    const errors = [];
    const patches = [];
    const queries = [];
    let current = settings(1000, '2026-12-01T01:00:00.000001Z');
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const user = { id: superAdminId, role: 'super_admin', status: 'active' };
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user, context: { accountId: user.id, context: revokedId } } });
      if (url.pathname === '/api/users/me/profile') return route.fulfill({ json: user });
      if (url.pathname === '/api/auth/csrf/session') return route.fulfill({ json: { csrfToken: 'web-test-csrf' } });
      if (url.pathname === '/api/super-admin/settings' && request.method() === 'PATCH') {
        const payload = request.postDataJSON();
        patches.push(payload);
        assert.equal(request.headers()['x-csrf-token'], 'web-test-csrf');
        if (patches.length === 1) {
          current = settings(1200, '2026-12-01T01:00:00.000002Z');
          return route.fulfill({ status: 409, json: { code: 'SETTINGS_REVISION_CONFLICT' } });
        }
        current = settings(payload.platformFeeBps, '2026-12-01T01:00:00.000003Z');
        return route.fulfill({ json: current });
      }
      if (url.pathname === '/api/super-admin/settings') return route.fulfill({ json: current });
      if (url.pathname === '/api/super-admin/audit') {
        queries.push(Object.fromEntries(url.searchParams));
        return route.fulfill({ json: {
          items: [{
            id: learnerId, actorId: superAdminId, actorRole: 'super_admin', action: 'super_admin.settings.update',
            entityType: 'platform_settings', entityId: null, correlationId: revokedId, createdAt: timestamp,
            result: 'success', before: { platformFeeBps: 1200 }, after: { platformFeeBps: current.platformFeeBps },
          }], meta: { page: Number(url.searchParams.get('page')), limit: 20, hasNext: url.searchParams.get('page') === '1' },
        } });
      }
      return route.fulfill({ json: { items: [], meta: {} } });
    });

    await page.goto('/super-admin/settings');
    await expect(page.getByRole('heading', { name: 'Cài đặt hệ thống', exact: true })).toBeVisible({ timeout: 25000 });
    const fee = page.getByRole('spinbutton', { name: 'Phí nền tảng (%)' });
    await expect(fee).toHaveValue('10', { timeout: 12000 });
    await fee.fill('100');
    await page.getByLabel('Lý do thay đổi').fill('Điều chỉnh biểu phí theo quyết định vận hành');
    await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
    await expect(page.getByRole('alert')).toContainText('đã thay đổi');
    await expect(page.getByText('Đã lưu cấu hình', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Tải lại cấu hình' }).click();
    await expect(fee).toHaveValue('12');
    await fee.fill('20.01');
    await page.getByRole('button', { name: 'Lưu cấu hình' }).click();
    await expect(page.getByText('Đã lưu cấu hình', { exact: true })).toBeVisible();
    assert.deepEqual(patches.map(({ platformFeeBps, revision }) => [platformFeeBps, revision]), [
      [10000, '2026-12-01T01:00:00.000001Z'], [2001, '2026-12-01T01:00:00.000002Z'],
    ]);

    await page.getByRole('link', { name: 'Nhật ký hoạt động' }).click();
    await expect(page.getByText('12% → 20,01%')).toBeVisible();
    await page.getByLabel('Mã người thực hiện').fill(superAdminId);
    await page.getByLabel('Vai trò người thực hiện').selectOption('super_admin');
    await page.getByLabel('Hành động').fill('super_admin.settings.update');
    await page.getByLabel('Từ thời điểm').fill('2026-12-01T08:00');
    await page.getByRole('button', { name: 'Lọc nhật ký' }).click();
    await expect.poll(() => queries.at(-1)?.actorId).toBe(superAdminId);
    assert.equal(queries.at(-1).actorRole, 'super_admin');
    assert.equal(queries.at(-1).from, '2026-12-01T01:00:00.000Z');
    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect.poll(() => queries.at(-1)?.page).toBe('2');
    assert.equal(queries.at(-1).action, 'super_admin.settings.update');
    await expect(page.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
    await page.getByLabel('Vai trò người thực hiện').selectOption('system');
    await page.getByRole('button', { name: 'Lọc nhật ký' }).click();
    await expect.poll(() => queries.at(-1)?.actorRole).toBe('system');
    assert.equal(queries.at(-1).page, '1');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.goto('/super-admin/settings');
    await expect(fee).toHaveValue('20.01');
    assert.deepEqual(errors, []);

    const admin = await browser.newPage({ baseURL });
    const systemRequests = [];
    const managedUserFilters = [];
    await admin.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      const user = { id: adminId, role: 'admin', status: 'active' };
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { user, context: { accountId: user.id, context: revokedId } } });
      if (url.pathname === '/api/users/me/profile') return route.fulfill({ json: user });
      if (url.pathname === '/api/admin/dashboard') return route.fulfill({ json: { counts: {}, months: [] } });
      if (url.pathname === '/api/admin/finance') return route.fulfill({ json: { platformFeeBps: current.platformFeeBps,
        balances: [], reconciliation: { unbalanced_posted: 0, empty_posted: 0 } } });
      if (url.pathname === '/api/admin/users') {
        managedUserFilters.push(url.searchParams.get('role'));
        return route.fulfill({ json: { data: [{ id: learnerId, role: 'learner', full_name: 'Người học QA', status: 'active' }],
          meta: { page: 1, total: 1, hasMore: false } } });
      }
      if (/^\/api\/(super-admin|admin\/audit)/.test(url.pathname)) systemRequests.push(url.pathname);
      return route.fulfill({ json: { items: [], data: [], meta: {} } });
    });
    await admin.goto('/super-admin/settings');
    await expect(admin).toHaveURL(new RegExp('/admin/dashboard$'));
    await admin.goto('/admin/logs');
    await expect(admin.getByRole('heading', { name: 'Lịch sử hồ sơ nghiệp vụ' })).toBeVisible();
    await admin.goto('/admin/users');
    await expect(admin.getByText('Người học QA')).toBeVisible();
    await admin.getByLabel('Vai trò', { exact: true }).selectOption('learner');
    await expect.poll(() => managedUserFilters.at(-1)).toBe('learner');
    await admin.goto('/admin/finance');
    await expect(admin.getByText('20,01%', { exact: true })).toBeVisible();
    await expect(admin.getByRole('spinbutton', { name: 'Phí nền tảng (%)' })).toHaveCount(0);
    assert.deepEqual(systemRequests, []);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
