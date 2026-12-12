import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { hash } from './s2-live/marketplace-fixture.mjs';

const direct = await import('./s2-learner-direct-fixture.mjs');

const SEED_AMOUNTS = [180_000, 240_000, 300_000];
const TOTAL_SEEDED = SEED_AMOUNTS.reduce((sum, amount) => sum + amount, 0);
const DEMO_ONLY_MARKERS = ['TEST MONEY', 'esc-101', 'pay-101', 'minhanh', 'giabao', 'demo1234'];

let admin;
let anonContext;
let anonPage;
let seededTransactions = [];
let adminSessionId = null;
let reconciliationRequestId;

function isApiResponse(response, method, pathname) {
  return response.request().method() === method && new URL(response.url()).pathname === pathname;
}

function attachPageErrorCollectors(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const networkFailures = [];
  const onResponse = response => {
    if (response.status() < 400) return;
    const url = new URL(response.url());
    const pathname = url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id');
    networkFailures.push({ method: response.request().method(), path: pathname, status: response.status() });
  };
  const onRequestFailed = request => {
    const url = new URL(request.url());
    const pathname = url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id');
    const safe = pathname.length <= 160 && [...pathname].every(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/_.:-'.includes(c)) ? pathname : '/<redacted>';
    const reason = request.failure()?.errorText?.match(/net::ERR_[A-Z_]+/)?.[0] || 'failed';
    networkFailures.push({method:request.method(),path:safe,origin:url.hostname === '127.0.0.1' ? 'loopback' : 'external',status:null,reason});
  };
  const onPageError = error => pageErrors.push(error.message);
  const onConsole = message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    const source = new URL(message.location()?.url || '/', 'http://127.0.0.1').pathname;
    const normalized = source.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id');
    const path = normalized.length <= 160 && [...normalized].every(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/_.:-'.includes(c)) ? normalized : '/<redacted>';
    const status = text.match(/status of (\d{3})/)?.[1] || null;
    const reason = text.match(/net::ERR_[A-Z_]+/)?.[0] || null;
    consoleErrors.push({path, status, reason, kind: text.startsWith('Failed to load resource:') ? 'resource' : 'other'});
  };
  page.on('response', onResponse);
  page.on('requestfailed', onRequestFailed);
  page.on('pageerror', onPageError);
  page.on('console', onConsole);
  return {
    pageErrors,
    consoleErrors,
    networkFailures,
    detach() {
      page.off('response', onResponse);
      page.off('requestfailed', onRequestFailed);
      page.off('pageerror', onPageError);
      page.off('console', onConsole);
    },
  };
}

async function openAdmin(db, browser, origin) {
  const id = randomUUID();
  const uid = randomUUID();
  const email = `admin-s4-${uid}@example.test`;
  const password = `S4-Admin-${randomBytes(16).toString('hex')}`;
  const { hashAccountPassword } = await import(
    pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js'))
  );
  await db.query(
    `INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
     VALUES($1,'authenticated','authenticated',$2,now(),'12025550794',now(),now(),now())`,
    [uid, email],
  );
  await db.query(
    `INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
     VALUES($1,$2,'admin',$3,'Admin đối soát tài chính','Admin đối soát tài chính')`,
    [id, uid, `s4_admin_${id.replaceAll('-', '').slice(0, 16)}`],
  );
  await db.query(
    'INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',
    [id, await hashAccountPassword(password)],
  );
  await db.query(
    "INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",
    [id, hash(email)],
  );
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2') {
      return route.fulfill({ status: 200, contentType: 'text/css', body: "@font-face{font-family:'S4Fixture';src:local('Arial')}" });
    }
    return route.abort();
  });
  const page = await context.newPage();
  const csrf = await page.request.get('/api/auth/csrf');
  expect(csrf.status()).toBe(200);
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
    data: { email, password, role: 'admin' },
  });
  expect(login.status()).toBe(200);
  const meResponse = await page.request.get('/api/auth/me');
  expect(meResponse.status()).toBe(200);
  const identity = await meResponse.json();
  const { rows: [binding] } = await db.query(
    `SELECT b.session_id
     FROM public.app_session_bindings b
     JOIN public.users u ON u.auth_user_id = b.auth_user_id
     WHERE u.id = $1 AND b.revoked_at IS NULL
     ORDER BY b.created_at DESC LIMIT 1`,
    [id],
  );
  return {
    id,
    sessionId: binding?.session_id ?? null,
    context,
    page,
    headers: {
      'X-Account-Id': identity.context.accountId,
      'X-Account-Context': identity.context.context,
    },
  };
}

async function openAnonymous(browser, origin) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.origin === 'https://fonts.googleapis.com' && url.pathname === '/css2') {
      return route.fulfill({ status: 200, contentType: 'text/css', body: "@font-face{font-family:'S4Fixture';src:local('Arial')}" });
    }
    return route.abort();
  });
  const page = await context.newPage();
  return { context, page };
}

async function getJson(actor, path, expectedStatus, headers) {
  const response = await actor.page.request.get(path, headers ? { headers } : undefined);
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  expect(response.status(), `GET ${path} -> ${body?.code || response.status()}`).toBe(expectedStatus);
  return { response, body };
}

let setup;
async function ready() {
  if (setup) return setup;
  setup = (async () => {
  const { db, live, tutor, deposit } = direct;
  const browser = tutor.context.browser();
  admin = await openAdmin(db, browser, live.origin);
  adminSessionId = admin.sessionId;
  ({ context: anonContext, page: anonPage } = await openAnonymous(browser, live.origin));

  for (const amount of SEED_AMOUNTS) {
    await deposit(amount);
  }
  reconciliationRequestId = await direct.create(direct.launchedOfferings[0], 'Đối soát tài chính kiểm thử');
  await db.query(`INSERT INTO tnm_private.class_settlement_worker_retries
    (request_id,failure_count,retry_at,reconciliation_required,last_sqlstate)
    VALUES($1,3,NULL,true,'TF006')`, [reconciliationRequestId]);
  await db.query(`INSERT INTO tnm_private.class_fee_snapshots(request_id,platform_fee_bps,source,source_id)
    VALUES($1,1234,'direct_consent',$1)`, [reconciliationRequestId]);

  const { rows } = await db.query(
    `SELECT t.id, t.transaction_type, t.currency, t.status, t.reference_type, t.reference_id, t.created_at, t.posted_at
     FROM public.ledger_transactions t
     WHERE t.transaction_type = 'deposit' AND t.status = 'posted'
     ORDER BY t.created_at DESC, t.id DESC`,
  );
  expect(rows.length).toBeGreaterThanOrEqual(SEED_AMOUNTS.length);
  seededTransactions = rows;
  })();
  return setup;
}

after(async () => {
  await Promise.allSettled([
    admin?.context?.close(),
    anonContext?.close(),
  ]);
});

test('S4 API-020,021,025,026,027,028,029: admin finance read contracts, authz, validation, pagination, and DB reconciliation', { timeout: 45_000 }, async () => {
  await ready();
  const { db, learner, tutor } = direct;
  const sampleTx = seededTransactions[0];
  const unknownId = randomUUID();

  const endpoints = [
    { id: 'API-020', path: '/api/admin/finance' },
    { id: 'API-021', path: '/api/admin/finance/class-reconciliation' },
    { id: 'API-025', path: '/api/admin/finance/escrows' },
    { id: 'API-026', path: '/api/admin/finance/payouts' },
    { id: 'API-027', path: '/api/admin/finance/transactions' },
    { id: 'API-028', path: `/api/admin/finance/transactions/${sampleTx.id}` },
    { id: 'API-029', path: `/api/admin/finance/transactions/${sampleTx.id}/entries` },
  ];

  // 1. Anon 401 and wrong-role 403 across all 7 read-only endpoints.
  for (const endpoint of endpoints) {
    const anon = await getJson({ page: anonPage }, endpoint.path, 401);
    expect(anon.body.code).toBe('AUTH_SESSION_INVALID');
    expect(anon.response.headers()['cache-control']).toContain('no-store');

    for (const actor of [learner, tutor]) {
      const denied = await getJson(actor, endpoint.path, 403, actor.headers);
      expect(denied.body.code).toBe('FORBIDDEN');
      expect(denied.response.headers()['cache-control']).toContain('no-store');
    }
  }

  // 2. API-020: GET /api/admin/finance summary + independent ledger reconciliation.
  const { response: summaryRes, body: summary } = await getJson(admin, '/api/admin/finance', 200, admin.headers);
  expect(summaryRes.headers()['cache-control']).toBe('private, no-store');
  expect(summary.source).toBe('posted_ledger');
  expect(summary.moneyMutations).toBe('BLOCKED');

  const { rows: dbBalances } = await db.query(
    `SELECT account_type, currency, COALESCE(sum(balance_minor),0)::text AS balance_minor,
       COALESCE(sum(balance_exact),0.00)::text AS balance_exact
     FROM public.financial_account_balances
     GROUP BY account_type, currency
     ORDER BY account_type, currency`,
  );
  const { rows: [dbRecon] } = await db.query(
    `SELECT count(*) FILTER (WHERE v.total <> 0)::int AS unbalanced_posted,
       count(*) FILTER (WHERE v.entries < 2)::int AS empty_posted
     FROM (
       SELECT t.id, COALESCE(sum(e.amount_exact),0) AS total, count(e.id) AS entries
       FROM public.ledger_transactions t
       LEFT JOIN public.ledger_entries e ON e.transaction_id = t.id
       WHERE t.status = 'posted'
       GROUP BY t.id
     ) v`,
  );
  const { rows: [feeSetting] } = await db.query(
    "SELECT value FROM public.platform_settings WHERE key = 'platform_fee_bps'",
  );
  const expectedFeeBps = typeof feeSetting?.value === 'number' && Number.isInteger(feeSetting.value)
    && feeSetting.value >= 0 && feeSetting.value <= 10000 ? feeSetting.value : null;

  expect(summary.platformFeeBps).toBe(expectedFeeBps);
  expect(summary.reconciliation).toEqual(dbRecon);
  expect(summary.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });
  expect(summary.balances).toEqual(dbBalances);
  expect(summary.balances.find(b => b.account_type === 'user_available' && b.currency === 'VND')?.balance_minor).toBe(String(TOTAL_SEEDED));
  expect(summary.balances.find(b => b.account_type === 'payment_clearing' && b.currency === 'VND')?.balance_minor).toBe(String(-TOTAL_SEEDED));

  // 3. API-021: GET /api/admin/finance/class-reconciliation + DB reconciliation.
  const { response: classReconRes, body: classRecon } = await getJson(
    admin,
    '/api/admin/finance/class-reconciliation?page=1&limit=20&order=desc',
    200,
    admin.headers,
  );
  expect(classReconRes.headers()['cache-control']).toBe('private, no-store');
  expect(classRecon.meta).toEqual({ page: 1, limit: 20, hasMore: false });
  expect(adminSessionId).toBeTruthy();
  await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [admin.id]);
  try {
    const { rows: dbClassRecon } = await db.query(
      `SELECT request_id, failure_count, updated_at, platform_fee_bps_snapshot
       FROM tnm_private.admin_class_reconciliation_with_fee($1::uuid, $2::uuid, NULL, NULL, 'desc', 21, 0)`,
      [admin.id, adminSessionId],
    );
    expect(classRecon.data.length).toBe(dbClassRecon.length);
  } finally {
    await db.query("RESET tnm.actor_user_id");
  }

  // 4. API-025: GET /api/admin/finance/escrows + DB parity.
  const { response: escrowsRes, body: escrows } = await getJson(
    admin,
    '/api/admin/finance/escrows?page=1&limit=20',
    200,
    admin.headers,
  );
  expect(escrowsRes.headers()['cache-control']).toBe('private, no-store');
  const { rows: dbEscrows } = await db.query(
    'SELECT id, learner_id, tutor_id, currency, total_amount_minor::text AS total_amount_minor, status FROM public.escrows ORDER BY created_at DESC, id DESC LIMIT 20',
  );
  expect(escrows.data.length).toBe(dbEscrows.length);
  expect(escrows.meta).toEqual({ page: 1, limit: 20, hasMore: false });
  await getJson(admin, '/api/admin/finance/escrows?status=held&page=1&limit=20', 200, admin.headers);

  // 5. API-026: GET /api/admin/finance/payouts + DB parity.
  const { response: payoutsRes, body: payouts } = await getJson(
    admin,
    '/api/admin/finance/payouts?page=1&limit=20',
    200,
    admin.headers,
  );
  expect(payoutsRes.headers()['cache-control']).toBe('private, no-store');
  const { rows: dbPayouts } = await db.query(
    'SELECT id, tutor_id, amount_minor::text AS amount_minor, currency, status FROM public.payout_requests ORDER BY requested_at DESC, id DESC LIMIT 20',
  );
  expect(payouts.data.length).toBe(dbPayouts.length);
  expect(payouts.meta).toEqual({ page: 1, limit: 20, hasMore: false });
  await getJson(admin, '/api/admin/finance/payouts?status=pending&page=1&limit=20', 200, admin.headers);

  // 6. API-027: GET /api/admin/finance/transactions + filtering, ordering, pagination, DB parity.
  const { response: txListRes, body: txList } = await getJson(
    admin,
    '/api/admin/finance/transactions?page=1&limit=20&status=posted&currency=VND&type=deposit',
    200,
    admin.headers,
  );
  expect(txListRes.headers()['cache-control']).toBe('private, no-store');
  expect(txList.data.map(row => row.id)).toEqual(seededTransactions.map(row => row.id));
  expect(txList.meta).toEqual({ page: 1, limit: 20, hasMore: false });

  const { body: txAsc } = await getJson(
    admin,
    '/api/admin/finance/transactions?page=1&limit=20&order=asc&type=deposit',
    200,
    admin.headers,
  );
  expect(txAsc.data.map(row => row.id)).toEqual([...seededTransactions].reverse().map(row => row.id));

  const { body: txVoided } = await getJson(admin, '/api/admin/finance/transactions?status=voided', 200, admin.headers);
  expect(txVoided.data).toEqual([]);

  const windowFrom = new Date(Date.now() - 3_600_000).toISOString();
  const windowTo = new Date(Date.now() + 3_600_000).toISOString();
  const { body: txInRange } = await getJson(
    admin,
    `/api/admin/finance/transactions?from=${encodeURIComponent(windowFrom)}&to=${encodeURIComponent(windowTo)}`,
    200,
    admin.headers,
  );
  expect(txInRange.data.length).toBe(seededTransactions.length);

  // Pagination across transactions (limit=2 with >= 3 seeded rows).
  const { body: txPage1 } = await getJson(admin, '/api/admin/finance/transactions?page=1&limit=2', 200, admin.headers);
  expect(txPage1.data).toHaveLength(2);
  expect(txPage1.meta).toEqual({ page: 1, limit: 2, hasMore: true });
  const { body: txPage2 } = await getJson(admin, '/api/admin/finance/transactions?page=2&limit=2', 200, admin.headers);
  expect(txPage2.data.length).toBeGreaterThanOrEqual(1);
  expect(txPage2.meta.page).toBe(2);
  const combinedPageIds = [...txPage1.data, ...txPage2.data].map(row => row.id);
  expect(new Set(combinedPageIds).size).toBe(combinedPageIds.length);

  // 7. API-028: GET /api/admin/finance/transactions/:id.
  const { response: txDetailRes, body: txDetail } = await getJson(
    admin,
    `/api/admin/finance/transactions/${sampleTx.id}`,
    200,
    admin.headers,
  );
  expect(txDetailRes.headers()['cache-control']).toBe('private, no-store');
  expect(txDetail).toMatchObject({
    id: sampleTx.id,
    transaction_type: 'deposit',
    currency: 'VND',
    status: 'posted',
  });

  // 8. API-029: GET /api/admin/finance/transactions/:id/entries + pagination + zero-sum double-entry proof.
  const { response: entriesRes, body: entriesBody } = await getJson(
    admin,
    `/api/admin/finance/transactions/${sampleTx.id}/entries?page=1&limit=20`,
    200,
    admin.headers,
  );
  expect(entriesRes.headers()['cache-control']).toBe('private, no-store');
  expect(entriesBody.data).toHaveLength(2);
  expect(entriesBody.meta).toEqual({ page: 1, limit: 20, hasMore: false });

  const { rows: dbEntries } = await db.query(
    `SELECT e.id, e.transaction_id, e.financial_account_id, e.amount_minor::text AS amount_minor,
       e.amount_exact::text AS amount_exact, a.account_type, a.currency, a.owner_user_id
     FROM public.ledger_entries e
     JOIN public.financial_accounts a ON a.id = e.financial_account_id
     WHERE e.transaction_id = $1::uuid
     ORDER BY e.id DESC`,
    [sampleTx.id],
  );
  expect(entriesBody.data.map(entry => entry.id)).toEqual(dbEntries.map(entry => entry.id));

  const minorSum = entriesBody.data.reduce((sum, entry) => sum + BigInt(entry.amount_minor), 0n);
  const exactSum = entriesBody.data.reduce((sum, entry) => sum + Number(entry.amount_exact), 0);
  expect(minorSum).toBe(0n);
  expect(exactSum).toBe(0);
  expect(entriesBody.data.some(entry =>
    entry.financial_accounts.account_type === 'user_available'
    && entry.financial_accounts.owner_user_id === learner.id
    && BigInt(entry.amount_minor) > 0n,
  )).toBe(true);
  expect(entriesBody.data.some(entry =>
    entry.financial_accounts.account_type === 'payment_clearing'
    && entry.financial_accounts.owner_user_id === null
    && BigInt(entry.amount_minor) < 0n,
  )).toBe(true);

  const { body: entryPage1 } = await getJson(
    admin,
    `/api/admin/finance/transactions/${sampleTx.id}/entries?page=1&limit=1`,
    200,
    admin.headers,
  );
  const { body: entryPage2 } = await getJson(
    admin,
    `/api/admin/finance/transactions/${sampleTx.id}/entries?page=2&limit=1`,
    200,
    admin.headers,
  );
  expect(entryPage1.meta).toEqual({ page: 1, limit: 1, hasMore: true });
  expect(entryPage2.meta).toEqual({ page: 2, limit: 1, hasMore: false });
  expect(BigInt(entryPage1.data[0].amount_minor) + BigInt(entryPage2.data[0].amount_minor)).toBe(0n);

  // 9. Out-of-range valid page (empty slice, hasMore: false) + unknown UUID (404).
  for (const pagedPath of [
    '/api/admin/finance/class-reconciliation?page=9999&limit=20',
    '/api/admin/finance/escrows?page=9999&limit=20',
    '/api/admin/finance/payouts?page=9999&limit=20',
    '/api/admin/finance/transactions?page=9999&limit=20',
    `/api/admin/finance/transactions/${sampleTx.id}/entries?page=9999&limit=20`,
  ]) {
    const { body: emptyPage } = await getJson(admin, pagedPath, 200, admin.headers);
    expect(emptyPage).toEqual({ data: [], meta: { page: 9999, limit: 20, hasMore: false } });
  }

  for (const missingPath of [
    `/api/admin/finance/transactions/${unknownId}`,
    `/api/admin/finance/transactions/${unknownId}/entries`,
  ]) {
    const { body: missing } = await getJson(admin, missingPath, 404, admin.headers);
    expect(missing.code).toBe('NOT_FOUND');
  }

  // 10. Malformed paths and query parameters -> 400.
  for (const invalidPath of [
    '/api/admin/finance?unexpected=1',
    '/api/admin/finance/transactions/not-a-uuid',
    '/api/admin/finance/transactions/not-a-uuid/entries',
    `/api/admin/finance/transactions/${sampleTx.id}?page=1`,
    `/api/admin/finance/transactions/${sampleTx.id}/entries?from=${encodeURIComponent(windowFrom)}`,
    `/api/admin/finance/transactions/${sampleTx.id}/entries?to=${encodeURIComponent(windowTo)}`,
    '/api/admin/finance/transactions?page=0',
    '/api/admin/finance/transactions?page=10001',
    '/api/admin/finance/transactions?limit=0',
    '/api/admin/finance/transactions?limit=51',
    '/api/admin/finance/transactions?order=sideways',
    '/api/admin/finance/transactions?status=bogus',
    '/api/admin/finance/transactions?currency=vnd',
    '/api/admin/finance/transactions?type=bogus',
    '/api/admin/finance/transactions?from=2026-12-01',
    '/api/admin/finance/transactions?from=2026-12-10T00:00:00Z&to=2026-12-01T00:00:00Z',
    '/api/admin/finance/transactions?from=2025-01-01T00:00:00Z&to=2026-12-01T00:00:00Z',
    '/api/admin/finance/transactions?unknown=1',
    '/api/admin/finance/class-reconciliation?page=0',
    '/api/admin/finance/class-reconciliation?limit=51',
    '/api/admin/finance/class-reconciliation?unknown=1',
    '/api/admin/finance/escrows?status=bogus',
    '/api/admin/finance/escrows?unknown=1',
    '/api/admin/finance/payouts?status=bogus',
    '/api/admin/finance/payouts?unknown=1',
  ]) {
    const { body: bad } = await getJson(admin, invalidPath, 400, admin.headers);
    expect(bad.code).toBe('INVALID_INPUT');
  }
});

test('S4 WEB-007: /admin/finance desktop 1440px drives real API tabs, detail/entries reconciliation, reload, and role isolation without demo fallback', { timeout: 60_000 }, async () => {
  await ready();
  const { db, learner, tutor } = direct;
  const page = admin.page;
  const errors = attachPageErrorCollectors(page);
  const sampleTx = seededTransactions[0];

  try {
    const initialSummaryWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance'));
    await page.goto('/admin/finance');
    const initialSummaryRes = await initialSummaryWait;
    expect(initialSummaryRes.status()).toBe(200);
    const initialSummary = await initialSummaryRes.json();

    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { name: 'Tài chính', level: 1 })).toBeVisible();
    await expect(main).toContainText('Dữ liệu được cung cấp bởi máy chủ.');

    // Verify rendered ledger summary balances & reconciliation match API and DB without demo substitution.
    const availableFormatted = `${BigInt(TOTAL_SEEDED).toLocaleString('vi-VN')} VND`;
    const clearingFormatted = `${BigInt(-TOTAL_SEEDED).toLocaleString('vi-VN')} VND`;
    await expect(main).toContainText(`Số dư khả dụng (VND): ${availableFormatted}`);
    await expect(main).toContainText(`Đối ứng thanh toán (VND): ${clearingFormatted}`);
    await expect(main).toContainText(
      `Giao dịch ghi sổ mất cân bằng: ${initialSummary.reconciliation.unbalanced_posted}. Giao dịch thiếu bút toán đối ứng: ${initialSummary.reconciliation.empty_posted}.`,
    );
    const bodyText = await page.locator('body').innerText();
    for (const demoMarker of DEMO_ONLY_MARKERS) {
      expect(bodyText).not.toContain(demoMarker);
    }

    // Verify desktop 1440px horizontal fit.
    const fitsViewport = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fitsViewport).toBe(true);

    // Reload /admin/finance and assert real API reload + persistent state.
    const reloadSummaryWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance'));
    await page.reload();
    expect((await reloadSummaryWait).status()).toBe(200);
    await expect(main).toContainText(`Số dư khả dụng (VND): ${availableFormatted}`);

    // Drive Giao dịch tab -> /api/admin/finance/transactions + filter + Xem + Xem bút toán.
    const tablist = page.getByRole('tablist', { name: 'Phân mục tài chính' });
    await expect(tablist.getByRole('tab', { name: 'Ký quỹ Escrow' })).toHaveCount(0);
    const txWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance/transactions'));
    await tablist.getByRole('tab', { name: 'Giao dịch' }).click();
    const txRes = await txWait;
    expect(txRes.status()).toBe(200);
    const txPayload = await txRes.json();
    expect(txPayload.data.some(row => row.id === sampleTx.id)).toBe(true);

    const txRegion = page.getByRole('region', { name: 'Bảng dữ liệu API' });
    await expect(txRegion.getByText(sampleTx.id)).toBeVisible();

    const statusSelect = main.getByLabel('Trạng thái');
    const voidedWait = page.waitForResponse(res =>
      isApiResponse(res, 'GET', '/api/admin/finance/transactions')
      && new URL(res.url()).searchParams.get('status') === 'voided',
    );
    await statusSelect.selectOption('voided');
    expect((await voidedWait).status()).toBe(200);
    await expect(main).toContainText('Không có hồ sơ phù hợp.');

    const allTxWait = page.waitForResponse(res =>
      isApiResponse(res, 'GET', '/api/admin/finance/transactions')
      && !new URL(res.url()).searchParams.get('status'),
    );
    await statusSelect.selectOption('');
    expect((await allTxWait).status()).toBe(200);

    // Open transaction detail -> GET /api/admin/finance/transactions/:id.
    const targetRow = txRegion.locator('tbody tr', { hasText: sampleTx.id });
    const detailWait = page.waitForResponse(res => isApiResponse(res, 'GET', `/api/admin/finance/transactions/${sampleTx.id}`));
    await targetRow.getByRole('button', { name: 'Xem', exact: true }).click();
    expect((await detailWait).status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Chi tiết hồ sơ' })).toBeVisible();
    await expect(main).toContainText(sampleTx.id);

    // Open transaction entries -> GET /api/admin/finance/transactions/:id/entries.
    const entriesWait = page.waitForResponse(res => isApiResponse(res, 'GET', `/api/admin/finance/transactions/${sampleTx.id}/entries`));
    await page.getByRole('button', { name: 'Xem bút toán', exact: true }).click();
    const entriesRes = await entriesWait;
    expect(entriesRes.status()).toBe(200);
    const entriesPayload = await entriesRes.json();
    await expect(page.getByRole('heading', { name: 'Bút toán', exact: true })).toBeVisible();

    const renderedEntries = await main.locator('.admin-api-history-item').allInnerTexts();
    expect(renderedEntries).toHaveLength(entriesPayload.data.length);
    let domSum = 0n;
    for (const entry of entriesPayload.data) {
      const expectedLine = `${entry.financial_account_id} (${entry.financial_accounts.currency}): ${entry.amount_minor}`;
      expect(renderedEntries).toContain(expectedLine);
      domSum += BigInt(entry.amount_minor);
    }
    expect(domSum).toBe(0n);

    await page.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Chi tiết hồ sơ' })).toHaveCount(0);

    // Drive Escrow tab -> GET /api/admin/finance/escrows.
    const escrowsWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance/escrows'));
    await tablist.getByRole('tab', { name: 'Escrow' }).click();
    const escrowsRes = await escrowsWait;
    expect(escrowsRes.status()).toBe(200);
    const escrowsPayload = await escrowsRes.json();
    const { rows: [dbEscrowCount] } = await db.query('SELECT count(*)::int AS count FROM public.escrows');
    expect(escrowsPayload.data.length).toBe(Math.min(20, dbEscrowCount.count));

    // Drive Chi trả tab -> GET /api/admin/finance/payouts.
    const payoutsWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance/payouts'));
    await tablist.getByRole('tab', { name: 'Chi trả' }).click();
    const payoutsRes = await payoutsWait;
    expect(payoutsRes.status()).toBe(200);
    const payoutsPayload = await payoutsRes.json();
    const { rows: [dbPayoutCount] } = await db.query('SELECT count(*)::int AS count FROM public.payout_requests');
    expect(payoutsPayload.data.length).toBe(Math.min(20, dbPayoutCount.count));

    assert.deepEqual(errors.pageErrors, [], 'Browser page errors detected');
    assert.deepEqual(errors.consoleErrors, [], 'Browser console errors detected: ' + JSON.stringify({console:errors.consoleErrors, responses:errors.networkFailures}));

    // Verify browser role isolation for anonymous, learner, and tutor visiting /admin/finance.
    await anonPage.goto('/admin/finance');
    await expect(anonPage).toHaveURL(url => url.pathname === '/login');

    for (const [actor, expectedPath] of [[learner, '/learner/search'], [tutor, '/tutor/dashboard']]) {
      const adminCalls = [];
      const onReq = req => {
        if (new URL(req.url()).pathname.startsWith('/api/admin/finance')) adminCalls.push(req.url());
      };
      actor.page.on('request', onReq);
      try {
        await actor.page.goto('/admin/finance');
        await expect(actor.page).toHaveURL(url => url.pathname === expectedPath);
        expect(adminCalls).toEqual([]);
      } finally {
        actor.page.off('request', onReq);
      }
    }
  } finally {
    errors.detach();
  }
});

test('S4 WEB-007 (intended RED): /admin/finance exposes class-reconciliation tab and drives GET /api/admin/finance/class-reconciliation', { timeout: 25_000 }, async () => {
  await ready();
  const page = admin.page;
  const summaryWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance'));
  await page.goto('/admin/finance');
  expect((await summaryWait).status()).toBe(200);

  const tablist = page.getByRole('tablist', { name: 'Phân mục tài chính' });
  const reconciliationTab = tablist.getByRole('tab', { name: /đối soát lớp|class[- ]?reconciliation/i });
  await expect(reconciliationTab, 'Missing required class-reconciliation CTA/tab on /admin/finance').toBeVisible({ timeout: 2_000 });

  const reconWait = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance/class-reconciliation'));
  await reconciliationTab.click();
  const response = await reconWait;
  expect(response.status()).toBe(200);
  const payload = await response.json();
  const item = payload.data.find(row => row.request_id === reconciliationRequestId);
  expect(item).toMatchObject({ request_id: reconciliationRequestId, failure_count: 3, platform_fee_bps_snapshot: 1234 });
  const { rows: [stored] } = await direct.db.query(`SELECT r.request_id,r.failure_count,f.platform_fee_bps AS platform_fee_bps_snapshot
    FROM tnm_private.class_settlement_worker_retries r JOIN tnm_private.class_fee_snapshots f USING(request_id) WHERE r.request_id=$1`, [reconciliationRequestId]);
  expect(item).toMatchObject(stored);
  const main = page.getByRole('main');
  await expect(main).toContainText(reconciliationRequestId);
  await expect(main).toContainText('3');
  await expect(main).toContainText(/12[,.]34\s*%|1234/);
  const handler = route => route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({code:'INTERNAL_ERROR',message:'Unavailable',requestId:'s4-class-reconciliation-500'})});
  await page.route('**/api/admin/finance/class-reconciliation**', handler);
  try {
    const failed = page.waitForResponse(res => isApiResponse(res, 'GET', '/api/admin/finance/class-reconciliation') && res.status() === 500);
    await page.reload();
    await reconciliationTab.click();
    await failed;
    await expect(page.getByRole('alert')).toContainText('s4-class-reconciliation-500');
    await expect(main).not.toContainText(reconciliationRequestId);
    const content = await main.innerText();
    for (const marker of DEMO_ONLY_MARKERS) expect(content).not.toContain(marker);
  } finally { await page.unroute('**/api/admin/finance/class-reconciliation**', handler); }
});









