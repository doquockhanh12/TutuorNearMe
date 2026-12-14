import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import {
  approve,
  available,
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
  tutor,
  vnd,
} from './s4-e07-fixture.mjs';

const CONFIRM_FN = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const CLOSEOUT_FN = 'tnm_private.class_financial_closeout_try(uuid)';
const SETTLE_FN = 'tnm_private.class_settlement_post_clean(uuid)';

const CLASS_GROSS = BigInt(total); // 720,000 VND = 4 x 180,000 VND
const OPENING_LEARNER_DEPOSIT = CLASS_GROSS * 2n + 50_000n; // 1,490,000 VND
const PENDING_PAYOUT_AMOUNT = 200_000n;
const CURRENT_DEPOSIT_AMOUNT = 800_000n;
const FEE_CHANGE_REASON = 'Kiểm định biểu phí lịch sử và bảo toàn sổ cái FIN-18/FIN-23.';
const DEMO_ONLY_MARKERS = ['TEST MONEY', 'esc-101', 'pay-101', 'minhanh', 'giabao', 'demo1234'];
const NAV_BATCH_MAX = 5;
const NAV_COOLDOWN_MS = 61_000;
let navsInBatch = 0;

async function resetNavigationBatchCooldown() {
  await delay(NAV_COOLDOWN_MS);
  navsInBatch = 0;
}

async function ensureNavigationSlot() {
  if (navsInBatch >= NAV_BATCH_MAX) {
    await resetNavigationBatchCooldown();
  }
  navsInBatch += 1;
}

const ACCOUNT_TYPE_LABELS = {
  user_available: 'Số dư khả dụng',
  escrow_liability: 'Nghĩa vụ ký quỹ',
  payout_pending: 'Chờ chi trả',
  platform_revenue: 'Doanh thu nền tảng',
  payment_clearing: 'Đối ứng thanh toán',
};

function toHundredths(value) {
  const text = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new Error(`Unexpected decimal amount: ${text}`);
  const [, sign, whole, frac = ''] = match;
  if (frac.slice(2) && !/^0+$/.test(frac.slice(2))) throw new Error(`Sub-hundredth amount: ${text}`);
  const scaled = BigInt(whole) * 100n + BigInt(frac.slice(0, 2).padEnd(2, '0'));
  return sign === '-' ? -scaled : scaled;
}

function formatFeePercent(bps) {
  return Number.isInteger(bps) && bps >= 0 && bps <= 10000
    ? `${(bps / 100).toLocaleString('vi-VN')}%`
    : 'Chưa xác định';
}

function formatAdminVnd(value) {
  return `${BigInt(String(value)).toLocaleString('vi-VN')} VND`;
}

function formatHundredthsVnd(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return 'Chưa có dữ liệu';
  const amount = BigInt(value);
  const fraction = (amount % 100n).toString().padStart(2, '0').replace(/0+$/, '');
  return `${(amount / 100n).toLocaleString('vi-VN')}${fraction ? `,${fraction}` : ''} đ`;
}

function computeExpectedFeeSplit(grossMinor, feeBps) {
  const grossHundredths = grossMinor * 100n;
  const feeHundredths = (grossHundredths * BigInt(feeBps) + 5000n) / 10000n;
  const netHundredths = grossHundredths - feeHundredths;
  expect(feeHundredths % 100n, `whole-VND fee split at ${feeBps} bps`).toBe(0n);
  const feeMinor = feeHundredths / 100n;
  const netMinor = netHundredths / 100n;
  expect(feeMinor + netMinor).toBe(grossMinor);
  return { grossHundredths, feeHundredths, netHundredths, feeMinor, netMinor };
}

function attachReadGuards(pagesByRole, origin) {
  const nonGetApiRequests = [];
  const loopbackFailures = [];
  const runtimePageErrors = [];
  const unexpectedConsoleErrors = [];
  const detachFns = [];

  for (const [role, page] of Object.entries(pagesByRole)) {
    const onRequest = (request) => {
      const url = new URL(request.url());
      if (url.origin !== origin || !url.pathname.startsWith('/api/')) return;
      const method = request.method().toUpperCase();
      if (method !== 'GET' && method !== 'HEAD' && url.pathname !== '/api/auth/refresh') {
        nonGetApiRequests.push({ role, method, path: url.pathname });
      }
    };
    const onResponse = (response) => {
      const url = new URL(response.url());
      if (url.origin !== origin || response.status() < 400) return;
      loopbackFailures.push({ role, method: response.request().method(), path: url.pathname, status: response.status() });
    };
    const onRequestFailed = (request) => {
      const url = new URL(request.url());
      if (url.origin !== origin) return;
      const reason = request.failure()?.errorText || 'failed';
      if (reason.includes('net::ERR_ABORTED')) return;
      loopbackFailures.push({
        role,
        method: request.method(),
        path: url.pathname,
        status: null,
        reason,
      });
    };
    const onPageError = (error) => runtimePageErrors.push(`${role}: ${error.message}`);
    const onConsole = (message) => {
      if (message.type() !== 'error') return;
      const locUrl = message.location()?.url || '';
      if (locUrl && !locUrl.startsWith(origin)) return;
      const text = message.text();
      if (text.includes('net::ERR_FAILED') && !locUrl.startsWith(origin)) return;
      unexpectedConsoleErrors.push({ role, text });
    };

    page.on('request', onRequest);
    page.on('response', onResponse);
    page.on('requestfailed', onRequestFailed);
    page.on('pageerror', onPageError);
    page.on('console', onConsole);
    detachFns.push(() => {
      page.off('request', onRequest);
      page.off('response', onResponse);
      page.off('requestfailed', onRequestFailed);
      page.off('pageerror', onPageError);
      page.off('console', onConsole);
    });
  }

  return {
    nonGetApiRequests,
    loopbackFailures,
    runtimePageErrors,
    unexpectedConsoleErrors,
    detach() {
      for (const fn of detachFns) fn();
    },
  };
}

async function openSuperAdmin() {
  const { hashAccountPassword } = await import(
    pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')).href
  );
  const id = randomUUID();
  const uid = randomUUID();
  const email = `s4-hist-sa-${uid}@example.test`;
  const password = `S4-HistSA-${randomBytes(16).toString('hex')}`;
  const phone = '12025550891';

  await db.query(
    `INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
     VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`,
    [uid, email, phone],
  );
  await db.query(
    `INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
     VALUES($1,$2,'super_admin',$3,'SuperAdmin đối soát lịch sử','SuperAdmin đối soát lịch sử')`,
    [id, uid, `sa_hist_${id.replaceAll('-', '').slice(0, 16)}`],
  );
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [
    id,
    await hashAccountPassword(password),
  ]);
  await db.query(
    "INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",
    [id, createHash('sha256').update(email).digest('hex')],
  );

  const context = await tutor.context.browser().newContext({
    baseURL: live.origin,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  const csrfRes = await page.request.get('/api/auth/csrf');
  expect(csrfRes.status(), 'super_admin csrf').toBe(200);
  const loginRes = await page.request.post('/api/auth/login', {
    headers: { Origin: live.origin, 'X-CSRF-Token': (await csrfRes.json()).csrfToken },
    data: { email, password, role: 'super_admin' },
  });
  expect(loginRes.status(), 'super_admin login').toBe(200);
  const meRes = await page.request.get('/api/auth/me');
  expect(meRes.status(), 'super_admin me').toBe(200);
  const me = await meRes.json();
  expect(me.user.role).toBe('super_admin');
  expect(me.context.accountId).toBe(id);

  return {
    id,
    context,
    page,
    headers: { 'X-Account-Id': me.context.accountId, 'X-Account-Context': me.context.context },
  };
}

async function readSuperAdminSettings(superAdmin) {
  const res = await superAdmin.page.request.get('/api/super-admin/settings', { headers: superAdmin.headers });
  expect(res.status(), 'GET /api/super-admin/settings').toBe(200);
  const body = await res.json();
  expect(Number.isInteger(body.platformFeeBps)).toBe(true);
  expect(body.revision).toBeTruthy();
  return body;
}

async function updatePlatformFee(superAdmin, targetFeeBps) {
  const current = await readSuperAdminSettings(superAdmin);
  if (current.platformFeeBps === targetFeeBps) return current;

  const csrfRes = await superAdmin.page.request.get('/api/auth/csrf/session', { headers: superAdmin.headers });
  expect(csrfRes.status(), 'super_admin session csrf').toBe(200);
  const { csrfToken } = await csrfRes.json();

  const patchRes = await superAdmin.page.request.patch('/api/super-admin/settings', {
    headers: { ...superAdmin.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
    data: { revision: current.revision, platformFeeBps: targetFeeBps, reason: FEE_CHANGE_REASON },
  });
  expect(patchRes.status(), 'PATCH /api/super-admin/settings').toBe(200);
  const updated = await readSuperAdminSettings(superAdmin);
  expect(updated.platformFeeBps).toBe(targetFeeBps);
  expect(updated.revision).not.toBe(current.revision);
  return updated;
}

async function createAndFundClass(offering, goal) {
  const requestId = await create(offering, goal);
  await approve(requestId);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  const bound = await expectBound(requestId);

  const { rows: allocations } = await db.query(
    `SELECT a.escrow_id, o.status, o.amount_minor::text AS amount_minor
     FROM tnm_private.request_tuition_allocations a
     JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
     WHERE a.request_id = $1
     ORDER BY a.escrow_id`,
    [requestId],
  );
  expect(allocations).toHaveLength(4);
  expect(allocations.every((row) => row.status === 'held' && row.amount_minor === '180000')).toBe(true);

  const { rows: holdTxs } = await db.query(
    `SELECT id FROM public.ledger_transactions
     WHERE reference_id = $1 AND transaction_type = 'escrow_hold' AND status = 'posted'
     ORDER BY created_at DESC, id DESC`,
    [requestId],
  );
  expect(holdTxs).toHaveLength(1);

  return {
    requestId,
    lessons: bound.lessons,
    allocations,
    holdTxId: holdTxs[0].id,
  };
}

async function settleClassCleanly(requestId) {
  const clock = createClockFreezer();
  let settlementDefaultRestored = true;
  try {
    const { rows: windows } = await db.query(
      `SELECT lesson_id, opens_at, deadline_at, revision
       FROM tnm_private.lesson_completion_windows
       WHERE request_id = $1
       ORDER BY original_ordinal`,
      [requestId],
    );
    expect(windows).toHaveLength(4);

    for (const window of windows) {
      await clock.freeze(CONFIRM_FN, new Date(window.opens_at.getTime() + 1));
      const receipt = await post(
        learner,
        `/api/lessons/${window.lesson_id}/completion-review`,
        {
          operationId: randomUUID(),
          expectedRevision: window.revision,
          decision: 'approve',
          assessment: 'Buổi học hoàn thành đầy đủ nội dung theo lịch đã chốt.',
          tutorOnTime: true,
          tutorTaughtFullDuration: true,
        },
        200,
      );
      expect(receipt.status).toBe('completed');
    }
    await clock.restore();

    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
    await clock.freeze(CLOSEOUT_FN, closeout);
    const { rows: [readiness] } = await db.query(
      `SELECT tnm_private.canonical_bound_funding_valid($1) AS funded,
              tnm_private.class_material_obligations_ready($1, $2) AS materials,
              (SELECT count(*)::int FROM tnm_private.class_absence_liability_rows($1) WHERE state = 'clear') AS cleared`,
      [requestId, closeout],
    );
    expect(readiness).toEqual({ funded: true, materials: true, cleared: 8 });
    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [requestId])).rows)
      .toEqual([{ marked: true }]);

    const settlementInstant = new Date(closeout.getTime() + 24 * 3_600_000 + 1);
    await clock.freeze(SETTLE_FN, settlementInstant);
    await db.query(
      `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementInstant.toISOString()}'`,
    );
    settlementDefaultRestored = false;
    let settlementTxId;
    try {
      settlementTxId = (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [requestId])).rows[0].id;
    } finally {
      await db.query(
        'ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()',
      );
      settlementDefaultRestored = true;
    }
    expect(settlementTxId).toBeTruthy();
    return settlementTxId;
  } finally {
    if (!settlementDefaultRestored) {
      await db.query(
        'ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()',
      );
    }
    await clock.restore();
  }
}

async function queryPostedJournalSummary() {
  const { rows: balances } = await db.query(
    `SELECT a.account_type,
            a.currency,
            COALESCE(sum(e.amount_minor), 0)::text AS balance_minor,
            COALESCE(sum(e.amount_exact), 0.00)::text AS balance_exact
     FROM public.financial_accounts a
     LEFT JOIN (
       SELECT le.financial_account_id, le.amount_minor, le.amount_exact
       FROM public.ledger_entries le
       JOIN public.ledger_transactions lt ON lt.id = le.transaction_id
       WHERE lt.status = 'posted'
     ) e ON e.financial_account_id = a.id
     GROUP BY a.account_type, a.currency
     ORDER BY a.account_type, a.currency`,
  );
  const { rows: [reconciliation] } = await db.query(
    `SELECT count(*) FILTER (WHERE v.total_exact <> 0)::int AS unbalanced_exact,
            count(*) FILTER (WHERE v.total_minor <> 0)::int AS unbalanced_minor,
            count(*) FILTER (WHERE v.entries < 2)::int AS empty_posted,
            count(*)::int AS total_posted
     FROM (
       SELECT t.id,
              COALESCE(sum(e.amount_exact), 0) AS total_exact,
              COALESCE(sum(e.amount_minor), 0) AS total_minor,
              count(e.id) AS entries
       FROM public.ledger_transactions t
       LEFT JOIN public.ledger_entries e ON e.transaction_id = t.id
       WHERE t.status = 'posted'
       GROUP BY t.id
     ) v`,
  );
  return { balances, reconciliation };
}

async function assertPostedJournalIntegrityAndAdminParity(adminActor, expectedFeeBps) {
  const journal = await queryPostedJournalSummary();
  expect(journal.reconciliation.unbalanced_exact).toBe(0);
  expect(journal.reconciliation.unbalanced_minor).toBe(0);
  expect(journal.reconciliation.empty_posted).toBe(0);
  expect(journal.reconciliation.total_posted).toBeGreaterThanOrEqual(5);

  // Double-entry zero-sum across all VND financial accounts in posted journal.
  const vndRows = journal.balances.filter((row) => row.currency === 'VND');
  expect(vndRows.reduce((sum, row) => sum + BigInt(row.balance_minor), 0n)).toBe(0n);
  expect(vndRows.reduce((sum, row) => sum + toHundredths(row.balance_exact), 0n)).toBe(0n);

  const summary = await get(adminActor, '/api/admin/finance', 200);
  expect(summary.source).toBe('posted_ledger');
  expect(summary.moneyMutations).toBe('BLOCKED');
  expect(summary.platformFeeBps).toBe(expectedFeeBps);
  expect(summary.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });
  expect(summary.balances.map((b) => ({ account_type: b.account_type, currency: b.currency, balance_minor: b.balance_minor })))
    .toEqual(journal.balances.map((b) => ({ account_type: b.account_type, currency: b.currency, balance_minor: b.balance_minor })));
  for (let i = 0; i < journal.balances.length; i++) {
    expect(toHundredths(summary.balances[i].balance_exact)).toBe(toHundredths(journal.balances[i].balance_exact));
  }
  return { journal, summary };
}

async function snapshotFinancialState() {
  const [
    ledgerTransactions,
    ledgerEntries,
    accountBalances,
    feeSnapshots,
    sandboxOperations,
    reservations,
    allocations,
    settlements,
    escrows,
    payoutRequests,
  ] = await Promise.all([
    db.query('SELECT id, to_jsonb(t) AS row FROM public.ledger_transactions t ORDER BY id'),
    db.query('SELECT id, transaction_id, to_jsonb(e) AS row FROM public.ledger_entries e ORDER BY id'),
    db.query(
      `SELECT financial_account_id, account_type, currency,
              balance_minor::text AS balance_minor, balance_exact::text AS balance_exact
       FROM public.financial_account_balances
       ORDER BY account_type, currency, financial_account_id`,
    ),
    db.query(
      `SELECT request_id, platform_fee_bps, source, source_id, to_jsonb(f) AS row
       FROM tnm_private.class_fee_snapshots f
       ORDER BY request_id`,
    ),
    db.query('SELECT id, kind, status, to_jsonb(o) AS row FROM tnm_private.wallet_sandbox_operations o ORDER BY id'),
    db.query(
      `SELECT request_id, amount_minor::text AS amount_minor, session_count, status, to_jsonb(r) AS row
       FROM tnm_private.request_tuition_reservations r
       ORDER BY request_id`,
    ),
    db.query(
      `SELECT request_id, escrow_id, to_jsonb(a) AS row
       FROM tnm_private.request_tuition_allocations a
       ORDER BY request_id, escrow_id`,
    ),
    db.query('SELECT to_jsonb(s) AS row FROM tnm_private.class_financial_settlements s ORDER BY to_jsonb(s)::text'),
    db.query('SELECT id, to_jsonb(e) AS row FROM public.escrows e ORDER BY id'),
    db.query('SELECT id, to_jsonb(p) AS row FROM public.payout_requests p ORDER BY id'),
  ]);

  return {
    ledgerTransactions: ledgerTransactions.rows,
    ledgerEntries: ledgerEntries.rows,
    accountBalances: accountBalances.rows,
    feeSnapshots: feeSnapshots.rows,
    sandboxOperations: sandboxOperations.rows,
    reservations: reservations.rows,
    allocations: allocations.rows,
    settlements: settlements.rows,
    escrows: escrows.rows,
    payoutRequests: payoutRequests.rows,
  };
}

let baselinePromise;
let baselineState;

async function ensureBaseline() {
  if (baselinePromise) return baselinePromise;
  baselinePromise = (async () => {
    await prepare();
    const admin = await openAdmin();
    const superAdmin = await openSuperAdmin();

    expect(learner.page.viewportSize()).toEqual({ width: 1440, height: 900 });
    expect(tutor.page.viewportSize()).toEqual({ width: 1440, height: 900 });
    expect(admin.page.viewportSize()).toEqual({ width: 1440, height: 900 });
    expect(superAdmin.page.viewportSize()).toEqual({ width: 1440, height: 900 });

    const { rows: [adminSession] } = await db.query(
      `SELECT b.session_id
       FROM public.app_session_bindings b
       JOIN public.users u ON u.auth_user_id = b.auth_user_id
       WHERE u.id = $1 AND b.revoked_at IS NULL
       ORDER BY b.created_at DESC LIMIT 1`,
      [admin.id],
    );
    expect(adminSession?.session_id).toBeTruthy();

    const initialSettings = await readSuperAdminSettings(superAdmin);
    const feeA = initialSettings.platformFeeBps;
    const feeB = feeA === 1500 ? 1200 : 1500;
    const splitA = computeExpectedFeeSplit(CLASS_GROSS, feeA);
    const splitB = computeExpectedFeeSplit(CLASS_GROSS, feeB);
    expect(splitA.netMinor).toBeGreaterThanOrEqual(PENDING_PAYOUT_AMOUNT);

    // 1. Opening deposit for learner.
    await deposit(Number(OPENING_LEARNER_DEPOSIT), learner.id);
    expect(await available(learner.id)).toBe(OPENING_LEARNER_DEPOSIT.toString());
    const { rows: [openingDepositTx] } = await db.query(
      `SELECT id FROM public.ledger_transactions
       WHERE transaction_type = 'deposit' AND status = 'posted'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    );
    expect(openingDepositTx?.id).toBeTruthy();

    // 2. Older settled class at feeA (creates real settled earnings + platform_revenue posting).
    const settledClass = await createAndFundClass(
      launchedOfferings[0],
      'Lớp lịch sử đã quyết toán ở biểu phí ban đầu FIN-23.',
    );
    const settledTxId = await settleClassCleanly(settledClass.requestId);

    // 3. Older active class with held/pending escrows at feeA (kept unsettled).
    const pendingEscrowClass = await createAndFundClass(
      launchedOfferings[1],
      'Lớp lịch sử đang giữ ký quỹ escrow ở biểu phí ban đầu FIN-23.',
    );

    // 4. Older pending payout created via real POST /api/payout-requests (kept pending).
    const pendingPayout = await post(
      tutor,
      '/api/payout-requests',
      { operationId: randomUUID(), amountMinor: PENDING_PAYOUT_AMOUNT.toString(), currency: 'VND' },
      201,
    );
    expect(pendingPayout).toMatchObject({
      kind: 'payout',
      status: 'pending',
      amountMinor: PENDING_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
      sandbox: true,
    });
    const { rows: [pendingPayoutTx] } = await db.query(
      `SELECT id FROM public.ledger_transactions
       WHERE transaction_type = 'payout_hold' AND status = 'posted'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    );
    expect(pendingPayoutTx?.id).toBeTruthy();

    // 5. Historical class without fee snapshot for FIN-18 reconciliation read path.
    // Limitation: Under current migrations/triggers, bound or settled classes cannot be created
    // without a class_fee_snapshots row (direct_consent inserts the snapshot and immutable guards
    // prevent deleting it). Without altering schema/guards or forging ledger rows, a real request
    // created via POST /api/requests prior to consent genuinely has zero class_fee_snapshots rows
    // and is queued in class_settlement_worker_retries (same fixture pattern as s4-admin-finance).
    const legacyNoSnapshotRequestId = await create(
      launchedOfferings[2],
      'Lớp lịch sử trước ảnh chụp biểu phí cần đối soát FIN-18.',
    );
    const { rows: [noSnapCount] } = await db.query(
      'SELECT count(*)::int AS count FROM tnm_private.class_fee_snapshots WHERE request_id = $1',
      [legacyNoSnapshotRequestId],
    );
    expect(noSnapCount.count).toBe(0);
    await db.query(
      `INSERT INTO tnm_private.class_settlement_worker_retries
       (request_id, failure_count, retry_at, reconciliation_required, last_sqlstate)
       VALUES ($1, 2, NULL, true, 'TF006')`,
      [legacyNoSnapshotRequestId],
    );

    // Verify baseline fee snapshots and balances before any test assertions.
    const { rows: baseSnapshots } = await db.query(
      `SELECT request_id, platform_fee_bps
       FROM tnm_private.class_fee_snapshots
       WHERE request_id = ANY($1::uuid[])`,
      [[settledClass.requestId, pendingEscrowClass.requestId, legacyNoSnapshotRequestId]],
    );
    expect(baseSnapshots).toHaveLength(2);
    const baseSnapshotMap = new Map(baseSnapshots.map((r) => [r.request_id, Number(r.platform_fee_bps)]));
    expect(baseSnapshotMap.get(settledClass.requestId)).toBe(feeA);
    expect(baseSnapshotMap.get(pendingEscrowClass.requestId)).toBe(feeA);
    expect(baseSnapshotMap.has(legacyNoSnapshotRequestId)).toBe(false);

    expect(await available(learner.id)).toBe('50000');
    expect(await available(tutor.id)).toBe((splitA.netMinor - PENDING_PAYOUT_AMOUNT).toString());

    baselineState = {
      admin,
      adminSessionId: adminSession.session_id,
      superAdmin,
      feeA,
      feeB,
      splitA,
      splitB,
      openingDepositTxId: openingDepositTx.id,
      settledClass: { ...settledClass, settlementTxId: settledTxId },
      pendingEscrowClass,
      pendingPayout: { ...pendingPayout, holdTxId: pendingPayoutTx.id },
      legacyNoSnapshotRequestId,
    };
    return baselineState;
  })();
  return baselinePromise;
}

after(async () => {
  await Promise.allSettled([
    baselineState?.superAdmin?.context?.close(),
    baselineState?.admin?.context?.close(),
  ]);
});

test('S4 FIN-18: historical class without snapshot displays unknown without backfill, admin only reads fee, and totals match posted journal', { timeout: 150_000 }, async () => {
  const ctx = await ensureBaseline();
  const { admin, adminSessionId, superAdmin, feeA, feeB, legacyNoSnapshotRequestId } = ctx;

  // 1. Before fee change: un-snapshotted historical class returns null in API & DB RPC, never feeA.
  const reconBefore = await get(admin, '/api/admin/finance/class-reconciliation?page=1&limit=20&order=desc', 200);
  const legacyBefore = reconBefore.data.find((row) => row.request_id === legacyNoSnapshotRequestId);
  expect(legacyBefore).toMatchObject({
    request_id: legacyNoSnapshotRequestId,
    failure_count: 2,
    platform_fee_bps_snapshot: null,
  });

  await db.query("SELECT set_config('tnm.actor_user_id',$1,false)", [admin.id]);
  try {
    const { rows: rpcRows } = await db.query(
      `SELECT request_id, failure_count, platform_fee_bps_snapshot
       FROM tnm_private.admin_class_reconciliation_with_fee($1::uuid, $2::uuid, NULL, NULL, 'desc', 21, 0)`,
      [admin.id, adminSessionId],
    );
    const rpcLegacy = rpcRows.find((row) => row.request_id === legacyNoSnapshotRequestId);
    expect(rpcLegacy).toEqual({
      request_id: legacyNoSnapshotRequestId,
      failure_count: 2,
      platform_fee_bps_snapshot: null,
    });
  } finally {
    await db.query('RESET tnm.actor_user_id');
  }

  // Snapshot posted ledger & fee snapshots before Super Admin updates current platform fee.
  const beforeFeeChangeLedger = await snapshotFinancialState();

  // 2. Super Admin changes today's platform fee (feeA -> feeB).
  const updatedSettings = await updatePlatformFee(superAdmin, feeB);

  // 3. Prove historical class without snapshot is NEVER backfilled with feeA or feeB.
  const { rows: [snapshotCountAfterChange] } = await db.query(
    'SELECT count(*)::int AS count FROM tnm_private.class_fee_snapshots WHERE request_id = $1',
    [legacyNoSnapshotRequestId],
  );
  expect(snapshotCountAfterChange.count).toBe(0);

  const reconAfter = await get(admin, '/api/admin/finance/class-reconciliation?page=1&limit=20&order=desc', 200);
  const legacyAfter = reconAfter.data.find((row) => row.request_id === legacyNoSnapshotRequestId);
  expect(legacyAfter).toMatchObject({
    request_id: legacyNoSnapshotRequestId,
    failure_count: 2,
    platform_fee_bps_snapshot: null,
  });

  // 4. Desktop 1440x900 /admin/finance: totals match posted journal, fee is read-only, legacy row displays unknown.
  const guards = attachReadGuards({ admin: admin.page }, live.origin);
  try {
    await ensureNavigationSlot();
    const summaryWait = responseFor(admin.page, 'GET', '/api/admin/finance');
    await admin.page.goto('/admin/finance');
    expect((await summaryWait).status()).toBe(200);

    const main = admin.page.getByRole('main');
    await expect(admin.page.getByRole('heading', { name: 'Tài chính', level: 1 })).toBeVisible();
    await expect(main).toContainText(`Phí nền tảng tiêu chuẩn hiện tại ${formatFeePercent(feeB)}`);

    // Admin has no editable fee controls on /admin/finance.
    await expect(main.locator('input[name*="fee" i], #admin-platform-fee')).toHaveCount(0);
    await expect(main.getByRole('button', { name: /Lưu cấu hình/i })).toHaveCount(0);

    // Every posted journal balance row matches API & rendered UI totals.
    const { summary } = await assertPostedJournalIntegrityAndAdminParity(admin, feeB);
    for (const row of summary.balances) {
      const label = ACCOUNT_TYPE_LABELS[row.account_type] || row.account_type;
      const formatted = row.currency === 'VND' ? formatAdminVnd(row.balance_minor) : row.balance_minor;
      await expect(main).toContainText(`${label} (${row.currency}): ${formatted}`);
    }
    await expect(main).toContainText('Giao dịch ghi sổ mất cân bằng: 0. Giao dịch thiếu bút toán đối ứng: 0.');

    const bodyText = await admin.page.locator('body').innerText();
    for (const marker of DEMO_ONLY_MARKERS) expect(bodyText).not.toContain(marker);
    expect(await admin.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    // Switch to Đối soát lớp tab and verify legacy no-snapshot class displays 'Chưa xác định' (never today's fee).
    const tablist = admin.page.getByRole('tablist', { name: 'Phân mục tài chính' });
    const reconWait = responseFor(admin.page, 'GET', '/api/admin/finance/class-reconciliation');
    await tablist.getByRole('tab', { name: 'Đối soát lớp', exact: true }).click();
    expect((await reconWait).status()).toBe(200);

    const tableRegion = admin.page.getByRole('region', { name: 'Bảng dữ liệu API' });
    const legacyRow = tableRegion.locator('tbody tr', { hasText: legacyNoSnapshotRequestId });
    await expect(legacyRow).toBeVisible();
    await expect(legacyRow.locator('td').nth(1)).toHaveText('2');
    await expect(legacyRow.locator('td').nth(2)).toHaveText('Chưa xác định');
    await expect(legacyRow).not.toContainText(formatFeePercent(feeB));
    await expect(legacyRow).not.toContainText(formatFeePercent(feeA));

    // Reload /admin/finance and re-open Đối soát lớp to confirm persistence and zero backfill.
    await ensureNavigationSlot();
    const reloadSummaryWait = responseFor(admin.page, 'GET', '/api/admin/finance');
    await admin.page.reload();
    expect((await reloadSummaryWait).status()).toBe(200);
    const reloadReconWait = responseFor(admin.page, 'GET', '/api/admin/finance/class-reconciliation');
    await admin.page.getByRole('tablist', { name: 'Phân mục tài chính' })
      .getByRole('tab', { name: 'Đối soát lớp', exact: true }).click();
    expect((await reloadReconWait).status()).toBe(200);
    await expect(
      admin.page.getByRole('region', { name: 'Bảng dữ liệu API' })
        .locator('tbody tr', { hasText: legacyNoSnapshotRequestId })
        .locator('td').nth(2),
    ).toHaveText('Chưa xác định');

    // Admin /admin/settings has no fee editor, and /super-admin/settings rejects Admin navigation.
    await ensureNavigationSlot();
    await admin.page.goto('/admin/settings');
    await expect(admin.page.getByRole('main')).toContainText('thuộc thẩm quyền Super Admin');
    await expect(admin.page.locator('#admin-platform-fee')).toHaveCount(0);
    await expect(admin.page.getByRole('button', { name: /Lưu cấu hình hệ thống/i })).toHaveCount(0);

    const superAdminCalls = [];
    const trackSuperAdminReq = (req) => {
      const url = new URL(req.url());
      if (url.origin === live.origin && url.pathname.startsWith('/api/super-admin')) {
        superAdminCalls.push(url.pathname);
      }
    };
    admin.page.on('request', trackSuperAdminReq);
    try {
      await ensureNavigationSlot();
      await admin.page.goto('/super-admin/settings');
      await expect(admin.page).toHaveURL((url) => url.pathname === '/admin/dashboard');
      expect(superAdminCalls).toEqual([]);
    } finally {
      admin.page.off('request', trackSuperAdminReq);
    }

    assert.deepEqual(guards.nonGetApiRequests, [], 'Admin read views must not emit API mutations');
    assert.deepEqual(guards.loopbackFailures, [], 'Admin read views had loopback failures');
    assert.deepEqual(guards.runtimePageErrors, [], 'Admin read views had runtime page errors');
    assert.deepEqual(guards.unexpectedConsoleErrors, [], 'Admin read views had console errors');
  } finally {
    guards.detach();
  }

  // 5. API enforcement: Admin cannot read or modify Super Admin fee settings or mutate /api/admin/finance.
  const { rows: [settingBeforeDenied] } = await db.query(
    "SELECT value, updated_at FROM public.platform_settings WHERE key = 'platform_fee_bps'",
  );

  const adminGetSuperSettings = await admin.page.request.get('/api/super-admin/settings', { headers: admin.headers });
  expect(adminGetSuperSettings.status()).toBe(403);
  expect((await adminGetSuperSettings.json()).code).toBe('FORBIDDEN');

  const adminCsrfRes = await admin.page.request.get('/api/auth/csrf/session', { headers: admin.headers });
  expect(adminCsrfRes.status()).toBe(200);
  const { csrfToken: adminCsrf } = await adminCsrfRes.json();

  const adminPatchSuperSettings = await admin.page.request.patch('/api/super-admin/settings', {
    headers: { ...admin.headers, Origin: live.origin, 'X-CSRF-Token': adminCsrf },
    data: {
      revision: updatedSettings.revision,
      platformFeeBps: feeA,
      reason: 'Kiểm tra từ chối quyền quản trị viên sửa phí nền tảng.',
    },
  });
  expect(adminPatchSuperSettings.status()).toBe(403);
  expect((await adminPatchSuperSettings.json()).code).toBe('FORBIDDEN');

  const adminPostFinance = await admin.page.request.post('/api/admin/finance', {
    headers: { ...admin.headers, Origin: live.origin, 'X-CSRF-Token': adminCsrf },
    data: { platformFeeBps: feeA },
  });
  expect([403, 404, 405]).toContain(adminPostFinance.status());

  const { rows: [settingAfterDenied] } = await db.query(
    "SELECT value, updated_at FROM public.platform_settings WHERE key = 'platform_fee_bps'",
  );
  expect(settingAfterDenied).toEqual(settingBeforeDenied);
  expect(settingAfterDenied.value).toBe(feeB);

  // Confirm zero backfill and zero ledger mutations during FIN-18 fee change & admin reads.
  const afterFin18Ledger = await snapshotFinancialState();
  assert.deepEqual(afterFin18Ledger, beforeFeeChangeLedger, 'Fee change and Admin reads must not backfill snapshots or mutate ledger postings');
  expect(pageErrors).toEqual([]);
});

test('S4 FIN-23: reading wallet, class, and finance preserves immutable postings, pending escrow/payout, historical balances, and fee snapshots across reload after current transactions', { timeout: 480_000 }, async () => {
  const ctx = await ensureBaseline();
  await resetNavigationBatchCooldown();
  const {
    admin,
    superAdmin,
    feeA,
    feeB,
    splitA,
    splitB,
    openingDepositTxId,
    settledClass,
    pendingEscrowClass,
    pendingPayout,
    legacyNoSnapshotRequestId,
  } = ctx;

  // Ensure current platform fee is feeB (also supports running this test standalone).
  await updatePlatformFee(superAdmin, feeB);

  const expectedTutorAvailableHistorical = splitA.netMinor - PENDING_PAYOUT_AMOUNT;
  const expectedTutorWithdrawableHistorical = splitA.netMinor - PENDING_PAYOUT_AMOUNT;

  // ---------------------------------------------------------------------------
  // 1. Snapshot ALL immutable financial postings & states BEFORE viewing UI.
  // ---------------------------------------------------------------------------
  const snapshotBeforeReads = await snapshotFinancialState();
  expect(snapshotBeforeReads.ledgerTransactions.length).toBeGreaterThanOrEqual(5);
  expect(snapshotBeforeReads.feeSnapshots.map((r) => [r.request_id, Number(r.platform_fee_bps)])).toEqual(
    expect.arrayContaining([
      [settledClass.requestId, feeA],
      [pendingEscrowClass.requestId, feeA],
    ]),
  );
  expect(snapshotBeforeReads.feeSnapshots.some((r) => r.request_id === legacyNoSnapshotRequestId)).toBe(false);

  const pendingLessonId = pendingEscrowClass.lessons[0].id;
  const pendingLessonBefore = await get(tutor, `/api/lessons/${pendingLessonId}`, 200);
  if (pendingLessonBefore.expectedTeachingIncomeHundredths != null) {
    expect(pendingLessonBefore.expectedTeachingIncomeHundredths).toBe(splitA.netHundredths.toString());
    expect(pendingLessonBefore.expectedTeachingIncomeHundredths).not.toBe(splitB.netHundredths.toString());
  }

  // ---------------------------------------------------------------------------
  // 2. View Wallet, Class, and Finance (desktop 1440x900) and prove ZERO mutations.
  // ---------------------------------------------------------------------------
  const readGuardsBefore = attachReadGuards(
    { learner: learner.page, tutor: tutor.page, admin: admin.page },
    live.origin,
  );
  try {
    // 2a. Learner Wallet + transaction detail + reload.
    await ensureNavigationSlot();
    const learnerWalletWait = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.goto('/learner/wallet');
    expect((await learnerWalletWait).status()).toBe(200);
    await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
    await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toContainText(vnd(50_000n));
    await expect(learner.page.locator('.wallet-card--escrow .wallet-card-amount')).toContainText(vnd(CLASS_GROSS));

    const learnerTxDetailWait = responseFor(learner.page, 'GET', `/api/wallet/me/transactions/${openingDepositTxId}`);
    await learner.page.getByRole('button', { name: `Xem ${openingDepositTxId.slice(0, 8)}`, exact: true }).click();
    expect((await learnerTxDetailWait).status()).toBe(200);
    const learnerTxDialog = learner.page.getByRole('region', { name: 'Chi tiết giao dịch ví' });
    await expect(learnerTxDialog).toContainText(openingDepositTxId);
    await expect(learnerTxDialog).toContainText(vnd(OPENING_LEARNER_DEPOSIT));
    await learnerTxDialog.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();

    await ensureNavigationSlot();
    const learnerReloadWait = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.reload();
    expect((await learnerReloadWait).status()).toBe(200);
    await expect(learner.page.locator('.wallet-card--escrow .wallet-card-amount')).toContainText(vnd(CLASS_GROSS));

    // 2b. Learner Class / Request Details (pending escrow class + settled class).
    for (const targetRequestId of [pendingEscrowClass.requestId, settledClass.requestId]) {
      await ensureNavigationSlot();
      const reqWait = responseFor(learner.page, 'GET', pathFor(targetRequestId));
      await learner.page.goto(`/requests/${targetRequestId}`);
      expect((await reqWait).status()).toBe(200);
      await expect(learner.page.getByRole('heading', { name: 'Chi tiết yêu cầu học', exact: true })).toBeVisible();
      const fundingSection = learner.page.getByRole('region', { name: 'Học phí yêu cầu học' });
      await expect(fundingSection).toContainText('Đã giữ học phí cho lịch học');
      await expect(fundingSection).toContainText(vnd(CLASS_GROSS));
    }

    // 2c. Tutor Wallet (pending escrow + pending payout + settled earnings + Income Analytics) + reload.
    await ensureNavigationSlot();
    const tutorWalletWait = responseFor(tutor.page, 'GET', '/api/wallet/me');
    await tutor.page.goto('/tutor/wallet');
    expect((await tutorWalletWait).status()).toBe(200);
    await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(tutor.page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
      .toContainText(vnd(expectedTutorAvailableHistorical));
    await expect(tutor.page.locator('.tutor-wallet-balance--available'))
      .toContainText(`Thu nhập đủ điều kiện rút: ${vnd(expectedTutorWithdrawableHistorical)}`);
    await expect(tutor.page.locator('.tutor-wallet-balance--escrow')).toContainText(vnd(CLASS_GROSS));
    await expect(tutor.page.locator('.tutor-wallet-balance--escrow'))
      .toContainText(`Đang chờ giải ngân: ${vnd(PENDING_PAYOUT_AMOUNT)}`);
    await expect(tutor.page.locator('.tutor-wallet-balance--settled')).toContainText(vnd(splitA.netMinor));

    const payoutTabWait = responseFor(tutor.page, 'GET', '/api/payout-requests');
    await tutor.page.locator('.wallet-sandbox').getByRole('button', { name: 'Yêu cầu rút', exact: true }).click();
    expect((await payoutTabWait).status()).toBe(200);
    const pendingPayoutRow = tutor.page.locator('.wallet-sandbox__table tbody tr', { hasText: pendingPayout.id });
    await expect(pendingPayoutRow).toContainText(vnd(PENDING_PAYOUT_AMOUNT));
    await expect(pendingPayoutRow).toContainText('Đang chờ');

    const escrowTabWait = responseFor(tutor.page, 'GET', '/api/wallet/me/escrows');
    await tutor.page.locator('.wallet-sandbox').getByRole('button', { name: 'Khoản giữ', exact: true }).click();
    expect((await escrowTabWait).status()).toBe(200);
    const pendingEscrowRow = tutor.page.locator('.wallet-sandbox__table tbody tr', {
      hasText: pendingEscrowClass.allocations[0].escrow_id,
    });
    await expect(pendingEscrowRow).toContainText('Đang giữ');

    const earningsWait = responseFor(tutor.page, 'GET', '/api/wallet/me/earnings');
    await tutor.page.getByRole('button', { name: 'Phân tích thu nhập' }).click();
    expect((await earningsWait).status()).toBe(200);
    const earningsCard = (label) => tutor.page.locator('.tutor-income .income-summary section', {
      has: tutor.page.getByRole('heading', { name: label, exact: true }),
    });
    await expect(earningsCard('Đã quyết toán hợp lệ')).toContainText(vnd(splitA.netMinor));
    await expect(earningsCard('Đủ điều kiện rút')).toContainText(vnd(expectedTutorWithdrawableHistorical));
    await expect(earningsCard('Đang chờ chi')).toContainText(vnd(PENDING_PAYOUT_AMOUNT));
    await expect(earningsCard('Đã rút')).toContainText(vnd(0));
    await tutor.page.getByRole('button', { name: 'Ví & Số dư' }).click();

    // 2d. Tutor Class Detail (pending escrow class + settled class).
    await ensureNavigationSlot();
    const pendingLessonDetailWait = responseFor(tutor.page, 'GET', `/api/lessons/${pendingLessonId}`);
    await tutor.page.goto(`/tutor/classes/${pendingEscrowClass.requestId}`);
    expect((await pendingLessonDetailWait).status()).toBe(200);
    await expect(tutor.page.locator('section[aria-label="Thu nhập dự kiến của lớp"]'))
      .toContainText(formatHundredthsVnd(pendingLessonBefore.expectedTeachingIncomeHundredths));

    await ensureNavigationSlot();
    const settledLessonDetailWait = responseFor(tutor.page, 'GET', `/api/lessons/${settledClass.lessons[0].id}`);
    await tutor.page.goto(`/tutor/classes/${settledClass.requestId}`);
    expect((await settledLessonDetailWait).status()).toBe(200);
    await expect(tutor.page.getByRole('main')).toContainText('4/4 buổi');

    // 2e. Admin Finance (summary + transactions + entries of historic settled tx + escrows + payouts + reconciliation).
    await ensureNavigationSlot();
    const adminSummaryWait = responseFor(admin.page, 'GET', '/api/admin/finance');
    await admin.page.goto('/admin/finance');
    expect((await adminSummaryWait).status()).toBe(200);
    const adminTablist = admin.page.getByRole('tablist', { name: 'Phân mục tài chính' });

    const adminTxWait = responseFor(admin.page, 'GET', '/api/admin/finance/transactions');
    await adminTablist.getByRole('tab', { name: 'Giao dịch', exact: true }).click();
    expect((await adminTxWait).status()).toBe(200);

    const txRegion = admin.page.getByRole('region', { name: 'Bảng dữ liệu API' });
    const settledTxRow = txRegion.locator('tbody tr', { hasText: settledClass.settlementTxId });
    const settledDetailWait = responseFor(admin.page, 'GET', `/api/admin/finance/transactions/${settledClass.settlementTxId}`);
    await settledTxRow.getByRole('button', { name: 'Xem', exact: true }).click();
    expect((await settledDetailWait).status()).toBe(200);

    const settledEntriesWait = responseFor(admin.page, 'GET', `/api/admin/finance/transactions/${settledClass.settlementTxId}/entries`);
    await admin.page.getByRole('button', { name: 'Xem bút toán', exact: true }).click();
    const settledEntriesRes = await settledEntriesWait;
    expect(settledEntriesRes.status()).toBe(200);
    const settledEntriesBefore = await settledEntriesRes.json();
    expect(settledEntriesBefore.data.reduce((sum, entry) => sum + BigInt(entry.amount_minor), 0n)).toBe(0n);
    await admin.page.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();

    for (const [tabName, apiPath] of [
      ['Escrow', '/api/admin/finance/escrows'],
      ['Chi trả', '/api/admin/finance/payouts'],
      ['Đối soát lớp', '/api/admin/finance/class-reconciliation'],
    ]) {
      const wait = responseFor(admin.page, 'GET', apiPath);
      await adminTablist.getByRole('tab', { name: tabName, exact: true }).click();
      expect((await wait).status()).toBe(200);
    }

    assert.deepEqual(readGuardsBefore.nonGetApiRequests, [], 'Viewing wallet/class/finance must not send write requests');
    assert.deepEqual(readGuardsBefore.loopbackFailures, [], 'Read pass had unexpected loopback failures');
    assert.deepEqual(readGuardsBefore.runtimePageErrors, [], 'Read pass had runtime page errors');
    assert.deepEqual(readGuardsBefore.unexpectedConsoleErrors, [], 'Read pass had console errors');
  } finally {
    readGuardsBefore.detach();
  }

  const snapshotAfterReads = await snapshotFinancialState();
  assert.deepEqual(
    snapshotAfterReads,
    snapshotBeforeReads,
    'Viewing wallet, class, and finance must not mutate any ledger posting, balance, escrow, payout, or fee snapshot',
  );

  // ---------------------------------------------------------------------------
  // 3. Execute NEW current transactions at feeB (current deposit + current class).
  // ---------------------------------------------------------------------------
  const currentDepositIntent = await post(
    learner,
    '/api/payments/intents',
    { operationId: randomUUID(), amountMinor: CURRENT_DEPOSIT_AMOUNT.toString(), currency: 'VND' },
    201,
  );
  const currentDepositProcessed = await post(
    learner,
    `/api/payments/${currentDepositIntent.id}/process`,
    { operationId: randomUUID() },
    201,
  );
  expect(currentDepositProcessed.status).toBe('succeeded');
  const { rows: [currentDepositOp] } = await db.query(
    'SELECT final_transaction_id FROM tnm_private.wallet_sandbox_operations WHERE id = $1',
    [currentDepositIntent.id],
  );
  const currentDepositTxId = currentDepositOp.final_transaction_id;
  expect(currentDepositTxId).toBeTruthy();

  const currentClass = await createAndFundClass(
    launchedOfferings[3],
    'Lớp giao dịch hiện tại sau khi đổi biểu phí FIN-23.',
  );

  // ---------------------------------------------------------------------------
  // 4. Snapshot after current transactions & prove historical immutability.
  // ---------------------------------------------------------------------------
  const snapshotAfterCurrentTx = await snapshotFinancialState();

  const priorTxIds = new Set(snapshotBeforeReads.ledgerTransactions.map((r) => r.id));
  const newTxIds = snapshotAfterCurrentTx.ledgerTransactions
    .filter((r) => !priorTxIds.has(r.id))
    .map((r) => r.id)
    .sort();
  assert.deepEqual(
    newTxIds,
    [currentDepositTxId, currentClass.holdTxId].sort(),
    'Only the intended current deposit and current class escrow_hold postings may be added',
  );

  // Every historical ledger transaction and ledger entry is byte-for-byte unchanged.
  assert.deepEqual(
    snapshotAfterCurrentTx.ledgerTransactions.filter((r) => priorTxIds.has(r.id)),
    snapshotBeforeReads.ledgerTransactions,
    'Historical ledger_transactions must remain immutable',
  );
  assert.deepEqual(
    snapshotAfterCurrentTx.ledgerEntries.filter((r) => priorTxIds.has(r.transaction_id)),
    snapshotBeforeReads.ledgerEntries,
    'Historical ledger_entries must remain immutable',
  );

  // Historical sandbox operations (including pending escrow & pending payout), reservations,
  // allocations, settlements, and legacy tables are preserved identically.
  const priorOpIds = new Set(snapshotBeforeReads.sandboxOperations.map((r) => r.id));
  assert.deepEqual(
    snapshotAfterCurrentTx.sandboxOperations.filter((r) => priorOpIds.has(r.id)),
    snapshotBeforeReads.sandboxOperations,
    'Historical escrow, deposit, and pending payout operations must remain preserved',
  );
  const priorReqIds = new Set(snapshotBeforeReads.reservations.map((r) => r.request_id));
  assert.deepEqual(
    snapshotAfterCurrentTx.reservations.filter((r) => priorReqIds.has(r.request_id)),
    snapshotBeforeReads.reservations,
    'Historical tuition reservations must remain preserved',
  );
  assert.deepEqual(
    snapshotAfterCurrentTx.allocations.filter((r) => priorReqIds.has(r.request_id)),
    snapshotBeforeReads.allocations,
    'Historical tuition allocations must remain preserved',
  );
  assert.deepEqual(
    snapshotAfterCurrentTx.settlements,
    snapshotBeforeReads.settlements,
    'Historical class_financial_settlements must remain preserved',
  );
  assert.deepEqual(snapshotAfterCurrentTx.escrows, snapshotBeforeReads.escrows);
  assert.deepEqual(snapshotAfterCurrentTx.payoutRequests, snapshotBeforeReads.payoutRequests);

  // Fee snapshots preserved: older classes stay at feeA, currentClass is feeB, legacy has 0 rows.
  const feeSnapAfterMap = new Map(
    snapshotAfterCurrentTx.feeSnapshots.map((r) => [r.request_id, Number(r.platform_fee_bps)]),
  );
  expect(feeSnapAfterMap.get(settledClass.requestId)).toBe(feeA);
  expect(feeSnapAfterMap.get(pendingEscrowClass.requestId)).toBe(feeA);
  expect(feeSnapAfterMap.get(currentClass.requestId)).toBe(feeB);
  expect(feeSnapAfterMap.has(legacyNoSnapshotRequestId)).toBe(false);
  assert.deepEqual(
    snapshotAfterCurrentTx.feeSnapshots.filter((r) => r.request_id !== currentClass.requestId),
    snapshotBeforeReads.feeSnapshots,
    'Historical class_fee_snapshots must remain immutable',
  );

  // Exact balance checks after current transactions.
  const expectedLearnerAvailableAfter = 50_000n + CURRENT_DEPOSIT_AMOUNT - CLASS_GROSS; // 130,000 VND
  const expectedCombinedHeld = CLASS_GROSS * 2n; // 1,440,000 VND
  expect(await available(learner.id)).toBe(expectedLearnerAvailableAfter.toString());
  expect(await available(tutor.id)).toBe(expectedTutorAvailableHistorical.toString());

  const { summary: adminSummaryAfter } = await assertPostedJournalIntegrityAndAdminParity(admin, feeB);
  expect(adminSummaryAfter.balances.find((b) => b.account_type === 'platform_revenue' && b.currency === 'VND')?.balance_minor)
    .toBe(splitA.feeMinor.toString());
  expect(adminSummaryAfter.balances.find((b) => b.account_type === 'payout_pending' && b.currency === 'VND')?.balance_minor)
    .toBe(PENDING_PAYOUT_AMOUNT.toString());

  // ---------------------------------------------------------------------------
  // 5. Reload historic records in Wallet, Class, and Finance after current tx
  //    and prove zero mutations from reloading.
  // ---------------------------------------------------------------------------
  const readGuardsAfter = attachReadGuards(
    { learner: learner.page, tutor: tutor.page, admin: admin.page },
    live.origin,
  );
  try {
    // 5a. Reload Learner Wallet & re-open historical deposit transaction detail.
    await ensureNavigationSlot();
    const lwWait = responseFor(learner.page, 'GET', '/api/wallet/me');
    await learner.page.goto('/learner/wallet');
    expect((await lwWait).status()).toBe(200);
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount'))
      .toContainText(vnd(expectedLearnerAvailableAfter));
    await expect(learner.page.locator('.wallet-card--escrow .wallet-card-amount'))
      .toContainText(vnd(expectedCombinedHeld));

    const histTxWait = responseFor(learner.page, 'GET', `/api/wallet/me/transactions/${openingDepositTxId}`);
    await learner.page.getByRole('button', { name: `Xem ${openingDepositTxId.slice(0, 8)}`, exact: true }).click();
    expect((await histTxWait).status()).toBe(200);
    await expect(learner.page.getByRole('region', { name: 'Chi tiết giao dịch ví' }))
      .toContainText(vnd(OPENING_LEARNER_DEPOSIT));

    // 5b. Reload historic Learner Request Details.
    for (const targetRequestId of [pendingEscrowClass.requestId, settledClass.requestId]) {
      await ensureNavigationSlot();
      const reqWait = responseFor(learner.page, 'GET', pathFor(targetRequestId));
      await learner.page.goto(`/requests/${targetRequestId}`);
      expect((await reqWait).status()).toBe(200);
      await ensureNavigationSlot();
      const reloadWait = responseFor(learner.page, 'GET', pathFor(targetRequestId));
      await learner.page.reload();
      expect((await reloadWait).status()).toBe(200);
      await expect(learner.page.getByRole('region', { name: 'Học phí yêu cầu học' }))
        .toContainText(vnd(CLASS_GROSS));
    }

    // 5c. Reload Tutor Wallet & verify pending payout, historical settled earnings, and pending escrows preserved.
    await ensureNavigationSlot();
    const twWait = responseFor(tutor.page, 'GET', '/api/wallet/me');
    await tutor.page.goto('/tutor/wallet');
    expect((await twWait).status()).toBe(200);
    await expect(tutor.page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
      .toContainText(vnd(expectedTutorAvailableHistorical));
    await expect(tutor.page.locator('.tutor-wallet-balance--escrow')).toContainText(vnd(expectedCombinedHeld));
    await expect(tutor.page.locator('.tutor-wallet-balance--escrow'))
      .toContainText(`Đang chờ giải ngân: ${vnd(PENDING_PAYOUT_AMOUNT)}`);
    await expect(tutor.page.locator('.tutor-wallet-balance--settled')).toContainText(vnd(splitA.netMinor));

    const payoutReloadWait = responseFor(tutor.page, 'GET', '/api/payout-requests');
    await tutor.page.locator('.wallet-sandbox').getByRole('button', { name: 'Yêu cầu rút', exact: true }).click();
    expect((await payoutReloadWait).status()).toBe(200);
    const pendingPayoutRowAfter = tutor.page.locator('.wallet-sandbox__table tbody tr', { hasText: pendingPayout.id });
    await expect(pendingPayoutRowAfter).toContainText(vnd(PENDING_PAYOUT_AMOUNT));
    await expect(pendingPayoutRowAfter).toContainText('Đang chờ');

    const earningsAfterWait = responseFor(tutor.page, 'GET', '/api/wallet/me/earnings');
    await tutor.page.getByRole('button', { name: 'Phân tích thu nhập' }).click();
    expect((await earningsAfterWait).status()).toBe(200);
    const earningsCard = (label) => tutor.page.locator('.tutor-income .income-summary section', {
      has: tutor.page.getByRole('heading', { name: label, exact: true }),
    });
    await expect(earningsCard('Đã quyết toán hợp lệ')).toContainText(vnd(splitA.netMinor));
    await expect(earningsCard('Đủ điều kiện rút')).toContainText(vnd(expectedTutorWithdrawableHistorical));
    await expect(earningsCard('Đang chờ chi')).toContainText(vnd(PENDING_PAYOUT_AMOUNT));
    await expect(earningsCard('Đã rút')).toContainText(vnd(0));

    // 5d. Reload historic Tutor Class Detail & prove feeA projection preserved while currentClass uses feeB.
    await ensureNavigationSlot();
    const pendingLessonAfterWait = responseFor(tutor.page, 'GET', `/api/lessons/${pendingLessonId}`);
    await tutor.page.goto(`/tutor/classes/${pendingEscrowClass.requestId}`);
    const pendingLessonAfterRes = await pendingLessonAfterWait;
    expect(pendingLessonAfterRes.status()).toBe(200);
    const pendingLessonAfter = await pendingLessonAfterRes.json();
    expect(pendingLessonAfter.expectedTeachingIncomeHundredths)
      .toBe(pendingLessonBefore.expectedTeachingIncomeHundredths);
    expect(pendingLessonAfter.fee_per_session_minor).toBe(pendingLessonBefore.fee_per_session_minor);
    await expect(tutor.page.locator('section[aria-label="Thu nhập dự kiến của lớp"]'))
      .toContainText(formatHundredthsVnd(pendingLessonBefore.expectedTeachingIncomeHundredths));

    const currentLessonDetail = await get(tutor, `/api/lessons/${currentClass.lessons[0].id}`, 200);
    if (currentLessonDetail.expectedTeachingIncomeHundredths != null) {
      expect(currentLessonDetail.expectedTeachingIncomeHundredths).toBe(splitB.netHundredths.toString());
    }

    // 5e. Reload Admin Finance & verify historic settled transaction entries + unknown legacy snapshot preserved.
    await ensureNavigationSlot();
    const adminReloadWait = responseFor(admin.page, 'GET', '/api/admin/finance');
    await admin.page.goto('/admin/finance');
    expect((await adminReloadWait).status()).toBe(200);
    const adminMain = admin.page.getByRole('main');
    await expect(adminMain).toContainText(`Phí nền tảng tiêu chuẩn hiện tại ${formatFeePercent(feeB)}`);
    await expect(adminMain).toContainText(`Doanh thu nền tảng (VND): ${formatAdminVnd(splitA.feeMinor)}`);
    await expect(adminMain).toContainText(`Chờ chi trả (VND): ${formatAdminVnd(PENDING_PAYOUT_AMOUNT)}`);
    expect(await admin.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    const adminTablist = admin.page.getByRole('tablist', { name: 'Phân mục tài chính' });
    const txWait = responseFor(admin.page, 'GET', '/api/admin/finance/transactions');
    await adminTablist.getByRole('tab', { name: 'Giao dịch', exact: true }).click();
    expect((await txWait).status()).toBe(200);

    const txRegion = admin.page.getByRole('region', { name: 'Bảng dữ liệu API' });
    const settledRow = txRegion.locator('tbody tr', { hasText: settledClass.settlementTxId });
    const detailWait = responseFor(admin.page, 'GET', `/api/admin/finance/transactions/${settledClass.settlementTxId}`);
    await settledRow.getByRole('button', { name: 'Xem', exact: true }).click();
    expect((await detailWait).status()).toBe(200);

    const entriesWait = responseFor(admin.page, 'GET', `/api/admin/finance/transactions/${settledClass.settlementTxId}/entries`);
    await admin.page.getByRole('button', { name: 'Xem bút toán', exact: true }).click();
    const entriesPayload = await (await entriesWait).json();
    const tutorCreditEntry = entriesPayload.data.find(
      (e) => e.financial_accounts.account_type === 'user_available' && e.financial_accounts.owner_user_id === tutor.id,
    );
    const revenueEntry = entriesPayload.data.find(
      (e) => e.financial_accounts.account_type === 'platform_revenue' && e.financial_accounts.owner_user_id === null,
    );
    expect(tutorCreditEntry?.amount_minor).toBe(splitA.netMinor.toString());
    if (splitA.feeMinor > 0n) {
      expect(revenueEntry?.amount_minor).toBe(splitA.feeMinor.toString());
    }
    expect(entriesPayload.data.reduce((sum, e) => sum + BigInt(e.amount_minor), 0n)).toBe(0n);

    const reconReloadWait = responseFor(admin.page, 'GET', '/api/admin/finance/class-reconciliation');
    await adminTablist.getByRole('tab', { name: 'Đối soát lớp', exact: true }).click();
    expect((await reconReloadWait).status()).toBe(200);
    await expect(
      admin.page.getByRole('region', { name: 'Bảng dữ liệu API' })
        .locator('tbody tr', { hasText: legacyNoSnapshotRequestId })
        .locator('td').nth(2),
    ).toHaveText('Chưa xác định');

    assert.deepEqual(readGuardsAfter.nonGetApiRequests, [], 'Reloading historic records must not send write requests');
    assert.deepEqual(readGuardsAfter.loopbackFailures, [], 'Post-transaction reload had loopback failures');
    assert.deepEqual(readGuardsAfter.runtimePageErrors, [], 'Post-transaction reload had runtime page errors');
    assert.deepEqual(readGuardsAfter.unexpectedConsoleErrors, [], 'Post-transaction reload had console errors');
  } finally {
    readGuardsAfter.detach();
  }

  // ---------------------------------------------------------------------------
  // 6. Final proof: reloading historic records produced ZERO mutations.
  // ---------------------------------------------------------------------------
  const snapshotAfterReloads = await snapshotFinancialState();
  assert.deepEqual(
    snapshotAfterReloads,
    snapshotAfterCurrentTx,
    'Reloading historic wallet, class, and finance views after current transactions must not mutate financial records or create postings',
  );
  await assertPostedJournalIntegrityAndAdminParity(admin, feeB);
  expect(pageErrors).toEqual([]);
});
