import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { expect } from '@playwright/test';
import { available, db, learner, live, post, responseFor } from './s2-learner-direct-fixture.mjs';

const formatVnd = minor => `${BigInt(minor).toLocaleString('vi-VN')} đ`;

function toHundredths(value) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  assert.ok(match, `Invalid exact money value: ${text}`);
  const [, sign, whole, fraction = ''] = match;
  const scaled = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return sign === '-' ? -scaled : scaled;
}

async function getJson(actor, path, expectedStatus = 200) {
  const response = await actor.page.request.get(path, { headers: actor.headers });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  expect(response.status(), `GET ${path} -> ${body?.code || response.status()}`).toBe(expectedStatus);
  return body;
}

async function postRaw(actor, path, data) {
  const csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(csrf.status()).toBe(200);
  const { csrfToken } = await csrf.json();
  assert.equal(typeof csrfToken, 'string');
  const response = await actor.page.request.post(path, {
    headers: { ...actor.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data,
  });
  const text = await response.text();
  return { status: response.status(), body: text ? JSON.parse(text) : null };
}

async function postSignedWebhook(sign, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  const timestamp = String(Math.floor(Date.now() / 1000));
  return learner.page.request.post('/api/payments/webhooks/provider', {
    headers: {
      'Content-Type': 'application/json',
      'X-Provider-Timestamp': timestamp,
      'X-Provider-Signature': sign(timestamp, body),
    },
    data: body.toString('utf8'),
  });
}

async function operationSnapshot(operationId) {
  const { rows: [operation] } = await db.query(
    `SELECT status, final_transaction_id FROM tnm_private.wallet_sandbox_operations WHERE id = $1`,
    [operationId],
  );
  const { rows: transactions } = await db.query(
    `SELECT id, status, transaction_type FROM public.ledger_transactions WHERE reference_id = $1`,
    [operationId],
  );
  return { operation, transactions };
}

async function assertZeroCreditAndParity(expectedMinor) {
  const expected = BigInt(expectedMinor);
  expect(BigInt(await available())).toBe(expected);

  const { rows: [balance] } = await db.query(
    `SELECT coalesce(sum(e.amount_minor), 0)::text AS minor,
            coalesce(sum(e.amount_exact), 0)::text AS exact
     FROM public.financial_accounts a
     JOIN public.ledger_entries e ON e.financial_account_id = a.id
     JOIN public.ledger_transactions t ON t.id = e.transaction_id AND t.status = 'posted'
     WHERE a.owner_user_id = $1 AND a.account_type = 'user_available' AND a.currency = 'VND'`,
    [learner.id],
  );
  expect(BigInt(balance.minor)).toBe(expected);
  expect(toHundredths(balance.exact)).toBe(expected * 100n);

  const { rows: unbalanced } = await db.query(
    `SELECT t.id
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
    [learner.id],
  );
  expect(unbalanced).toEqual([]);

  const wallet = await getJson(learner, '/api/wallet/me', 200);
  expect(wallet.balance_source).toBe('posted_ledger');
  expect(wallet.other_balances).toBe('staging_sandbox_only');
  expect(wallet.sandbox).toMatchObject({ enabled: true, provider: 'staging_sandbox' });
  expect(wallet.topup?.enabled).not.toBe(true);
  const vnd = wallet.data.find(row => row.currency === 'VND' && row.account_type === 'user_available');
  assert.ok(vnd, 'Expected user_available VND balance row');
  expect(BigInt(vnd.balance_minor)).toBe(expected);
  expect(toHundredths(vnd.balance_exact)).toBe(expected * 100n);
  return wallet;
}

describe('[FIN-04, FIN-07] S4 deposit negative outcomes, capability gating, and zero-credit UI parity', () => {
  test('pending and failed signed webhook outcomes render in /learner/wallet filters/detail/reload with zero ledger credit, no DEMO writes, and no external URLs', { timeout: 120_000 }, async () => {
    assert.equal(process.env.TNM_S4_SIMULATED, '1');
    assert.equal(new URL(live.origin).hostname, '127.0.0.1');
    assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
    const sign = globalThis[Symbol.for('tnm.s4.sign')];
    assert.equal(typeof sign, 'function', 'isolated simulator signer is required');

    const startMinor = BigInt(await available());
    const baselineDeposits = await getJson(
      learner,
      '/api/wallet/me/transactions?summary=income&category=deposits&page=1&limit=20',
      200,
    );
    const pendingMinor = '110000';
    const failedMinor = '130000';

    // 1. Real simulator pending deposit: create intent + signed webhook status='pending'.
    const pendingIntent = await post(learner, '/api/payments/intents', {
      operationId: randomUUID(),
      amountMinor: pendingMinor,
      currency: 'VND',
    }, 201);
    expect(pendingIntent).toMatchObject({ kind: 'deposit', status: 'pending', amountMinor: pendingMinor, currency: 'VND', sandbox: true });

    const pendingWebhookRes = await postSignedWebhook(sign, {
      eventId: randomUUID(),
      operationId: pendingIntent.id,
      status: 'pending',
      amountMinor: pendingMinor,
      currency: 'VND',
    });
    expect(pendingWebhookRes.status()).toBe(200);
    expect((await pendingWebhookRes.json()).received).toBe(true);
    expect(await operationSnapshot(pendingIntent.id)).toEqual({
      operation: { status: 'pending', final_transaction_id: null },
      transactions: [],
    });

    // Backend limit: ProviderEventDto accepts only ['pending', 'succeeded', 'failed'].
    // Deposit webhook status 'cancelled' is unsupported (400) and cannot alter state or ledger;
    // 'cancelled' ('Đã hủy') applies to payout requests rather than deposit intents.
    const unsupportedCancelRes = await postSignedWebhook(sign, {
      eventId: randomUUID(),
      operationId: pendingIntent.id,
      status: 'cancelled',
      amountMinor: pendingMinor,
      currency: 'VND',
    });
    expect(unsupportedCancelRes.status()).toBe(400);
    expect(await operationSnapshot(pendingIntent.id)).toEqual({
      operation: { status: 'pending', final_transaction_id: null },
      transactions: [],
    });

    // 2. Real simulator failed deposit: create intent + signed webhook status='failed'.
    const failedIntent = await post(learner, '/api/payments/intents', {
      operationId: randomUUID(),
      amountMinor: failedMinor,
      currency: 'VND',
    }, 201);
    expect(failedIntent.status).toBe('pending');

    const failedWebhookRes = await postSignedWebhook(sign, {
      eventId: randomUUID(),
      operationId: failedIntent.id,
      status: 'failed',
      amountMinor: failedMinor,
      currency: 'VND',
    });
    expect(failedWebhookRes.status()).toBe(200);
    expect((await failedWebhookRes.json()).received).toBe(true);
    expect(await operationSnapshot(failedIntent.id)).toEqual({
      operation: { status: 'failed', final_transaction_id: null },
      transactions: [],
    });

    // Terminal failed deposit stays failed on /process and rejects refund-request with 409.
    const processFailed = await post(learner, `/api/payments/${failedIntent.id}/process`, { operationId: randomUUID() }, 201);
    expect(processFailed).toMatchObject({ id: failedIntent.id, status: 'failed', amountMinor: failedMinor });
    for (const id of [pendingIntent.id, failedIntent.id]) {
      const refundAttempt = await postRaw(learner, `/api/payments/${id}/refund-request`, {
        operationId: randomUUID(),
        reason: 'Kiem tra khong cho hoan tien khi chua nap thanh cong',
      });
      expect(refundAttempt.status).toBe(409);
      expect(refundAttempt.body?.code).toBe('FINANCIAL_STATE_CONFLICT');
    }
    await assertZeroCreditAndParity(startMinor);

    // 3. Desktop authenticated /learner/wallet UI verification with network tracking.
    const requestedUrls = [];
    const postRequests = [];
    const finishedUrls = [];
    const onRequest = req => {
      requestedUrls.push(req.url());
      if (req.method() === 'POST') postRequests.push(req.url());
    };
    const onFinished = req => finishedUrls.push(req.url());
    learner.page.on('request', onRequest);
    learner.page.on('requestfinished', onFinished);

    try {
      const initialWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
      await learner.page.goto('/learner/wallet');
      expect((await initialWalletPromise).status()).toBe(200);

      const walletCard = learner.page.locator('.wallet-card--available');
      const sandboxPanel = learner.page.locator('.wallet-sandbox');
      const historyTabs = learner.page.locator('.wallet-tabs');

      await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
      await expect(sandboxPanel.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(startMinor));

      // Only enabled sandbox deposit capability is actionable; no payOS, no withdrawal CTA/form/POST,
      // no DEMO dialog, while valid transaction history filters (including 'Rút tiền') stay preserved.
      await expect(sandboxPanel.getByRole('heading', { name: 'Nạp tiền qua payOS' })).toHaveCount(0);
      await expect(walletCard.getByRole('button', { name: /Rút tiền|Yêu cầu rút/i })).toHaveCount(0);
      await expect(walletCard.getByRole('link', { name: /Rút tiền|Yêu cầu rút/i })).toHaveCount(0);
      await expect(sandboxPanel.getByRole('button', { name: /Yêu cầu rút|Rút tiền/i })).toHaveCount(0);
      await expect(sandboxPanel.getByRole('form', { name: /Yêu cầu rút|Rút tiền/i })).toHaveCount(0);
      await expect(learner.page.getByRole('form', { name: /Yêu cầu rút|Rút tiền/i })).toHaveCount(0);
      await expect(learner.page.getByRole('dialog', { name: /Rút tiền/i })).toHaveCount(0);
      await expect(learner.page.getByRole('heading', { name: /Rút tiền khỏi ví DEMO|Yêu cầu rút sandbox/i })).toHaveCount(0);
      await expect(learner.page.locator('a[href*="pay.payos.vn"]')).toHaveCount(0);

      for (const tabLabel of ['Tất cả', 'Nạp tiền', 'Tạm giữ Ký quỹ', 'Hoàn tiền', 'Rút tiền']) {
        await expect(historyTabs.getByRole('button', { name: tabLabel, exact: true })).toBeVisible();
      }

      const depositButton = walletCard.getByTitle('Nạp tiền vào ví');
      await expect(depositButton).toBeEnabled();
      await depositButton.click();
      const depositForm = sandboxPanel.getByRole('form', { name: 'Nạp tiền sandbox' });
      await expect(depositForm).toBeVisible();
      await expect(learner.page.getByRole('heading', { name: 'Nạp tiền vào ví DEMO' })).toHaveCount(0);
      await expect(learner.page.getByRole('form', { name: /Yêu cầu rút|Rút tiền/i })).toHaveCount(0);
      await depositForm.getByRole('button', { name: 'Đóng', exact: true }).click();
      await expect(depositForm).toHaveCount(0);

      // Switch to Lệnh nạp tab.
      const listPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
      await sandboxPanel.getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
      expect((await listPromise).status()).toBe(200);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();

      const statusSelect = sandboxPanel.getByLabel('Lọc trạng thái');
      const optionValues = await statusSelect.locator('option').evaluateAll(opts => opts.map(opt => opt.value));
      expect(optionValues).toEqual(['', 'pending', 'succeeded', 'failed', 'refunded']);

      const pendingRow = sandboxPanel.getByRole('row').filter({ hasText: pendingIntent.id });
      const failedRow = sandboxPanel.getByRole('row').filter({ hasText: failedIntent.id });

      await expect(pendingRow).toBeVisible();
      await expect(pendingRow).toContainText(formatVnd(pendingMinor));
      await expect(pendingRow).toContainText('Đang chờ');
      await expect(pendingRow.getByRole('button', { name: 'Chi tiết lệnh nạp', exact: true })).toBeEnabled();
      await expect(pendingRow.getByRole('button', { name: 'Xử lý sandbox', exact: true })).toBeEnabled();
      await expect(pendingRow.getByRole('button', { name: 'Hoàn tiền sandbox', exact: true })).toHaveCount(0);
      await expect(pendingRow.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);

      await expect(failedRow).toBeVisible();
      await expect(failedRow).toContainText(formatVnd(failedMinor));
      await expect(failedRow).toContainText('Thất bại');
      await expect(failedRow.getByRole('button', { name: 'Chi tiết lệnh nạp', exact: true })).toBeEnabled();
      await expect(failedRow.getByRole('button', { name: 'Xử lý sandbox', exact: true })).toHaveCount(0);
      await expect(failedRow.getByRole('button', { name: 'Hoàn tiền sandbox', exact: true })).toHaveCount(0);
      await expect(failedRow.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);

      // Filter transitions: pending -> failed -> succeeded -> all.
      const pendingFilter = responseFor(learner.page, 'GET', '/api/payments/intents');
      await statusSelect.selectOption('pending');
      expect((await pendingFilter).status()).toBe(200);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(pendingRow).toBeVisible();
      await expect(failedRow).toHaveCount(0);

      const failedFilter = responseFor(learner.page, 'GET', '/api/payments/intents');
      await statusSelect.selectOption('failed');
      expect((await failedFilter).status()).toBe(200);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(failedRow).toBeVisible();
      await expect(pendingRow).toHaveCount(0);

      const succeededFilter = responseFor(learner.page, 'GET', '/api/payments/intents');
      await statusSelect.selectOption('succeeded');
      expect((await succeededFilter).status()).toBe(200);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(pendingRow).toHaveCount(0);
      await expect(failedRow).toHaveCount(0);

      const allFilter = responseFor(learner.page, 'GET', '/api/payments/intents');
      await statusSelect.selectOption('');
      expect((await allFilter).status()).toBe(200);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(pendingRow).toBeVisible();
      await expect(failedRow).toBeVisible();

      // Detail region reflects server status for both pending and failed.
      for (const [row, id, minor, label] of [
        [pendingRow, pendingIntent.id, pendingMinor, 'Đang chờ'],
        [failedRow, failedIntent.id, failedMinor, 'Thất bại'],
      ]) {
        const detailPromise = responseFor(learner.page, 'GET', `/api/payments/${id}`);
        await row.getByRole('button', { name: 'Chi tiết lệnh nạp', exact: true }).click();
        expect((await detailPromise).status()).toBe(200);
        const detailRegion = sandboxPanel.getByRole('region', { name: 'Chi tiết lệnh nạp' });
        await expect(detailRegion).toContainText(id);
        await expect(detailRegion).toContainText('Nạp tiền sandbox');
        await expect(detailRegion).toContainText(formatVnd(minor));
        await expect(detailRegion).toContainText(label);
        await expect(detailRegion).toContainText('VND');
        await detailRegion.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
        await expect(detailRegion).toHaveCount(0);
      }

      // Wallet deposit ledger history remains empty/unchanged for these negative/pending intents.
      const txHistoryPromise = responseFor(learner.page, 'GET', '/api/wallet/me/transactions');
      await historyTabs.getByRole('button', { name: 'Nạp tiền', exact: true }).click();
      const txHistoryRes = await txHistoryPromise;
      expect(txHistoryRes.status()).toBe(200);
      const txHistoryJson = await txHistoryRes.json();
      expect(txHistoryJson.data).toEqual(baselineDeposits.data);
      if (baselineDeposits.data.length === 0) {
        await expect(learner.page.getByText('Chưa có giao dịch nào trong danh mục này.')).toBeVisible();
      }

      // Reload consistency.
      const reloadWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
      await learner.page.reload();
      expect((await reloadWalletPromise).status()).toBe(200);
      await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(startMinor));
      await expect(sandboxPanel.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      await expect(walletCard.getByRole('button', { name: /Rút tiền|Yêu cầu rút/i })).toHaveCount(0);
      await expect(sandboxPanel.getByRole('button', { name: /Yêu cầu rút|Rút tiền/i })).toHaveCount(0);

      const reloadIntentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
      await sandboxPanel.getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
      expect((await reloadIntentsPromise).status()).toBe(200);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(pendingRow).toBeVisible();
      await expect(pendingRow).toContainText('Đang chờ');
      await expect(failedRow).toBeVisible();
      await expect(failedRow).toContainText('Thất bại');
      await expect(failedRow.getByRole('button', { name: 'Xử lý sandbox', exact: true })).toHaveCount(0);

      const postReloadDetailPromise = responseFor(learner.page, 'GET', `/api/payments/${failedIntent.id}`);
      await failedRow.getByRole('button', { name: 'Chi tiết lệnh nạp', exact: true }).click();
      expect((await postReloadDetailPromise).status()).toBe(200);
      await expect(sandboxPanel.getByRole('region', { name: 'Chi tiết lệnh nạp' })).toContainText('Thất bại');

      // Zero DEMO storage writes, zero withdrawal POSTs, and zero external URLs.
      const storageState = await learner.page.evaluate(() => ({
        demoDomain: window.localStorage.getItem('tnm.demo.domain.v1'),
        demoAuthLocal: window.localStorage.getItem('tutornearme.demo-auth.v1'),
        demoAuthSession: window.sessionStorage.getItem('tutornearme.demo-auth.v1'),
        externalLinks: Array.from(document.querySelectorAll('a[href]'))
          .map(a => a.getAttribute('href') || '')
          .filter(href => /^https?:\/\//i.test(href) && new URL(href).hostname !== '127.0.0.1'),
      }));
      expect(storageState).toEqual({
        demoDomain: null,
        demoAuthLocal: null,
        demoAuthSession: null,
        externalLinks: [],
      });
      expect(finishedUrls.length).toBeGreaterThan(0);
      for (const url of finishedUrls) {
        const parsed = new URL(url);
        if (['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
          expect(parsed.hostname).toBe('127.0.0.1');
        }
      }
      expect(requestedUrls.some(url => /payos/i.test(url))).toBe(false);
      expect(postRequests.some(url => /payout|withdraw/i.test(url))).toBe(false);
      expect(requestedUrls.some(url => /\/api\/payout-requests/i.test(url))).toBe(false);

      await assertZeroCreditAndParity(startMinor);
    } finally {
      learner.page.off('request', onRequest);
      learner.page.off('requestfinished', onFinished);
    }
  });
});
