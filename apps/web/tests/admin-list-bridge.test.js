import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { build, preview } from 'vite';

const adminId = '22222222-2222-4222-8222-222222222222';
const contextId = '33333333-3333-4333-8333-333333333333';
const timestamp = '2026-12-01T01:00:00Z';

const userRow = (id, role = 'learner', status = 'active') => ({
  id: `learner-${id}`,
  full_name: `Người học ${id}`,
  role,
  status,
  identity_verification_status: 'verified',
  created_at: timestamp,
});

const tutorRow = id => ({
  id: `tutor-${id}`,
  university: 'Đại học QA',
  moderation_status: 'pending',
  users_tutor_profiles_user_idTousers: {
    id: `tutor-account-${id}`,
    role: 'tutor',
    display_name: `Gia sư ${id}`,
    status: 'active',
    identity_verification_status: 'verified',
  },
  created_at: timestamp,
});

test('Admin user and tutor lists show filtered server totals and reset filtered pages', { timeout: 120_000 }, async () => {
  const tempPrefix = join(resolve(tmpdir()), 'tnm-admin-list-bridge-');
  const outDir = await mkdtemp(tempPrefix);
  const safeTempDir = resolve(outDir).startsWith(tempPrefix);
  assert.ok(safeTempDir, 'temporary build output must stay under its dedicated temp prefix');

  let browser, server;
  try {
    const config = {
      mode: 'production',
      define: { 'import.meta.env.VITE_DATA_MODE': '"API"' },
      build: { outDir, reportCompressedSize: false },
      logLevel: 'error',
    };
    await build(config);
    server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
    const baseURL = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
    const pageErrors = [];
    const userRequests = [];
    const tutorRequests = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/auth/me') {
        const user = { id: adminId, role: 'admin', status: 'active' };
        return route.fulfill({ json: { user, context: { accountId: adminId, context: contextId } } });
      }
      if (url.pathname === '/api/auth/csrf/session') return route.fulfill({ json: { csrfToken: 'admin-list-test-csrf' } });
      if (url.pathname === '/api/auth/refresh') return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
      if (url.pathname === '/api/auth/realtime') return route.fulfill({ status: 204 });
      if (url.pathname === '/api/users/me/profile') return route.fulfill({ json: { id: adminId, role: 'admin' } });

      if (url.pathname === '/api/admin/users') {
        const query = Object.fromEntries(url.searchParams.entries());
        userRequests.push({ method: request.method(), query });
        if (request.method() !== 'GET') return route.fulfill({ status: 405 });

        const pageNumber = Number(query.page);
        let data, total, hasMore;
        if (query.status === 'disabled') {
          data = [userRow('invalid-total', 'learner', 'disabled')];
          total = 1.5;
          hasMore = false;
        } else if (query.search === 'none') {
          data = [];
          total = 0;
          hasMore = false;
        } else if (query.search === 'Minh' && query.role === 'learner' && query.status === 'suspended') {
          data = [userRow('status-filter', 'learner', 'suspended')];
          total = 5;
          hasMore = false;
        } else if (query.search === 'Minh' && query.role === 'learner') {
          data = [userRow('role-filter')];
          total = 8;
          hasMore = false;
        } else if (query.search === 'Minh') {
          data = [userRow('search-filter')];
          total = 3;
          hasMore = false;
        } else if (pageNumber === 3) {
          data = [userRow(41)];
          total = 41;
          hasMore = false;
        } else {
          const first = (pageNumber - 1) * 20 + 1;
          data = Array.from({ length: 20 }, (_, index) => userRow(first + index));
          total = 41;
          hasMore = true;
        }
        return route.fulfill({ json: { data, meta: { page: pageNumber, limit: 20, total, hasMore } } });
      }

      if (url.pathname === '/api/admin/tutors') {
        const query = Object.fromEntries(url.searchParams.entries());
        tutorRequests.push({ method: request.method(), query });
        if (request.method() !== 'GET') return route.fulfill({ status: 405 });
        const data = query.status === 'pending' ? [tutorRow('filtered')] : [];
        const total = query.status === 'pending' ? 6 : 0;
        return route.fulfill({ json: { data, meta: { page: Number(query.page), limit: 20, total, hasMore: false } } });
      }

      return route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, hasMore: false } } });
    });

    await page.goto('/admin/users');
    const userTable = page.getByRole('region', { name: 'Bảng người dùng' });
    const userPagination = page.getByRole('navigation', { name: 'Phân trang người dùng' });
    await expect(userTable).toBeVisible();
    await expect(userTable.locator('tbody tr')).toHaveCount(20);
    await expect(userPagination.getByText('Tổng số hồ sơ phù hợp: 41', { exact: true })).toBeVisible();

    const roleOptions = await page.getByLabel('Vai trò').locator('option').evaluateAll(options => options.map(option => option.value));
    assert.deepEqual(roleOptions, ['', 'learner', 'tutor'], 'Admin user filters must not offer admin or super-admin accounts');

    await page.getByRole('button', { name: 'Trang sau' }).click();
    await expect.poll(() => userRequests.at(-1)?.query.page).toBe('2');
    await expect(userPagination.getByText('Tổng số hồ sơ phù hợp: 41', { exact: true })).toBeVisible();

    await page.getByLabel('Tìm kiếm').fill('Minh');
    await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
    await expect.poll(() => userRequests.at(-1)?.query.search).toBe('Minh');
    assert.equal(userRequests.at(-1).query.page, '1', 'submitting search resets the server page');
    await expect(userTable.locator('tbody tr')).toHaveCount(1);
    await expect(userPagination.getByText('Tổng số hồ sơ phù hợp: 3', { exact: true })).toBeVisible();

    await page.getByLabel('Vai trò').selectOption('learner');
    await expect.poll(() => userRequests.at(-1)?.query.role).toBe('learner');
    assert.equal(userRequests.at(-1).query.page, '1', 'changing role resets the server page');
    await expect(userPagination.getByText('Tổng số hồ sơ phù hợp: 8', { exact: true })).toBeVisible();

    await page.getByLabel('Trạng thái').selectOption('suspended');
    await expect.poll(() => userRequests.at(-1)?.query.status).toBe('suspended');
    assert.equal(userRequests.at(-1).query.page, '1', 'changing status resets the server page');
    await expect(userPagination.getByText('Tổng số hồ sơ phù hợp: 5', { exact: true })).toBeVisible();

    await page.getByLabel('Tìm kiếm').fill('none');
    await page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
    await expect.poll(() => userRequests.at(-1)?.query.search).toBe('none');
    await expect(userPagination.getByText('Tổng số hồ sơ phù hợp: 0', { exact: true })).toBeVisible();

    await page.getByLabel('Trạng thái').selectOption('disabled');
    await expect.poll(() => userRequests.at(-1)?.query.status).toBe('disabled');
    await expect(userPagination.getByText(/Tổng số hồ sơ phù hợp:/)).toHaveCount(0);

    await page.goto('/admin/tutors');
    await page.getByRole('tab', { name: 'Danh bạ gia sư' }).click();
    const tutorTable = page.getByRole('region', { name: 'Bảng gia sư' });
    const tutorPagination = page.getByRole('navigation', { name: 'Phân trang gia sư' });
    await expect(tutorTable).toBeVisible();
    await expect(tutorPagination.getByText('Tổng số hồ sơ phù hợp: 0', { exact: true })).toBeVisible();

    await page.getByLabel('Trạng thái').selectOption('pending');
    await expect.poll(() => tutorRequests.at(-1)?.query.status).toBe('pending');
    assert.equal(tutorRequests.at(-1).query.page, '1');
    await expect(tutorTable.locator('tbody tr')).toHaveCount(1);
    await expect(tutorPagination.getByText('Tổng số hồ sơ phù hợp: 6', { exact: true })).toBeVisible();

    assert.ok(userRequests.every(item => item.method === 'GET'));
    assert.ok(tutorRequests.every(item => item.method === 'GET'));
    assert.ok(userRequests.every(item => !['admin', 'super_admin'].includes(item.query.role)));
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await server?.close();
    if (safeTempDir) await rm(outDir, { recursive: true, force: true });
  }
});
