import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import {
  approve,
  available,
  booking,
  create,
  createClockFreezer,
  db,
  deposit,
  expectBound,
  get,
  hold,
  ineligibleTutor,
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

const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
const settleFn = 'tnm_private.class_settlement_post_clean(uuid)';

const OPENING_BALANCE = 220000n;
const DESKTOP_DEPOSIT = 500000n;
const CLASS_GROSS = BigInt(total); // 720000n = 4 x 180000
const TUTOR_UNATTRIBUTED_DEPOSIT = 100000n;
const CANCEL_PAYOUT_AMOUNT = 200000n;
const VALID_PAYOUT_AMOUNT = 300000n;

async function assertLedgerTransactionBalanced(transactionId, expectedType) {
  const { rows } = await db.query(`
    SELECT x.id, x.status, x.transaction_type,
           sum(e.amount_exact)::text AS exact_sum,
           sum(e.amount_minor)::text AS minor_sum,
           count(e.id)::int AS entries
    FROM public.ledger_transactions x
    JOIN public.ledger_entries e ON e.transaction_id = x.id
    WHERE x.id = $1
    GROUP BY x.id
  `, [transactionId]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ status: 'posted', transaction_type: expectedType });
  expect(Number(rows[0].exact_sum)).toBe(0);
  expect(rows[0].minor_sum).toBe('0');
  expect(rows[0].entries).toBeGreaterThanOrEqual(2);
  return rows[0];
}

async function assertGlobalLedgerDriftZero(admin, minPosted = 0) {
  const { rows: [reconciliation] } = await db.query(`
    SELECT count(*) FILTER (WHERE v.total_exact <> 0)::int AS unbalanced_exact,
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
    ) v
  `);
  expect(reconciliation.unbalanced_exact).toBe(0);
  expect(reconciliation.unbalanced_minor).toBe(0);
  expect(reconciliation.empty_posted).toBe(0);
  expect(reconciliation.total_posted).toBeGreaterThanOrEqual(minPosted);

  const summary = await get(admin, '/api/admin/finance', 200);
  expect(summary.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });
  expect(summary.source).toBe('posted_ledger');
  return summary;
}

test('TE-E07-01 + TF-WALLET-01: desktop sandbox deposit, class HOLD, clean settlement, fee snapshot, payout cancel and valid payout (FIN-08/12/16)', { timeout: 180_000 }, async () => {
  await prepare();
  const clock = createClockFreezer();
  const admin = await openAdmin();
  let settlementDefaultRestored = true;
  let initialFeeBps;

  try {
    // -------------------------------------------------------------------------
    // 0. Independent fee-rate oracle from real server / DB before binding
    // -------------------------------------------------------------------------
    const financeBefore = await assertGlobalLedgerDriftZero(admin);
    initialFeeBps = financeBefore.platformFeeBps;
    expect(Number.isInteger(initialFeeBps) && initialFeeBps >= 0 && initialFeeBps <= 10000).toBe(true);

    const grossHundredths = CLASS_GROSS * 100n;
    const expectedFeeHundredths = (grossHundredths * BigInt(initialFeeBps) + 5000n) / 10000n;
    const expectedNetHundredths = grossHundredths - expectedFeeHundredths;
    expect(expectedFeeHundredths % 100n).toBe(0n);
    const expectedFeeMinor = expectedFeeHundredths / 100n;
    const expectedNetMinor = expectedNetHundredths / 100n;
    expect(expectedFeeMinor + expectedNetMinor).toBe(CLASS_GROSS);
    expect(expectedNetMinor).toBeGreaterThanOrEqual(VALID_PAYOUT_AMOUNT);

    // -------------------------------------------------------------------------
    // 1. Preexisting 220,000 VND synthetic opening balance + 500,000 VND desktop
    //    sandbox deposit (create payment intent -> /process, zero external PayOS)
    // -------------------------------------------------------------------------
    await deposit(Number(OPENING_BALANCE), learner.id);
    expect(await available(learner.id)).toBe(OPENING_BALANCE.toString());

    await learner.page.goto('/learner/wallet');
    await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
    await expect(learner.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toContainText(vnd(OPENING_BALANCE));

    const learnerDepositBtn = learner.page.locator('.wallet-card--available').getByRole('button', { name: 'Nạp tiền', exact: true });
    await expect(learnerDepositBtn).toBeEnabled();
    await learnerDepositBtn.click();

    const depositForm = learner.page.getByRole('form', { name: 'Nạp tiền sandbox' });
    await expect(depositForm).toBeVisible();
    await depositForm.getByLabel(/Số tiền VND/).fill(DESKTOP_DEPOSIT.toString());

    const intentPromise = responseFor(learner.page, 'POST', '/api/payments/intents');
    const processPromise = learner.page.waitForResponse(response =>
      response.request().method() === 'POST'
      && /^\/api\/payments\/[0-9a-f-]{36}\/process$/i.test(new URL(response.url()).pathname));

    await depositForm.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true }).click();

    const intentResponse = await intentPromise;
    const processResponse = await processPromise;
    expect(intentResponse.status()).toBe(201);
    expect(processResponse.status()).toBe(201);

    const depositOperationId = intentResponse.request().postDataJSON()?.operationId;
    expect(typeof depositOperationId).toBe('string');

    const depositIntent = await intentResponse.json();
    expect(depositIntent).toMatchObject({
      kind: 'deposit',
      status: 'pending',
      amountMinor: DESKTOP_DEPOSIT.toString(),
      currency: 'VND',
      sandbox: true,
    });
    expect(new URL(processResponse.url()).pathname).toBe(`/api/payments/${depositIntent.id}/process`);

    const processedDeposit = await processResponse.json();
    expect(processedDeposit).toMatchObject({
      id: depositIntent.id,
      kind: 'deposit',
      status: 'succeeded',
      amountMinor: DESKTOP_DEPOSIT.toString(),
      currency: 'VND',
      sandbox: true,
    });

    await expect(learner.page.locator('.wallet-sandbox')).toContainText('Máy chủ xác nhận: Đã nạp');
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toContainText(vnd(CLASS_GROSS));

    // Verify DB deposit operation + double-entry ledger balance (drift = 0)
    const { rows: [depositOpRow] } = await db.query(`
      SELECT id, kind, status, amount_minor::text AS amount_minor, currency, owner_user_id, final_transaction_id
      FROM tnm_private.wallet_sandbox_operations WHERE id = $1
    `, [depositIntent.id]);
    expect(depositOpRow).toMatchObject({
      id: depositIntent.id,
      kind: 'deposit',
      status: 'succeeded',
      amount_minor: DESKTOP_DEPOSIT.toString(),
      currency: 'VND',
      owner_user_id: learner.id,
    });
    expect(depositOpRow.final_transaction_id).toBeTruthy();
    await assertLedgerTransactionBalanced(depositOpRow.final_transaction_id, 'deposit');
    expect(await available(learner.id)).toBe(CLASS_GROSS.toString());

    // FIN-12: Idempotency & payload-conflict guard on deposit intent + /process replay
    const intentReplay = await post(learner, '/api/payments/intents', {
      operationId: depositOperationId,
      amountMinor: DESKTOP_DEPOSIT.toString(),
      currency: 'VND',
    }, 201);
    expect(intentReplay.id).toBe(depositIntent.id);

    await post(learner, '/api/payments/intents', {
      operationId: depositOperationId,
      amountMinor: '600000',
      currency: 'VND',
    }, 409);

    const processReplay = await post(learner, `/api/payments/${depositIntent.id}/process`, {
      operationId: randomUUID(),
    }, 201);
    expect(processReplay).toMatchObject({ id: depositIntent.id, status: 'succeeded' });
    expect(await available(learner.id)).toBe(CLASS_GROSS.toString());

    // Verify desktop sandbox intent table & reload persistence on LearnerWallet
    await learner.page.locator('.wallet-sandbox').getByRole('button', { name: 'Lệnh nạp' }).click();
    const depositTableRow = learner.page.locator('.wallet-sandbox__table tbody tr', { hasText: depositIntent.id });
    await expect(depositTableRow).toBeVisible();
    await expect(depositTableRow).toContainText(vnd(DESKTOP_DEPOSIT));
    await expect(depositTableRow).toContainText('Đã nạp');

    await learner.page.reload();
    await expect(learner.page.getByRole('heading', { name: 'Ví của tôi', exact: true })).toBeVisible();
    await expect(learner.page.locator('.wallet-card--available .wallet-card-amount')).toContainText(vnd(CLASS_GROSS));
    await expect(learner.page.locator('.wallet-table tbody')).toContainText(`+${vnd(DESKTOP_DEPOSIT)}`);

    // -------------------------------------------------------------------------
    // 2. Bind class (720,000 VND HOLD) & prove Drive §4.13 no self-settle
    // -------------------------------------------------------------------------
    const requestId = await create(launchedOfferings[0], 'Kiểm tra vòng đời ký quỹ, quyết toán và rút tiền E07.');
    await approve(requestId);
    await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
    await expectBound(requestId);

    expect(await available(learner.id)).toBe('0');
    expect((await booking(requestId)).ledger).toEqual([hold]);

    const learnerWalletHeld = await get(learner, '/api/wallet/me', 200);
    expect(learnerWalletHeld.data.find(row => row.currency === 'VND')?.balance_minor).toBe('0');
    expect(learnerWalletHeld.held_balance_minor).toBe(CLASS_GROSS.toString());

    const { rows: allocationsBefore } = await db.query(`
      SELECT a.escrow_id, o.status, o.amount_minor::text AS amount_minor
      FROM tnm_private.request_tuition_allocations a
      JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
      WHERE a.request_id = $1
      ORDER BY a.escrow_id
    `, [requestId]);
    expect(allocationsBefore).toHaveLength(4);
    expect(allocationsBefore.every(row => row.status === 'held' && row.amount_minor === '180000')).toBe(true);

    // Drive §4.13: Tutor must never self-settle a held escrow
    const selfSettleBefore = await post(tutor, `/api/wallet/me/escrows/${allocationsBefore[0].escrow_id}/settle`, {
      operationId: randomUUID(),
    }, 403);
    expect(selfSettleBefore.code).toBe('LEARNER_CONFIRMATION_REQUIRED');
    expect((await booking(requestId)).ledger).toEqual([hold]);

    // -------------------------------------------------------------------------
    // 3. Complete all 4 lessons via helpers with frozen clock
    // -------------------------------------------------------------------------
    const { rows: windows } = await db.query(`
      SELECT lesson_id, opens_at, deadline_at, revision
      FROM tnm_private.lesson_completion_windows
      WHERE request_id = $1
      ORDER BY original_ordinal
    `, [requestId]);
    expect(windows).toHaveLength(4);

    const { rows: [fundingBefore] } = await db.query(
      'SELECT tnm_private.canonical_bound_funding_valid($1) AS valid',
      [requestId],
    );
    expect(fundingBefore.valid).toBe(true);

    for (const window of windows) {
      await clock.freeze(confirmFn, new Date(window.opens_at.getTime() + 1));
      const receipt = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
        operationId: randomUUID(),
        expectedRevision: window.revision,
        decision: 'approve',
        assessment: 'Buổi học hoàn thành đúng lịch và đầy đủ nội dung theo thỏa thuận.',
        tutorOnTime: true,
        tutorTaughtFullDuration: true,
      }, 200);
      expect(receipt.status).toBe('completed');
    }

    // Tuition must remain HELD until classCloseoutAt + 24h; no premature settlement or self-settle
    expect((await booking(requestId)).ledger).toEqual([hold]);
    const selfSettleAfterComplete = await post(tutor, `/api/wallet/me/escrows/${allocationsBefore[0].escrow_id}/settle`, {
      operationId: randomUUID(),
    }, 403);
    expect(selfSettleAfterComplete.code).toBe('LEARNER_CONFIRMATION_REQUIRED');

    // -------------------------------------------------------------------------
    // 4. Mark financial closeout & prove HOLD nonwithdrawable BEFORE
    //    classCloseoutAt + 24h (INSUFFICIENT_CONFIRMED_EARNINGS, FIN-08, §4.14)
    // -------------------------------------------------------------------------
    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
    await clock.freeze(closeoutFn, closeout);

    const { rows: [readiness] } = await db.query(`
      SELECT tnm_private.canonical_bound_funding_valid($1) AS funded,
             tnm_private.class_material_obligations_ready($1, $2) AS materials,
             (SELECT count(*)::int FROM tnm_private.class_absence_liability_rows($1) WHERE state = 'clear') AS cleared
    `, [requestId, closeout]);
    expect(readiness).toEqual({ funded: true, materials: true, cleared: 8 });

    expect((await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [requestId])).rows)
      .toEqual([{ marked: true }]);

    const postSettlement = async () =>
      (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [requestId])).rows[0].id;

    // Exact 24h boundary is NOT past classCloseoutAt + 24h -> must NOT settle
    const deadline = closeout.getTime() + 24 * 3_600_000;
    await clock.freeze(settleFn, new Date(deadline));
    expect(await postSettlement()).toBeNull();
    expect((await booking(requestId)).ledger).toEqual([hold]);

    // Seed an unattributed non-earning deposit (100,000 VND) on Tutor wallet so availableBalance >= 100,000
    // while confirmed withdrawable earnings remain 0. This proves BOTH that held tuition AND unattributed
    // deposits are nonwithdrawable and deterministically trigger INSUFFICIENT_CONFIRMED_EARNINGS.
    await deposit(Number(TUTOR_UNATTRIBUTED_DEPOSIT), tutor.id);
    expect(await available(tutor.id)).toBe(TUTOR_UNATTRIBUTED_DEPOSIT.toString());

    const tutorWalletBeforeSettlement = await get(tutor, '/api/wallet/me', 200);
    expect(tutorWalletBeforeSettlement.sandbox.incoming).toBe(CLASS_GROSS.toString());
    expect(tutorWalletBeforeSettlement.sandbox.earnings).toMatchObject({
      settledEarningsMinor: '0',
      withdrawableEarningsMinor: '0',
      unattributedBalanceMinor: TUTOR_UNATTRIBUTED_DEPOSIT.toString(),
      payoutPendingMinor: '0',
      paidEarningsMinor: '0',
    });

    const prematurePayout = await post(tutor, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: TUTOR_UNATTRIBUTED_DEPOSIT.toString(),
      currency: 'VND',
    }, 409);
    expect(prematurePayout.code).toBe('INSUFFICIENT_CONFIRMED_EARNINGS');

    // Verify Tutor Desktop UI reflects HOLD state and blocks payout button before settlement
    await tutor.page.goto('/tutor/wallet');
    await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(tutor.page.locator('.tutor-wallet-balance--escrow')).toContainText(vnd(CLASS_GROSS));
    await expect(tutor.page.locator('.tutor-wallet-balance--settled')).toContainText(vnd(0));
    await expect(tutor.page.locator('.tutor-wallet-balance--available')).toContainText(`Thu nhập đủ điều kiện rút: ${vnd(0)}`);
    await expect(
      tutor.page.locator('.tutor-wallet-balance--available').getByRole('button', { name: 'Rút về ngân hàng' }),
    ).toBeDisabled();

    // -------------------------------------------------------------------------
    // 5. Actual server clean settlement after classCloseoutAt + 24h:
    //    verify posted earnings, double entries drift=0, and fee snapshot
    // -------------------------------------------------------------------------
    const settlementInstant = new Date(deadline + 1);
    await clock.freeze(settleFn, settlementInstant);
    await db.query(
      `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementInstant.toISOString()}'`,
    );
    settlementDefaultRestored = false;
    let settlementTxId;
    try {
      settlementTxId = await postSettlement();
    } finally {
      await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
      settlementDefaultRestored = true;
    }
    expect(settlementTxId).toBeTruthy();

    // FIN-12: Clean settlement replay is idempotent (same transaction ID, single ledger row)
    expect(await postSettlement()).toBe(settlementTxId);
    await assertLedgerTransactionBalanced(settlementTxId, 'class_settlement');

    // Verify independent oracle against actual double-entry postings for class_settlement
    const { rows: settlementEntries } = await db.query(`
      SELECT a.account_type, a.owner_user_id,
             sum(e.amount_minor)::text AS minor_sum,
             sum(e.amount_exact)::text AS exact_sum
      FROM public.ledger_entries e
      JOIN public.financial_accounts a ON a.id = e.financial_account_id
      WHERE e.transaction_id = $1
      GROUP BY a.account_type, a.owner_user_id
    `, [settlementTxId]);

    const tutorEntry = settlementEntries.find(row => row.account_type === 'user_available' && row.owner_user_id === tutor.id);
    const platformEntry = settlementEntries.find(row => row.account_type === 'platform_revenue' && row.owner_user_id === null);
    const escrowEntries = settlementEntries.filter(row => row.account_type !== 'user_available' && row.account_type !== 'platform_revenue');

    expect(tutorEntry?.minor_sum).toBe(expectedNetMinor.toString());
    expect(Number(tutorEntry?.exact_sum)).toBe(Number(expectedNetMinor));
    if (expectedFeeMinor > 0n) {
      expect(platformEntry?.minor_sum).toBe(expectedFeeMinor.toString());
      expect(Number(platformEntry?.exact_sum)).toBe(Number(expectedFeeMinor));
    }
    const totalEscrowDebit = escrowEntries.reduce((sum, row) => sum + BigInt(row.minor_sum), 0n);
    expect(totalEscrowDebit).toBe(-CLASS_GROSS);

    const { rows: [allocationsAfter] } = await db.query(`
      SELECT count(*)::int AS settled
      FROM tnm_private.request_tuition_allocations a
      JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
      WHERE a.request_id = $1 AND o.status = 'settled' AND o.final_transaction_id = $2
    `, [requestId, settlementTxId]);
    expect(allocationsAfter.settled).toBe(4);

    // FIN-16: Verify fee snapshot & financial reconciliation evidence recorded on settlement
    const { rows: [financialEvidence] } = await db.query(`
      SELECT tnm_private.class_evaluation_settled_at($1) IS NOT NULL AS reconciled,
             tnm_private.tutor_rank_fee_evidence($1, $2) IS NOT NULL AS has_fee,
             to_jsonb(tnm_private.tutor_rank_fee_evidence($1, $2)) AS fee_evidence
    `, [requestId, tutor.id]);
    expect(financialEvidence.reconciled).toBe(true);
    expect(financialEvidence.has_fee).toBe(true);
    expect(financialEvidence.fee_evidence).toBeTruthy();

    // Verify posted Tutor wallet + earnings API match independent arithmetic oracle
    const tutorExpectedAvailableAfterSettlement = TUTOR_UNATTRIBUTED_DEPOSIT + expectedNetMinor;
    expect(await available(tutor.id)).toBe(tutorExpectedAvailableAfterSettlement.toString());

    const tutorWalletSettled = await get(tutor, '/api/wallet/me', 200);
    expect(tutorWalletSettled.data.find(row => row.currency === 'VND')?.balance_minor)
      .toBe(tutorExpectedAvailableAfterSettlement.toString());
    expect(tutorWalletSettled.sandbox.incoming).toBe('0');
    expect(tutorWalletSettled.sandbox.earnings).toMatchObject({
      settledEarningsMinor: expectedNetMinor.toString(),
      withdrawableEarningsMinor: expectedNetMinor.toString(),
      unattributedBalanceMinor: TUTOR_UNATTRIBUTED_DEPOSIT.toString(),
      payoutPendingMinor: '0',
      paidEarningsMinor: '0',
    });

    const tutorEarningsSettled = await get(tutor, '/api/wallet/me/earnings', 200);
    expect(tutorEarningsSettled).toMatchObject({
      settledEarningsMinor: expectedNetMinor.toString(),
      withdrawableEarningsMinor: expectedNetMinor.toString(),
      unattributedBalanceMinor: TUTOR_UNATTRIBUTED_DEPOSIT.toString(),
      payoutPendingMinor: '0',
      paidEarningsMinor: '0',
    });

    // Reload Tutor Desktop UI and confirm settled earnings + Income Analytics panel parity
    await tutor.page.reload();
    await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(tutor.page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
      .toContainText(vnd(tutorExpectedAvailableAfterSettlement));
    await expect(tutor.page.locator('.tutor-wallet-balance--available'))
      .toContainText(`Thu nhập đủ điều kiện rút: ${vnd(expectedNetMinor)}`);
    await expect(tutor.page.locator('.tutor-wallet-balance--escrow')).toContainText(vnd(0));
    await expect(tutor.page.locator('.tutor-wallet-balance--settled')).toContainText(vnd(expectedNetMinor));
    await expect(
      tutor.page.locator('.tutor-wallet-balance--available').getByRole('button', { name: 'Rút về ngân hàng' }),
    ).toBeEnabled();

    const earningsCard = label => tutor.page.locator('.tutor-income .income-summary section', {
      has: tutor.page.getByRole('heading', { name: label, exact: true }),
    });
    await tutor.page.getByRole('button', { name: 'Phân tích thu nhập' }).click();
    await expect(tutor.page.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán', exact: true })).toBeVisible();
    await expect(earningsCard('Đã quyết toán hợp lệ')).toContainText(vnd(expectedNetMinor));
    await expect(earningsCard('Đủ điều kiện rút')).toContainText(vnd(expectedNetMinor));
    await tutor.page.getByRole('button', { name: 'Ví & Số dư' }).click();
    await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();

    // -------------------------------------------------------------------------
    // 6. Drive §4.14 & FIN-08: Payouts ONLY confirmed earnings & valid user
    // -------------------------------------------------------------------------
    // Exceeding confirmed earnings (dipping into unattributed 100,000 VND deposit) must fail 409
    const overEarningsPayout = await post(tutor, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: (expectedNetMinor + 50000n).toString(),
      currency: 'VND',
    }, 409);
    expect(overEarningsPayout.code).toBe('INSUFFICIENT_CONFIRMED_EARNINGS');

    // Learner cannot request tutor payout (403 role boundary)
    await post(learner, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: '100000',
      currency: 'VND',
    }, 403);

    // Non-sandbox tutor cannot request payout (403 FINANCIAL_ELIGIBILITY_REQUIRED)
    const nonSandboxPayout = await post(ineligibleTutor, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: '100000',
      currency: 'VND',
    }, 403);
    expect(nonSandboxPayout.code).toBe('FINANCIAL_ELIGIBILITY_REQUIRED');

    // Suspended tutor cannot request payout even if sandbox-listed (401/403 active-actor/session guard)
    const suspendedCsrfRes = await ineligibleTutor.page.request.get('/api/auth/csrf/session', {
      headers: ineligibleTutor.headers,
    });
    expect(suspendedCsrfRes.status()).toBe(200);
    const { csrfToken: suspendedCsrfToken } = await suspendedCsrfRes.json();
    await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1) ON CONFLICT DO NOTHING', [ineligibleTutor.id]);
    await db.query("UPDATE public.users SET status = 'suspended' WHERE id = $1", [ineligibleTutor.id]);
    const suspendedPayoutRes = await ineligibleTutor.page.request.post('/api/payout-requests', {
      headers: { ...ineligibleTutor.headers, Origin: live.origin, 'X-CSRF-Token': suspendedCsrfToken },
      data: { operationId: randomUUID(), amountMinor: '100000', currency: 'VND' },
    });
    expect([401, 403]).toContain(suspendedPayoutRes.status());
    const { rows: [ineligiblePayouts] } = await db.query(
      "SELECT count(*)::int AS count FROM tnm_private.wallet_sandbox_operations WHERE owner_user_id = $1 AND kind = 'payout'",
      [ineligibleTutor.id],
    );
    expect(ineligiblePayouts.count).toBe(0);

    // -------------------------------------------------------------------------
    // 7. Tutor Desktop: Create pending payout -> Cancel via Desktop UI ->
    //    verify balance & earnings restored + DB ledger reversal
    // -------------------------------------------------------------------------
    // Note: WalletSandboxPanel's payout form auto-processes immediately after POST /api/payout-requests,
    // so we create the pending payout via the real POST /api/payout-requests endpoint to exercise the
    // desktop UI's "Hủy yêu cầu" cancellation path on an actual pending payout.
    const cancelCreateOpId = randomUUID();
    const pendingPayout = await post(tutor, '/api/payout-requests', {
      operationId: cancelCreateOpId,
      amountMinor: CANCEL_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
    }, 201);
    expect(pendingPayout).toMatchObject({
      kind: 'payout',
      status: 'pending',
      amountMinor: CANCEL_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
      sandbox: true,
    });

    // FIN-12: Idempotent replay of create payout returns the same pending payout
    const pendingPayoutReplay = await post(tutor, '/api/payout-requests', {
      operationId: cancelCreateOpId,
      amountMinor: CANCEL_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
    }, 201);
    expect(pendingPayoutReplay.id).toBe(pendingPayout.id);

    expect(await available(tutor.id)).toBe((tutorExpectedAvailableAfterSettlement - CANCEL_PAYOUT_AMOUNT).toString());
    const walletWhilePending = await get(tutor, '/api/wallet/me', 200);
    expect(walletWhilePending.pending_balance_minor).toBe(CANCEL_PAYOUT_AMOUNT.toString());
    expect(walletWhilePending.sandbox.earnings).toMatchObject({
      payoutPendingMinor: CANCEL_PAYOUT_AMOUNT.toString(),
      withdrawableEarningsMinor: (expectedNetMinor - CANCEL_PAYOUT_AMOUNT).toString(),
      paidEarningsMinor: '0',
    });

    await tutor.page.reload();
    await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await tutor.page.locator('.wallet-sandbox').getByRole('button', { name: 'Yêu cầu rút', exact: true }).click();

    const cancelRow = tutor.page.locator('.wallet-sandbox__table tbody tr', { hasText: pendingPayout.id });
    await expect(cancelRow).toBeVisible();
    await expect(cancelRow).toContainText(vnd(CANCEL_PAYOUT_AMOUNT));
    await expect(cancelRow).toContainText('Đang chờ');

    const cancelResponsePromise = responseFor(tutor.page, 'POST', `/api/payout-requests/${pendingPayout.id}/cancel`);
    await cancelRow.getByRole('button', { name: 'Hủy yêu cầu', exact: true }).click();
    const cancelResponse = await cancelResponsePromise;
    expect(cancelResponse.status()).toBe(201);
    expect(await cancelResponse.json()).toMatchObject({
      id: pendingPayout.id,
      kind: 'payout',
      status: 'cancelled',
      amountMinor: CANCEL_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
    });

    await expect(tutor.page.locator('.wallet-sandbox')).toContainText('Máy chủ xác nhận: Đã hủy');
    await expect(cancelRow).toContainText('Đã hủy');
    await expect(cancelRow.getByRole('button', { name: 'Hủy yêu cầu', exact: true })).toHaveCount(0);
    await expect(tutor.page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
      .toContainText(vnd(tutorExpectedAvailableAfterSettlement));

    const { rows: [cancelledOpRow] } = await db.query(
      'SELECT id, status, amount_minor::text AS amount_minor FROM tnm_private.wallet_sandbox_operations WHERE id = $1',
      [pendingPayout.id],
    );
    expect(cancelledOpRow).toEqual({
      id: pendingPayout.id,
      status: 'cancelled',
      amount_minor: CANCEL_PAYOUT_AMOUNT.toString(),
    });
    expect(await available(tutor.id)).toBe(tutorExpectedAvailableAfterSettlement.toString());

    // Duplicate cancel on an already-cancelled payout must fail 409 FINANCIAL_STATE_CONFLICT
    const duplicateCancel = await post(tutor, `/api/payout-requests/${pendingPayout.id}/cancel`, {
      operationId: randomUUID(),
    }, 409);
    expect(duplicateCancel.code).toBe('FINANCIAL_STATE_CONFLICT');
    expect(await available(tutor.id)).toBe(tutorExpectedAvailableAfterSettlement.toString());

    // -------------------------------------------------------------------------
    // 8. Tutor Desktop: Create valid payout via desktop UI -> verify DB,
    //    reload history, earnings panel, and zero-drift double-entry ledger
    // -------------------------------------------------------------------------
    await tutor.page.locator('.tutor-wallet-balance--available').getByRole('button', { name: 'Rút về ngân hàng' }).click();
    const payoutForm = tutor.page.getByRole('form', { name: 'Yêu cầu rút sandbox' });
    await expect(payoutForm).toBeVisible();
    await payoutForm.getByLabel(/Số tiền VND/).fill(VALID_PAYOUT_AMOUNT.toString());

    const validPayoutCreatePromise = responseFor(tutor.page, 'POST', '/api/payout-requests');
    const validPayoutProcessPromise = tutor.page.waitForResponse(response =>
      response.request().method() === 'POST'
      && /^\/api\/payments\/[0-9a-f-]{36}\/process$/i.test(new URL(response.url()).pathname));

    await payoutForm.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true }).click();

    const validPayoutCreateRes = await validPayoutCreatePromise;
    const validPayoutProcessRes = await validPayoutProcessPromise;
    expect(validPayoutCreateRes.status()).toBe(201);
    expect(validPayoutProcessRes.status()).toBe(201);

    const createdValidPayout = await validPayoutCreateRes.json();
    expect(createdValidPayout).toMatchObject({
      kind: 'payout',
      status: 'pending',
      amountMinor: VALID_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
      sandbox: true,
    });
    expect(new URL(validPayoutProcessRes.url()).pathname).toBe(`/api/payments/${createdValidPayout.id}/process`);

    const processedValidPayout = await validPayoutProcessRes.json();
    expect(processedValidPayout).toMatchObject({
      id: createdValidPayout.id,
      kind: 'payout',
      status: 'paid',
      amountMinor: VALID_PAYOUT_AMOUNT.toString(),
      currency: 'VND',
      sandbox: true,
    });

    const expectedTutorFinalAvailable = tutorExpectedAvailableAfterSettlement - VALID_PAYOUT_AMOUNT;
    const expectedTutorFinalWithdrawable = expectedNetMinor - VALID_PAYOUT_AMOUNT;

    await expect(tutor.page.locator('.wallet-sandbox')).toContainText('Máy chủ xác nhận: Đã chi sandbox');
    await expect(tutor.page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
      .toContainText(vnd(expectedTutorFinalAvailable));
    await expect(tutor.page.locator('.tutor-wallet-balance--available'))
      .toContainText(`Thu nhập đủ điều kiện rút: ${vnd(expectedTutorFinalWithdrawable)}`);
    await expect(tutor.page.locator('.tutor-wallet-balance--available'))
      .toContainText(`Đã chi thu nhập: ${vnd(VALID_PAYOUT_AMOUNT)}`);

    // Verify DB payout operation + ledger transaction + replay idempotency
    const { rows: [validPayoutOpRow] } = await db.query(`
      SELECT id, kind, status, amount_minor::text AS amount_minor, owner_user_id, final_transaction_id
      FROM tnm_private.wallet_sandbox_operations WHERE id = $1
    `, [createdValidPayout.id]);
    expect(validPayoutOpRow).toMatchObject({
      id: createdValidPayout.id,
      kind: 'payout',
      status: 'paid',
      amount_minor: VALID_PAYOUT_AMOUNT.toString(),
      owner_user_id: tutor.id,
    });
    expect(validPayoutOpRow.final_transaction_id).toBeTruthy();
    await assertLedgerTransactionBalanced(validPayoutOpRow.final_transaction_id, 'payout');
    expect(await available(tutor.id)).toBe(expectedTutorFinalAvailable.toString());

    const payoutProcessReplay = await post(tutor, `/api/payments/${createdValidPayout.id}/process`, {
      operationId: randomUUID(),
    }, 201);
    expect(payoutProcessReplay).toMatchObject({ id: createdValidPayout.id, status: 'paid' });
    expect(await available(tutor.id)).toBe(expectedTutorFinalAvailable.toString());

    // Reload Tutor Desktop UI and confirm full payout & ledger history persistence
    await tutor.page.reload();
    await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
    await expect(tutor.page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
      .toContainText(vnd(expectedTutorFinalAvailable));
    await expect(tutor.page.locator('.tutor-wallet-balance--available'))
      .toContainText(`Thu nhập đủ điều kiện rút: ${vnd(expectedTutorFinalWithdrawable)}`);
    await expect(tutor.page.locator('.tutor-wallet-balance--available'))
      .toContainText(`Đã chi thu nhập: ${vnd(VALID_PAYOUT_AMOUNT)}`);

    await tutor.page.locator('.wallet-sandbox').getByRole('button', { name: 'Yêu cầu rút', exact: true }).click();
    const paidRowAfterReload = tutor.page.locator('.wallet-sandbox__table tbody tr', { hasText: createdValidPayout.id });
    const cancelledRowAfterReload = tutor.page.locator('.wallet-sandbox__table tbody tr', { hasText: pendingPayout.id });
    await expect(paidRowAfterReload).toBeVisible();
    await expect(paidRowAfterReload).toContainText(vnd(VALID_PAYOUT_AMOUNT));
    await expect(paidRowAfterReload).toContainText('Đã chi sandbox');
    await expect(cancelledRowAfterReload).toBeVisible();
    await expect(cancelledRowAfterReload).toContainText(vnd(CANCEL_PAYOUT_AMOUNT));
    await expect(cancelledRowAfterReload).toContainText('Đã hủy');

    // Check Tutor ledger history filter ("Rút tiền") shows payout hold & reversal movements
    const payoutTxFilterPromise = tutor.page.waitForResponse(response =>
      response.request().method() === 'GET'
      && new URL(response.url()).pathname === '/api/wallet/me/transactions'
      && new URL(response.url()).searchParams.get('category') === 'payouts');
    await tutor.page.getByRole('group', { name: 'Lọc lịch sử giao dịch' })
      .getByRole('button', { name: 'Rút tiền', exact: true }).click();
    expect((await payoutTxFilterPromise).status()).toBe(200);
    await expect(tutor.page.locator('.tutor-wallet-ledger')).toContainText(vnd(-VALID_PAYOUT_AMOUNT));
    await expect(tutor.page.locator('.tutor-wallet-ledger')).toContainText(`+${vnd(CANCEL_PAYOUT_AMOUNT)}`);

    // Check Tutor Income Analytics panel after reload
    await tutor.page.getByRole('button', { name: 'Phân tích thu nhập' }).click();
    await expect(tutor.page.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán', exact: true })).toBeVisible();
    await expect(earningsCard('Đã quyết toán hợp lệ')).toContainText(vnd(expectedNetMinor));
    await expect(earningsCard('Đủ điều kiện rút')).toContainText(vnd(expectedTutorFinalWithdrawable));
    await expect(earningsCard('Đang chờ chi')).toContainText(vnd(0));
    await expect(earningsCard('Đã rút')).toContainText(vnd(VALID_PAYOUT_AMOUNT));

    // Final global double-entry ledger drift=0 verification across all posted transactions + zero page errors
    await assertGlobalLedgerDriftZero(admin, 7);
    expect(pageErrors).toEqual([]);
  } finally {
    if (!settlementDefaultRestored) {
      await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
    }
    await clock.restore();
    await admin.context.close();
  }
});

