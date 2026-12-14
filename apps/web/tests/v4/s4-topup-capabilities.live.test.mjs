import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { expect } from '@playwright/test';
import { available, db, learner, live, responseFor } from './s2-learner-direct-fixture.mjs';

const formatVnd = minor => `${BigInt(minor).toLocaleString('vi-VN')} đ`;

function toHundredths(value) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  assert.ok(match, `Invalid exact money value: ${text}`);
  const [, sign, whole, fraction = ''] = match;
  const scaled = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return sign === '-' ? -scaled : scaled;
}

async function getJson(path, expectedStatus = 200) {
  const response = await learner.page.request.get(path, { headers: learner.headers });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  expect(response.status(), `GET ${path} -> ${body?.code || response.status()}`).toBe(expectedStatus);
  return body;
}

async function captureBaseline() {
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
  expect(learner.page.viewportSize()).toEqual({ width: 1440, height: 900 });

  const startMinor = BigInt(await available());
  const wallet = await getJson('/api/wallet/me', 200);
  const transactions = await getJson('/api/wallet/me/transactions?summary=income&category=all&page=1&limit=20', 200);
  const intents = await getJson('/api/payments/intents?page=1&limit=20', 200);

  const { rows: [ledger] } = await db.query(
    `SELECT coalesce(sum(e.amount_minor), 0)::text AS minor,
            coalesce(sum(e.amount_exact), 0)::text AS exact
     FROM public.financial_accounts a
     JOIN public.ledger_entries e ON e.financial_account_id = a.id
     JOIN public.ledger_transactions t ON t.id = e.transaction_id AND t.status = 'posted'
     WHERE a.owner_user_id = $1 AND a.account_type = 'user_available' AND a.currency = 'VND'`,
    [learner.id],
  );
  const { rows: [counts] } = await db.query(
    `SELECT
       (SELECT count(DISTINCT t.id)::int
        FROM public.ledger_transactions t
        JOIN public.ledger_entries e ON e.transaction_id = t.id
        JOIN public.financial_accounts a ON a.id = e.financial_account_id
        WHERE a.owner_user_id = $1) AS ledger_tx_count,
       (SELECT count(*)::int
        FROM tnm_private.wallet_sandbox_operations
        WHERE owner_user_id = $1 OR beneficiary_user_id = $1) AS sandbox_ops_count`,
    [learner.id],
  );

  expect(BigInt(ledger.minor)).toBe(startMinor);
  expect(toHundredths(ledger.exact)).toBe(startMinor * 100n);
  expect(wallet.balance_source).toBe('posted_ledger');
  expect(wallet.sandbox).toMatchObject({ enabled: true, provider: 'staging_sandbox' });
  expect(wallet.topup?.enabled).not.toBe(true);

  return { startMinor, wallet, transactions, intents, counts };
}

async function assertBackendUnchanged(baseline) {
  expect(BigInt(await available())).toBe(baseline.startMinor);

  const { rows: [ledger] } = await db.query(
    `SELECT coalesce(sum(e.amount_minor), 0)::text AS minor,
            coalesce(sum(e.amount_exact), 0)::text AS exact
     FROM public.financial_accounts a
     JOIN public.ledger_entries e ON e.financial_account_id = a.id
     JOIN public.ledger_transactions t ON t.id = e.transaction_id AND t.status = 'posted'
     WHERE a.owner_user_id = $1 AND a.account_type = 'user_available' AND a.currency = 'VND'`,
    [learner.id],
  );
  expect(BigInt(ledger.minor)).toBe(baseline.startMinor);
  expect(toHundredths(ledger.exact)).toBe(baseline.startMinor * 100n);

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

  const { rows: [counts] } = await db.query(
    `SELECT
       (SELECT count(DISTINCT t.id)::int
        FROM public.ledger_transactions t
        JOIN public.ledger_entries e ON e.transaction_id = t.id
        JOIN public.financial_accounts a ON a.id = e.financial_account_id
        WHERE a.owner_user_id = $1) AS ledger_tx_count,
       (SELECT count(*)::int
        FROM tnm_private.wallet_sandbox_operations
        WHERE owner_user_id = $1 OR beneficiary_user_id = $1) AS sandbox_ops_count`,
    [learner.id],
  );
  expect(counts).toEqual(baseline.counts);

  const currentWallet = await getJson('/api/wallet/me', 200);
  expect(currentWallet.data).toEqual(baseline.wallet.data);
  expect(currentWallet.sandbox).toEqual(baseline.wallet.sandbox);
  expect(currentWallet.topup?.enabled).not.toBe(true);

  const currentTransactions = await getJson('/api/wallet/me/transactions?summary=income&category=all&page=1&limit=20', 200);
  expect(currentTransactions.data).toEqual(baseline.transactions.data);

  const currentIntents = await getJson('/api/payments/intents?page=1&limit=20', 200);
  expect(currentIntents.data).toEqual(baseline.intents.data);
}

const ALLOWED_BLOCKED_FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

async function withLoopbackReadMonitor(work) {
  const requests = [];
  const finishedRequests = new Set();
  const failedRequests = new Map();
  const respondedRequests = new Set();
  const finishedUrls = [];
  const pageErrors = [];
  const onRequest = req => requests.push({ req, method: req.method(), url: req.url() });
  const onFinished = req => {
    finishedRequests.add(req);
    finishedUrls.push(req.url());
  };
  const onFailed = req => failedRequests.set(req, req.failure()?.errorText || 'failed');
  const onResponse = res => respondedRequests.add(res.request());
  const onPageError = err => pageErrors.push(err.message);

  learner.page.on('request', onRequest);
  learner.page.on('requestfinished', onFinished);
  learner.page.on('requestfailed', onFailed);
  learner.page.on('response', onResponse);
  learner.page.on('pageerror', onPageError);

  try {
    await work();

    expect(pageErrors).toEqual([]);
    expect(finishedUrls.length).toBeGreaterThan(0);

    for (const url of finishedUrls) {
      const parsed = new URL(url);
      if (['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
        expect(parsed.origin).toBe(live.origin);
        expect(parsed.hostname).toBe('127.0.0.1');
      }
      expect(parsed.hostname).not.toMatch(/payos\.vn$/i);
    }

    for (const { req, url } of requests) {
      const parsed = new URL(url);
      expect(parsed.hostname).not.toMatch(/payos\.vn$/i);
      if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) continue;
      if (parsed.origin === live.origin) {
        expect(parsed.hostname).toBe('127.0.0.1');
        continue;
      }
      expect(parsed.protocol).toBe('https:');
      expect(
        ALLOWED_BLOCKED_FONT_HOSTS.has(parsed.hostname),
        `Unexpected non-loopback request attempted: ${url}`,
      ).toBe(true);
      expect(finishedRequests.has(req), `Blocked font request unexpectedly finished: ${url}`).toBe(false);
      expect(respondedRequests.has(req), `Blocked font request unexpectedly received a response: ${url}`).toBe(false);
      expect(
        failedRequests.get(req),
        `Blocked font request was not explicitly aborted/failed: ${url}`,
      ).toMatch(/ERR_FAILED|ERR_ABORTED|aborted|failed/i);
    }

    const mutations = requests.filter(({ method, url }) => {
      const path = new URL(url).pathname;
      return !['GET', 'HEAD', 'OPTIONS'].includes(method)
        && /^\/api\/(?:payments|payout-requests|wallet)(?:\/|$)/.test(path);
    });
    expect(mutations).toEqual([]);

    const storageState = await learner.page.evaluate(() => ({
      demoDomain: window.localStorage.getItem('tnm.demo.domain.v1'),
      demoAuthLocal: window.localStorage.getItem('tutornearme.demo-auth.v1'),
      demoAuthSession: window.sessionStorage.getItem('tutornearme.demo-auth.v1'),
    }));
    expect(storageState).toEqual({
      demoDomain: null,
      demoAuthLocal: null,
      demoAuthSession: null,
    });
  } finally {
    learner.page.off('request', onRequest);
    learner.page.off('requestfinished', onFinished);
    learner.page.off('requestfailed', onFailed);
    learner.page.off('response', onResponse);
    learner.page.off('pageerror', onPageError);
  }
}

async function assertBaselineHistory(baselineTransactions) {
  const historyTabs = learner.page.locator('.wallet-tabs');
  for (const label of ['Tất cả', 'Nạp tiền', 'Tạm giữ Ký quỹ', 'Hoàn tiền', 'Rút tiền']) {
    await expect(historyTabs.getByRole('button', { name: label, exact: true })).toBeVisible();
  }

  const depositsPromise = learner.page.waitForResponse(response =>
    response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/wallet/me/transactions'
    && new URL(response.url()).searchParams.get('category') === 'deposits');
  await historyTabs.getByRole('button', { name: 'Nạp tiền', exact: true }).click();
  const depositsRes = await depositsPromise;
  expect(depositsRes.status()).toBe(200);
  const depositsJson = await depositsRes.json();
  expect(depositsJson.data).toEqual(
    baselineTransactions.data.filter(row => row.transaction_type === 'deposit'),
  );
  if (depositsJson.data.length === 0) {
    await expect(learner.page.getByText('Chưa có giao dịch nào trong danh mục này.')).toBeVisible();
  }

  const allPromise = learner.page.waitForResponse(response =>
    response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/wallet/me/transactions'
    && new URL(response.url()).searchParams.get('category') === 'all');
  await historyTabs.getByRole('button', { name: 'Tất cả', exact: true }).click();
  const allRes = await allPromise;
  expect(allRes.status()).toBe(200);
  expect((await allRes.json()).data).toEqual(baselineTransactions.data);
}

describe('[FIN-04, FIN-07] S4 wallet topup capability gating across disabled, sandbox, and simulated provider-test flags', () => {
  test('disabled capability flag disables deposit CTA, hides topup panels, preserves history/reload, and mutates nothing', { timeout: 90_000 }, async () => {
    const baseline = await captureBaseline();
    const isWalletMeGet = url => url.origin === live.origin && url.pathname === '/api/wallet/me';

    // Simulated capability response: real loopback /api/wallet/me payload with topup & sandbox flags disabled.
    await learner.page.route(isWalletMeGet, async route => {
      if (route.request().method() !== 'GET') return route.abort();
      const upstream = await route.fetch();
      const realWallet = await upstream.json();
      await route.fulfill({
        status: upstream.status(),
        contentType: 'application/json',
        body: JSON.stringify({
          ...realWallet,
          held_balance_minor: null,
          pending_balance_minor: null,
          other_balances: 'not_attributable_from_current_ledger',
          sandbox: null,
          topup: { enabled: false },
        }),
      });
    });

    try {
      await withLoopbackReadMonitor(async () => {
        const walletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
        await learner.page.goto('/learner/wallet');
        expect((await walletPromise).status()).toBe(200);

        const walletCard = learner.page.locator('.wallet-card--available');
        await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
        await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(baseline.startMinor));

        const depositBtn = walletCard.getByRole('button', { name: 'Nạp tiền', exact: true });
        await expect(depositBtn).toBeVisible();
        await expect(depositBtn).toBeDisabled();
        await expect(walletCard.getByRole('link', { name: 'Xác nhận học phí trong yêu cầu học', exact: true })).toBeVisible();
        await expect(walletCard.getByRole('button', { name: /Rút tiền|Yêu cầu rút/i })).toHaveCount(0);

        await expect(learner.page.locator('.wallet-sandbox')).toHaveCount(0);
        await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox' })).toHaveCount(0);
        await expect(learner.page.getByRole('heading', { name: 'Nạp tiền qua payOS' })).toHaveCount(0);
        await expect(learner.page.locator('a[href*="pay.payos.vn"]')).toHaveCount(0);

        await assertBaselineHistory(baseline.transactions);

        const reloadWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
        await learner.page.reload();
        expect((await reloadWalletPromise).status()).toBe(200);
        await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(baseline.startMinor));
        await expect(walletCard.getByRole('button', { name: 'Nạp tiền', exact: true })).toBeDisabled();
        await expect(learner.page.locator('.wallet-sandbox')).toHaveCount(0);
      });
    } finally {
      await learner.page.unroute(isWalletMeGet);
    }

    await assertBackendUnchanged(baseline);
  });

  test('sandbox capability flag enables sandbox deposit form read/close without mutations, hides payOS, and preserves reload', { timeout: 90_000 }, async () => {
    const baseline = await captureBaseline();

    await withLoopbackReadMonitor(async () => {
      const walletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
      await learner.page.goto('/learner/wallet');
      const walletRes = await walletPromise;
      expect(walletRes.status()).toBe(200);
      expect(await walletRes.json()).toMatchObject({
        balance_source: 'posted_ledger',
        sandbox: { enabled: true, provider: 'staging_sandbox' },
      });

      const walletCard = learner.page.locator('.wallet-card--available');
      const sandboxPanel = learner.page.locator('.wallet-sandbox');

      await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
      await expect(sandboxPanel.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();
      await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(baseline.startMinor));

      await expect(sandboxPanel.getByRole('heading', { name: 'Nạp tiền qua payOS' })).toHaveCount(0);
      await expect(learner.page.locator('a[href*="pay.payos.vn"]')).toHaveCount(0);
      await expect(walletCard.getByRole('button', { name: /Rút tiền|Yêu cầu rút/i })).toHaveCount(0);

      const depositBtn = walletCard.getByTitle('Nạp tiền vào ví');
      await expect(depositBtn).toBeEnabled();
      await depositBtn.click();
      const depositForm = sandboxPanel.getByRole('form', { name: 'Nạp tiền sandbox' });
      await expect(depositForm).toBeVisible();
      await expect(depositForm.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true })).toBeEnabled();
      await depositForm.getByRole('button', { name: 'Đóng', exact: true }).click();
      await expect(depositForm).toHaveCount(0);

      const intentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
      await sandboxPanel.getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
      const intentsRes = await intentsPromise;
      expect(intentsRes.status()).toBe(200);
      expect((await intentsRes.json()).data).toEqual(baseline.intents.data);
      await expect(sandboxPanel.getByText('Đang tải giao dịch…')).toBeHidden();

      await assertBaselineHistory(baseline.transactions);

      const reloadWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
      await learner.page.reload();
      expect((await reloadWalletPromise).status()).toBe(200);
      await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(baseline.startMinor));
      await expect(walletCard.getByTitle('Nạp tiền vào ví')).toBeEnabled();
      await expect(sandboxPanel.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      await expect(sandboxPanel.getByRole('heading', { name: 'Nạp tiền qua payOS' })).toHaveCount(0);
    });

    await assertBackendUnchanged(baseline);
  });

  test('provider-test flags render PayOS topup view with simulated server pending, EXPIRED, and CANCELLED contract states without ledger movement', { timeout: 90_000 }, async () => {
    const baseline = await captureBaseline();
    const isWalletMeGet = url => url.origin === live.origin && url.pathname === '/api/wallet/me';
    const isIntentsGet = url => url.origin === live.origin && url.pathname === '/api/payments/intents';

    // Simulated provider-test contract rows (never persisted or sent to real payOS).
    const simulatedIntents = [
      {
        id: '00000000-0000-4000-8000-000000000101',
        provider: 'payos',
        kind: 'deposit',
        status: 'pending',
        amountMinor: '150000',
        currency: 'VND',
        orderCode: '900000000001',
        checkoutUrl: 'https://pay.payos.vn/web/00000000000000000000000000000001',
        checkoutState: 'available',
        expiresAt: '2026-12-14T16:00:00.000Z',
        providerStatus: 'PENDING',
        reviewCode: null,
        createdAt: '2026-12-14T15:00:00.000Z',
        paidAt: null,
        ledgerTransactionId: null,
        sandbox: false,
      },
      {
        id: '00000000-0000-4000-8000-000000000102',
        provider: 'payos',
        kind: 'deposit',
        status: 'pending',
        amountMinor: '220000',
        currency: 'VND',
        orderCode: '900000000002',
        checkoutUrl: 'https://pay.payos.vn/web/00000000000000000000000000000002',
        checkoutState: 'closed',
        expiresAt: '2026-12-14T14:00:00.000Z',
        providerStatus: 'EXPIRED',
        reviewCode: null,
        createdAt: '2026-12-14T13:00:00.000Z',
        paidAt: null,
        ledgerTransactionId: null,
        sandbox: false,
      },
      {
        id: '00000000-0000-4000-8000-000000000103',
        provider: 'payos',
        kind: 'deposit',
        status: 'cancelled',
        amountMinor: '310000',
        currency: 'VND',
        orderCode: '900000000003',
        checkoutUrl: 'https://pay.payos.vn/web/00000000000000000000000000000003',
        checkoutState: 'closed',
        expiresAt: '2026-12-14T14:30:00.000Z',
        providerStatus: 'CANCELLED',
        reviewCode: null,
        createdAt: '2026-12-14T13:30:00.000Z',
        paidAt: null,
        ledgerTransactionId: null,
        sandbox: false,
      },
    ];

    // Simulated capability response: real loopback /api/wallet/me payload with provider-test topup flag enabled.
    await learner.page.route(isWalletMeGet, async route => {
      if (route.request().method() !== 'GET') return route.abort();
      const upstream = await route.fetch();
      const realWallet = await upstream.json();
      await route.fulfill({
        status: upstream.status(),
        contentType: 'application/json',
        body: JSON.stringify({
          ...realWallet,
          sandbox: realWallet.sandbox ? { ...realWallet.sandbox, enabled: false } : null,
          topup: { enabled: true, provider: 'payos' },
        }),
      });
    });

    // Simulated GET /api/payments/intents contract response for PayosTopupView negative/unsettled states.
    await learner.page.route(isIntentsGet, async route => {
      if (route.request().method() !== 'GET') return route.abort();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: simulatedIntents,
          meta: { page: 1, limit: 20, hasMore: false },
        }),
      });
    });

    const assertSimulatedPayosRows = async () => {
      const walletCard = learner.page.locator('.wallet-card--available');
      const payosPanel = learner.page.locator('.wallet-sandbox');
      const payosTable = payosPanel.getByRole('region', { name: 'Lịch sử nạp payOS' });

      await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
      await expect(payosPanel.getByRole('heading', { name: 'Nạp tiền qua payOS', exact: true })).toBeVisible();
      await expect(payosPanel.getByRole('heading', { name: 'Giao dịch sandbox' })).toHaveCount(0);
      await expect(payosPanel.getByText('Đang tải lệnh nạp…')).toBeHidden();
      await expect(walletCard.locator('.wallet-card-amount')).toHaveText(formatVnd(baseline.startMinor));

      const depositBtn = walletCard.getByRole('button', { name: 'Nạp tiền payOS', exact: true });
      await expect(depositBtn).toBeEnabled();
      await expect(walletCard.getByRole('button', { name: /Rút tiền|Yêu cầu rút/i })).toHaveCount(0);

      const pendingRow = payosTable.getByRole('row').filter({ hasText: simulatedIntents[0].id });
      const expiredRow = payosTable.getByRole('row').filter({ hasText: simulatedIntents[1].id });
      const cancelledRow = payosTable.getByRole('row').filter({ hasText: simulatedIntents[2].id });

      await expect(pendingRow).toContainText(formatVnd('150000'));
      await expect(pendingRow).toContainText('Chờ thanh toán');
      await expect(pendingRow.getByRole('link', { name: 'Thanh toán', exact: true })).toHaveAttribute(
        'href',
        simulatedIntents[0].checkoutUrl,
      );
      await expect(pendingRow.getByRole('button', { name: 'Kiểm tra và cập nhật ví', exact: true })).toBeEnabled();

      await expect(expiredRow).toContainText(formatVnd('220000'));
      await expect(expiredRow).toContainText('Link đã hết hạn');
      await expect(expiredRow.getByRole('link', { name: 'Thanh toán', exact: true })).toHaveCount(0);
      await expect(expiredRow.getByRole('button', { name: 'Kiểm tra và cập nhật ví', exact: true })).toBeEnabled();

      await expect(cancelledRow).toContainText(formatVnd('310000'));
      await expect(cancelledRow).toContainText('Link đã hủy');
      await expect(cancelledRow.getByRole('link', { name: 'Thanh toán', exact: true })).toHaveCount(0);
      await expect(cancelledRow.getByRole('button', { name: 'Kiểm tra và cập nhật ví', exact: true })).toBeEnabled();

      await expect(payosPanel.getByRole('button', { name: 'Trang trước', exact: true })).toBeDisabled();
      await expect(payosPanel.getByRole('button', { name: 'Trang sau', exact: true })).toBeDisabled();
    };

    try {
      await withLoopbackReadMonitor(async () => {
        const walletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
        const intentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
        await learner.page.goto('/learner/wallet');
        expect((await walletPromise).status()).toBe(200);
        expect((await intentsPromise).status()).toBe(200);

        await assertSimulatedPayosRows();

        // Open and close PayOS topup form without submitting any provider action.
        const depositBtn = learner.page.locator('.wallet-card--available').getByRole('button', { name: 'Nạp tiền payOS', exact: true });
        await depositBtn.click();
        const payosForm = learner.page.locator('.wallet-sandbox').getByRole('form', { name: 'Nạp tiền qua payOS' });
        await expect(payosForm).toBeVisible();
        await expect(payosForm.getByRole('button', { name: 'Tạo thanh toán payOS', exact: true })).toBeEnabled();
        await payosForm.getByRole('button', { name: 'Đóng', exact: true }).click();
        await expect(payosForm).toHaveCount(0);

        await assertBaselineHistory(baseline.transactions);

        const reloadWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
        const reloadIntentsPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
        await learner.page.reload();
        expect((await reloadWalletPromise).status()).toBe(200);
        expect((await reloadIntentsPromise).status()).toBe(200);
        await assertSimulatedPayosRows();
      });
    } finally {
      await learner.page.unroute(isIntentsGet);
      await learner.page.unroute(isWalletMeGet);
    }

    await assertBackendUnchanged(baseline);
  });
});
