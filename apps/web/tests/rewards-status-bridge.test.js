import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { build, preview } from 'vite';

const tutorId = '55555555-5555-4555-8555-555555555555';
const accountContext = '66666666-6666-4666-8666-666666666666';
const qualifiedCycleId = '77777777-7777-4777-8777-777777777777';
const postedCycleId = '88888888-8888-4888-8888-888888888888';
const blockedCycleId = '99999999-9999-4999-8999-999999999999';
const pendingCycleId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ledgerTransactionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const qualifiedAt = '2026-12-01T00:00:00.000Z';
const nextReviewAt = '2027-03-01T00:00:00.000Z';
const closedAt = '2026-12-02T00:00:00.000Z';

const accumulatingStatus = {
  tutorAccountId: tutorId,
  policy: { requiredQualifiedWeeks: 48, reviewSchedule: 'quarterly' },
  pool: {
    totalQualifiedWeeks: 24,
    eligibleQualifiedWeeks: 24,
    availableQualifiedWeeks: 24,
    reservedQualifiedWeeks: 0,
    consumedQualifiedWeeks: 0,
  },
  cycle: null,
  recentCycles: [],
};

const rankBlockedStatus = {
  ...accumulatingStatus,
  pool: {
    totalQualifiedWeeks: 48,
    eligibleQualifiedWeeks: 48,
    availableQualifiedWeeks: 48,
    reservedQualifiedWeeks: 0,
    consumedQualifiedWeeks: 0,
  },
  cycle: {
    cycleId: qualifiedCycleId,
    status: 'unqualified',
    statusReason: 'rank_not_eligible',
    qualifiedAt: null,
    nextReviewAt: null,
    closedAt: null,
    result: null,
  },
};

const qualifiedStatus = {
  tutorAccountId: tutorId,
  policy: { requiredQualifiedWeeks: 48, reviewSchedule: 'quarterly' },
  pool: {
    totalQualifiedWeeks: 48,
    eligibleQualifiedWeeks: 48,
    availableQualifiedWeeks: 0,
    reservedQualifiedWeeks: 48,
    consumedQualifiedWeeks: 0,
  },
  cycle: {
    cycleId: qualifiedCycleId,
    status: 'qualified',
    statusReason: 'awaiting_review_window',
    qualifiedAt,
    nextReviewAt,
    closedAt: null,
    result: null,
  },
  recentCycles: [
    { cycleId: postedCycleId, status: 'completed', qualifiedAt, nextReviewAt, closedAt },
    { cycleId: blockedCycleId, status: 'blocked', statusReason: 'source_reconciliation_required', qualifiedAt, nextReviewAt, closedAt: null },
    { cycleId: pendingCycleId, status: 'pending', statusReason: 'awaiting_review_window', qualifiedAt, nextReviewAt, closedAt: null },
  ],
};

const postedCycleDetail = {
  cycleId: postedCycleId,
  status: 'completed',
  qualifiedAt,
  nextReviewAt,
  closedAt,
  result: {
    currency: 'VND',
    rateBps: 3000,
    feeHundredths: '10000000',
    rewardHundredths: '3000000',
    donationHundredths: '2000000',
    retainedHundredths: '5000000',
  },
  reconciliation: {
    resolution: 'sandbox_internal_credit',
    netHundredths: '3000000',
    ledgerTransactionId,
  },
};

test('Tutor rewards bridge keeps qualified weeks separate from posted money and exposes read-only cycle status', { timeout: 120_000 }, async () => {
  const tempPrefix = join(resolve(tmpdir()), 'tnm-rewards-status-bridge-');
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
    const apiCalls = [];
    const rewardsCalls = [];
    let statusPayload = accumulatingStatus;
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      const call = {
        method: request.method(),
        path: url.pathname,
        search: url.search,
        headers: request.headers(),
        body: request.postData(),
      };
      apiCalls.push(call);

      if (url.pathname === '/api/auth/me') {
        const user = { id: tutorId, role: 'tutor', status: 'active', display_name: 'Gia sư QA' };
        return route.fulfill({ json: { user, context: { accountId: tutorId, context: accountContext } } });
      }
      if (url.pathname === '/api/auth/csrf/session') return route.fulfill({ json: { csrfToken: 'rewards-status-test-csrf' } });
      if (url.pathname === '/api/auth/refresh') return route.fulfill({ status: 401, json: { code: 'AUTH_SESSION_INVALID' } });
      if (url.pathname === '/api/auth/realtime') return route.fulfill({ status: 204 });
      if (url.pathname === '/api/users/me/profile') return route.fulfill({ json: { id: tutorId, role: 'tutor' } });
      if (url.pathname === '/api/tutors/me/profile') {
        return route.fulfill({ json: { id: tutorId, moderation_status: 'approved', tutor_subjects: [], tutor_levels: [], tutor_formats: [] } });
      }

      if (url.pathname === '/api/tutor/rewards') {
        rewardsCalls.push(call);
        if (request.method() !== 'GET') return route.fulfill({ status: 405 });
        return route.fulfill({ json: statusPayload });
      }
      if (url.pathname === `/api/tutor/rewards/cycles/${postedCycleId}`) {
        if (request.method() !== 'GET') return route.fulfill({ status: 405 });
        return route.fulfill({ json: postedCycleDetail });
      }

      return route.fulfill({ json: { data: [], meta: { page: 1, limit: 20, hasMore: false } } });
    });

    await page.goto('/tutor/rewards');
    const rewardsRoot = page.locator('.trw-page');
    const poolSection = page.locator('section[aria-labelledby="trw-live-pool-heading"]');
    const currentCycleSection = page.locator('section[aria-label="Chu kỳ xét thưởng gần nhất"]');
    await expect(rewardsRoot).toHaveAttribute('data-tutor-account-id', tutorId);
    await expect(rewardsRoot.locator('h1')).toHaveText('Kỳ xét thưởng 48 tuần đạt chuẩn');
    await expect(poolSection.getByText('24 / 48 tuần', { exact: true })).toBeVisible();
    await expect(poolSection.locator('dt').filter({ hasText: 'Tổng tuần đạt chuẩn' }).locator('xpath=following-sibling::dd')).toHaveText('24 tuần');
    await expect(currentCycleSection.getByText('Chưa có chu kỳ xét thưởng nào cho tài khoản của bạn.')).toBeVisible();

    statusPayload = rankBlockedStatus;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(poolSection.locator('dt').filter({ hasText: 'Tổng tuần đạt chuẩn' }).locator('xpath=following-sibling::dd')).toHaveText('48 tuần');
    await expect(currentCycleSection.locator('[data-cycle-status="unqualified"]')).toHaveText('Chưa đạt điều kiện');
    await expect(currentCycleSection.getByText('Chưa đạt danh hiệu áp dụng cho chu kỳ xét thưởng.')).toBeVisible();
    await expect(currentCycleSection.getByText('Chu kỳ này chưa có kết quả quyết toán tài chính.')).toBeVisible();

    statusPayload = qualifiedStatus;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(currentCycleSection.locator('[data-cycle-status="qualified"]')).toHaveText('Đã đạt điều kiện');
    await expect(currentCycleSection.getByText('Chu kỳ này chưa có kết quả quyết toán tài chính.')).toBeVisible();
    const historySection = page.locator('section[aria-labelledby="trw-live-history-heading"]');
    await expect(historySection.getByText('Đang chờ xử lý', { exact: true })).toBeVisible();
    await expect(historySection.getByText('Đang tạm giữ để đối soát', { exact: true })).toBeVisible();
    await expect(historySection.getByText('Đã hoàn tất', { exact: true })).toBeVisible();

    const postedCycleHeading = historySection.locator('strong').filter({ hasText: new RegExp(`^${postedCycleId}$`) });
    const postedCycleRow = postedCycleHeading.locator('xpath=ancestor::div[button][1]');
    await postedCycleRow.getByRole('button', { name: 'Xem chi tiết', exact: true }).click();
    const postedDetail = rewardsRoot.locator(`[data-cycle-id="${postedCycleId}"]`);
    await expect(postedDetail.locator('[data-cycle-status="completed"]')).toHaveText('Đã hoàn tất');
    await expect(postedDetail.getByText('Đã ghi nhận khoản thưởng', { exact: true })).toBeVisible();
    await expect(postedDetail.locator('dt').filter({ hasText: 'Thưởng gia sư (T)' }).locator('xpath=following-sibling::dd')).toHaveText('30.000 đ');

    await expect(rewardsRoot.getByRole('button', { name: /chi trả|giải ngân|rút tiền|nhận thưởng|phát thưởng/i })).toHaveCount(0);
    assert.ok(rewardsCalls.length >= 3, 'API-mode Tutor route must load status from the rewards endpoint');
    assert.ok(rewardsCalls.every(call => call.method === 'GET' && call.search === '' && call.body === null));
    assert.ok(rewardsCalls.every(call => call.headers['x-account-id'] === tutorId));
    assert.ok(rewardsCalls.every(call => call.headers['x-account-context'] === accountContext));
    assert.equal(apiCalls.some(call => call.path === '/api/admin/tutor-rewards'), false);
    assert.equal(apiCalls.some(call => call.path.startsWith('/api/tutor/rewards') && call.method !== 'GET'), false);
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser?.close();
    await server?.close();
    if (safeTempDir) await rm(outDir, { recursive: true, force: true });
  }
});
