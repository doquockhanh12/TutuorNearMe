import test from 'node:test';
import { expect } from '@playwright/test';
import { available, db, learner, live, responseFor } from './s2-learner-direct-fixture.mjs';

if (process.env.TNM_S4_SIMULATED !== '1') {
  throw new Error('TNM_S4_SIMULATED=1 is required to run s4-wallet-network.live.test.mjs');
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROCESS_ROUTE_PATTERN = /\/api\/payments\/([0-9a-f-]{36})\/process$/i;

function withTimeout(promise, ms, message) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

function digitsOnly(text) {
  return String(text ?? '').replace(/\D/g, '');
}

async function ledgerRowsFor(ownerUserId) {
  const { rows } = await db.query(
    `SELECT t.id, t.transaction_type, t.status, t.currency, t.reference_id, e.amount_minor::text AS amount_minor
     FROM public.ledger_transactions t
     JOIN public.ledger_entries e ON e.transaction_id = t.id
     JOIN public.financial_accounts a ON a.id = e.financial_account_id
     WHERE a.owner_user_id = $1
       AND a.account_type = 'user_available'
       AND a.currency = 'VND'
       AND t.status = 'posted'
     ORDER BY t.id`,
    [ownerUserId],
  );
  return rows;
}

test('[API-101, API-102, API-264, API-266][FIN-05, FIN-24] Wallet deposit /process lost-response recovery on desktop', { timeout: 90_000 }, async () => {
  expect(new URL(live.origin).hostname).toBe('127.0.0.1');

  const depositMinor = 251000n;
  const startMinor = BigInt(await available());
  const expectedMinor = startMinor + depositMinor;
  const baselineTxIds = new Set((await ledgerRowsFor(learner.id)).map(row => row.id));

  let intentPostCount = 0;
  let processPostCount = 0;
  let createdIntentId = null;
  let postRelease = false;
  let recoveredByGet = false;
  let processIntercepted = false;

  let resolveIntercepted;
  const interceptedSignal = new Promise(resolve => {
    resolveIntercepted = resolve;
  });

  let releaseProcess = () => {};
  const releaseSignal = new Promise(resolve => {
    releaseProcess = resolve;
  });

  let resolveRouteDone;
  let rejectRouteDone;
  const processRouteDone = new Promise((resolve, reject) => {
    resolveRouteDone = resolve;
    rejectRouteDone = reject;
  });

  const onRequest = request => {
    if (request.method() !== 'POST') return;
    const { pathname } = new URL(request.url());
    if (pathname === '/api/payments/intents') intentPostCount += 1;
    if (PROCESS_ROUTE_PATTERN.test(pathname)) processPostCount += 1;
  };

  const onResponse = async response => {
    if (!postRelease || !createdIntentId || response.request().method() !== 'GET' || response.status() !== 200) {
      return;
    }
    const { pathname } = new URL(response.url());
    if (pathname === `/api/payments/${createdIntentId}`) {
      const payload = await response.json().catch(() => null);
      if (payload?.id === createdIntentId && payload?.status === 'succeeded') {
        recoveredByGet = true;
      }
      return;
    }
    if (pathname === '/api/payments/intents') {
      const payload = await response.json().catch(() => null);
      const list = Array.isArray(payload) ? payload : Array.isArray(payload?.items) ? payload.items : [];
      if (list.some(item => item?.id === createdIntentId && item?.status === 'succeeded')) {
        recoveredByGet = true;
      }
    }
  };

  const processRouteHandler = async route => {
    const request = route.request();
    if (request.method() !== 'POST' || processIntercepted) {
      await route.fallback();
      return;
    }
    processIntercepted = true;
    const match = PROCESS_ROUTE_PATTERN.exec(new URL(request.url()).pathname);
    try {
      resolveIntercepted({ id: match?.[1] ?? null });
      await withTimeout(releaseSignal, 15_000, 'Timed out waiting to release intercepted /process request');
      const serverResponse = await route.fetch();
      const serverStatus = serverResponse.status();
      const serverPayload = await serverResponse.json().catch(() => null);
      const serverOk = serverResponse.ok() && serverPayload?.status === 'succeeded';
      await route.abort('failed');
      if (!serverOk) {
        throw new Error(`Expected server /process success before abort, got HTTP ${serverStatus}`);
      }
      resolveRouteDone();
    } catch (error) {
      await route.abort('failed').catch(() => {});
      rejectRouteDone(error);
    }
  };

  learner.page.on('request', onRequest);
  learner.page.on('response', onResponse);
  await learner.page.route(PROCESS_ROUTE_PATTERN, processRouteHandler);

  try {
    const initialWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.goto('/learner/wallet');
    expect((await initialWalletPromise).status()).toBe(200);
    await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
    await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(learner.page.getByText('Đang tải giao dịch…')).toBeHidden();
    await expect.poll(async () => digitsOnly(
      await learner.page.locator('.wallet-card--available .wallet-card-amount').textContent(),
    )).toBe(startMinor.toString());

    await learner.page.getByTitle('Nạp tiền vào ví').click();
    const depositForm = learner.page.getByRole('form', { name: 'Nạp tiền sandbox' });
    await expect(depositForm).toBeVisible();
    await depositForm.getByLabel(/Số tiền VND/).fill(depositMinor.toString());

    const createIntentPromise = responseFor(learner.page, 'POST', '/api/payments/intents');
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
    expect(createdIntent.id).toMatch(UUID_PATTERN);
    createdIntentId = createdIntent.id;

    const intercepted = await withTimeout(
      interceptedSignal,
      15_000,
      'Timed out waiting for POST /api/payments/:uuid/process interception',
    );
    expect(intercepted.id).toBe(createdIntentId);
    expect(intentPostCount).toBe(1);
    expect(processPostCount).toBe(1);

    const submitButton = depositForm.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true });
    await expect.poll(async () => {
      const formVisible = await depositForm.isVisible().catch(() => false);
      if (!formVisible) return true;
      const formDisabled = await depositForm.evaluate(el =>
        el.hasAttribute('disabled') ||
        el.getAttribute('aria-disabled') === 'true' ||
        Boolean(el.closest('[aria-disabled="true"], dialog[disabled]'))).catch(() => false);
      if (formDisabled) return true;
      const submitVisible = await submitButton.isVisible().catch(() => false);
      if (!submitVisible) return true;
      return submitButton.isDisabled().catch(() => false);
    }, { timeout: 5_000 }).toBe(true);

    const pausedIntentResponse = await learner.page.request.get(`/api/payments/${createdIntentId}`, {
      headers: learner.headers,
    });
    expect(pausedIntentResponse.status()).toBe(200);
    const pausedIntent = await pausedIntentResponse.json();
    expect(pausedIntent).toMatchObject({
      id: createdIntentId,
      status: 'pending',
      amountMinor: depositMinor.toString(),
    });
    expect(BigInt(await available())).toBe(startMinor);

    postRelease = true;
    releaseProcess();
    await withTimeout(processRouteDone, 20_000, 'Timed out waiting for /process route completion');

    await expect.poll(async () => {
      if (recoveredByGet) return true;
      const alertText = await learner.page
        .locator('.wallet-sandbox [role="alert"], main [role="alert"]')
        .first()
        .textContent()
        .catch(() => '');
      return String(alertText ?? '').trim().length >= 8;
    }, { timeout: 15_000 }).toBe(true);

    const reloadedWalletPromise = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.reload({ waitUntil: 'domcontentloaded' });
    expect((await reloadedWalletPromise).status()).toBe(200);
    await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
    await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();

    const intentsListPromise = responseFor(learner.page, 'GET', '/api/payments/intents');
    await learner.page.locator('.wallet-sandbox').getByRole('button', { name: 'Lệnh nạp', exact: true }).click();
    expect((await intentsListPromise).status()).toBe(200);

    const row = learner.page.locator('.wallet-sandbox tr', { hasText: createdIntentId });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Đã nạp');

    const detailPromise = responseFor(learner.page, 'GET', `/api/payments/${createdIntentId}`);
    await row.getByRole('button', { name: 'Chi tiết lệnh nạp', exact: true }).click();
    const detailResponse = await detailPromise;
    expect(detailResponse.status()).toBe(200);
    const detailIntent = await detailResponse.json();
    expect(detailIntent).toMatchObject({
      id: createdIntentId,
      kind: 'deposit',
      status: 'succeeded',
      amountMinor: depositMinor.toString(),
      currency: 'VND',
    });
    const detailRegion = learner.page.getByRole('region', { name: 'Chi tiết lệnh nạp' });
    await expect(detailRegion).toBeVisible();
    await expect(detailRegion).toContainText(createdIntentId);
    await expect(detailRegion).toContainText(/251[.,]000/);

    const dbAvailableMinor = BigInt(await available());
    expect(dbAvailableMinor).toBe(expectedMinor);
    await expect.poll(async () => digitsOnly(
      await learner.page.locator('.wallet-card--available .wallet-card-amount').textContent(),
    )).toBe(dbAvailableMinor.toString());

    const postedAfter = await ledgerRowsFor(learner.id);
    const newPostedTxs = postedAfter.filter(rowItem => !baselineTxIds.has(rowItem.id));
    expect(newPostedTxs).toHaveLength(1);
    expect(newPostedTxs[0]).toMatchObject({
      transaction_type: 'deposit',
      status: 'posted',
      currency: 'VND',
      amount_minor: depositMinor.toString(),
    });
    expect(intentPostCount).toBe(1);
    expect(processPostCount).toBe(1);
  } finally {
    releaseProcess();
    learner.page.off('request', onRequest);
    learner.page.off('response', onResponse);
    await learner.page.unroute(PROCESS_ROUTE_PATTERN, processRouteHandler).catch(() => {});
  }
});
