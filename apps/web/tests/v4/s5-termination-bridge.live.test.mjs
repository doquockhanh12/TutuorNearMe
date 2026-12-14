import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve,
  create,
  db,
  deposit,
  expectBound,
  get,
  hold,
  ineligibleTutor,
  launchedOfferings,
  learner,
  live,
  pageErrors,
  pathFor,
  post,
  prepare,
  responseFor,
  total,
  tutor,
} from './s4-e07-fixture.mjs';

const terminationPath = (id, action = '') =>
  `${pathFor(id, 'termination')}${action ? `/${action}` : ''}`;

async function rawRequest(actor, method, path, data) {
  if (method === 'GET') {
    const response = await actor.page.request.get(path, { headers: actor.headers });
    return { status: response.status(), payload: await response.json().catch(() => null) };
  }
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  const response = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data,
  });
  return { status: response.status(), payload: await response.json().catch(() => null) };
}

async function expectNoHorizontalOverflow(page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

async function openTerminationPanel(page, route, requestId, { reload = false } = {}) {
  if (reload) await page.reload();
  else await page.goto(route);
  const panel = page.locator('[data-termination-panel="true"]');
  const toggle = panel.getByRole('button', { name: 'Mở quản lý chấm dứt lớp', exact: true });
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByRole('alert')).toHaveCount(0);
  const loaded = responseFor(page, 'GET', terminationPath(requestId));
  await toggle.click();
  const response = await loaded;
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toContain('no-store');
  await expectNoHorizontalOverflow(page);
  return { panel, payload: await response.json() };
}

test('S5 accepted class termination interactive happy/negative lifecycle (API-112/280/281/282)', { timeout: 120_000 }, async () => {
  await prepare();
  expect(learner.page.viewportSize()).toEqual({ width: 1440, height: 900 });
  expect(tutor.page.viewportSize()).toEqual({ width: 1440, height: 900 });

  const offer = launchedOfferings[0];
  const requestId = await create(offer, 'Kiểm tra luồng chấm dứt lớp trước hạn S5');
  await deposit(total);
  await approve(requestId);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const booked = await expectBound(requestId);
  expect(booked.ledger).toEqual([hold]);
  expect((await get(learner, pathFor(requestId), 200)).status).toBe('accepted');

  const learnerRoute = `/learner/classes/${requestId}`;
  const tutorRoute = `/tutor/classes/${requestId}`;
  const reason = 'Học viên thay đổi lịch học ở trường nên cần chấm dứt lớp trước hạn.';

  // 1. Both desktop detail pages expose the termination panel and read initial empty state.
  const { panel: tutorPanel, payload: tutorInitial } = await openTerminationPanel(tutor.page, tutorRoute, requestId);
  expect(tutorInitial).toEqual({ requestId, termination: null });
  await expect(tutorPanel).toHaveAttribute('data-termination-status', 'none');
  await expect(tutorPanel).toContainText('Chưa có yêu cầu');
  await expect(tutorPanel).toContainText('Hiện chưa có yêu cầu chấm dứt lớp nào.');

  const { panel: learnerPanel, payload: learnerInitial } = await openTerminationPanel(learner.page, learnerRoute, requestId);
  expect(learnerInitial).toEqual({ requestId, termination: null });
  await expect(learnerPanel).toHaveAttribute('data-termination-status', 'none');
  await expect(learnerPanel).toContainText('Chưa có yêu cầu');
  await expect(learnerPanel.getByRole('alert')).toHaveCount(0);

  // 2. Learner requests termination interactively (API-280) only after reason + explicit confirmation.
  const learnerSubmit = learnerPanel.getByRole('button', { name: 'Gửi yêu cầu chấm dứt lớp', exact: true });
  await expect(learnerSubmit).toBeDisabled();
  await learnerPanel.getByLabel('Lý do yêu cầu chấm dứt lớp *').fill(reason);
  await expect(learnerSubmit).toBeDisabled();
  await learnerPanel.getByRole('checkbox').check();
  await expect(learnerSubmit).toBeEnabled();

  const requestPost = responseFor(learner.page, 'POST', terminationPath(requestId));
  const requestSync = responseFor(learner.page, 'GET', terminationPath(requestId));
  await learnerSubmit.click();
  const createdResponse = await requestPost;
  expect(createdResponse.status()).toBe(201);
  expect((await requestSync).status()).toBe(200);

  const created = await createdResponse.json();
  expect(created.requestId).toBe(requestId);
  expect(created.termination).toMatchObject({
    status: 'awaiting_response',
    source: 'voluntary',
    requestedRole: 'learner',
    reason,
    revision: 1,
    agreed: null,
  });
  const terminationId = created.termination.id;
  expect(terminationId).toMatch(/^[0-9a-f-]{36}$/i);

  await expect(learnerPanel).toHaveAttribute('data-termination-status', 'awaiting_response');
  await expect(learnerPanel).toHaveAttribute('data-termination-revision', '1');
  await expect(learnerPanel.getByRole('status')).toContainText('Đã gửi yêu cầu chấm dứt lớp lên máy chủ.');
  await expect(learnerPanel).toContainText('Đang chờ bên còn lại phản hồi');
  await expect(learnerPanel).toContainText(reason);
  await expect(learnerPanel.getByRole('button', { name: 'Không đồng ý chấm dứt', exact: true })).toHaveCount(0);

  // 3. Negative checks: invalid input, wrong-party respond, and other-account isolation/denial.
  await post(learner, terminationPath(requestId), { operationId: randomUUID(), reason: '' }, 400);
  const selfRespond = await rawRequest(learner, 'POST', terminationPath(requestId, 'respond'), {
    operationId: randomUUID(),
    expectedRevision: 1,
    agreed: true,
  });
  expect([403, 409]).toContain(selfRespond.status);

  for (const attempt of [
    await rawRequest(ineligibleTutor, 'GET', terminationPath(requestId)),
    await rawRequest(ineligibleTutor, 'POST', terminationPath(requestId), { operationId: randomUUID(), reason: 'Tài khoản khác' }),
    await rawRequest(ineligibleTutor, 'POST', terminationPath(requestId, 'respond'), { operationId: randomUUID(), expectedRevision: 1, agreed: false }),
    await rawRequest(ineligibleTutor, 'POST', terminationPath(requestId, 'confirm'), { operationId: randomUUID(), expectedRevision: 1 }),
  ]) {
    expect([403, 404]).toContain(attempt.status);
    expect(attempt.payload?.termination).toBeUndefined();
  }

  await ineligibleTutor.page.goto(tutorRoute);
  await expect(ineligibleTutor.page.getByRole('heading', { name: 'Không tìm thấy lớp học của bạn', exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(ineligibleTutor.page.locator('[data-termination-panel="true"]')).toHaveCount(0);

  // 4. Real server 409 surfaced in Tutor UI when submitting from stale empty form, then auto-synced.
  await tutorPanel.getByLabel('Lý do yêu cầu chấm dứt lớp *').fill('Gia sư gửi trùng trên form cũ');
  await tutorPanel.getByRole('checkbox').check();
  const conflictPost = responseFor(tutor.page, 'POST', terminationPath(requestId));
  const conflictSync = responseFor(tutor.page, 'GET', terminationPath(requestId));
  await tutorPanel.getByRole('button', { name: 'Gửi yêu cầu chấm dứt lớp', exact: true }).click();
  expect((await conflictPost).status()).toBe(409);
  expect((await conflictSync).status()).toBe(200);

  const tutorAlert = tutorPanel.getByRole('alert');
  await expect(tutorAlert).toBeVisible();
  await expect(tutorAlert).toHaveAttribute('data-error-status', '409');
  await expect(tutorAlert).toContainText('Trạng thái chấm dứt lớp đã thay đổi hoặc đang có yêu cầu khác chờ xử lý.');
  await expect(tutorPanel).toHaveAttribute('data-termination-status', 'awaiting_response');
  await expect(tutorPanel).toHaveAttribute('data-termination-revision', '1');
  await expect(tutorPanel).toContainText(reason);
  await expect(tutorPanel.getByRole('button', { name: 'Đồng ý chấm dứt lớp', exact: true })).toBeDisabled();

  // 5. Tutor declines interactively (API-281); class must not auto-terminate.
  const declinePost = responseFor(tutor.page, 'POST', terminationPath(requestId, 'respond'));
  const declineSync = responseFor(tutor.page, 'GET', terminationPath(requestId));
  await tutorPanel.getByRole('button', { name: 'Không đồng ý chấm dứt', exact: true }).click();
  const declinedResponse = await declinePost;
  expect(declinedResponse.status()).toBe(200);
  expect((await declineSync).status()).toBe(200);

  const declined = await declinedResponse.json();
  expect(declined.termination).toMatchObject({
    id: terminationId,
    status: 'awaiting_confirmation',
    agreed: false,
    revision: 2,
  });
  expect(declined.termination.respondedAt).toBeTruthy();

  await expect(tutorPanel.getByRole('alert')).toHaveCount(0);
  await expect(tutorPanel).toHaveAttribute('data-termination-status', 'awaiting_confirmation');
  await expect(tutorPanel).toHaveAttribute('data-termination-revision', '2');
  await expect(tutorPanel.getByRole('status')).toContainText('Đã ghi nhận phản hồi không đồng ý chấm dứt lớp.');
  await expect(tutorPanel).toContainText('Chờ người yêu cầu xác nhận hủy');
  await expect(tutorPanel).toContainText('Không đồng ý chấm dứt');
  await expect(tutorPanel.getByRole('button', { name: 'Xác nhận chấm dứt lớp đơn phương', exact: true })).toHaveCount(0);

  // Wrong-party confirm and stale-revision confirm negatives.
  const tutorConfirm = await rawRequest(tutor, 'POST', terminationPath(requestId, 'confirm'), {
    operationId: randomUUID(),
    expectedRevision: 2,
  });
  expect([403, 409]).toContain(tutorConfirm.status);
  await post(learner, terminationPath(requestId, 'confirm'), {
    operationId: randomUUID(),
    expectedRevision: 1,
  }, 409);

  // 6. Learner refreshes, verifies explicit unilateral warning, and confirms (API-282).
  const learnerRefresh = responseFor(learner.page, 'GET', terminationPath(requestId));
  await learnerPanel.getByRole('button', { name: 'Tải lại trạng thái', exact: true }).click();
  expect((await learnerRefresh).status()).toBe(200);

  await expect(learnerPanel).toHaveAttribute('data-termination-status', 'awaiting_confirmation');
  await expect(learnerPanel).toHaveAttribute('data-termination-revision', '2');
  await expect(learnerPanel).toContainText('Xác nhận chấm dứt lớp đơn phương');
  await expect(learnerPanel).toContainText('không tự động hủy lớp');
  await expect(learnerPanel).toContainText('không thể hoàn tác');
  await expect(learnerPanel).toContainText('áp dụng hệ quả hủy ngang đơn phương theo chính sách hiện hành');

  const confirmButton = learnerPanel.getByRole('button', { name: 'Xác nhận chấm dứt lớp đơn phương', exact: true });
  await expect(confirmButton).toBeDisabled();
  await learnerPanel.getByRole('checkbox').check();
  await expect(confirmButton).toBeEnabled();

  const confirmPost = responseFor(learner.page, 'POST', terminationPath(requestId, 'confirm'));
  const confirmSync = responseFor(learner.page, 'GET', terminationPath(requestId));
  await confirmButton.click();
  const confirmedResponse = await confirmPost;
  expect(confirmedResponse.status()).toBe(200);
  expect((await confirmSync).status()).toBe(200);

  const confirmed = await confirmedResponse.json();
  expect(confirmed.termination).toMatchObject({
    id: terminationId,
    status: 'effective',
    source: 'voluntary',
    requestedRole: 'learner',
    agreed: false,
    revision: 3,
  });
  expect(confirmed.termination.terminationEffectiveAt).toBeTruthy();

  await expect(learnerPanel).toHaveAttribute('data-termination-status', 'effective');
  await expect(learnerPanel).toHaveAttribute('data-termination-revision', '3');
  await expect(learnerPanel.getByRole('status')).toContainText('Đã xác nhận chấm dứt lớp đơn phương trên máy chủ.');
  await expect(learnerPanel).toContainText('Đã chấm dứt lớp');
  await expect(learnerPanel).toContainText('Việc chấm dứt lớp đơn phương do học viên xác nhận đã có hiệu lực.');
  await expect(learnerPanel).toContainText('Thời điểm có hiệu lực');

  // 7. Read back via owner GET termination (API-112), reload both pages, and assert no double record.
  const learnerRead = await get(learner, terminationPath(requestId), 200);
  const tutorRead = await get(tutor, terminationPath(requestId), 200);
  expect(learnerRead.requestId).toBe(requestId);
  expect(tutorRead.requestId).toBe(requestId);
  expect(tutorRead.termination).toEqual(learnerRead.termination);
  expect(learnerRead.termination).toMatchObject({
    id: terminationId,
    status: 'effective',
    source: 'voluntary',
    requestedRole: 'learner',
    reason,
    agreed: false,
    revision: 3,
  });
  expect(Number.isNaN(Date.parse(learnerRead.termination.requestedAt))).toBe(false);
  expect(Number.isNaN(Date.parse(learnerRead.termination.respondedAt))).toBe(false);
  expect(Number.isNaN(Date.parse(learnerRead.termination.terminationEffectiveAt))).toBe(false);

  for (const [page, route] of [[learner.page, learnerRoute], [tutor.page, tutorRoute]]) {
    const { panel, payload } = await openTerminationPanel(page, route, requestId, { reload: true });
    expect(payload.termination.id).toBe(terminationId);
    expect(payload.termination.status).toBe('effective');
    expect(payload.termination.revision).toBe(3);
    await expect(panel).toHaveAttribute('data-termination-status', 'effective');
    await expect(panel).toHaveAttribute('data-termination-revision', '3');
    await expect(panel).toContainText('Đã chấm dứt lớp');
    await expect(panel).toContainText('Việc chấm dứt lớp đơn phương do học viên xác nhận đã có hiệu lực.');
    await expect(panel.getByRole('button', { name: 'Gửi yêu cầu chấm dứt lớp', exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Không đồng ý chấm dứt', exact: true })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Xác nhận chấm dứt lớp đơn phương', exact: true })).toHaveCount(0);
    await expect(panel.getByRole('alert')).toHaveCount(0);
    expect(await panel.innerText()).not.toMatch(/API-\d+|CT00\d|INTERNAL_DRAFT_NOTICE|class_termination_command/i);
  }

  // Post-effective duplicate request must be rejected and leave a single record/receipt chain.
  await post(learner, terminationPath(requestId), { operationId: randomUUID(), reason: 'Thử tạo bản ghi trùng' }, 409);
  const afterDuplicate = await get(learner, terminationPath(requestId), 200);
  expect(afterDuplicate.termination.id).toBe(terminationId);
  expect(afterDuplicate.termination.status).toBe('effective');
  expect(afterDuplicate.termination.revision).toBe(3);

  const { rows: receipts } = await db.query(
    `SELECT actor_user_id,
            response->'termination'->>'id' AS termination_id,
            response->'termination'->>'status' AS status,
            response->'termination'->>'revision' AS revision
     FROM public.core_api_mutation_receipts
     WHERE operation_kind = 'lesson.workflow' AND response->>'requestId' = $1`,
    [requestId],
  );
  const orderedReceipts = receipts
    .map(row => ({ ...row, revision: Number(row.revision) }))
    .sort((a, b) => a.revision - b.revision);
  expect(orderedReceipts).toEqual([
    { actor_user_id: learner.id, termination_id: terminationId, status: 'awaiting_response', revision: 1 },
    { actor_user_id: tutor.id, termination_id: terminationId, status: 'awaiting_confirmation', revision: 2 },
    { actor_user_id: learner.id, termination_id: terminationId, status: 'effective', revision: 3 },
  ]);

  expect(pageErrors).toEqual([]);
});
