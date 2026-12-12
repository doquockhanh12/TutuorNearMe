import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, describe, test } from 'node:test';
import { expect } from '@playwright/test';
import { available, db, learner, live, post, responseFor, tutor } from './s2-learner-direct-fixture.mjs';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';

const extraContexts = [];
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function toHundredths(value) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  assert.ok(match, `Invalid exact money value: ${text}`);
  const [, sign, whole, fraction = ''] = match;
  const scaled = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return sign === '-' ? -scaled : scaled;
}

const formatVnd = minor => `${BigInt(minor).toLocaleString('vi-VN')} đ`;

async function getJson(actor, path, expectedStatus = 200) {
  const response = await actor.page.request.get(path, { headers: actor.headers });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  expect(response.status(), `GET ${path} -> ${body?.code || response.status()}`).toBe(expectedStatus);
  return body;
}

async function csrfTokenFor(actor) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  assert.equal(typeof csrfToken, 'string');
  return csrfToken;
}

async function postRaw(actor, path, data, csrfToken) {
  const token = csrfToken ?? await csrfTokenFor(actor);
  const response = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': token },
    data,
  });
  const text = await response.text();
  return { status: response.status(), body: text ? JSON.parse(text) : null };
}

async function ledgerSnapshot(userId = learner.id) {
  const { rows: [balance] } = await db.query(
    `SELECT coalesce(sum(e.amount_minor), 0)::text AS minor,
            coalesce(sum(e.amount_exact), 0)::text AS exact
     FROM public.financial_accounts a
     JOIN public.ledger_entries e ON e.financial_account_id = a.id
     JOIN public.ledger_transactions t ON t.id = e.transaction_id AND t.status = 'posted'
     WHERE a.owner_user_id = $1 AND a.account_type = 'user_available' AND a.currency = 'VND'`,
    [userId],
  );
  const { rows: unbalanced } = await db.query(
    `SELECT t.id, sum(e.amount_minor)::text AS net_minor, sum(e.amount_exact)::text AS net_exact
     FROM public.ledger_transactions t
     JOIN public.ledger_entries e ON e.transaction_id = t.id
     WHERE t.status = 'posted'
       AND EXISTS (
         SELECT 1 FROM public.ledger_entries ue
         JOIN public.financial_accounts ua ON ua.id = ue.financial_account_id
         WHERE ue.transaction_id = t.id AND ua.owner_user_id = $1
       )
     GROUP BY t.id
     HAVING sum(e.amount_minor) <> 0 OR sum(e.amount_exact) <> 0`,
    [userId],
  );
  return { minor: balance.minor, exact: balance.exact, unbalanced };
}

async function assertWalletMatchesLedger(actor, expectedMinor) {
  const expected = BigInt(expectedMinor);
  expect(BigInt(await available())).toBe(expected);
  const ledger = await ledgerSnapshot(actor.id);
  expect(BigInt(ledger.minor)).toBe(expected);
  expect(toHundredths(ledger.exact)).toBe(expected * 100n);
  expect(ledger.unbalanced).toEqual([]);

  const wallet = await getJson(actor, '/api/wallet/me', 200);
  expect(wallet.balance_source).toBe('posted_ledger');
  expect(wallet.other_balances).toBe('staging_sandbox_only');
  expect(wallet.sandbox).toMatchObject({
    enabled: true,
    provider: 'staging_sandbox',
  });
  expect(wallet.topup?.enabled).not.toBe(true);
  const vnd = wallet.data.find(row => row.currency === 'VND' && row.account_type === 'user_available');
  assert.ok(vnd, 'Expected user_available VND balance row');
  expect(BigInt(vnd.balance_minor)).toBe(expected);
  expect(toHundredths(vnd.balance_exact)).toBe(expected * 100n);
  return wallet;
}

describe('[API-101, API-102, API-264, API-265, API-266][FIN-01, FIN-04, FIN-05, FIN-06, FIN-07, FIN-24] S4 wallet deposits, status, and recovery', () => {
  after(async () => {
    await Promise.all(extraContexts.map(context => context.close()));
  });

  test('[API-101, API-102, API-265, API-266][FIN-01, FIN-04, FIN-07] UI /learner/wallet staging sandbox topup via /process, list/detail, history, amountExact, independent ledger, and reload consistency', async () => {
    const startMinor = BigInt(await available());
    const depositMinor = 250000n;
    const expectedMinor = startMinor + depositMinor;

    const initialWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.goto('/learner/wallet');
    expect((await initialWalletPromise).status()).toBe(200);
    await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
    await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(learner.page.getByText('Đang tải giao dịch…')).toBeHidden();

    // Local staging sandbox only: never switch to real PayOS checkout.
    await expect(learner.page.getByRole('heading', { name: 'Nạp tiền qua payOS' })).toHaveCount(0);
    await expect(learner.page.locator('a[href*="pay.payos.vn"]')).toHaveCount(0);
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(formatVnd(startMinor));

    await learner.page.getByTitle('Nạp tiền vào ví').click();
    const depositForm = learner.page.getByRole('form', { name: 'Nạp tiền sandbox' });
    await expect(depositForm).toBeVisible();
    await depositForm.getByLabel(/Số tiền VND/).fill(depositMinor.toString());

    const createIntentPromise = responseFor(learner.page, 'POST', '/api/payments/intents');
    const processPromise = learner.page.waitForResponse(response =>
      response.request().method() === 'POST' && /^\/api\/payments\/[^/]+\/process$/.test(new URL(response.url()).pathname));
    const refreshedWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');

    await depositForm.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true }).click();

    const createResponse = await createIntentPromise;
    expect(createResponse.status()).toBe(201);
    const createdIntent = await createResponse.json();
    expect(createdIntent).toMatchObject({
      kind: 'deposit',
      status: 'pending',
      amountMinor: depositMinor.toString(),
      currency: 'VND',
      sandbox: true,
    });
    expect(createdIntent.id).toMatch(uuidV4);

    const processResponse = await processPromise;
    expect(processResponse.status()).toBe(201);
    const processedIntent = await processResponse.json();
    expect(processedIntent).toMatchObject({
      id: createdIntent.id,
      kind: 'deposit',
      status: 'succeeded',
      amountMinor: depositMinor.toString(),
      currency: 'VND',
      sandbox: true,
    });
    expect((await refreshedWalletPromise).status()).toBe(200);

    await expect(learner.page.locator('.wallet-sandbox [role="status"]').first()).toContainText('Đã nạp');
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(formatVnd(expectedMinor));

    // Payment intents list tab & status filter
    const listPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
    await learner.page.getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
    const listResponse = await listPromise;
    expect(listResponse.status()).toBe(200);
    const listPayload = await listResponse.json();
    expect(listPayload.meta).toMatchObject({ page: 1, limit: 20 });
    expect(listPayload.data.some(row => row.id === createdIntent.id && row.status === 'succeeded' && row.amountMinor === depositMinor.toString())).toBe(true);

    const intentRow = learner.page.locator('tr', { hasText: createdIntent.id });
    await expect(intentRow).toContainText(formatVnd(depositMinor));
    await expect(intentRow).toContainText('Đã nạp');
    await expect(intentRow.getByRole('button', { name: 'Hoàn tiền sandbox', exact: true })).toBeVisible();

    const failedListPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
    await learner.page.getByLabel('Lọc trạng thái').selectOption('failed');
    expect((await failedListPromise).status()).toBe(200);
    await expect(intentRow).toHaveCount(0);

    const succeededListPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
    await learner.page.getByLabel('Lọc trạng thái').selectOption('succeeded');
    expect((await succeededListPromise).status()).toBe(200);
    await expect(intentRow).toBeVisible();

    // Direct detail endpoint
    const detailPayload = await getJson(learner, `/api/payments/${createdIntent.id}`, 200);
    expect(detailPayload).toMatchObject({
      id: createdIntent.id,
      kind: 'deposit',
      status: 'succeeded',
      amountMinor: depositMinor.toString(),
      currency: 'VND',
      sandbox: true,
    });

    // Wallet ledger history UI + transaction detail + amount_exact + summary
    const historyPromise = responseFor(learner.page, 'GET', '/api/wallet/me/transactions');
    await learner.page.locator('.wallet-tabs').getByRole('button', { name: 'Nạp tiền', exact: true }).click();
    const historyResponse = await historyPromise;
    expect(historyResponse.status()).toBe(200);
    const historyJson = await historyResponse.json();
    const depositTx = historyJson.data.find(row => row.transaction_type === 'deposit' && row.amount_minor === depositMinor.toString());
    assert.ok(depositTx, 'Expected posted deposit transaction in /api/wallet/me/transactions');
    expect(depositTx.status).toBe('posted');
    expect(toHundredths(depositTx.amount_exact)).toBe(depositMinor * 100n);
    const depositMonthTotal = (historyJson.summary?.depositMonths || []).reduce(
      (sum, month) => sum + toHundredths(month.amount_exact ?? month.amount),
      0n,
    );
    expect(depositMonthTotal >= depositMinor * 100n).toBe(true);

    const txRow = learner.page.locator('.wallet-table tbody tr', { hasText: depositTx.transaction_id.slice(0, 8) });
    await expect(txRow).toContainText(`+${formatVnd(depositMinor)}`);

    const txDetailPromise = responseFor(learner.page, 'GET', `/api/wallet/me/transactions/${depositTx.transaction_id}`);
    await txRow.getByRole('button', { name: new RegExp(`^Xem ${depositTx.transaction_id.slice(0, 8)}`) }).click();
    const txDetailResponse = await txDetailPromise;
    expect(txDetailResponse.status()).toBe(200);
    const txDetailJson = await txDetailResponse.json();
    expect(txDetailJson).toMatchObject({
      id: depositTx.transaction_id,
      transaction_type: 'deposit',
      currency: 'VND',
      amount_minor: depositMinor.toString(),
    });
    expect(toHundredths(txDetailJson.amount_exact)).toBe(depositMinor * 100n);

    const detailRegion = learner.page.getByRole('region', { name: 'Chi tiết giao dịch ví' });
    await expect(detailRegion).toContainText(depositTx.transaction_id);
    await expect(detailRegion).toContainText('deposit');
    await expect(detailRegion).toContainText(formatVnd(depositMinor));
    await detailRegion.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();

    await assertWalletMatchesLedger(learner, expectedMinor);

    // Reload consistency
    const reloadWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.reload();
    expect((await reloadWalletPromise).status()).toBe(200);
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(formatVnd(expectedMinor));
    const reloadIntentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
    await learner.page.getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
    expect((await reloadIntentsPromise).status()).toBe(200);
    await expect(learner.page.locator('tr', { hasText: createdIntent.id })).toContainText('Đã nạp');
  });

  test('[API-101, API-264, API-265, API-266][FIN-01, FIN-05, FIN-06] UI lost-response recovery via Xử lý sandbox and sandbox refund-request ledger reversal', async () => {
    const startMinor = BigInt(await available());
    const depositMinor = 60000n;
    const fundedMinor = startMinor + depositMinor;
    const processPattern = '**/api/payments/*/process';
    let failedOnce = false;

    await learner.page.goto('/learner/wallet');
    await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    const initialIntentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
    await learner.page.getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
    expect((await initialIntentsPromise).status()).toBe(200);

    let pendingId;
    await learner.page.route(processPattern, async route => {
      if (!failedOnce && route.request().method() === 'POST') {
        failedOnce = true;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'SANDBOX_PROVIDER_DELIVERY_PENDING',
            message: 'Provider result is not confirmed; retry processing safely',
          }),
        });
        return;
      }
      await route.fallback();
    });

    try {
      await learner.page.getByTitle('Nạp tiền vào ví').click();
      const form = learner.page.getByRole('form', { name: 'Nạp tiền sandbox' });
      await form.getByLabel(/Số tiền VND/).fill(depositMinor.toString());

      const createIntentPromise = responseFor(learner.page, 'POST', '/api/payments/intents');
      const refreshIntentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
      await form.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true }).click();

      const createRes = await createIntentPromise;
      expect(createRes.status()).toBe(201);
      const created = await createRes.json();
      pendingId = created.id;
      expect(created.status).toBe('pending');
      expect((await refreshIntentsPromise).status()).toBe(200);

      await expect(learner.page.locator('.wallet-sandbox [role="alert"]')).toContainText('Chưa xác nhận được kết quả');
      // Pending deposit must never credit wallet or ledger before /process succeeds.
      expect(BigInt(await available())).toBe(startMinor);
      await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(formatVnd(startMinor));
    } finally {
      await learner.page.unroute(processPattern);
    }

    const row = learner.page.locator('tr', { hasText: pendingId });
    await expect(row).toContainText('Đang chờ');
    const retryProcessPromise = responseFor(learner.page, 'POST', `/api/payments/${pendingId}/process`);
    const retryWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
    await row.getByRole('button', { name: 'Xử lý sandbox', exact: true }).click();
    expect((await retryProcessPromise).status()).toBe(201);
    expect((await retryWalletPromise).status()).toBe(200);

    await expect(row).toContainText('Đã nạp');
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(formatVnd(fundedMinor));
    await assertWalletMatchesLedger(learner, fundedMinor);

    // Refund the succeeded sandbox deposit via UI
    await row.getByRole('button', { name: 'Hoàn tiền sandbox', exact: true }).click();
    const refundForm = learner.page.getByRole('form', { name: 'Yêu cầu hoàn tiền sandbox' });
    await expect(refundForm).toBeVisible();
    await refundForm.getByLabel('Lý do').fill('Hoan tien nap sandbox kiem tra doi soat');

    const refundPromise = responseFor(learner.page, 'POST', `/api/payments/${pendingId}/refund-request`);
    const postRefundWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
    await refundForm.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true }).click();

    const refundResponse = await refundPromise;
    expect(refundResponse.status()).toBe(201);
    const refundBody = await refundResponse.json();
    expect(refundBody).toMatchObject({ id: pendingId, status: 'refunded', amountMinor: depositMinor.toString() });
    expect((await postRefundWalletPromise).status()).toBe(200);

    await expect(row).toContainText('Đã hoàn');
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toHaveText(formatVnd(startMinor));
    await assertWalletMatchesLedger(learner, startMinor);

    const refunds = await getJson(learner, '/api/wallet/me/transactions?category=refunds&limit=20', 200);
    const refundTx = refunds.data.find(item => item.transaction_type === 'refund' && item.amount_minor === `-${depositMinor}`);
    assert.ok(refundTx, 'Expected posted negative refund entry in wallet history');
    expect(toHundredths(refundTx.amount_exact)).toBe(-depositMinor * 100n);
  });

  test('[API-101, API-102, API-264, API-266][FIN-05, FIN-06, FIN-07] API idempotency, lost-response retry without double credit, and operationId payload conflict', async () => {
    const startMinor = BigInt(await available());
    const amountMinor = '120000';
    const intentOp = randomUUID();

    const first = await post(learner, '/api/payments/intents', { operationId: intentOp, amountMinor, currency: 'VND' }, 201);
    expect(first).toMatchObject({ kind: 'deposit', status: 'pending', amountMinor, currency: 'VND', sandbox: true });

    // Lost response replay with identical operationId and payload returns the same operation.
    const replay = await post(learner, '/api/payments/intents', { operationId: intentOp, amountMinor, currency: 'VND' }, 201);
    expect(replay).toEqual(first);

    // Same operationId with altered payload must be rejected.
    const conflict = await postRaw(learner, '/api/payments/intents', { operationId: intentOp, amountMinor: '125000', currency: 'VND' });
    expect(conflict.status).toBe(409);
    expect(BigInt(await available())).toBe(startMinor);

    // Process once, then retry process (both fresh and repeated operationId) without double-crediting.
    const processOp = randomUUID();
    const processed = await post(learner, `/api/payments/${first.id}/process`, { operationId: processOp }, 201);
    expect(processed).toMatchObject({ id: first.id, status: 'succeeded', amountMinor, currency: 'VND', sandbox: true });

    const retrySameOp = await post(learner, `/api/payments/${first.id}/process`, { operationId: processOp }, 201);
    const retryFreshOp = await post(learner, `/api/payments/${first.id}/process`, { operationId: randomUUID() }, 201);
    expect(retrySameOp).toMatchObject({ id: first.id, status: 'succeeded', amountMinor });
    expect(retryFreshOp).toMatchObject({ id: first.id, status: 'succeeded', amountMinor });
    await assertWalletMatchesLedger(learner, startMinor + 120000n);

    // Refund idempotency and double-refund rejection
    const refundOp = randomUUID();
    const refundReason = 'Hoan tien kiem tra idempotency hop le';
    const refunded = await post(learner, `/api/payments/${first.id}/refund-request`, { operationId: refundOp, reason: refundReason }, 201);
    expect(refunded).toMatchObject({ id: first.id, status: 'refunded', amountMinor });

    const refundReplay = await post(learner, `/api/payments/${first.id}/refund-request`, { operationId: refundOp, reason: refundReason }, 201);
    expect(refundReplay).toEqual(refunded);
    await assertWalletMatchesLedger(learner, startMinor);

    const doubleRefund = await postRaw(learner, `/api/payments/${first.id}/refund-request`, { operationId: randomUUID(), reason: refundReason });
    expect(doubleRefund.status).toBe(409);
    expect(doubleRefund.body?.code).toBe('FINANCIAL_STATE_CONFLICT');
    await assertWalletMatchesLedger(learner, startMinor);
  });

  test('[API-101, API-102, API-264, API-265, API-266][FIN-04, FIN-05] API input, state, and query rejections leave ledger unchanged', async () => {
    const startMinor = BigInt(await available());

    for (const badBody of [
      { operationId: randomUUID(), amountMinor: '0', currency: 'VND' },
      { operationId: randomUUID(), amountMinor: '50000', currency: 'USD' },
      { operationId: '11111111-1111-1111-1111-111111111111', amountMinor: '50000', currency: 'VND' },
      { operationId: randomUUID(), amountMinor: '50000', currency: 'VND', sandbox: false },
    ]) {
      const res = await postRaw(learner, '/api/payments/intents', badBody);
      expect(res.status).toBe(400);
    }

    await getJson(learner, '/api/payments/intents?status=unknown', 400);
    await getJson(learner, '/api/payments/intents?limit=51', 400);
    await getJson(learner, '/api/payments/not-a-uuid', 400);
    await getJson(learner, `/api/payments/${randomUUID()}?unexpected=1`, 400);
    await getJson(learner, `/api/payments/${randomUUID()}`, 404);

    // Valid pending deposit cannot be refunded before settlement, and rejects short reason / unknown query.
    const pending = await post(learner, '/api/payments/intents', { operationId: randomUUID(), amountMinor: '70000', currency: 'VND' }, 201);
    expect(pending.status).toBe('pending');

    const badProcessQuery = await postRaw(learner, `/api/payments/${pending.id}/process?extra=1`, { operationId: randomUUID() });
    expect(badProcessQuery.status).toBe(400);

    const shortReason = await postRaw(learner, `/api/payments/${pending.id}/refund-request`, { operationId: randomUUID(), reason: 'ngan' });
    expect(shortReason.status).toBe(400);

    const pendingRefund = await postRaw(learner, `/api/payments/${pending.id}/refund-request`, {
      operationId: randomUUID(),
      reason: 'Thu hoan tien khi giao dich dang cho',
    });
    expect(pendingRefund.status).toBe(409);
    expect(pendingRefund.body?.code).toBe('FINANCIAL_STATE_CONFLICT');

    expect(BigInt(await available())).toBe(startMinor);
  });

  test('[API-101, API-264, API-266][FIN-04, FIN-05, FIN-06] Concurrency: parallel intent creation, parallel /process, and parallel /refund-request preserve single-post ledger parity', async () => {
    const startMinor = BigInt(await available());
    const token = await csrfTokenFor(learner);
    const sharedOp = randomUUID();
    const amountMinor = '80000';

    const parallelCreates = await Promise.all([
      postRaw(learner, '/api/payments/intents', { operationId: sharedOp, amountMinor, currency: 'VND' }, token),
      postRaw(learner, '/api/payments/intents', { operationId: sharedOp, amountMinor, currency: 'VND' }, token),
      postRaw(learner, '/api/payments/intents', { operationId: sharedOp, amountMinor, currency: 'VND' }, token),
    ]);
    for (const res of parallelCreates) {
      expect(res.status).toBe(201);
      expect(res.body.id).toBe(parallelCreates[0].body.id);
      expect(res.body.status).toBe('pending');
    }
    const intentId = parallelCreates[0].body.id;

    const listCheck = await getJson(learner, '/api/payments/intents?status=pending&limit=50', 200);
    expect(listCheck.data.filter(row => row.id === intentId)).toHaveLength(1);

    // Concurrent /process calls must credit the ledger at most once.
    const parallelProcesses = await Promise.all([
      postRaw(learner, `/api/payments/${intentId}/process`, { operationId: randomUUID() }, token),
      postRaw(learner, `/api/payments/${intentId}/process`, { operationId: randomUUID() }, token),
      postRaw(learner, `/api/payments/${intentId}/process`, { operationId: randomUUID() }, token),
    ]);
    for (const res of parallelProcesses) {
      expect([201, 409, 503]).toContain(res.status);
    }
    expect(parallelProcesses.some(res => res.status === 201 && res.body?.status === 'succeeded')).toBe(true);
    expect((await getJson(learner, `/api/payments/${intentId}`, 200)).status).toBe('succeeded');
    await assertWalletMatchesLedger(learner, startMinor + 80000n);

    // Concurrent /refund-request calls with distinct operationIds must refund exactly once.
    const parallelRefunds = await Promise.all([
      postRaw(learner, `/api/payments/${intentId}/refund-request`, { operationId: randomUUID(), reason: 'Hoan tien song song lan thu nhat' }, token),
      postRaw(learner, `/api/payments/${intentId}/refund-request`, { operationId: randomUUID(), reason: 'Hoan tien song song lan thu hai' }, token),
    ]);
    const refundStatuses = parallelRefunds.map(res => res.status).sort((a, b) => a - b);
    expect(refundStatuses).toEqual([201, 409]);
    expect((await getJson(learner, `/api/payments/${intentId}`, 200)).status).toBe('refunded');
    await assertWalletMatchesLedger(learner, startMinor);
  });

  test('[API-101, API-102, API-264, API-265, API-266][FIN-01, FIN-24] Ownership, sandbox eligibility, and role boundaries across unauthenticated, ineligible learner, second learner, and tutor', async () => {
    const startMinor = BigInt(await available());
    const pendingDeposit = await post(learner, '/api/payments/intents', { operationId: randomUUID(), amountMinor: '45000', currency: 'VND' }, 201);
    const succeededDeposit = await post(learner, '/api/payments/intents', { operationId: randomUUID(), amountMinor: '55000', currency: 'VND' }, 201);
    await post(learner, `/api/payments/${succeededDeposit.id}/process`, { operationId: randomUUID() }, 201);
    const expectedLearnerMinor = startMinor + 55000n;

    // 1. Unauthenticated callers must get 401 across all 5 endpoints.
    for (const [method, path, body] of [
      ['GET', '/api/payments/intents'],
      ['POST', '/api/payments/intents', { operationId: randomUUID(), amountMinor: '10000', currency: 'VND' }],
      ['GET', `/api/payments/${succeededDeposit.id}`],
      ['POST', `/api/payments/${pendingDeposit.id}/process`, { operationId: randomUUID() }],
      ['POST', `/api/payments/${succeededDeposit.id}/refund-request`, { operationId: randomUUID(), reason: 'Unauthenticated refund check' }],
    ]) {
      const response = await fetch(new URL(path, live.origin), {
        method,
        headers: body ? { 'Content-Type': 'application/json', Origin: live.origin } : {},
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      expect(response.status, `Unauth ${method} ${path}`).toBe(401);
    }

    // 2. Tutor role cannot invoke learner-only refund-request (403) and cannot read/process learner's intents (404).
    const tutorRefund = await postRaw(tutor, `/api/payments/${succeededDeposit.id}/refund-request`, {
      operationId: randomUUID(),
      reason: 'Tutor khong duoc phep hoan tien',
    });
    expect(tutorRefund.status).toBe(403);
    await getJson(tutor, `/api/payments/${succeededDeposit.id}`, 404);
    expect((await postRaw(tutor, `/api/payments/${pendingDeposit.id}/process`, { operationId: randomUUID() })).status).toBe(404);
    const tutorList = await getJson(tutor, '/api/payments/intents', 200);
    expect(tutorList.data.some(row => [pendingDeposit.id, succeededDeposit.id].includes(row.id))).toBe(false);

    // 3. Second learner: ineligible before wallet_sandbox_users grant (403), then isolated from learner's intents (404).
    const account2 = await seedAccount(db, 'learner', 'Học viên thứ hai thử ví', 660);
    const context2 = await learner.context.browser().newContext({
      baseURL: live.origin,
      viewport: { width: 1440, height: 900 },
      timezoneId: 'Asia/Ho_Chi_Minh',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    extraContexts.push(context2);
    await context2.route('**/*', route =>
      new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
    const page2 = await context2.newPage();
    const headers2 = await signIn(page2, account2, 'learner', '/requests');
    // Stop the SPA's background token refresh before exercising direct API calls.
    await page2.goto('about:blank');
    const learner2 = { ...account2, page: page2, context: context2, headers: headers2 };

    const ineligibleCreate = await postRaw(learner2, '/api/payments/intents', {
      operationId: randomUUID(),
      amountMinor: '20000',
      currency: 'VND',
    });
    expect(ineligibleCreate.status).toBe(403);
    expect(ineligibleCreate.body?.code, `ineligible response: ${ineligibleCreate.body?.message}`).toBe('FINANCIAL_ELIGIBILITY_REQUIRED');

    await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1) ON CONFLICT DO NOTHING', [learner2.id]);
    await db.query(`INSERT INTO public.financial_accounts(owner_user_id, account_type, currency)
      VALUES($1, 'user_available', 'VND') ON CONFLICT DO NOTHING`, [learner2.id]);

    const learner2List = await getJson(learner2, '/api/payments/intents', 200);
    expect(learner2List.data).toEqual([]);
    await getJson(learner2, `/api/payments/${succeededDeposit.id}`, 404);
    expect((await postRaw(learner2, `/api/payments/${pendingDeposit.id}/process`, { operationId: randomUUID() })).status).toBe(404);
    expect((await postRaw(learner2, `/api/payments/${succeededDeposit.id}/refund-request`, {
      operationId: randomUUID(),
      reason: 'Hoc vien khac khong duoc hoan tien',
    })).status).toBe(404);

    // Learner's operations and ledger remain unchanged by unauthorized callers.
    expect((await getJson(learner, `/api/payments/${pendingDeposit.id}`, 200)).status).toBe('pending');
    expect((await getJson(learner, `/api/payments/${succeededDeposit.id}`, 200)).status).toBe('succeeded');
    await assertWalletMatchesLedger(learner, expectedLearnerMinor);
  });
});

