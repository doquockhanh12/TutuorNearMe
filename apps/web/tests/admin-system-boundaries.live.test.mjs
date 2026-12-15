import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { db, learner, live, openAdmin, pageErrors, prepare, responseFor } from './v4/s4-e07-fixture.mjs';

const SENSITIVE_KEYS = new Set([
  'password',
  'password_record',
  'password_hash',
  'access_token',
  'refresh_token',
  'csrf_token',
  'document_number_ciphertext',
  'document_number_hash',
  'secret',
]);

function assertNoSensitiveKeys(record, label) {
  expect(record && typeof record === 'object', `${label} must be an object`).toBe(true);
  for (const key of Object.keys(record)) {
    expect(SENSITIVE_KEYS.has(key.toLowerCase()), `${label} must not expose ${key}`).toBe(false);
  }
}

function assertScopedDirectory(rows, excludedAdminIds, expectedRole = null) {
  expect(Array.isArray(rows), 'directory rows must be an array').toBe(true);
  for (const row of rows) {
    assertNoSensitiveKeys(row, 'directory row');
    expect(['learner', 'tutor'], 'directory must only return learner or tutor roles').toContain(row.role);
    if (expectedRole) expect(row.role, 'filtered directory row must match requested role').toBe(expectedRole);
    for (const adminId of excludedAdminIds) {
      expect(row.id, 'directory must exclude admin accounts').not.toBe(adminId);
    }
  }
}

function adminUsersResponse(page, predicate) {
  return page.waitForResponse(response => {
    if (response.request().method() !== 'GET') return false;
    const url = new URL(response.url());
    return url.pathname === '/api/admin/users' && predicate(url.searchParams);
  });
}

async function seedPeerAdmin() {
  const id = randomUUID();
  const uid = randomUUID();
  const email = `admin-peer-${uid}@example.test`;
  const username = `e07_peer_${id.replaceAll('-', '').slice(0, 14)}`;
  await db.query(
    `INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
     VALUES($1,'authenticated','authenticated',$2,now(),'12025550794',now(),now(),now())`,
    [uid, email],
  );
  await db.query(
    `INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
     VALUES($1,$2,'admin',$3,'Admin biên hệ thống','Admin biên hệ thống')`,
    [id, uid, username],
  );
  return { id, username };
}

async function patchUserStatus(actor, targetId, reason) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status(), 'GET /api/auth/csrf/session status').toBe(200);
  const { csrfToken } = await csrf.json();
  return actor.page.request.patch(`/api/admin/users/${targetId}/status`, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: { operationId: randomUUID(), status: 'suspended', reason },
  });
}

test('Admin system boundaries: T-API-302-UNMOUNTED, DV-29, ADM-02, DV-26', { timeout: 240_000 }, async () => {
  await prepare();
  const admin = await openAdmin();
  const peerAdmin = await seedPeerAdmin();
  const excludedAdminIds = [admin.id, peerAdmin.id];
  const forbiddenUiRequests = [];

  admin.page.on('pageerror', error => pageErrors.push(`admin: ${error.message}`));
  admin.page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== live.origin) return;
    if (
      url.pathname === '/api/admin/audit'
      || url.pathname.startsWith('/api/admin/audit/')
      || url.pathname === '/api/super-admin'
      || url.pathname.startsWith('/api/super-admin/')
    ) {
      forbiddenUiRequests.push(`${request.method()} ${url.pathname}`);
    }
  });

  const { rows: [signedInAdminRow] } = await db.query(
    'SELECT username, status FROM public.users WHERE id = $1',
    [admin.id],
  );
  expect(signedInAdminRow?.username, 'signed-in admin username must exist in DB').toBeTruthy();
  expect(signedInAdminRow?.status, 'signed-in admin must start active').toBe('active');
  const adminUsername = signedInAdminRow.username;

  // T-API-302-UNMOUNTED: legacy GET /api/admin/audit must not be mounted (404).
  const legacyAuditRes = await admin.page.request.get('/api/admin/audit', { headers: admin.headers });
  expect(legacyAuditRes.status(), 'GET /api/admin/audit must be unmounted (404)').toBe(404);
  expect(legacyAuditRes.headers()['cache-control']).toContain('no-store');
  expect((await legacyAuditRes.json()).code).toBe('NOT_FOUND');

  // DV-29: Super Admin endpoints must reject Admin sessions (403).
  for (const path of ['/api/super-admin/audit', '/api/super-admin/settings', '/api/super-admin/admins']) {
    const res = await admin.page.request.get(path, { headers: admin.headers });
    expect(res.status(), `Admin GET ${path} must be forbidden (403)`).toBe(403);
    expect(res.headers()['cache-control']).toContain('no-store');
    expect((await res.json()).code).toBe('FORBIDDEN');
  }

  // ADM-02: Admin cannot read, inspect history, or mutate own or peer Admin accounts (404).
  for (const [label, targetId] of [['own admin', admin.id], ['peer admin', peerAdmin.id]]) {
    const detailRes = await admin.page.request.get(`/api/admin/users/${targetId}`, { headers: admin.headers });
    expect(detailRes.status(), `GET ${label} detail must return 404`).toBe(404);
    expect(detailRes.headers()['cache-control']).toContain('no-store');

    const historyRes = await admin.page.request.get(`/api/admin/users/${targetId}/history?page=1&limit=20`, { headers: admin.headers });
    expect(historyRes.status(), `GET ${label} history must return 404`).toBe(404);
    expect(historyRes.headers()['cache-control']).toContain('no-store');

    const patchRes = await patchUserStatus(
      admin,
      targetId,
      'Kiểm thử biên phân quyền quản trị không được phép khóa tài khoản quản trị.',
    );
    expect(patchRes.status(), `PATCH ${label} status must return 404`).toBe(404);
    expect(patchRes.headers()['cache-control']).toContain('no-store');
  }

  const { rows: adminStatusesAfter } = await db.query(
    'SELECT id, status FROM public.users WHERE id = ANY($1::uuid[])',
    [excludedAdminIds],
  );
  expect(adminStatusesAfter.every(row => row.status === 'active'), 'admin accounts must remain active').toBe(true);

  const roleAdminRes = await admin.page.request.get('/api/admin/users?page=1&limit=20&role=admin', { headers: admin.headers });
  expect(roleAdminRes.status(), 'GET /api/admin/users?role=admin must be rejected').toBe(400);

  // Independent fixture DB ground truth for learner/tutor scope (ADM-02 / DV-26).
  const { rows: dbManagedUsers } = await db.query(
    `SELECT id, role FROM public.users
     WHERE role IN ('learner', 'tutor')
     ORDER BY created_at DESC, id DESC`,
  );
  const { rows: dbLearners } = await db.query(
    `SELECT id, role FROM public.users
     WHERE role = 'learner'
     ORDER BY created_at DESC, id DESC`,
  );
  const { rows: [{ total_all: dbAllUsersCount }] } = await db.query(
    'SELECT count(*)::int AS total_all FROM public.users',
  );
  expect(dbManagedUsers.length, 'fixture DB must include managed learner/tutor users').toBeGreaterThanOrEqual(2);
  expect(dbAllUsersCount, 'fixture DB must contain admin rows outside managed scope').toBeGreaterThan(dbManagedUsers.length);

  // Load /admin/users via UI and verify initial page=1 rows & totals match DB learner/tutor scope.
  const initialListPromise = adminUsersResponse(
    admin.page,
    params => params.get('page') === '1' && !params.get('role') && !params.get('search'),
  );
  await admin.page.goto('/admin/users');
  const initialListRes = await initialListPromise;
  expect(initialListRes.status(), 'initial GET /api/admin/users status').toBe(200);
  expect(initialListRes.headers()['cache-control']).toContain('no-store');
  const initialJson = await initialListRes.json();
  expect(initialJson.meta?.page, 'initial page must be 1').toBe(1);
  expect(initialJson.meta?.total, 'initial total must match learner/tutor count in DB').toBe(dbManagedUsers.length);
  assertScopedDirectory(initialJson.data, excludedAdminIds);
  expect(
    initialJson.data.map(row => row.id),
    'initial rows must match DB learner/tutor rows in order',
  ).toEqual(dbManagedUsers.slice(0, initialJson.meta.limit).map(row => row.id));

  await expect(admin.page.getByRole('heading', { name: 'Người dùng', exact: true })).toBeVisible();
  const paginationNav = admin.page.getByRole('navigation', { name: 'Phân trang người dùng' });
  await expect(paginationNav).toContainText(`Tổng số hồ sơ phù hợp: ${dbManagedUsers.length.toLocaleString('vi-VN')}`);
  await expect(paginationNav).toContainText('Trang 1');
  await expect(admin.page.locator('tbody tr')).toHaveCount(initialJson.data.length);
  for (const adminId of excludedAdminIds) {
    await expect(admin.page.locator('tbody tr').filter({ hasText: adminId })).toHaveCount(0);
  }

  // DV-29 / DV-26 UI boundary: no forbidden admin-wide audit/system menu links or legacy API CTA.
  const sidebar = admin.page.locator('#admin-desktop-sidebar');
  await expect(sidebar).toBeVisible();
  await expect(admin.page.locator('a[href^="/super-admin"]')).toHaveCount(0);
  await expect(admin.page.locator('a[href*="/audit"]')).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: /Cài đặt hệ thống/i })).toHaveCount(0);
  await expect(sidebar.getByRole('link', { name: /Nhật ký hoạt động/i })).toHaveCount(0);
  await expect(
    admin.page.locator('a, button').filter({ hasText: /\/api\/admin\/audit|Cài đặt hệ thống|Nhật ký hoạt động/i }),
  ).toHaveCount(0);

  const roleSelect = admin.page.getByLabel('Vai trò', { exact: true });
  const roleOptions = await roleSelect.locator('option').evaluateAll(options => options.map(opt => opt.value));
  expect(roleOptions, 'role filter must only expose all, learner, tutor').toEqual(['', 'learner', 'tutor']);

  // Filter learner via UI and verify rows + totals match DB learner count.
  const learnerFilterPromise = adminUsersResponse(
    admin.page,
    params => params.get('page') === '1' && params.get('role') === 'learner' && !params.get('search'),
  );
  await roleSelect.selectOption('learner');
  const learnerFilterRes = await learnerFilterPromise;
  expect(learnerFilterRes.status(), 'learner filter GET /api/admin/users status').toBe(200);
  expect(learnerFilterRes.headers()['cache-control']).toContain('no-store');
  const learnerFilterJson = await learnerFilterRes.json();
  expect(learnerFilterJson.meta?.page).toBe(1);
  expect(learnerFilterJson.meta?.total, 'learner filter total must match DB learner count').toBe(dbLearners.length);
  assertScopedDirectory(learnerFilterJson.data, excludedAdminIds, 'learner');
  expect(learnerFilterJson.data.map(row => row.id)).toEqual(
    dbLearners.slice(0, learnerFilterJson.meta.limit).map(row => row.id),
  );
  await expect(paginationNav).toContainText(`Tổng số hồ sơ phù hợp: ${dbLearners.length.toLocaleString('vi-VN')}`);
  await expect(admin.page.locator('tbody tr')).toHaveCount(learnerFilterJson.data.length);

  // Scoped learner detail & /history remain accessible via UI and real API.
  const learnerRow = admin.page.locator('tbody tr').filter({ hasText: learner.id });
  const detailSection = admin.page.locator('section[aria-labelledby="admin-detail-title"]');
  await expect(learnerRow).toHaveCount(1);

  const learnerDetailPromise = responseFor(admin.page, 'GET', `/api/admin/users/${learner.id}`);
  await learnerRow.getByRole('button', { name: 'Xem', exact: true }).click();
  const learnerDetailRes = await learnerDetailPromise;
  expect(learnerDetailRes.status(), 'legitimate learner detail status').toBe(200);
  expect(learnerDetailRes.headers()['cache-control']).toContain('no-store');
  const learnerDetailJson = await learnerDetailRes.json();
  assertNoSensitiveKeys(learnerDetailJson, 'learner detail');
  expect(learnerDetailJson).toMatchObject({ id: learner.id, role: 'learner', status: 'active' });
  await expect(detailSection).toBeVisible();
  await expect(detailSection).toContainText(learner.id);

  const learnerHistoryPromise = responseFor(admin.page, 'GET', `/api/admin/users/${learner.id}/history`);
  await detailSection.getByRole('button', { name: 'Xem lịch sử thay đổi', exact: true }).click();
  const learnerHistoryRes = await learnerHistoryPromise;
  expect(learnerHistoryRes.status(), 'legitimate learner history status').toBe(200);
  expect(learnerHistoryRes.headers()['cache-control']).toContain('no-store');
  const learnerHistoryJson = await learnerHistoryRes.json();
  expect(Array.isArray(learnerHistoryJson.data), 'learner history data must be an array').toBe(true);
  await expect(detailSection.getByRole('heading', { name: 'Lịch sử thay đổi', exact: true })).toBeVisible();

  // Clear role filter (NO role filter) and search real admin username via UI -> must return zero rows & total=0.
  const resetRolePromise = adminUsersResponse(
    admin.page,
    params => params.get('page') === '1' && !params.get('role') && !params.get('search'),
  );
  await roleSelect.selectOption('');
  expect((await resetRolePromise).status(), 'reset role filter status').toBe(200);

  const adminSearchPromise = adminUsersResponse(
    admin.page,
    params => params.get('search') === adminUsername,
  );
  await admin.page.getByRole('textbox', { name: 'Tìm kiếm', exact: true }).fill(adminUsername);
  await admin.page.getByRole('button', { name: 'Tìm kiếm', exact: true }).click();
  const adminSearchRes = await adminSearchPromise;
  const adminSearchUrl = new URL(adminSearchRes.url());
  expect(adminSearchUrl.searchParams.get('page'), 'admin username search must request page=1').toBe('1');
  expect(adminSearchUrl.searchParams.get('role'), 'admin username search must send NO role filter').toBeNull();
  expect(adminSearchRes.status(), 'admin username search status').toBe(200);
  expect(adminSearchRes.headers()['cache-control']).toContain('no-store');
  const adminSearchJson = await adminSearchRes.json();
  expect(adminSearchJson.data, 'real admin username query must return empty rows').toEqual([]);
  expect(adminSearchJson.meta?.total, 'real admin username query total must be 0').toBe(0);
  expect(adminSearchJson.meta?.page).toBe(1);
  expect(adminSearchJson.meta?.hasMore).toBe(false);
  await expect(admin.page.locator('tbody tr')).toHaveCount(0);
  await expect(admin.page.locator('.admin-empty-text')).toContainText('Không có hồ sơ phù hợp.');
  await expect(paginationNav).toContainText('Tổng số hồ sơ phù hợp: 0');

  // Verify peer admin username query via direct real API (NO role filter) also returns zero.
  const peerSearchRes = await admin.page.request.get(
    `/api/admin/users?page=1&limit=20&search=${encodeURIComponent(peerAdmin.username)}`,
    { headers: admin.headers },
  );
  expect(peerSearchRes.status(), 'peer admin username API search status').toBe(200);
  expect(peerSearchRes.headers()['cache-control']).toContain('no-store');
  const peerSearchJson = await peerSearchRes.json();
  expect(peerSearchJson.data).toEqual([]);
  expect(peerSearchJson.meta?.total).toBe(0);

  // DV-29: /super-admin/settings and /super-admin/logs remain guarded to super_admin (redirect Admin away).
  for (const guardedPath of ['/super-admin/settings', '/super-admin/logs']) {
    const dashboardPromise = responseFor(admin.page, 'GET', '/api/admin/dashboard');
    await admin.page.goto(guardedPath);
    await expect(admin.page, `Admin must be redirected away from ${guardedPath}`).toHaveURL(
      url => url.pathname === '/admin/dashboard',
    );
    expect((await dashboardPromise).status(), `redirected dashboard status after ${guardedPath}`).toBe(200);
    await expect(admin.page.getByRole('heading', { name: 'Tổng quan', exact: true })).toBeVisible();
  }

  expect(forbiddenUiRequests, 'Admin UI must never request /api/admin/audit or /api/super-admin/*').toEqual([]);
  expect(pageErrors, 'unexpected browser page errors').toEqual([]);
});
