import { test } from 'node:test';
import { expect } from '@playwright/test';
import { learner, openAdmin, pageErrors, prepare, responseFor } from './v4/s4-e07-fixture.mjs';

function assertScopedDirectory(rows, adminId, expectedRole = null) {
  expect(Array.isArray(rows), 'directory rows must be an array').toBe(true);
  for (const row of rows) {
    expect(['learner', 'tutor'], 'directory must only return learner or tutor roles').toContain(row.role);
    if (expectedRole) expect(row.role, 'filtered directory row must match requested role').toBe(expectedRole);
    expect(row.id, 'directory must exclude signed-in admin account').not.toBe(adminId);
  }
}

function adminUsersByRole(page, role) {
  return page.waitForResponse(response => {
    if (response.request().method() !== 'GET') return false;
    const url = new URL(response.url());
    return url.pathname === '/api/admin/users' && url.searchParams.get('role') === role;
  });
}

test('Admin /admin/users filters learner, inspects detail/history, suspends and reactivates target across reloads', { timeout: 240_000 }, async () => {
  await prepare();
  const admin = await openAdmin();
  admin.page.on('pageerror', error => pageErrors.push(`admin: ${error.message}`));

  const learnerRow = admin.page.locator('tbody tr').filter({ hasText: learner.id });
  const detailSection = admin.page.locator('section[aria-labelledby="admin-detail-title"]');
  const decisionSection = admin.page.locator('section[aria-labelledby="admin-decision-title"]');

  const filterLearners = async label => {
    const responsePromise = adminUsersByRole(admin.page, 'learner');
    await admin.page.getByLabel('Vai trò', { exact: true }).selectOption('learner');
    const res = await responsePromise;
    expect(res.status(), `${label} GET /api/admin/users status`).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    const json = await res.json();
    assertScopedDirectory(json.data, admin.id, 'learner');
    return json;
  };

  const openLearnerDetail = async (expectedStatus, statusLabel, label) => {
    const detailPromise = responseFor(admin.page, 'GET', `/api/admin/users/${learner.id}`);
    await learnerRow.getByRole('button', { name: 'Xem', exact: true }).click();
    const res = await detailPromise;
    expect(res.status(), `${label} GET /api/admin/users/:id status`).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    const json = await res.json();
    expect(json).toMatchObject({ id: learner.id, role: 'learner', status: expectedStatus });
    await expect(detailSection).toBeVisible();
    await expect(detailSection).toContainText(learner.id);
    await expect(detailSection).toContainText('Học viên thử giữ phí');
    await expect(detailSection).toContainText(statusLabel);
  };

  const openLearnerHistory = async (expectedReasons, label) => {
    const historyPromise = responseFor(admin.page, 'GET', `/api/admin/users/${learner.id}/history`);
    await detailSection.getByRole('button', { name: 'Xem lịch sử thay đổi', exact: true }).click();
    const res = await historyPromise;
    expect(res.status(), `${label} GET /api/admin/users/:id/history status`).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    const json = await res.json();
    expect(Array.isArray(json.data)).toBe(true);
    await expect(detailSection.getByRole('heading', { name: 'Lịch sử thay đổi', exact: true })).toBeVisible();
    const historyItems = detailSection.locator('.admin-api-history-item');
    for (const reason of expectedReasons) {
      expect(json.data.some(entry => entry.reason === reason)).toBe(true);
      await expect(historyItems.filter({ hasText: reason })).toHaveCount(1);
    }
    if (expectedReasons.length) {
      await expect(historyItems.first()).toContainText(expectedReasons[0]);
    }
  };

  const applyStatusDecision = async ({ targetStatus, buttonName, headingName, statusLabel, nextButtonName, reason }) => {
    await learnerRow.getByRole('button', { name: buttonName, exact: true }).click();
    await expect(decisionSection).toBeVisible();
    await expect(decisionSection.getByRole('heading', { name: headingName, exact: true })).toBeVisible();
    await expect(decisionSection).toContainText(learner.id);
    await decisionSection.getByLabel(/Lý do/).fill(reason);

    const patchPromise = responseFor(admin.page, 'PATCH', `/api/admin/users/${learner.id}/status`);
    const refreshPromise = adminUsersByRole(admin.page, 'learner');
    await decisionSection.getByRole('button', { name: 'Xác nhận', exact: true }).click();

    const patchRes = await patchPromise;
    expect(patchRes.status(), `PATCH ${targetStatus} user status`).toBe(200);
    expect(patchRes.headers()['cache-control']).toContain('no-store');
    expect(patchRes.request().postDataJSON()).toMatchObject({ status: targetStatus, reason });
    expect(await patchRes.json()).toEqual({ id: learner.id, status: targetStatus });

    const refreshRes = await refreshPromise;
    expect(refreshRes.status(), `refresh GET /api/admin/users after ${targetStatus}`).toBe(200);
    const refreshJson = await refreshRes.json();
    assertScopedDirectory(refreshJson.data, admin.id, 'learner');
    expect(refreshJson.data.find(row => row.id === learner.id)?.status).toBe(targetStatus);

    await expect(admin.page.locator('.admin-feedback-banner--success')).toContainText(headingName);
    await expect(learnerRow).toContainText(statusLabel);
    await expect(learnerRow.getByRole('button', { name: nextButtonName, exact: true })).toBeVisible();
  };

  const reloadAndVerify = async ({ targetStatus, statusLabel, expectedReasons }) => {
    const reloadPromise = responseFor(admin.page, 'GET', '/api/admin/users');
    await admin.page.reload();
    const reloadRes = await reloadPromise;
    expect(reloadRes.status(), `GET /api/admin/users after ${targetStatus} reload`).toBe(200);
    assertScopedDirectory((await reloadRes.json()).data, admin.id);

    await filterLearners(`after ${targetStatus} reload`);
    await expect(learnerRow).toHaveCount(1);
    await expect(learnerRow).toContainText(statusLabel);

    await openLearnerDetail(targetStatus, statusLabel, `after ${targetStatus} reload`);
    await openLearnerHistory(expectedReasons, `after ${targetStatus} reload`);
  };

  const initialListPromise = responseFor(admin.page, 'GET', '/api/admin/users');
  await admin.page.goto('/admin/users');
  const initialListRes = await initialListPromise;
  expect(initialListRes.status(), 'initial GET /api/admin/users status').toBe(200);
  expect(initialListRes.headers()['cache-control']).toContain('no-store');
  assertScopedDirectory((await initialListRes.json()).data, admin.id);
  await expect(admin.page.getByRole('heading', { name: 'Người dùng', exact: true })).toBeVisible();

  const outOfScopeLookup = await admin.page.request.get(`/api/admin/users/${admin.id}`, { headers: admin.headers });
  expect(outOfScopeLookup.status(), 'out-of-scope admin detail lookup must be rejected').toBe(404);

  const filteredJson = await filterLearners('initial learner filter');
  expect(filteredJson.meta?.total).toBeGreaterThanOrEqual(1);
  expect(filteredJson.data.find(row => row.id === learner.id)?.status).toBe('active');

  await expect(learnerRow).toHaveCount(1);
  await expect(learnerRow).toContainText('Học viên thử giữ phí');
  await expect(learnerRow).toContainText('Học viên/Phụ huynh');
  await expect(learnerRow).toContainText('Hoạt động');
  await expect(admin.page.locator('tbody tr').filter({ hasText: admin.id })).toHaveCount(0);

  await openLearnerDetail('active', 'Hoạt động', 'initial');
  await openLearnerHistory([], 'initial');

  const suspendReason = 'Tạm khóa kiểm thử quản trị người dùng theo quy trình đối soát.';
  await applyStatusDecision({
    targetStatus: 'suspended',
    buttonName: 'Tạm khóa',
    headingName: 'Tạm khóa tài khoản',
    statusLabel: 'Tạm khóa',
    nextButtonName: 'Mở khóa',
    reason: suspendReason,
  });
  await reloadAndVerify({
    targetStatus: 'suspended',
    statusLabel: 'Tạm khóa',
    expectedReasons: [suspendReason],
  });

  const reactivateReason = 'Mở khóa kiểm thử quản trị người dùng sau khi xác minh hoàn tất.';
  await applyStatusDecision({
    targetStatus: 'active',
    buttonName: 'Mở khóa',
    headingName: 'Mở khóa tài khoản',
    statusLabel: 'Hoạt động',
    nextButtonName: 'Tạm khóa',
    reason: reactivateReason,
  });
  await reloadAndVerify({
    targetStatus: 'active',
    statusLabel: 'Hoạt động',
    expectedReasons: [reactivateReason, suspendReason],
  });

  expect(pageErrors, 'unexpected browser page errors').toEqual([]);
});
