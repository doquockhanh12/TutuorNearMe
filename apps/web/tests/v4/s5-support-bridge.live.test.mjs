import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import {
  approve,
  create,
  createClockFreezer,
  db,
  deposit,
  expectBound,
  get,
  launchedOfferings,
  learner,
  live,
  openAdmin,
  pageErrors,
  pathFor,
  post,
  prepare,
  responseFor,
  total,
} from './s4-e07-fixture.mjs';

const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
const settleFn = 'tnm_private.class_settlement_post_clean(uuid)';
const supportCreateFn = 'tnm_private.post_settlement_support_create(uuid,uuid,uuid,uuid,text)';
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function expectIsoDate(value) {
  expect(typeof value).toBe('string');
  expect(Number.isFinite(Date.parse(value))).toBe(true);
}

function expectCreatedSupportDto(dto, requestId) {
  expect(Object.keys(dto).sort()).toEqual(['id', 'receivedAt', 'requestId', 'status']);
  expect(dto.id).toMatch(uuidPattern);
  expect(dto.requestId).toBe(requestId);
  expect(dto.status).toBe('received');
  expectIsoDate(dto.receivedAt);
}

function expectSupportCaseDto(dto, expected, { detail = false } = {}) {
  expect(Object.keys(dto).sort()).toEqual(
    detail
      ? ['accountId', 'content', 'evidence', 'id', 'legalInstructions', 'receivedAt', 'requestId', 'status']
      : ['accountId', 'content', 'id', 'receivedAt', 'requestId', 'status'],
  );
  expect(dto).toMatchObject({
    id: expected.id,
    requestId: expected.requestId,
    accountId: expected.accountId,
    status: 'received',
    content: expected.content,
    receivedAt: expected.receivedAt,
  });
  expectIsoDate(dto.receivedAt);
  if (detail) {
    expect(dto.evidence).toEqual([]);
    expect(dto.legalInstructions).toEqual([]);
  }
}

function expectSupportListDto(payload, { page, limit }, expectedCase) {
  expect(Object.keys(payload).sort()).toEqual(['data', 'meta']);
  expect(Array.isArray(payload.data)).toBe(true);
  expect(Object.keys(payload.meta).sort()).toEqual(['hasMore', 'limit', 'page']);
  expect(payload.meta).toEqual({ page, limit, hasMore: expect.any(Boolean) });
  if (expectedCase) {
    const matched = payload.data.find(item => item.id === expectedCase.id);
    expect(matched).toBeTruthy();
    expectSupportCaseDto(matched, expectedCase);
  }
}

function expectNoLeak(payload, sensitiveValues) {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
  for (const value of sensitiveValues) {
    expect(serialized).not.toContain(value);
  }
}

const extraContexts = [];

after(async () => {
  await Promise.all(extraContexts.map(context => context.close()));
});

async function createSettledClass(clock) {
  await deposit(Number(total), learner.id);
  const requestId = await create(launchedOfferings[0], 'Lớp học đã hoàn tất và quyết toán cuối để kiểm thử hỗ trợ sau quyết toán.');
  await approve(requestId);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  await expectBound(requestId);

  const { rows: windows } = await db.query(`
    SELECT lesson_id, opens_at, deadline_at, revision
    FROM tnm_private.lesson_completion_windows
    WHERE request_id = $1::uuid
    ORDER BY original_ordinal
  `, [requestId]);
  expect(windows).toHaveLength(4);

  for (const window of windows) {
    await clock.freeze(confirmFn, new Date(window.opens_at.getTime() + 1));
    const receipt = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
      operationId: randomUUID(),
      expectedRevision: window.revision,
      decision: 'approve',
      assessment: 'Buổi học hoàn thành đầy đủ nội dung theo thỏa thuận để đủ điều kiện quyết toán cuối.',
      tutorOnTime: true,
      tutorTaughtFullDuration: true,
    }, 200);
    expect(receipt.status).toBe('completed');
  }

  const closeoutAt = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
  await clock.freeze(closeoutFn, closeoutAt);
  expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1::uuid) AS marked', [requestId])).rows)
    .toEqual([{ marked: true }]);

  const settlementInstant = new Date(closeoutAt.getTime() + 24 * 3_600_000 + 1);
  await clock.freeze(settleFn, settlementInstant);
  let settlementTxId;
  await db.query(
    `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementInstant.toISOString()}'`,
  );
  try {
    settlementTxId = (await db.query('SELECT tnm_private.class_settlement_post_clean($1::uuid) AS id', [requestId])).rows[0].id;
  } finally {
    await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
  }
  expect(settlementTxId).toBeTruthy();

  return { requestId, settlementTxId, settlementInstant };
}

async function openUnauthorizedLearner() {
  const account = await seedAccount(db, 'learner', 'Học viên ngoài lớp hỗ trợ S5', 761);
  const context = await learner.context.browser().newContext({
    baseURL: live.origin,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  extraContexts.push(context);
  await context.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(`other-learner: ${error.message}`));
  const headers = await signIn(page, account, 'learner', '/requests');
  return { ...account, page, context, headers };
}

test('S5 support bridge: learner /appeals submit after settlement, owner read, forbidden unauthorized access, and /admin/appeals AdminSupportPanel', { timeout: 180_000 }, async () => {
  await prepare();
  const clock = createClockFreezer();
  const admin = await openAdmin();
  admin.page.on('pageerror', error => pageErrors.push(`admin: ${error.message}`));
  const otherLearner = await openUnauthorizedLearner();

  const supportContent = 'Đã quyết toán cuối nhưng cần Admin hỗ trợ đối chiếu biên bản xác nhận sau lớp học.';

  try {
    const { requestId: settledClassId, settlementInstant } = await createSettledClass(clock);
    await clock.freeze(supportCreateFn, new Date(settlementInstant.getTime() + 60_000));

    // 1. Signed-in learner opens /appeals -> UserSupportPanel, expands panel, submits for settled class
    await learner.page.goto('/appeals');
    const supportPanel = learner.page.getByTestId('user-support-panel');
    await expect(supportPanel).toBeVisible();
    await expect(supportPanel.getByRole('heading', { name: 'Hỗ trợ sau quyết toán', exact: true })).toBeVisible();
    await expect(supportPanel.locator('[role="alert"]')).toHaveCount(0);

    const lessonsResPromise = learner.page.waitForResponse(
      response => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/lessons'
        && new URL(response.url()).searchParams.get('page') === '1'
        && new URL(response.url()).searchParams.get('limit') === '20'
        && new URL(response.url()).searchParams.get('order') === 'desc',
      { timeout: 15_000 },
    );
    const initialSupportListPromise = learner.page.waitForResponse(
      response => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/post-settlement-support',
      { timeout: 15_000 },
    );
    await supportPanel.getByRole('button', { name: 'Mở hỗ trợ sau quyết toán', exact: true }).click();
    const [lessonsRes, initialSupportListRes] = await Promise.all([lessonsResPromise, initialSupportListPromise]);
    expect(lessonsRes.status()).toBe(200);
    expect(lessonsRes.headers()['cache-control']).toContain('no-store');
    expect(initialSupportListRes.status()).toBe(200);
    expect(initialSupportListRes.headers()['cache-control']).toContain('no-store');
    expectSupportListDto(await initialSupportListRes.json(), { page: 1, limit: 10 });

    await expect(supportPanel.getByRole('heading', { name: 'Tạo hồ sơ hỗ trợ mới', exact: true })).toBeVisible();
    await expect(supportPanel.locator(`select option[value="${settledClassId}"]`)).toBeAttached();
    await supportPanel.getByLabel('Lớp học liên quan').selectOption(settledClassId);
    await supportPanel.getByLabel('Nội dung yêu cầu hỗ trợ').fill(supportContent);

    const createResPromise = learner.page.waitForResponse(
      response => response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/post-settlement-support',
      { timeout: 15_000 },
    );
    const refreshListResPromise = learner.page.waitForResponse(
      response => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/post-settlement-support',
      { timeout: 15_000 },
    ).catch(error => ({ error }));
    const autoDetailResPromise = learner.page.waitForResponse(
      response => response.request().method() === 'GET'
        && /^\/api\/post-settlement-support\/[0-9a-f-]{36}$/i.test(new URL(response.url()).pathname),
      { timeout: 15_000 },
    ).catch(error => ({ error }));
    await supportPanel.getByRole('button', { name: 'Gửi hồ sơ hỗ trợ', exact: true }).click();
    const createRes = await createResPromise;
    const createdReceipt = await createRes.json().catch(() => null);
    expect(createRes.status(), `POST /api/post-settlement-support ${createdReceipt?.code || ''}`).toBe(201);
    expect(createRes.headers()['cache-control']).toContain('no-store');
    expectCreatedSupportDto(createdReceipt, settledClassId);

    const caseId = createdReceipt.id;
    const expectedCase = {
      id: caseId,
      requestId: settledClassId,
      accountId: learner.id,
      content: supportContent,
      receivedAt: createdReceipt.receivedAt,
    };
    const [refreshListRes, autoDetailRes] = await Promise.all([
      refreshListResPromise,
      autoDetailResPromise,
    ]);
    if (refreshListRes?.error) throw refreshListRes.error;
    if (autoDetailRes?.error) throw autoDetailRes.error;
    expect(refreshListRes.status()).toBe(200);
    expect(refreshListRes.headers()['cache-control']).toContain('no-store');
    expectSupportListDto(await refreshListRes.json(), { page: 1, limit: 10 }, expectedCase);
    expect(autoDetailRes.status()).toBe(200);
    expect(autoDetailRes.headers()['cache-control']).toContain('no-store');
    expect(new URL(autoDetailRes.url()).pathname).toBe(`/api/post-settlement-support/${caseId}`);
    expectSupportCaseDto(await autoDetailRes.json(), expectedCase, { detail: true });

    await expect(supportPanel).toContainText('Đã tiếp nhận hồ sơ hỗ trợ sau quyết toán.');
    const learnerCard = supportPanel.locator(`article[data-support-case-id="${caseId}"][data-support-request-id="${settledClassId}"]`);
    await expect(learnerCard).toBeVisible();
    await expect(learnerCard).toContainText('Đã tiếp nhận');
    await expect(learnerCard).toContainText(supportContent);

    const learnerDetailBox = supportPanel.getByTestId('user-support-detail');
    await expect(learnerDetailBox).toHaveAttribute('data-support-case-id', caseId);
    await expect(learnerDetailBox.getByRole('heading', { name: 'Chi tiết hồ sơ hỗ trợ', exact: true })).toBeVisible();
    await expect(learnerDetailBox).toContainText('Đã tiếp nhận');
    await expect(learnerDetailBox).toContainText(supportContent);

    // 2. Read detail & list as owner via API + reload /appeals persistence check
    const ownerList = await get(learner, '/api/post-settlement-support?page=1&limit=10&order=desc', 200);
    expectSupportListDto(ownerList, { page: 1, limit: 10 }, expectedCase);

    const ownerDetail = await get(learner, `/api/post-settlement-support/${caseId}`, 200);
    expectSupportCaseDto(ownerDetail, expectedCase, { detail: true });

    await learner.page.reload();
    const reloadedPanel = learner.page.getByTestId('user-support-panel');
    await expect(reloadedPanel).toBeVisible();
    await reloadedPanel.getByRole('button', { name: 'Mở hỗ trợ sau quyết toán', exact: true }).click();
    const reloadedCard = reloadedPanel.locator(`article[data-support-case-id="${caseId}"]`);
    await expect(reloadedCard).toBeVisible();
    const ownerDetailClickResPromise = responseFor(learner.page, 'GET', `/api/post-settlement-support/${caseId}`);
    await reloadedCard.getByRole('button', { name: 'Xem chi tiết', exact: true }).click();
    const ownerDetailClickRes = await ownerDetailClickResPromise;
    expect(ownerDetailClickRes.status()).toBe(200);
    expect(ownerDetailClickRes.headers()['cache-control']).toContain('no-store');
    expectSupportCaseDto(await ownerDetailClickRes.json(), expectedCase, { detail: true });
    await expect(reloadedPanel.getByTestId('user-support-detail')).toContainText(supportContent);

    // 3. Denied / unauthorized access checks (no credentials, non-owner learner, non-admin calling admin routes)
    const sensitiveValues = [caseId, settledClassId, learner.id, supportContent];
    const anonRes = await fetch(`${live.origin}/api/post-settlement-support/${caseId}`, { redirect: 'error' });
    expect(anonRes.status).toBe(401);
    const anonPayload = await anonRes.json();
    expect(anonPayload).toMatchObject({ statusCode: 401, code: 'AUTH_SESSION_INVALID' });
    expectNoLeak(anonPayload, sensitiveValues);

    const otherList = await get(otherLearner, '/api/post-settlement-support?page=1&limit=10&order=desc', 200);
    expectSupportListDto(otherList, { page: 1, limit: 10 });
    expect(otherList.data).toEqual([]);
    expectNoLeak(otherList, sensitiveValues);

    const otherDetail = await get(otherLearner, `/api/post-settlement-support/${caseId}`, 404);
    expect(otherDetail).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expectNoLeak(otherDetail, sensitiveValues);

    const otherCreate = await post(otherLearner, '/api/post-settlement-support', {
      operationId: randomUUID(),
      requestId: settledClassId,
      content: 'Tài khoản khác không thuộc lớp học không được phép gửi yêu cầu hỗ trợ.',
    }, 404);
    expect(otherCreate).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expectNoLeak(otherCreate, sensitiveValues);

    const learnerAdminList = await get(learner, '/api/admin/post-settlement-support?page=1&limit=20&order=desc', 403);
    expect(learnerAdminList).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expectNoLeak(learnerAdminList, sensitiveValues);

    const learnerAdminDetail = await get(learner, `/api/admin/post-settlement-support/${caseId}`, 403);
    expect(learnerAdminDetail).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expectNoLeak(learnerAdminDetail, sensitiveValues);

    const otherAdminDetail = await get(otherLearner, `/api/admin/post-settlement-support/${caseId}`, 403);
    expect(otherAdminDetail).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expectNoLeak(otherAdminDetail, sensitiveValues);

    // 4. Admin list + read via API and /admin/appeals AdminSupportPanel
    const adminList = await get(admin, '/api/admin/post-settlement-support?page=1&limit=20&order=desc', 200);
    expectSupportListDto(adminList, { page: 1, limit: 20 }, expectedCase);

    const adminDetail = await get(admin, `/api/admin/post-settlement-support/${caseId}`, 200);
    expectSupportCaseDto(adminDetail, expectedCase, { detail: true });

    const adminListResPromise = admin.page.waitForResponse(
      response => response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/admin/post-settlement-support',
      { timeout: 15_000 },
    ).catch(error => ({ error }));
    await admin.page.goto('/admin/appeals');

    const adminSupportRegion = admin.page.getByRole('region', { name: 'Danh sách hồ sơ hỗ trợ sau quyết toán' });
    await expect(
      adminSupportRegion.getByRole('heading', { name: 'Hỗ trợ & quyết định pháp lý sau quyết toán', exact: true }),
      'AdminSupportPanel must be rendered on /admin/appeals',
    ).toBeVisible({ timeout: 10_000 });
    const adminListRes = await adminListResPromise;
    if (adminListRes?.error) throw adminListRes.error;
    expect(adminListRes.status()).toBe(200);
    expect(adminListRes.headers()['cache-control']).toContain('no-store');
    expectSupportListDto(await adminListRes.json(), { page: 1, limit: 20 }, expectedCase);

    const adminRow = adminSupportRegion.locator(`tr[data-case-id="${caseId}"]`);
    await expect(adminRow).toBeVisible();
    await expect(adminRow).toContainText(settledClassId);
    await expect(adminRow).toContainText(supportContent);
    await expect(adminRow).toContainText('Đã tiếp nhận');

    const adminDetailResPromise = responseFor(admin.page, 'GET', `/api/admin/post-settlement-support/${caseId}`);
    await adminRow.getByRole('button', { name: 'Xem chi tiết', exact: true }).click();
    const adminDetailRes = await adminDetailResPromise;
    expect(adminDetailRes.status()).toBe(200);
    expect(adminDetailRes.headers()['cache-control']).toContain('no-store');
    expectSupportCaseDto(await adminDetailRes.json(), expectedCase, { detail: true });

    const adminDetailRegion = admin.page.getByRole('region', { name: 'Chi tiết hồ sơ hỗ trợ sau quyết toán' });
    await expect(adminDetailRegion).toHaveAttribute('data-selected-case-id', caseId);
    await expect(adminDetailRegion.getByRole('heading', { name: 'Chi tiết hồ sơ hỗ trợ', exact: true })).toBeVisible();
    await expect(adminDetailRegion).toContainText(caseId);
    await expect(adminDetailRegion).toContainText(settledClassId);
    await expect(adminDetailRegion).toContainText(learner.id);
    await expect(adminDetailRegion).toContainText('Đã tiếp nhận');
    await expect(adminDetailRegion).toContainText(supportContent);

    expect(pageErrors).toEqual([]);
  } finally {
    await clock.restore();
    await admin.context.close();
  }
});
