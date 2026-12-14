import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { expect } from '@playwright/test';
import { tutorTransactionLabel } from '../../src/api/tutor.js';
import { signIn } from './s2-live/marketplace-fixture.mjs';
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
  total,
  tutor,
  vnd,
} from './s4-e07-fixture.mjs';

const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
const settleFn = 'tnm_private.class_settlement_post_clean(uuid)';

const CLASS_GROSS = BigInt(total); // 720,000 VND = 4 x 180,000
const LESSON_SETTLEMENT_AMOUNT = 180000n;
const COMPENSATION_AMOUNT = 90000n;
const REFUND_AMOUNT = 45000n;
const PENDING_LEDGER_AMOUNT = 310000n;
const CONTRACT_INCOME_TOTAL = LESSON_SETTLEMENT_AMOUNT + COMPENSATION_AMOUNT; // 270,000 VND
const NET_STANDALONE_POSTED = CONTRACT_INCOME_TOTAL - REFUND_AMOUNT; // 225,000 VND

const GENERIC_FALLBACK_LABEL = 'Giao dịch sổ cái';
const extraContexts = [];
let state;
let setupPromise;

after(async () => {
  await Promise.all(extraContexts.map(context => context.close()));
});

const vnRange = (fromDay, toDay) => ({
  from: new Date(`${fromDay}T00:00:00+07:00`).toISOString(),
  to: new Date(`${toDay}T23:59:59+07:00`).toISOString(),
});

const utcRange = (fromDay, toDay) => ({
  from: new Date(`${fromDay}T00:00:00Z`).toISOString(),
  to: new Date(`${toDay}T23:59:59Z`).toISOString(),
});

function dateKeyInZone(value, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value));
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function nextVnMidnightAfter(instant) {
  const minMs = instant.getTime() + 1;
  const d = new Date(minMs);
  const candidate = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 17, 0, 0, 0);
  return new Date(candidate >= minMs ? candidate : candidate + 86_400_000);
}

const signedVnd = amount => {
  const value = BigInt(String(amount));
  return `${value > 0n ? '+' : ''}${vnd(value)}`;
};

const CLASS_EARNING_KINDS = new Set(['class_settlement', 'class_financial_closeout', 'class']);

function parseExactHundredths(value) {
  if (typeof value !== 'string') return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const [, sign, whole, frac = ''] = match;
  const hundredths = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return sign === '-' ? -hundredths : hundredths;
}

function formatExact(hundredths) {
  const value = BigInt(hundredths);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  return `${sign}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
}

function exactVndPattern(hundredths) {
  const value = BigInt(hundredths);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const whole = (abs / 100n).toLocaleString('vi-VN').replaceAll('.', '\\.');
  const rem = abs % 100n;
  if (rem === 0n) return new RegExp(`(?<!\\d)${sign}${whole}(?:,00)?\\s*đ`);
  const fracFull = rem.toString().padStart(2, '0');
  const fracTrimmed = fracFull.replace(/0+$/, '');
  const fracExpr = fracTrimmed === fracFull ? fracFull : `(?:${fracFull}|${fracTrimmed})`;
  return new RegExp(`(?<!\\d)${sign}${whole},${fracExpr}\\s*đ`);
}

function earningRowTimestamp(row) {
  return row?.settled_at ?? row?.settledAt ?? row?.posted_at ?? row?.postedAt ?? row?.created_at ?? row?.createdAt ?? null;
}

function earningRowKind(row) {
  return (
    row?.source_type ??
    row?.sourceType ??
    row?.entry_type ??
    row?.entryType ??
    row?.earning_type ??
    row?.earningType ??
    row?.transaction_type ??
    row?.transactionType ??
    row?.kind ??
    row?.reference_type ??
    row?.referenceType ??
    null
  );
}

function earningRowExactAmount(row) {
  return row?.amount_exact ?? row?.amountExact ?? row?.settled_amount_exact ?? row?.settledAmountExact ?? null;
}

function earningRowTransactionId(row) {
  return row?.transaction_id ?? row?.ledger_transaction_id ?? row?.transactionId ?? row?.ledgerTransactionId ?? null;
}

function earningRowRequestId(row) {
  return row?.request_id ?? row?.requestId ?? row?.reference_id ?? row?.referenceId ?? null;
}

function isClassEarningRow(row) {
  if (!row || row.lesson_id != null) return false;
  const kind = earningRowKind(row);
  return (
    CLASS_EARNING_KINDS.has(kind) ||
    CLASS_EARNING_KINDS.has(row.confirmation_status) ||
    Boolean(earningRowRequestId(row))
  );
}

function assertClassEarningRow(row, fx) {
  expect(row, 'expected posted class settlement earning row').toBeTruthy();
  expect(row.lesson_id ?? null, 'class earning row must not synthesize a legacy lesson_id').toBeNull();
  expect(
    ['completion_confirmed', 'resolved_release'].includes(row.confirmation_status),
    'class earning row must not fake a legacy lesson confirmation_status',
  ).toBe(false);

  const kind = earningRowKind(row);
  const txId = earningRowTransactionId(row);
  const reqId = earningRowRequestId(row);
  const hasExplicitClassType = CLASS_EARNING_KINDS.has(kind) || CLASS_EARNING_KINDS.has(row.confirmation_status);
  expect(
    hasExplicitClassType || reqId === fx.classAId,
    'class earning row must explicitly distinguish itself from legacy lesson rows',
  ).toBe(true);

  if (txId !== null) expect(txId).toBe(fx.classSettlementTxId);
  if (reqId !== null) expect(reqId).toBe(fx.classAId);
  const tracesPostedCredit =
    txId === fx.classSettlementTxId ||
    reqId === fx.classAId ||
    (hasExplicitClassType && (row.id === fx.classSettlementTxId || row.id === fx.classAId));
  expect(
    tracesPostedCredit,
    `class earning row must trace to posted class credit tx=${fx.classSettlementTxId} or request=${fx.classAId}`,
  ).toBe(true);

  const exactAmount = earningRowExactAmount(row);
  expect(
    typeof exactAmount === 'string' && /^\d+\.\d{2}$/.test(exactAmount),
    `class earning row must expose exact 2-decimal amount without truncation, got ${JSON.stringify(exactAmount)}`,
  ).toBe(true);
  expect(parseExactHundredths(exactAmount)).toBe(fx.expectedNetHundredths);
  expect(exactAmount).toBe(fx.expectedNetExact);
  if (row.amount_minor != null) {
    expect(String(row.amount_minor)).toBe(fx.expectedNetMinor.toString());
  }

  const settledTs = earningRowTimestamp(row);
  expect(settledTs, 'class earning row must expose settled/posted date').toBeTruthy();
  expect(Date.parse(settledTs)).toBe(fx.settlementInstantMs);
}

function waitWalletApi(page, pathname, matchParams) {
  return page.waitForResponse(response => {
    if (response.request().method() !== 'GET') return false;
    const url = new URL(response.url());
    return url.pathname === pathname && matchParams(url.searchParams);
  });
}

async function seedBalancedLedgerTx({ type, status, postedAt, amountMinor, debitAccountId, creditAccountId, tag }) {
  const txId = randomUUID();
  const createdAt = (postedAt ?? new Date()).toISOString();
  await db.query('BEGIN');
  try {
    await db.query(`
      INSERT INTO public.ledger_transactions(id, transaction_type, currency, idempotency_key, status, created_at, posted_at)
      VALUES ($1::uuid, $2::text, 'VND', $3::text, 'pending', $4::timestamptz, NULL)
    `, [txId, type, `s4-fin15-${tag}-${txId}`, createdAt]);
    await db.query(`
      INSERT INTO public.ledger_entries(transaction_id, financial_account_id, amount_minor)
      VALUES ($1::uuid, $2::uuid, $3::bigint), ($1::uuid, $4::uuid, $5::bigint)
    `, [
      txId,
      debitAccountId,
      (-amountMinor).toString(),
      creditAccountId,
      amountMinor.toString(),
    ]);
    if (status === 'posted') {
      await db.query(`
        UPDATE public.ledger_transactions
        SET status = 'posted', posted_at = $2::timestamptz
        WHERE id = $1::uuid
      `, [txId, (postedAt ?? new Date()).toISOString()]);
    }
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
  return txId;
}

async function ready() {
  if (setupPromise) return setupPromise;
  setupPromise = (async () => {
    await prepare();
    const clock = createClockFreezer();
    const admin = await openAdmin();
    let settlementDefaultRestored = true;

    try {
      const financeBefore = await get(admin, '/api/admin/finance', 200);
      expect(financeBefore.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });
      const feeBps = financeBefore.platformFeeBps;
      expect(Number.isInteger(feeBps) && feeBps >= 0 && feeBps <= 10000).toBe(true);

      const grossHundredths = CLASS_GROSS * 100n;
      const expectedFeeHundredths = (grossHundredths * BigInt(feeBps) + 5000n) / 10000n;
      const expectedNetHundredths = grossHundredths - expectedFeeHundredths;
      expect(expectedFeeHundredths % 100n).toBe(0n);
      const expectedNetMinor = expectedNetHundredths / 100n;

      // Resolve VN month-boundary dates relative to isolated DB clock (always past, always in 6-month window).
      const { rows: [dates] } = await db.query(`
        SELECT
          to_char(date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 month', 'YYYY-MM-DD') AS boundary_day,
          to_char(date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 month' - interval '1 day', 'YYYY-MM-DD') AS prev_day,
          to_char(date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '1 month', 'YYYY-MM') AS boundary_month,
          to_char(date_trunc('month', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '2 months', 'YYYY-MM') AS prev_month
      `);
      const prevDay = dates.prev_day;
      const boundaryDay = dates.boundary_day;
      const beforeBoundaryUtc = new Date(`${prevDay}T16:59:59.000Z`); // prevDay 23:59:59+07 / prevDay 16:59:59Z
      const boundaryUtc = new Date(`${prevDay}T17:00:00.000Z`); // boundaryDay 00:00:00+07 / prevDay 17:00:00Z
      const afterBoundaryUtc = new Date(`${boundaryDay}T02:00:00.000Z`); // boundaryDay 09:00:00+07 / boundaryDay 02:00:00Z

      const { rows: [accounts] } = await db.query(`
        SELECT
          (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type = 'payment_clearing' AND currency = 'VND') AS clearing_id,
          (SELECT id FROM public.financial_accounts WHERE owner_user_id = $1::uuid AND account_type = 'user_available' AND currency = 'VND') AS tutor_id
      `, [tutor.id]);
      expect(accounts.clearing_id && accounts.tutor_id).toBeTruthy();

      // Seed both contract income types + posted refund + unposted pending entry across VN/UTC period boundary.
      const lessonSettlementTxId = await seedBalancedLedgerTx({
        type: 'lesson_settlement',
        status: 'posted',
        postedAt: beforeBoundaryUtc,
        amountMinor: LESSON_SETTLEMENT_AMOUNT,
        debitAccountId: accounts.clearing_id,
        creditAccountId: accounts.tutor_id,
        tag: 'lesson-settlement',
      });
      const compensationTxId = await seedBalancedLedgerTx({
        type: 'cancellation_compensation',
        status: 'posted',
        postedAt: boundaryUtc,
        amountMinor: COMPENSATION_AMOUNT,
        debitAccountId: accounts.clearing_id,
        creditAccountId: accounts.tutor_id,
        tag: 'compensation',
      });
      const refundTxId = await seedBalancedLedgerTx({
        type: 'refund',
        status: 'posted',
        postedAt: afterBoundaryUtc,
        amountMinor: REFUND_AMOUNT,
        debitAccountId: accounts.tutor_id,
        creditAccountId: accounts.clearing_id,
        tag: 'refund',
      });
      const pendingTxId = await seedBalancedLedgerTx({
        type: 'lesson_settlement',
        status: 'pending',
        postedAt: boundaryUtc,
        amountMinor: PENDING_LEDGER_AMOUNT,
        debitAccountId: accounts.clearing_id,
        creditAccountId: accounts.tutor_id,
        tag: 'pending-unposted',
      });

      // Real Class A (settled earnings) + Real Class B (funded/held unsettled tuition).
      await deposit(Number(CLASS_GROSS * 2n), learner.id);

      const classAId = await create(launchedOfferings[0], 'Lớp A đã hoàn tất và quyết toán kiểm thử FIN-15.');
      await approve(classAId);
      await post(learner, pathFor(classAId, 'fund'), { operationId: randomUUID() }, 200);
      await expectBound(classAId);

      const { rows: windows } = await db.query(`
        SELECT lesson_id, opens_at, deadline_at, revision
        FROM tnm_private.lesson_completion_windows
        WHERE request_id = $1::uuid
        ORDER BY original_ordinal
      `, [classAId]);
      expect(windows).toHaveLength(4);

      for (const window of windows) {
        await clock.freeze(confirmFn, new Date(window.opens_at.getTime() + 1));
        const receipt = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
          operationId: randomUUID(),
          expectedRevision: window.revision,
          decision: 'approve',
          assessment: 'Buổi học hoàn thành đầy đủ để kiểm thử quyết toán thu nhập theo kỳ.',
          tutorOnTime: true,
          tutorTaughtFullDuration: true,
        }, 200);
        expect(receipt.status).toBe('completed');
      }

      const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
      await clock.freeze(closeoutFn, closeout);
      expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1::uuid) AS marked', [classAId])).rows)
        .toEqual([{ marked: true }]);

      const settlementInstant = nextVnMidnightAfter(new Date(closeout.getTime() + 24 * 3_600_000));
      await clock.freeze(settleFn, settlementInstant);
      await db.query(
        `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementInstant.toISOString()}'`,
      );
      settlementDefaultRestored = false;
      let classSettlementTxId;
      try {
        classSettlementTxId = (await db.query('SELECT tnm_private.class_settlement_post_clean($1::uuid) AS id', [classAId])).rows[0].id;
      } finally {
        await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
        settlementDefaultRestored = true;
      }
      expect(classSettlementTxId).toBeTruthy();

      const classBId = await create(launchedOfferings[1], 'Lớp B đang giữ học phí chưa quyết toán FIN-15.');
      await approve(classBId);
      await post(learner, pathFor(classBId, 'fund'), { operationId: randomUUID() }, 200);
      await expectBound(classBId);

      const financeAfter = await get(admin, '/api/admin/finance', 200);
      expect(financeAfter.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });

      const expectedAvailable = expectedNetMinor + NET_STANDALONE_POSTED;
      expect(await available(tutor.id)).toBe(expectedAvailable.toString());

      state = {
        prevDay,
        boundaryDay,
        prevMonth: dates.prev_month,
        boundaryMonth: dates.boundary_month,
        classAId,
        expectedNetHundredths,
        expectedNetExact: formatExact(expectedNetHundredths),
        expectedNetMinor,
        expectedAvailable,
        settlementInstantMs: settlementInstant.getTime(),
        settlementVnDay: dateKeyInZone(settlementInstant, 'Asia/Ho_Chi_Minh'),
        settlementUtcDay: dateKeyInZone(settlementInstant, 'UTC'),
        lessonSettlementTxId,
        compensationTxId,
        refundTxId,
        pendingTxId,
        classSettlementTxId,
      };
      return state;
    } finally {
      if (!settlementDefaultRestored) {
        await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
      }
      await clock.restore();
      await admin.context.close();
    }
  })();
  return setupPromise;
}

async function assertLedgerMatchesApi(page, apiPayload) {
  const rows = page.locator('.tutor-wallet-ledger li');
  await expect(rows).toHaveCount(apiPayload.data.length);
  if (!apiPayload.data.length) {
    await expect(page.locator('.tutor-wallet-empty')).toContainText('Chưa có giao dịch nào trong danh mục này.');
    return;
  }
  for (let i = 0; i < apiPayload.data.length; i++) {
    const item = apiPayload.data[i];
    await expect(rows.nth(i).locator('.tutor-wallet-tx-amount strong')).toHaveText(signedVnd(item.amount_minor));
    await expect(rows.nth(i).locator('.tutor-wallet-tx-amount small')).toHaveText('Đã ghi nhận');
  }
}

async function assertEarningsTableMatchesApi(page, apiPayload, bounds = null, timeZone = null) {
  const rows = page.locator('.tutor-income table.income-table tbody tr');
  await expect(rows).toHaveCount(apiPayload.data.length);
  if (!apiPayload.data.length) {
    await expect(page.locator('.tutor-income')).toContainText('Chưa có thu nhập đủ điều kiện trong khoảng này.');
    return;
  }
  for (let i = 0; i < apiPayload.data.length; i++) {
    const row = apiPayload.data[i];
    const rowTs = earningRowTimestamp(row);
    if (bounds) {
      const ts = Date.parse(rowTs);
      expect(Number.isFinite(ts), 'earning row timestamp must be a valid ISO date').toBe(true);
      expect(ts).toBeGreaterThanOrEqual(Date.parse(bounds.from));
      expect(ts).toBeLessThanOrEqual(Date.parse(bounds.to));
    }
    const tr = rows.nth(i);
    if (isClassEarningRow(row)) {
      const classLabelTarget =
        row.subject ||
        row.title ||
        earningRowRequestId(row) ||
        earningRowTransactionId(row) ||
        row.id;
      expect(classLabelTarget, 'class earning row must expose displayable subject or reference').toBeTruthy();
      await expect(tr).toContainText(classLabelTarget);
      await expect(tr).not.toContainText('Invalid Date');
      await expect(tr).not.toContainText('1/1/1970');

      const exactHundredths = parseExactHundredths(earningRowExactAmount(row));
      expect(exactHundredths, 'class earning row must carry exact decimal amount').not.toBeNull();
      await expect(tr).toContainText(exactVndPattern(exactHundredths));

      if (timeZone && rowTs) {
        const [year, month, day] = dateKeyInZone(rowTs, timeZone).split('-');
        await expect(tr).toContainText(new RegExp(`0?${Number(day)}/0?${Number(month)}/${year}`));
      }

      const statusCell = tr.locator('td').last();
      await expect(statusCell).toContainText(/quyết toán.*lớp|giải ngân.*lớp|hoàn tất.*lớp|chốt.*lớp|thu nhập.*lớp|lớp học/i);
      await expect(statusCell).not.toContainText('Learner xác nhận');
      await expect(statusCell).not.toContainText('Admin phân xử');
      await expect(statusCell).not.toContainText(GENERIC_FALLBACK_LABEL);
      await expect(statusCell).not.toContainText(/class_settlement|class_financial_closeout/i);
    } else {
      await expect(tr).toContainText(row.subject || row.lesson_id);
      await expect(tr).toContainText(vnd(row.amount_minor));
      await expect(tr).toContainText(row.confirmation_status === 'resolved_release' ? 'Admin phân xử' : 'Learner xác nhận');
    }
  }
}

async function filterWalletPeriod(page, fromDay, toDay, expectedBounds) {
  await page.getByLabel('Giao dịch từ ngày').fill(fromDay);
  await page.getByLabel('Đến ngày', { exact: true }).fill(toDay);
  const resPromise = waitWalletApi(page, '/api/wallet/me/transactions', params =>
    params.get('from') === expectedBounds.from &&
    params.get('to') === expectedBounds.to &&
    params.get('page') === '1' &&
    params.get('limit') === '20' &&
    params.get('summary') === 'income' &&
    (!params.has('category') || params.get('category') === 'all'));
  await page.getByRole('button', { name: 'Lọc lịch sử ví', exact: true }).click();
  const res = await resPromise;
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toContain('no-store');
  const body = await res.json();
  for (const row of body.data) {
    const ts = Date.parse(row.posted_at);
    expect(ts).toBeGreaterThanOrEqual(Date.parse(expectedBounds.from));
    expect(ts).toBeLessThanOrEqual(Date.parse(expectedBounds.to));
  }
  return body;
}

async function filterEarningsPeriod(page, fromDay, toDay, expectedBounds) {
  await page.getByLabel('Từ ngày quyết toán').fill(fromDay);
  await page.getByLabel('Đến ngày quyết toán').fill(toDay);
  const resPromise = waitWalletApi(page, '/api/wallet/me/earnings', params =>
    params.get('from') === expectedBounds.from &&
    params.get('to') === expectedBounds.to &&
    params.get('page') === '1' &&
    params.get('limit') === '20');
  await page.getByRole('button', { name: 'Lọc thu nhập', exact: true }).click();
  const res = await resPromise;
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toContain('no-store');
  return res.json();
}

test('S4 FIN-15 API: posted income types, period boundaries, and pending/held/refund exclusion', { timeout: 180_000 }, async () => {
  const fx = await ready();

  // Wallet balance excludes pending ledger tx (310k) and unsettled Class B escrow (720k).
  const wallet = await get(tutor, '/api/wallet/me', 200);
  expect(wallet.data.find(row => row.currency === 'VND')?.balance_minor).toBe(fx.expectedAvailable.toString());
  expect(wallet.sandbox.incoming).toBe(CLASS_GROSS.toString());
  expect(wallet.sandbox.earnings).toMatchObject({
    settledEarningsMinor: fx.expectedNetMinor.toString(),
    withdrawableEarningsMinor: fx.expectedNetMinor.toString(),
    unattributedBalanceMinor: NET_STANDALONE_POSTED.toString(),
    payoutPendingMinor: '0',
    paidEarningsMinor: '0',
  });

  // Unposted pending transaction must never be readable or listed.
  await get(tutor, `/api/wallet/me/transactions/${fx.pendingTxId}`, 404);

  // Default category=all lists all posted movements (including class_settlement) and excludes pending.
  const allCat = await get(tutor, '/api/wallet/me/transactions?category=all&summary=income', 200);
  expect(allCat.data.map(row => row.transaction_id)).toEqual(
    expect.arrayContaining([fx.lessonSettlementTxId, fx.compensationTxId, fx.refundTxId, fx.classSettlementTxId]),
  );
  expect(allCat.data.some(row => row.transaction_id === fx.pendingTxId)).toBe(false);
  const classLedgerRow = allCat.data.find(row => row.transaction_id === fx.classSettlementTxId);
  expect(classLedgerRow).toMatchObject({ transaction_type: 'class_settlement', status: 'posted' });
  expect(parseExactHundredths(classLedgerRow.amount_exact)).toBe(fx.expectedNetHundredths);
  expect(Date.parse(classLedgerRow.posted_at)).toBe(fx.settlementInstantMs);

  // Two contract income types + refund category isolation + VN-anchored incomeSummary.
  const earningsCat = await get(tutor, '/api/wallet/me/transactions?category=earnings&summary=income', 200);
  expect(earningsCat.data.map(row => ({ id: row.transaction_id, type: row.transaction_type, amount: row.amount_minor })))
    .toEqual([{ id: fx.lessonSettlementTxId, type: 'lesson_settlement', amount: LESSON_SETTLEMENT_AMOUNT.toString() }]);

  const compCat = await get(tutor, '/api/wallet/me/transactions?category=compensations', 200);
  expect(compCat.data.map(row => ({ id: row.transaction_id, type: row.transaction_type, amount: row.amount_minor })))
    .toEqual([{ id: fx.compensationTxId, type: 'cancellation_compensation', amount: COMPENSATION_AMOUNT.toString() }]);

  const refundCat = await get(tutor, '/api/wallet/me/transactions?category=refunds', 200);
  expect(refundCat.data.map(row => ({ id: row.transaction_id, type: row.transaction_type, amount: row.amount_minor })))
    .toEqual([{ id: fx.refundTxId, type: 'refund', amount: (-REFUND_AMOUNT).toString() }]);

  expect(earningsCat.summary.timezone).toBe('Asia/Ho_Chi_Minh');
  expect(earningsCat.summary.total).toBe(CONTRACT_INCOME_TOTAL.toString());
  expect(earningsCat.summary.months.find(m => m.key === fx.prevMonth)?.amount).toBe(LESSON_SETTLEMENT_AMOUNT.toString());
  expect(earningsCat.summary.months.find(m => m.key === fx.boundaryMonth)?.amount).toBe(COMPENSATION_AMOUNT.toString());

  // Earnings API matches the actual posted class credit (not synthesized legacy lesson lots) and filters by date window.
  const expectedEarningsTotals = {
    settledEarningsMinor: fx.expectedNetMinor.toString(),
    withdrawableEarningsMinor: fx.expectedNetMinor.toString(),
    unattributedBalanceMinor: NET_STANDALONE_POSTED.toString(),
    payoutPendingMinor: '0',
    paidEarningsMinor: '0',
  };
  const earningsAll = await get(tutor, '/api/wallet/me/earnings?page=1&limit=20', 200);
  expect(earningsAll).toMatchObject(expectedEarningsTotals);
  expect(earningsAll.data, 'settled class must produce exactly one posted class earning row').toHaveLength(1);
  assertClassEarningRow(earningsAll.data[0], fx);

  const earningsQuery = bounds =>
    `/api/wallet/me/earnings?page=1&limit=20&from=${encodeURIComponent(bounds.from)}&to=${encodeURIComponent(bounds.to)}`;
  const earningsVnWindow = await get(tutor, earningsQuery(vnRange(fx.settlementVnDay, fx.settlementVnDay)), 200);
  expect(earningsVnWindow).toMatchObject(expectedEarningsTotals);
  expect(earningsVnWindow.data).toHaveLength(1);
  assertClassEarningRow(earningsVnWindow.data[0], fx);

  const earningsUtcWindow = await get(tutor, earningsQuery(utcRange(fx.settlementUtcDay, fx.settlementUtcDay)), 200);
  expect(earningsUtcWindow).toMatchObject(expectedEarningsTotals);
  expect(earningsUtcWindow.data).toHaveLength(1);
  assertClassEarningRow(earningsUtcWindow.data[0], fx);

  expect(fx.settlementVnDay).not.toBe(fx.settlementUtcDay);
  const earningsShiftedMiss = await get(tutor, earningsQuery(utcRange(fx.settlementVnDay, fx.settlementVnDay)), 200);
  expect(earningsShiftedMiss).toMatchObject(expectedEarningsTotals);
  expect(earningsShiftedMiss.data).toEqual([]);

  for (const endpoint of ['/api/wallet/me/earnings', '/api/wallet/me/transactions']) {
    await get(tutor, `${endpoint}?from=2026-06-10T00%3A00%3A00Z&to=2026-06-09T23%3A59%3A59Z`, 400);
    await get(tutor, `${endpoint}?from=2025-01-01T00%3A00%3A00Z&to=2026-01-05T00%3A00%3A00Z`, 400);
  }
});

test('S4 FIN-15 Desktop UI: Income tab, period & machine timezone switch (VN vs UTC), ledger & detail parity', { timeout: 120_000 }, async () => {
  const fx = await ready();
  const vnPage = tutor.page;

  // 1. Asia/Ho_Chi_Minh (UTC+7) desktop 1440x900: Wallet summary, default category=all, category & period filters, transaction detail
  const initialAllTxPromise = waitWalletApi(vnPage, '/api/wallet/me/transactions', p =>
    p.get('category') === 'all' &&
    p.get('summary') === 'income' &&
    p.get('page') === '1' &&
    p.get('limit') === '20' &&
    !p.has('from') &&
    !p.has('to'));
  await vnPage.goto('/tutor/wallet');
  const initialAllTxRes = await initialAllTxPromise;
  expect(initialAllTxRes.status()).toBe(200);
  expect(initialAllTxRes.headers()['cache-control']).toContain('no-store');
  const initialAllTxBody = await initialAllTxRes.json();
  expect(initialAllTxBody.data.map(r => r.transaction_id)).toEqual(
    expect.arrayContaining([fx.lessonSettlementTxId, fx.compensationTxId, fx.refundTxId, fx.classSettlementTxId]),
  );
  expect(initialAllTxBody.data.some(r => r.transaction_id === fx.pendingTxId)).toBe(false);

  await expect(vnPage.getByRole('heading', { name: 'Ví & Thu nhập' })).toBeVisible();
  await expect(vnPage.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
  await expect(vnPage.locator('.tutor-wallet-balance--available .wallet-card-amount')).toContainText(vnd(fx.expectedAvailable));
  await expect(vnPage.locator('.tutor-wallet-balance--available')).toContainText(`Thu nhập đủ điều kiện rút: ${vnd(fx.expectedNetMinor)}`);
  await expect(vnPage.locator('.tutor-wallet-balance--escrow')).toContainText(vnd(CLASS_GROSS));
  await expect(vnPage.locator('.tutor-wallet-balance--settled')).toContainText(vnd(fx.expectedNetMinor));
  await expect(vnPage.locator('.tutor-wallet-chart .stitch-chart-summary-badge')).toContainText(`Tổng thu 6 tháng: ${vnd(CONTRACT_INCOME_TOTAL)}`);

  // Category filter buttons for default all + the two contract income types
  const filters = vnPage.getByRole('group', { name: 'Lọc lịch sử giao dịch' });
  await expect(filters.getByRole('button', { name: 'Tất cả', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await assertLedgerMatchesApi(vnPage, initialAllTxBody);

  const earningsTabRes = waitWalletApi(vnPage, '/api/wallet/me/transactions', p =>
    p.get('category') === 'earnings' &&
    p.get('summary') === 'income' &&
    p.get('page') === '1' &&
    p.get('limit') === '20' &&
    !p.has('from') &&
    !p.has('to'));
  await filters.getByRole('button', { name: 'Thù lao dạy', exact: true }).click();
  const earningsTabHttp = await earningsTabRes;
  expect(earningsTabHttp.status()).toBe(200);
  expect(earningsTabHttp.headers()['cache-control']).toContain('no-store');
  const earningsTabBody = await earningsTabHttp.json();
  await expect(filters.getByRole('button', { name: 'Thù lao dạy', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(earningsTabBody.data.map(r => r.transaction_id)).toEqual([fx.lessonSettlementTxId]);
  await assertLedgerMatchesApi(vnPage, earningsTabBody);

  const compTabRes = waitWalletApi(vnPage, '/api/wallet/me/transactions', p =>
    p.get('category') === 'compensations' &&
    p.get('summary') === 'income' &&
    p.get('page') === '1' &&
    p.get('limit') === '20' &&
    !p.has('from') &&
    !p.has('to'));
  await filters.getByRole('button', { name: 'Đền bù hủy lịch', exact: true }).click();
  const compTabHttp = await compTabRes;
  expect(compTabHttp.status()).toBe(200);
  expect(compTabHttp.headers()['cache-control']).toContain('no-store');
  const compTabBody = await compTabHttp.json();
  await expect(filters.getByRole('button', { name: 'Đền bù hủy lịch', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(compTabBody.data.map(r => r.transaction_id)).toEqual([fx.compensationTxId]);
  await assertLedgerMatchesApi(vnPage, compTabBody);

  const allTabRes = waitWalletApi(vnPage, '/api/wallet/me/transactions', p =>
    p.get('category') === 'all' &&
    p.get('summary') === 'income' &&
    p.get('page') === '1' &&
    p.get('limit') === '20' &&
    !p.has('from') &&
    !p.has('to'));
  await filters.getByRole('button', { name: 'Tất cả', exact: true }).click();
  const allTabHttp = await allTabRes;
  expect(allTabHttp.status()).toBe(200);
  expect(allTabHttp.headers()['cache-control']).toContain('no-store');
  const allTabBody = await allTabHttp.json();
  await expect(filters.getByRole('button', { name: 'Tất cả', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(allTabBody.data.map(r => r.transaction_id)).toEqual(
    expect.arrayContaining([fx.lessonSettlementTxId, fx.compensationTxId, fx.refundTxId, fx.classSettlementTxId]),
  );
  expect(allTabBody.data.some(r => r.transaction_id === fx.pendingTxId)).toBe(false);
  await assertLedgerMatchesApi(vnPage, allTabBody);

  // Period boundary in Asia/Ho_Chi_Minh: prevDay -> lesson_settlement only; boundaryDay -> refund + compensation
  const vnPrev = await filterWalletPeriod(vnPage, fx.prevDay, fx.prevDay, vnRange(fx.prevDay, fx.prevDay));
  expect(vnPrev.data.map(r => r.transaction_id)).toEqual([fx.lessonSettlementTxId]);
  await assertLedgerMatchesApi(vnPage, vnPrev);

  // Compare ledger row against transaction detail drawer (GET /api/wallet/me/transactions/:id)
  const detailPromise = waitWalletApi(vnPage, `/api/wallet/me/transactions/${fx.lessonSettlementTxId}`, () => true);
  await vnPage.locator('.tutor-wallet-ledger li').first().getByRole('button', { name: 'Chi tiết giao dịch', exact: true }).click();
  const detailRes = await detailPromise;
  expect(detailRes.status()).toBe(200);
  const detailBody = await detailRes.json();
  expect(detailBody).toMatchObject({
    id: fx.lessonSettlementTxId,
    transaction_type: 'lesson_settlement',
    amount_minor: LESSON_SETTLEMENT_AMOUNT.toString(),
  });
  const detailRegion = vnPage.getByRole('region', { name: 'Chi tiết giao dịch ví' });
  await expect(detailRegion).toContainText(fx.lessonSettlementTxId);
  await expect(detailRegion).toContainText(vnd(LESSON_SETTLEMENT_AMOUNT));
  await detailRegion.getByRole('button', { name: 'Đóng chi tiết', exact: true }).click();

  const vnBoundary = await filterWalletPeriod(vnPage, fx.boundaryDay, fx.boundaryDay, vnRange(fx.boundaryDay, fx.boundaryDay));
  expect(vnBoundary.data.map(r => r.transaction_id)).toEqual([fx.refundTxId, fx.compensationTxId]);
  await assertLedgerMatchesApi(vnPage, vnBoundary);

  const vnEmpty = await filterWalletPeriod(vnPage, '2024-01-01', '2024-01-02', vnRange('2024-01-01', '2024-01-02'));
  expect(vnEmpty.data).toEqual([]);
  await assertLedgerMatchesApi(vnPage, vnEmpty);

  // 2. Open Income tab (TutorEarningsPanel) in Asia/Ho_Chi_Minh, check summary + period filter + reload
  const initialEarningsPromise = waitWalletApi(vnPage, '/api/wallet/me/earnings', p =>
    p.get('page') === '1' && p.get('limit') === '20' && !p.has('from') && !p.has('to'));
  await vnPage.getByRole('button', { name: 'Phân tích thu nhập' }).click();
  const initialEarningsRes = await initialEarningsPromise;
  expect(initialEarningsRes.status()).toBe(200);
  expect(initialEarningsRes.headers()['cache-control']).toContain('no-store');
  const initialEarnings = await initialEarningsRes.json();
  await expect(vnPage.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán', exact: true })).toBeVisible();

  const earningsCard = (page, label) => page.locator('.tutor-income .income-summary section', {
    has: page.getByRole('heading', { name: label, exact: true }),
  });
  await expect(earningsCard(vnPage, 'Đã quyết toán hợp lệ')).toContainText(vnd(fx.expectedNetMinor));
  await expect(earningsCard(vnPage, 'Đủ điều kiện rút')).toContainText(vnd(fx.expectedNetMinor));
  await expect(earningsCard(vnPage, 'Đang chờ chi')).toContainText(vnd(0));
  await expect(earningsCard(vnPage, 'Đã rút')).toContainText(vnd(0));
  expect(
    initialEarnings.data,
    'settled class must produce exactly one posted class earning row in TutorEarningsPanel',
  ).toHaveLength(1);
  assertClassEarningRow(initialEarnings.data[0], fx);
  await assertEarningsTableMatchesApi(vnPage, initialEarnings, null, 'Asia/Ho_Chi_Minh');

  const firstEarningTs = earningRowTimestamp(initialEarnings.data[0]);
  const earningVnDay = dateKeyInZone(firstEarningTs, 'Asia/Ho_Chi_Minh');
  const earningUtcDay = dateKeyInZone(firstEarningTs, 'UTC');
  expect(earningVnDay).toBe(fx.settlementVnDay);
  expect(earningUtcDay).toBe(fx.settlementUtcDay);
  expect(earningVnDay).not.toBe(earningUtcDay);

  const vnEarnMatchBounds = vnRange(earningVnDay, earningVnDay);
  const vnEarnMatch = await filterEarningsPeriod(vnPage, earningVnDay, earningVnDay, vnEarnMatchBounds);
  expect(vnEarnMatch.data).toHaveLength(1);
  assertClassEarningRow(vnEarnMatch.data[0], fx);
  await assertEarningsTableMatchesApi(vnPage, vnEarnMatch, vnEarnMatchBounds, 'Asia/Ho_Chi_Minh');

  const vnEarnEmptyBounds = vnRange('2024-01-01', '2024-01-02');
  const vnEarnEmpty = await filterEarningsPeriod(vnPage, '2024-01-01', '2024-01-02', vnEarnEmptyBounds);
  expect(vnEarnEmpty.data).toEqual([]);
  await assertEarningsTableMatchesApi(vnPage, vnEarnEmpty, vnEarnEmptyBounds, 'Asia/Ho_Chi_Minh');

  await vnPage.reload();
  await expect(vnPage.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán', exact: true })).toBeVisible();
  await expect(earningsCard(vnPage, 'Đã quyết toán hợp lệ')).toContainText(vnd(fx.expectedNetMinor));

  // 3. Switch machine timezone to UTC (signed-in 1440x900 desktop context) and verify boundary shift
  const utcContext = await tutor.context.browser().newContext({
    baseURL: live.origin,
    viewport: { width: 1440, height: 900 },
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  extraContexts.push(utcContext);
  await utcContext.route('**/*', route => new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
  const utcPage = await utcContext.newPage();
  utcPage.on('pageerror', error => pageErrors.push(`tutor-utc: ${error.message}`));

  const utcInitAllTxPromise = waitWalletApi(utcPage, '/api/wallet/me/transactions', p =>
    p.get('category') === 'all' &&
    p.get('summary') === 'income' &&
    p.get('page') === '1' &&
    p.get('limit') === '20' &&
    !p.has('from') &&
    !p.has('to'));
  await signIn(utcPage, tutor, 'tutor', '/tutor/wallet');
  const utcInitAllTxRes = await utcInitAllTxPromise;
  expect(utcInitAllTxRes.status()).toBe(200);
  await expect(utcPage.getByRole('heading', { name: 'Ví & Thu nhập' })).toBeVisible();
  await expect(utcPage.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
  await expect(utcPage.locator('.tutor-wallet-chart .stitch-chart-summary-badge')).toContainText(`Tổng thu 6 tháng: ${vnd(CONTRACT_INCOME_TOTAL)}`);

  // In UTC, boundaryUtc (prevDayT17:00:00Z) shifts from boundaryDay into prevDay!
  const utcPrev = await filterWalletPeriod(utcPage, fx.prevDay, fx.prevDay, utcRange(fx.prevDay, fx.prevDay));
  expect(utcPrev.data.map(r => r.transaction_id)).toEqual([fx.compensationTxId, fx.lessonSettlementTxId]);
  expect(utcPrev.summary.timezone).toBe('Asia/Ho_Chi_Minh');
  expect(utcPrev.summary.total).toBe(CONTRACT_INCOME_TOTAL.toString());
  await assertLedgerMatchesApi(utcPage, utcPrev);

  const utcBoundary = await filterWalletPeriod(utcPage, fx.boundaryDay, fx.boundaryDay, utcRange(fx.boundaryDay, fx.boundaryDay));
  expect(utcBoundary.data.map(r => r.transaction_id)).toEqual([fx.refundTxId]);
  await assertLedgerMatchesApi(utcPage, utcBoundary);

  // Open Income tab in UTC and verify period filtering matches UTC ISO bounds
  const utcInitEarnPromise = waitWalletApi(utcPage, '/api/wallet/me/earnings', p =>
    p.get('page') === '1' && p.get('limit') === '20' && !p.has('from') && !p.has('to'));
  await utcPage.getByRole('button', { name: 'Phân tích thu nhập' }).click();
  const utcInitEarnRes = await utcInitEarnPromise;
  expect(utcInitEarnRes.status()).toBe(200);
  expect(utcInitEarnRes.headers()['cache-control']).toContain('no-store');
  await expect(earningsCard(utcPage, 'Đã quyết toán hợp lệ')).toContainText(vnd(fx.expectedNetMinor));

  const utcEarnBounds = utcRange(earningUtcDay, earningUtcDay);
  const utcEarnMatch = await filterEarningsPeriod(utcPage, earningUtcDay, earningUtcDay, utcEarnBounds);
  expect(utcEarnMatch.data).toHaveLength(1);
  assertClassEarningRow(utcEarnMatch.data[0], fx);
  await assertEarningsTableMatchesApi(utcPage, utcEarnMatch, utcEarnBounds, 'UTC');

  const utcEarnOtherBounds = utcRange(earningVnDay, earningVnDay);
  const utcEarnOther = await filterEarningsPeriod(utcPage, earningVnDay, earningVnDay, utcEarnOtherBounds);
  expect(utcEarnOther.data).toEqual([]);
  await assertEarningsTableMatchesApi(utcPage, utcEarnOther, utcEarnOtherBounds, 'UTC');

  expect(pageErrors).toEqual([]);
});

test('S4 FIN-15 labels: real tutorTransactionLabel source maps posted contract types clearly (no false-green)', { timeout: 60_000 }, async () => {
  const fx = await ready();

  // Verify the real app label mapper (apps/web/src/api/tutor.js) never falls back to a generic/raw label.
  const requiredTypes = ['lesson_settlement', 'cancellation_compensation', 'refund', 'class_settlement'];
  const labels = Object.fromEntries(requiredTypes.map(type => [type, tutorTransactionLabel(type)]));
  for (const type of requiredTypes) {
    expect(labels[type], `tutorTransactionLabel('${type}') must be a clear specific label, not fallback '${GENERIC_FALLBACK_LABEL}'`)
      .not.toBe(GENERIC_FALLBACK_LABEL);
    expect(labels[type], `tutorTransactionLabel('${type}') must not expose raw type code`).not.toBe(type);
  }
  expect(labels.lesson_settlement).not.toBe(labels.cancellation_compensation);
  expect(labels.class_settlement).not.toBe(labels.lesson_settlement);
  expect(labels.class_settlement).not.toBe(labels.cancellation_compensation);
  expect(labels.refund).toBe('Hoàn tiền');

  // Verify rendered desktop ledger rows display those clear labels matching GET /api/wallet/me/transactions.
  const allTxPromise = waitWalletApi(tutor.page, '/api/wallet/me/transactions', p =>
    p.get('category') === 'all' &&
    p.get('summary') === 'income' &&
    p.get('page') === '1' &&
    p.get('limit') === '20' &&
    !p.has('from') &&
    !p.has('to'));
  await tutor.page.goto('/tutor/wallet');
  const allTxRes = await allTxPromise;
  expect(allTxRes.status()).toBe(200);
  expect(allTxRes.headers()['cache-control']).toContain('no-store');
  const allTxBody = await allTxRes.json();
  const seenIds = new Set(allTxBody.data.map(row => row.transaction_id));
  for (const id of [fx.lessonSettlementTxId, fx.compensationTxId, fx.refundTxId, fx.classSettlementTxId]) {
    expect(seenIds.has(id)).toBe(true);
  }
  expect(seenIds.has(fx.pendingTxId)).toBe(false);

  const items = tutor.page.locator('.tutor-wallet-ledger li');
  await expect(items).toHaveCount(allTxBody.data.length);
  for (let i = 0; i < allTxBody.data.length; i++) {
    const row = allTxBody.data[i];
    const heading = items.nth(i).locator('strong').first();
    const expectedLabel = tutorTransactionLabel(row.transaction_type);
    await expect(heading).toHaveText(expectedLabel);
    await expect(heading).not.toHaveText(GENERIC_FALLBACK_LABEL);
    await expect(heading).not.toHaveText(row.transaction_type);
  }
});
