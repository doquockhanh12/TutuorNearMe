import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import * as fixture from './v4/s4-e07-fixture.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

test('Admin report UI and separate tutor profile API actions persist with scoped audit history', { timeout: 240_000 }, async t => {
  await fixture.prepare();
  const { db, learner, tutor, live, responseFor, pageErrors } = fixture;
  const admin = await fixture.openAdmin();
  admin.page.on('pageerror', error => pageErrors.push(`admin: ${error.message}`));
  const profile = fixture.ineligibleTutor;
  expect(profile?.tutorId).toBeTruthy();

  // Establish only a pending input record in the isolated fixture; no decision, receipt or audit is pre-seeded.
  await db.query(`UPDATE public.tutor_profiles SET moderation_status='pending',approved_at=NULL,approved_by=NULL,
    rejected_at=NULL,rejected_by=NULL,rejection_reason=NULL WHERE id=$1`, [profile.tutorId]);
  const issueId = randomUUID(), code = `UI-${randomUUID().slice(0, 12)}`;
  await db.query(`INSERT INTO public.issues(id,code,reporter_id,target_user_id,category,priority,status,description)
    VALUES($1,$2,$3,$4,'lesson','normal','new',$5)`,
  [issueId, code, learner.id, tutor.id, 'Báo cáo tổng hợp cần được quản trị viên xem xét.']);

  const read = async (actor, path, expected = 200) => {
    const response = await actor.page.request.get(path, { headers: actor.headers });
    expect(response.status(), `GET ${path.replace(/[a-f0-9-]{36}/gi, ':id')}`).toBe(expected);
    return response.json();
  };
  const patch = async (actor, path, body, expected) => {
    const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
    expect(csrf.status()).toBe(200);
    const response = await actor.page.request.patch(path, {
      headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: body,
    });
    expect(response.status(), `PATCH ${path.replace(/[a-f0-9-]{36}/gi, ':id')}`).toBe(expected);
    return response.json();
  };
  const assertAuditAndReceipt = async ({ entity, id, action, kind, op, reason, before, after }) => {
    const { rows: audits } = await db.query(`SELECT actor_user_id,action,entity_type,entity_id,before_data,after_data,metadata
      FROM public.audit_logs WHERE entity_type=$1 AND entity_id=$2 AND action=$3`, [entity, id, action]);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actor_user_id: admin.id, action, entity_type: entity, entity_id: id,
      before_data: before, after_data: after, metadata: { reason } });
    const { rows: receipts } = await db.query(`SELECT actor_user_id,operation_id,operation_kind,response
      FROM public.core_api_mutation_receipts WHERE operation_id=$1`, [op]);
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ actor_user_id: admin.id, operation_id: op, operation_kind: kind });
  };

  await t.test('issue status is submitted from the Admin UI and survives reload', async () => {
    const listResponse = responseFor(admin.page, 'GET', '/api/admin/reports');
    await admin.page.goto('/admin/issues');
    expect((await listResponse).status()).toBe(200);
    const row = admin.page.locator('tbody tr').filter({ hasText: issueId });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(code);
    await expect(row.getByRole('button', { name: 'Nhận xử lý', exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Nhận xử lý', exact: true }).click();
    const decision = admin.page.locator('section[aria-labelledby="admin-decision-title"]');
    const reason = 'Tiếp nhận báo cáo để kiểm tra thông tin và tài liệu liên quan.';
    await expect(decision).toContainText(issueId);
    await decision.getByLabel(/Lý do/).fill(reason);
    const mutation = responseFor(admin.page, 'PATCH', `/api/admin/reports/${issueId}/status`);
    await decision.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    const response = await mutation;
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    const payload = response.request().postDataJSON();
    expect(payload).toMatchObject({ status: 'in_progress', expectedStatus: 'new', reason });
    expect(payload.operationId).toMatch(UUID);
    const result = await response.json();
    expect(result).toMatchObject({ id: issueId, status: 'in_progress' });
    await expect(admin.page.locator('.admin-feedback-banner--success')).toBeVisible();
    expect(await patch(admin, `/api/admin/reports/${issueId}/status`, payload, 200)).toEqual(result);
    await assertAuditAndReceipt({ entity: 'issues', id: issueId, action: 'admin.report.status', kind: 'admin.report.resolve',
      op: payload.operationId, reason, before: { status: 'new' }, after: { status: 'in_progress' } });

    await admin.page.reload();
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Đang xử lý');
    expect(await read(admin, `/api/admin/reports/${issueId}`)).toMatchObject({ id: issueId, status: 'in_progress', assigned_admin_id: admin.id });
    await row.getByRole('button', { name: 'Xem', exact: true }).click();
    const detail = admin.page.locator('section[aria-labelledby="admin-detail-title"]');
    await expect(detail).toBeVisible();
    const historyResponse = responseFor(admin.page, 'GET', `/api/admin/reports/${issueId}/history`);
    await detail.getByRole('button', { name: 'Xem lịch sử thay đổi', exact: true }).click();
    const history = await (await historyResponse).json();
    expect(history.data.filter(item => item.reason === reason)).toEqual([expect.objectContaining({ action: 'admin.report.status', actor_user_id: admin.id })]);
    await expect(detail.locator('.admin-api-history-item').filter({ hasText: reason })).toHaveCount(1);
  });

  await t.test('separate Admin API tutor decision is reflected in the scoped directory', async () => {
    const directoryResponse = responseFor(admin.page, 'GET', '/api/admin/tutors');
    await admin.page.goto('/admin/tutors');
    await admin.page.getByRole('tab', { name: 'Danh bạ gia sư', exact: true }).click();
    const initial = await directoryResponse;
    expect(initial.status()).toBe(200);
    const rows = (await initial.json()).data;
    expect(rows.some(row => row.id === profile.tutorId && row.user_id === profile.id && row.moderation_status === 'pending')).toBe(true);
    expect(rows.some(row => row.user_id === admin.id || row.user_id === learner.id)).toBe(false);
    await expect(admin.page.locator('tbody tr').filter({ hasText: profile.tutorId })).toContainText('Chờ xử lý');
    expect((await admin.page.request.get(`/api/admin/users/${admin.id}`, { headers: admin.headers })).status()).toBe(404);
    expect((await learner.page.request.get('/api/admin/tutors', { headers: learner.headers })).status()).toBe(403);
    expect((await learner.page.request.get('/api/admin/reports', { headers: learner.headers })).status()).toBe(403);

    // The product deliberately hides profile approval actions here; this is an API action, not a blind-queue decision.
    const reason = 'Hồ sơ gia sư cần được bổ sung thông tin trước khi xét duyệt.';
    const body = { operationId: randomUUID(), status: 'rejected', reason };
    const path = `/api/admin/tutors/${profile.tutorId}/moderation`;
    await patch(learner, path, { ...body, operationId: randomUUID() }, 403);
    const result = await patch(admin, path, body, 200);
    expect(result).toMatchObject({ id: profile.tutorId, moderation_status: 'rejected' });
    expect(await patch(admin, path, body, 200)).toEqual(result);
    await assertAuditAndReceipt({ entity: 'tutor_profiles', id: profile.tutorId, action: 'admin.tutor.review', kind: 'admin.tutor.review',
      op: body.operationId, reason, before: { moderation_status: 'pending' }, after: { moderation_status: 'rejected' } });

    await admin.page.reload();
    const refreshed = responseFor(admin.page, 'GET', '/api/admin/tutors');
    await admin.page.getByRole('tab', { name: 'Danh bạ gia sư', exact: true }).click();
    const refreshedRows = (await (await refreshed).json()).data;
    expect(refreshedRows.find(row => row.id === profile.tutorId)?.moderation_status).toBe('rejected');
    const row = admin.page.locator('tbody tr').filter({ hasText: profile.tutorId });
    await expect(row).toContainText('Từ chối');
    await row.getByRole('button', { name: 'Xem', exact: true }).click();
    const detail = admin.page.locator('section[aria-labelledby="admin-detail-title"]');
    await expect(detail).toBeVisible();
    const historyResponse = responseFor(admin.page, 'GET', `/api/admin/tutors/${profile.tutorId}/history`);
    await detail.getByRole('button', { name: 'Xem lịch sử thay đổi', exact: true }).click();
    const history = await (await historyResponse).json();
    expect(history.data.filter(item => item.reason === reason)).toEqual([expect.objectContaining({ action: 'admin.tutor.review', actor_user_id: admin.id })]);
    await expect(detail.locator('.admin-api-history-item').filter({ hasText: reason })).toHaveCount(1);
  });
  expect(pageErrors).toEqual([]);
});
