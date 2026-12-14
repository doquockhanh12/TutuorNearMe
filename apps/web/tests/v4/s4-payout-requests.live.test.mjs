import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { expect } from '@playwright/test';
import { seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';
import {
  approve,
  available,
  create,
  createClockFreezer,
  db,
  deposit,
  expectBound,
  get,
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

const simulated = process.env.TNM_S4_SIMULATED === '1';
const profile = simulated ? 'simulated' : 'original';

const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
const settleFn = 'tnm_private.class_settlement_post_clean(uuid)';

const CLASS_GROSS = BigInt(total); // 720000n = 4 x 180000n
const ESCROW_SLICE = 180000n;
const TUTOR_UNATTRIBUTED_DEPOSIT = 100000n;
const FRACTIONAL_PAYOUT_MINOR = 100000n;
const FRACTIONAL_PAYOUT_INPUT = '100000.50';
const DEMO_MARKERS = ['Chế độ Demo', 'Dữ liệu mẫu', 'Dữ liệu demo', 'TEST MONEY', 'INTERNAL_DRAFT_NOTICE'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const codeOf = body => body?.error?.code ?? body?.code;
const requestIdOf = body => body?.requestId ?? body?.error?.requestId;

const extraContexts = [];
after(async () => {
  await Promise.all(extraContexts.map(context => context.close()));
});

function assertLocalhostProfile() {
  assert.equal(new URL(live.origin).hostname, '127.0.0.1');
  assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
}

async function globalCounts() {
  const { rows: [row] } = await db.query(`
    SELECT (SELECT count(*)::int FROM tnm_private.wallet_sandbox_operations) AS ops,
           (SELECT count(*)::int FROM public.ledger_transactions) AS transactions,
           (SELECT count(*)::int FROM public.ledger_entries) AS entries
  `);
  return row;
}

async function assertNoDemoMarkers(page) {
  const text = await page.locator('body').innerText();
  for (const marker of DEMO_MARKERS) {
    expect(text, `Unexpected demo/draft marker: ${marker}`).not.toContain(marker);
  }
}

const sessionCsrfTokens = new WeakMap();

async function csrfSessionKey(actor) {
  const context = actor.context ?? actor.page?.context?.();
  const cookies = context ? await context.cookies() : [];
  const cookieKey = cookies
    .map(cookie => `${cookie.domain}|${cookie.path}|${cookie.name}=${cookie.value}`)
    .sort()
    .join(';');
  const headerKey = Object.entries(actor.headers ?? {})
    .map(([key, value]) => `${key.toLowerCase()}=${value ?? ''}`)
    .sort()
    .join(';');
  return `${actor.id ?? ''}\n${headerKey}\n${cookieKey}`;
}

async function csrfTokenFor(actor) {
  const cacheTarget = actor.context ?? actor.page?.context?.() ?? actor;
  const sessionKey = await csrfSessionKey(actor);
  const cached = sessionCsrfTokens.get(cacheTarget);
  if (cached && cached.sessionKey === sessionKey) {
    return cached.csrfToken;
  }

  const res = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
  expect(res.status()).toBe(200);
  const { csrfToken } = await res.json();
  assert.equal(typeof csrfToken, 'string');
  sessionCsrfTokens.set(cacheTarget, {
    sessionKey: await csrfSessionKey(actor),
    csrfToken,
  });
  return csrfToken;
}

async function postRaw(actor, path, data, options = {}) {
  const csrfToken = options.csrfToken ?? await csrfTokenFor(actor);
  const headers = {
    ...(options.headers ?? actor.headers),
    Origin: options.origin ?? live.origin,
    'X-CSRF-Token': csrfToken,
  };
  const response = await actor.page.request.post(path, { headers, data });
  const text = await response.text();
  return {
    status: response.status(),
    headers: response.headers(),
    body: text ? JSON.parse(text) : null,
  };
}

async function payoutLedgerTransactions(payoutId) {
  const { rows } = await db.query(`
    SELECT t.id, t.status, t.transaction_type AS type,
           sum(e.amount_minor)::text AS net_minor,
           sum(e.amount_exact)::text AS net_exact,
           array_agg(a.account_type || ':' || e.amount_minor::text ORDER BY a.account_type, e.amount_minor) AS legs
    FROM public.ledger_transactions t
    JOIN public.ledger_entries e ON e.transaction_id = t.id
    JOIN public.financial_accounts a ON a.id = e.financial_account_id
    WHERE t.reference_id = $1
    GROUP BY t.id
    ORDER BY t.created_at, t.id
  `, [payoutId]);
  return rows;
}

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

async function assertGlobalLedgerDriftZero(admin) {
  const { rows: [reconciliation] } = await db.query(`
    SELECT count(*) FILTER (WHERE v.total_exact <> 0)::int AS unbalanced_exact,
           count(*) FILTER (WHERE v.total_minor <> 0)::int AS unbalanced_minor,
           count(*) FILTER (WHERE v.entries < 2)::int AS empty_posted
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
  expect(reconciliation).toEqual({ unbalanced_exact: 0, unbalanced_minor: 0, empty_posted: 0 });
  const summary = await get(admin, '/api/admin/finance', 200);
  expect(summary.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });
  expect(summary.source).toBe('posted_ledger');
  return summary;
}

if (!simulated) {
  test(`[API-269, API-270][FIN-16][${profile}] disabled profile: sub-VND no_payout, 503 EXTERNAL_PAYOUT_BLOCKED, cancel 503, and disabled /tutor/wallet UI`, { timeout: 60_000 }, async () => {
    assertLocalhostProfile();
    assert.notEqual(process.env.TNM_S4_SIMULATED, '1');
    const localPageErrors = [];
    const onPageError = err => localPageErrors.push(err.message);
    tutor.page.on('pageerror', onPageError);

    const before = await globalCounts();
    try {
      // 1. Sub-VND remainder flow runs before external payout block and never writes to DB.
      const subQuote = await postRaw(tutor, '/api/payout-requests', {
        operationId: randomUUID(),
        amountMinor: '0.50',
        currency: 'VND',
      });
      expect(subQuote.status).toBe(409);
      expect(codeOf(subQuote.body)).toBe('PAYOUT_REMAINDER_CONSENT_REQUIRED');
      expect(subQuote.body).toMatchObject({
        requestedVnd: '0.50',
        wholeVnd: '0',
        remainderVnd: '0.50',
        currency: 'VND',
      });
      expect(subQuote.headers['cache-control']).toContain('no-store');

      const subDecline = await postRaw(tutor, '/api/payout-requests', {
        operationId: randomUUID(),
        amountMinor: '0.50',
        currency: 'VND',
        donateRemainder: false,
      });
      expect(subDecline.status).toBe(200);
      expect(subDecline.body).toMatchObject({
        requestedVnd: '0.50',
        wholeVnd: '0',
        remainderVnd: '0.50',
        currency: 'VND',
        status: 'no_payout',
        donatedVnd: '0',
      });
      expect(subDecline.headers['cache-control']).toContain('no-store');

      const subDonate = await postRaw(tutor, '/api/payout-requests', {
        operationId: randomUUID(),
        amountMinor: '0.50',
        currency: 'VND',
        donateRemainder: true,
      });
      expect(subDonate.status).toBe(503);
      expect(codeOf(subDonate.body)).toBe('FRACTIONAL_PAYOUT_UNAVAILABLE');
      assert.ok(typeof requestIdOf(subDonate.body) === 'string' && requestIdOf(subDonate.body).length > 0);

      // 2. Positive real payouts (both fractional-declined and whole .00) fail closed with 503 EXTERNAL_PAYOUT_BLOCKED.
      for (const payload of [
        { operationId: randomUUID(), amountMinor: '10000.50', currency: 'VND', donateRemainder: false },
        { operationId: randomUUID(), amountMinor: '10000.00', currency: 'VND' },
      ]) {
        const blocked = await postRaw(tutor, '/api/payout-requests', payload);
        expect(blocked.status).toBe(503);
        expect(codeOf(blocked.body)).toBe('EXTERNAL_PAYOUT_BLOCKED');
        expect(blocked.body.retryable).toBe(false);
        assert.ok(typeof requestIdOf(blocked.body) === 'string' && requestIdOf(blocked.body).length > 0);
        expect(blocked.headers['cache-control']).toContain('no-store');
      }

      // 3. Cancel in disabled profile returns 503 SERVICE_UNAVAILABLE without writes.
      const cancelBlocked = await postRaw(tutor, `/api/payout-requests/${randomUUID()}/cancel`, {
        operationId: randomUUID(),
      });
      expect(cancelBlocked.status).toBe(503);
      expect(codeOf(cancelBlocked.body)).toBe('SERVICE_UNAVAILABLE');
      assert.ok(typeof requestIdOf(cancelBlocked.body) === 'string' && requestIdOf(cancelBlocked.body).length > 0);
      expect(await globalCounts()).toEqual(before);

      // 4. FIN-16 UI capability check: disabled profile shows accurate restriction, no sandbox panel, zero payout calls.
      const wallet = await get(tutor, '/api/wallet/me', 200);
      expect(wallet.sandbox).toBeNull();
      expect(wallet.other_balances).toBe('not_attributable_from_current_ledger');

      const payoutPosts = [];
      const onReq = req => {
        if (req.method() === 'POST' && new URL(req.url()).pathname.startsWith('/api/payout-requests')) {
          payoutPosts.push(req.url());
        }
      };
      tutor.page.on('request', onReq);
      try {
        const walletLoaded = responseFor(tutor.page, 'GET', '/api/wallet/me');
        await tutor.page.goto('/tutor/wallet', { timeout: 15_000 });
        expect((await walletLoaded).status()).toBe(200);
        await expect(tutor.page.getByRole('heading', { name: 'Ví & Thu nhập' })).toBeVisible();
        await expect(tutor.page.getByRole('alert')).toHaveCount(0);
        await expect(tutor.page.locator('.tutor-wallet-balance--available')).toContainText('Thu nhập đủ điều kiện rút: Chưa có dữ liệu');
        await expect(
          tutor.page.locator('.tutor-wallet-balance--available').getByRole('button', { name: 'Rút về ngân hàng' }),
        ).toBeDisabled();
        await expect(
          tutor.page.locator('.tutor-wallet-bank').getByRole('button', { name: 'Yêu cầu rút tiền' }),
        ).toBeDisabled();
        await expect(tutor.page.getByRole('heading', { name: 'Giao dịch sandbox' })).toHaveCount(0);
        await expect(tutor.page.getByRole('form', { name: 'Yêu cầu rút sandbox' })).toHaveCount(0);
        await assertNoDemoMarkers(tutor.page);
        expect(payoutPosts).toEqual([]);
      } finally {
        tutor.page.off('request', onReq);
      }

      expect(await globalCounts()).toEqual(before);
      expect(localPageErrors).toEqual([]);
    } finally {
      tutor.page.off('pageerror', onPageError);
    }
  });
} else {
  let setupPromise;
  let state;

  async function ready() {
    if (setupPromise) return setupPromise;
    setupPromise = (async () => {
      await prepare();
      assertLocalhostProfile();
      const sign = globalThis[Symbol.for('tnm.s4.sign')];
      assert.equal(typeof sign, 'function', 'isolated simulator signer is required');

      const admin = await openAdmin();
      const financeBefore = await assertGlobalLedgerDriftZero(admin);
      const initialFeeBps = financeBefore.platformFeeBps;
      assert.ok(Number.isInteger(initialFeeBps) && initialFeeBps >= 0 && initialFeeBps <= 10000);

      const grossHundredths = CLASS_GROSS * 100n;
      const expectedFeeHundredths = (grossHundredths * BigInt(initialFeeBps) + 5000n) / 10000n;
      const expectedNetHundredths = grossHundredths - expectedFeeHundredths;
      assert.equal(expectedFeeHundredths % 100n, 0n);
      const expectedNetMinor = expectedNetHundredths / 100n;
      assert.ok(expectedNetMinor >= 400000n, `Expected settled net >= 400000 VND, got ${expectedNetMinor}`);

      const clock = createClockFreezer();
      let resetDefault = false;
      let disputedEscrowId;
      let heldEscrowIds;
      try {
        // Class 1: Bind and cleanly settle -> posted eligible teaching income (expectedNetMinor).
        await deposit(Number(CLASS_GROSS), learner.id);
        const settledRequestId = await create(
          launchedOfferings[0],
          'Fixture lớp đã quyết toán để kiểm thử API-269 và API-270.',
        );
        await approve(settledRequestId);
        await post(learner, pathFor(settledRequestId, 'fund'), { operationId: randomUUID() }, 200);
        await expectBound(settledRequestId);

        const { rows: windows } = await db.query(`
          SELECT lesson_id, opens_at, deadline_at, revision
          FROM tnm_private.lesson_completion_windows
          WHERE request_id = $1
          ORDER BY original_ordinal
        `, [settledRequestId]);
        assert.equal(windows.length, 4);
        for (const window of windows) {
          await clock.freeze(confirmFn, new Date(window.opens_at.getTime() + 1));
          const receipt = await post(learner, `/api/lessons/${window.lesson_id}/completion-review`, {
            operationId: randomUUID(),
            expectedRevision: window.revision,
            decision: 'approve',
            assessment: 'Buổi học hoàn thành đúng lịch và đầy đủ nội dung theo cam kết.',
            tutorOnTime: true,
            tutorTaughtFullDuration: true,
          }, 200);
          expect(receipt.status).toBe('completed');
        }
        const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
        await clock.freeze(closeoutFn, closeout);
        const { rows: [marked] } = await db.query(
          'SELECT tnm_private.class_financial_closeout_try($1) AS marked',
          [settledRequestId],
        );
        assert.equal(marked.marked, true);

        const settlementTime = new Date(closeout.getTime() + 24 * 3_600_000 + 1);
        await clock.freeze(settleFn, settlementTime);
        await db.query(
          `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementTime.toISOString()}'`,
        );
        resetDefault = true;
        const { rows: [settled] } = await db.query(
          'SELECT tnm_private.class_settlement_post_clean($1) AS id',
          [settledRequestId],
        );
        assert.ok(settled.id);
        await assertLedgerTransactionBalanced(settled.id, 'class_settlement');

        // Class 2: Bind held escrows (720,000 VND) and mark 1 slice (180,000 VND) disputed -> non-withdrawable.
        await deposit(Number(CLASS_GROSS), learner.id);
        const heldRequestId = await create(
          launchedOfferings[1],
          'Fixture lớp đang giữ và có một buổi tranh chấp không được rút.',
        );
        await approve(heldRequestId);
        await post(learner, pathFor(heldRequestId, 'fund'), { operationId: randomUUID() }, 200);
        await expectBound(heldRequestId);

        const { rows: allocs } = await db.query(`
          SELECT a.escrow_id
          FROM tnm_private.request_tuition_allocations a
          JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
          WHERE a.request_id = $1 AND o.status = 'held'
          ORDER BY a.escrow_id
        `, [heldRequestId]);
        assert.equal(allocs.length, 4);
        disputedEscrowId = allocs[0].escrow_id;
        heldEscrowIds = allocs.slice(1).map(row => row.escrow_id);
        const { rows: updated } = await db.query(`
          UPDATE tnm_private.wallet_sandbox_operations
          SET status = 'disputed'
          WHERE id = $1 AND status = 'held'
          RETURNING id, status
        `, [disputedEscrowId]);
        assert.equal(updated.length, 1);
        assert.equal(updated[0].status, 'disputed');

        // Unattributed test credit on Tutor wallet -> non-withdrawable.
        await deposit(Number(TUTOR_UNATTRIBUTED_DEPOSIT), tutor.id);
      } finally {
        if (resetDefault) {
          await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
        }
        await clock.restore();
      }

      // Second sandbox-eligible tutor to prove strict cross-owner isolation on API-270 cancel.
      const tutor2Account = await seedAccount(db, 'tutor', 'Gia sư thứ hai đối chiếu quyền sở hữu rút tiền', 762);
      await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1) ON CONFLICT DO NOTHING', [tutor2Account.id]);
      await db.query(
        "INSERT INTO public.financial_accounts(owner_user_id,account_type,currency) VALUES($1,'user_available','VND') ON CONFLICT DO NOTHING",
        [tutor2Account.id],
      );
      const tutor2Context = await tutor.context.browser().newContext({
        baseURL: live.origin,
        viewport: { width: 1440, height: 900 },
        timezoneId: 'Asia/Ho_Chi_Minh',
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      });
      extraContexts.push(tutor2Context);
      await tutor2Context.route('**/*', route =>
        new URL(route.request().url()).origin === live.origin ? route.continue() : route.abort());
      const tutor2Page = await tutor2Context.newPage();
      const tutor2Headers = await signIn(tutor2Page, tutor2Account, 'tutor', '/tutor/requests');
      await tutor2Page.goto('about:blank');
      const tutor2 = { ...tutor2Account, page: tutor2Page, context: tutor2Context, headers: tutor2Headers };

      // Stop background SPA polling on ineligibleTutor as well.
      await ineligibleTutor.page.goto('about:blank');

      state = {
        admin,
        tutor2,
        sign,
        expectedNetMinor,
        expectedAvailableBase: TUTOR_UNATTRIBUTED_DEPOSIT + expectedNetMinor,
        disputedEscrowId,
        heldEscrowIds,
        fractionalPayout: null,
      };
      return state;
    })();
    return setupPromise;
  }

  test(`[API-269, API-270][T-API-269-AUTH-CSRF, T-API-269-SCOPE-OWN, T-API-270-AUTH-CSRF, T-API-270-SCOPE-OWN][${profile}] CSRF, Origin, forged account context, and role boundaries leave ledger untouched`, { timeout: 120_000 }, async () => {
    const ctx = await ready();
    const before = await globalCounts();
    const dummyCancelPath = `/api/payout-requests/${randomUUID()}/cancel`;

    // 1. Invalid CSRF token -> 403 on both API-269 and API-270.
    const badCsrfCreate = await postRaw(
      tutor,
      '/api/payout-requests',
      { operationId: randomUUID(), amountMinor: '50000', currency: 'VND' },
      { csrfToken: 'invalid-csrf-token-value' },
    );
    expect(badCsrfCreate.status).toBe(403);
    expect(codeOf(badCsrfCreate.body)).toBe('FORBIDDEN');

    const badCsrfCancel = await postRaw(
      tutor,
      dummyCancelPath,
      { operationId: randomUUID() },
      { csrfToken: 'invalid-csrf-token-value' },
    );
    expect(badCsrfCancel.status).toBe(403);
    expect(codeOf(badCsrfCancel.body)).toBe('FORBIDDEN');

    // 2. Cross-origin Origin header -> 403 on both API-269 and API-270.
    const badOriginCreate = await postRaw(
      tutor,
      '/api/payout-requests',
      { operationId: randomUUID(), amountMinor: '50000', currency: 'VND' },
      { origin: 'http://evil.example.test' },
    );
    expect(badOriginCreate.status).toBe(403);
    expect(codeOf(badOriginCreate.body)).toBe('FORBIDDEN');

    const badOriginCancel = await postRaw(
      tutor,
      dummyCancelPath,
      { operationId: randomUUID() },
      { origin: 'http://evil.example.test' },
    );
    expect(badOriginCancel.status).toBe(403);
    expect(codeOf(badOriginCancel.body)).toBe('FORBIDDEN');

    // 3. Forged X-Account-Id / X-Account-Context -> 409 AUTH_ACCOUNT_CONTEXT_CHANGED on both API-269 and API-270.
    const forgedHeaders = { 'X-Account-Id': ctx.tutor2.id, 'X-Account-Context': ctx.tutor2.headers['X-Account-Context'] };
    const forgedCreate = await postRaw(
      tutor,
      '/api/payout-requests',
      { operationId: randomUUID(), amountMinor: '50000', currency: 'VND' },
      { headers: forgedHeaders },
    );
    expect(forgedCreate.status).toBe(409);
    expect(codeOf(forgedCreate.body)).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');

    const forgedCancel = await postRaw(
      tutor,
      dummyCancelPath,
      { operationId: randomUUID() },
      { headers: forgedHeaders },
    );
    expect(forgedCancel.status).toBe(409);
    expect(codeOf(forgedCancel.body)).toBe('AUTH_ACCOUNT_CONTEXT_CHANGED');

    // 4. Role boundaries: admin forbidden on API-269 & API-270; learner & non-sandbox tutor forbidden on API-270.
    const adminCreate = await postRaw(ctx.admin, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: '50000',
      currency: 'VND',
    });
    expect(adminCreate.status).toBe(403);

    const adminCancel = await postRaw(ctx.admin, dummyCancelPath, { operationId: randomUUID() });
    expect(adminCancel.status).toBe(403);

    const learnerCancel = await postRaw(learner, dummyCancelPath, { operationId: randomUUID() });
    expect(learnerCancel.status).toBe(403);

    const ineligibleCancel = await postRaw(ineligibleTutor, dummyCancelPath, { operationId: randomUUID() });
    expect(ineligibleCancel.status).toBe(403);
    expect(codeOf(ineligibleCancel.body)).toBe('FINANCIAL_ELIGIBILITY_REQUIRED');

    expect(await globalCounts()).toEqual(before);
    expect(await available(tutor.id)).toBe(ctx.expectedAvailableBase.toString());
  });

  test(`[API-269, API-270][T-API-269-DTO-400, T-API-270-DTO-400][${profile}] bad DTO, malformed IDs, unexpected query params, and unknown cancel ID`, { timeout: 60_000 }, async () => {
    const ctx = await ready();
    const before = await globalCounts();

    // API-269: invalid amounts, invalid currency/flag, non-v4 operationId, and unexpected query.
    for (const [path, payload] of [
      ['/api/payout-requests', { operationId: randomUUID(), amountMinor: '0.00', currency: 'VND' }],
      ['/api/payout-requests', { operationId: randomUUID(), amountMinor: '100.001', currency: 'VND' }],
      ['/api/payout-requests', { operationId: randomUUID(), amountMinor: '50000', currency: 'USD', donateRemainder: 'false' }],
      ['/api/payout-requests?extra=1', { operationId: '11111111-1111-1111-1111-111111111111', amountMinor: '50000', currency: 'VND' }],
    ]) {
      const res = await postRaw(tutor, path, payload);
      expect(res.status, `Expected 400 for ${path} ${JSON.stringify(payload)}`).toBe(400);
      expect(codeOf(res.body)).toBe('INVALID_INPUT');
      assert.ok(typeof requestIdOf(res.body) === 'string' && requestIdOf(res.body).length > 0);
    }

    // API-270: non-UUID :id, non-v4 operationId, unexpected query -> 400; unknown valid UUID -> 404.
    for (const [path, payload] of [
      ['/api/payout-requests/not-a-uuid/cancel', { operationId: randomUUID() }],
      [`/api/payout-requests/${randomUUID()}/cancel`, { operationId: '11111111-1111-1111-1111-111111111111' }],
      [`/api/payout-requests/${randomUUID()}/cancel?extra=1`, { operationId: randomUUID() }],
    ]) {
      const res = await postRaw(tutor, path, payload);
      expect(res.status, `Expected 400 for ${path}`).toBe(400);
      expect(codeOf(res.body)).toBe('INVALID_INPUT');
      assert.ok(typeof requestIdOf(res.body) === 'string' && requestIdOf(res.body).length > 0);
    }

    const unknownCancel = await postRaw(tutor, `/api/payout-requests/${randomUUID()}/cancel`, {
      operationId: randomUUID(),
    });
    expect(unknownCancel.status).toBe(404);
    expect(codeOf(unknownCancel.body)).toBe('NOT_FOUND');
    assert.ok(typeof requestIdOf(unknownCancel.body) === 'string' && requestIdOf(unknownCancel.body).length > 0);

    expect(await globalCounts()).toEqual(before);
    expect(await available(tutor.id)).toBe(ctx.expectedAvailableBase.toString());
  });

  test(`[API-269][T-API-269-MUTATION, FIN-16][${profile}] held/disputed escrows and test credits are non-withdrawable; no self-settlement; fractional-declined reserves whole VND only`, { timeout: 60_000 }, async () => {
    const ctx = await ready();

    // 1. Wallet & earnings API exclude held escrows (540k), disputed escrow (180k), and unattributed deposit (100k).
    const walletBefore = await get(tutor, '/api/wallet/me', 200);
    expect(walletBefore.balance_source).toBe('posted_ledger');
    expect(walletBefore.sandbox.incoming).toBe(CLASS_GROSS.toString());
    expect(walletBefore.sandbox.earnings).toMatchObject({
      settledEarningsMinor: ctx.expectedNetMinor.toString(),
      withdrawableEarningsMinor: ctx.expectedNetMinor.toString(),
      disputedMinor: ESCROW_SLICE.toString(),
      unattributedBalanceMinor: TUTOR_UNATTRIBUTED_DEPOSIT.toString(),
      payoutPendingMinor: '0',
      paidEarningsMinor: '0',
    });

    const disputedList = await get(tutor, '/api/wallet/me/escrows?status=disputed', 200);
    expect(disputedList.data.some(row => row.id === ctx.disputedEscrowId && row.status === 'disputed' && row.amountMinor === ESCROW_SLICE.toString())).toBe(true);

    const heldList = await get(tutor, '/api/wallet/me/escrows?status=held', 200);
    expect(heldList.data.filter(row => ctx.heldEscrowIds.includes(row.id))).toHaveLength(3);

    const beforeGuards = await globalCounts();

    // 2. Drive §4.13: Tutor must never self-settle a disputed escrow.
    const selfSettleDisputed = await post(tutor, `/api/wallet/me/escrows/${ctx.disputedEscrowId}/settle`, {
      operationId: randomUUID(),
    }, 403);
    expect(codeOf(selfSettleDisputed)).toBe('LEARNER_CONFIRMATION_REQUIRED');

    // 3. Over-income payout (withdrawable + 1 VND, still < available due to unattributed deposit) rejected 409.
    const overIncome = await postRaw(tutor, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: (ctx.expectedNetMinor + 1n).toString(),
      currency: 'VND',
    });
    expect(overIncome.status).toBe(409);
    expect(codeOf(overIncome.body)).toBe('INSUFFICIENT_CONFIRMED_EARNINGS');

    // 4. Positive fractional request without donateRemainder returns 409 quote with zero writes.
    const quoteRes = await postRaw(tutor, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: FRACTIONAL_PAYOUT_INPUT,
      currency: 'VND',
    });
    expect(quoteRes.status).toBe(409);
    expect(codeOf(quoteRes.body)).toBe('PAYOUT_REMAINDER_CONSENT_REQUIRED');
    expect(quoteRes.body).toMatchObject({
      requestedVnd: FRACTIONAL_PAYOUT_INPUT,
      wholeVnd: FRACTIONAL_PAYOUT_MINOR.toString(),
      remainderVnd: '0.50',
      currency: 'VND',
    });
    expect(await globalCounts()).toEqual(beforeGuards);

    // 5. Declining remainder (donateRemainder: false) reserves ONLY wholeVnd (100,000) with zero donation entries.
    const declinedRes = await postRaw(tutor, '/api/payout-requests', {
      operationId: randomUUID(),
      amountMinor: FRACTIONAL_PAYOUT_INPUT,
      currency: 'VND',
      donateRemainder: false,
    });
    expect(declinedRes.status).toBe(201);
    expect(declinedRes.headers['cache-control']).toContain('no-store');
    expect(declinedRes.body).toMatchObject({
      kind: 'payout',
      status: 'pending',
      amountMinor: FRACTIONAL_PAYOUT_MINOR.toString(),
      requestedVnd: FRACTIONAL_PAYOUT_INPUT,
      wholeVnd: FRACTIONAL_PAYOUT_MINOR.toString(),
      remainderVnd: '0.50',
      donatedVnd: '0',
      currency: 'VND',
      sandbox: true,
    });
    assert.match(declinedRes.body.id, UUID_RE);
    ctx.fractionalPayout = declinedRes.body;

    const holdTxs = await payoutLedgerTransactions(declinedRes.body.id);
    expect(holdTxs).toHaveLength(1);
    expect(holdTxs[0]).toMatchObject({
      status: 'posted',
      type: 'payout_hold',
      net_minor: '0',
    });
    expect(Number(holdTxs[0].net_exact)).toBe(0);
    expect(holdTxs[0].legs).toEqual([
      `payout_pending:${FRACTIONAL_PAYOUT_MINOR}`,
      `user_available:-${FRACTIONAL_PAYOUT_MINOR}`,
    ]);

    expect(await available(tutor.id)).toBe((ctx.expectedAvailableBase - FRACTIONAL_PAYOUT_MINOR).toString());
    const walletAfterHold = await get(tutor, '/api/wallet/me', 200);
    expect(walletAfterHold.pending_balance_minor).toBe(FRACTIONAL_PAYOUT_MINOR.toString());
    expect(walletAfterHold.sandbox.earnings).toMatchObject({
      payoutPendingMinor: FRACTIONAL_PAYOUT_MINOR.toString(),
      withdrawableEarningsMinor: (ctx.expectedNetMinor - FRACTIONAL_PAYOUT_MINOR).toString(),
    });
  });

  test(`[API-269, API-270][T-API-269-RACE-STATE, T-API-270-RACE-STATE, T-API-270-SCOPE-OWN, FIN-16][${profile}] atomic reserve race, payload conflict, UNKNOWN webhook remains held, cross-owner cancel 404, and concurrent cancel releases once`, { timeout: 90_000 }, async () => {
    const ctx = await ready();
    assert.ok(ctx.fractionalPayout?.id, 'Expected pending fractional payout from previous step');

    const remainingWithdrawable = ctx.expectedNetMinor - FRACTIONAL_PAYOUT_MINOR;
    const raceAmount = (remainingWithdrawable / 2n) + 10000n;
    assert.ok(raceAmount > 0n && raceAmount <= remainingWithdrawable && raceAmount * 2n > remainingWithdrawable);

    // 1. Concurrent payout race: two requests each <= remaining withdrawable, sum > remaining withdrawable.
    const tutorCsrf = await csrfTokenFor(tutor);
    const raceOpA = randomUUID();
    const raceOpB = randomUUID();
    const [raceA, raceB] = await Promise.all([
      postRaw(tutor, '/api/payout-requests', { operationId: raceOpA, amountMinor: raceAmount.toString(), currency: 'VND' }, { csrfToken: tutorCsrf }),
      postRaw(tutor, '/api/payout-requests', { operationId: raceOpB, amountMinor: raceAmount.toString(), currency: 'VND' }, { csrfToken: tutorCsrf }),
    ]);

    const racePair = [
      { opId: raceOpA, res: raceA },
      { opId: raceOpB, res: raceB },
    ];
    const winners = racePair.filter(item => item.res.status === 201);
    const losers = racePair.filter(item => item.res.status === 409);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(['INSUFFICIENT_CONFIRMED_EARNINGS', 'FINANCIAL_STATE_CONFLICT']).toContain(codeOf(losers[0].res.body));

    const winnerOpId = winners[0].opId;
    const racePayout = winners[0].res.body;
    expect(racePayout).toMatchObject({
      kind: 'payout',
      status: 'pending',
      amountMinor: raceAmount.toString(),
      currency: 'VND',
      sandbox: true,
    });

    const totalPendingNow = FRACTIONAL_PAYOUT_MINOR + raceAmount;
    const availableDuringRaceHold = ctx.expectedAvailableBase - totalPendingNow;
    expect(await available(tutor.id)).toBe(availableDuringRaceHold.toString());

    const raceHoldTxs = await payoutLedgerTransactions(racePayout.id);
    expect(raceHoldTxs).toHaveLength(1);
    expect(raceHoldTxs[0]).toMatchObject({ status: 'posted', type: 'payout_hold', net_minor: '0' });

    // 2. Reusing winning operationId with altered amountMinor -> 409 CONFLICT, zero new writes.
    const beforeConflict = await globalCounts();
    const alteredPayload = await postRaw(tutor, '/api/payout-requests', {
      operationId: winnerOpId,
      amountMinor: '50000',
      currency: 'VND',
    });
    expect(alteredPayload.status).toBe(409);
    expect(codeOf(alteredPayload.body)).toBe('CONFLICT');
    expect(await globalCounts()).toEqual(beforeConflict);

    // 3. Cross-owner cancel (second sandbox-eligible tutor) -> 404 NOT_FOUND; tutor's payout & ledger untouched.
    const crossOwnerCancel = await postRaw(ctx.tutor2, `/api/payout-requests/${racePayout.id}/cancel`, {
      operationId: randomUUID(),
    });
    expect(crossOwnerCancel.status).toBe(404);
    expect(codeOf(crossOwnerCancel.body)).toBe('NOT_FOUND');
    expect(await globalCounts()).toEqual(beforeConflict);

    // 4. UNKNOWN / pending provider outcome via signed simulator webhook keeps payout pending and funds held.
    const pendingEventBody = Buffer.from(JSON.stringify({
      eventId: randomUUID(),
      operationId: racePayout.id,
      status: 'pending',
      amountMinor: raceAmount.toString(),
      currency: 'VND',
    }));
    const ts = String(Math.floor(Date.now() / 1000));
    const validSig = ctx.sign(ts, pendingEventBody);

    const badSigRes = await tutor.page.request.post('/api/payments/webhooks/provider', {
      headers: {
        'Content-Type': 'application/json',
        'X-Provider-Timestamp': ts,
        'X-Provider-Signature': '0'.repeat(64),
      },
      data: pendingEventBody.toString('utf8'),
    });
    expect(badSigRes.status()).toBe(401);
    expect(codeOf(await badSigRes.json())).toBe('INVALID_PROVIDER_SIGNATURE');

    const pendingWebhookRes = await tutor.page.request.post('/api/payments/webhooks/provider', {
      headers: {
        'Content-Type': 'application/json',
        'X-Provider-Timestamp': ts,
        'X-Provider-Signature': validSig,
      },
      data: pendingEventBody.toString('utf8'),
    });
    expect(pendingWebhookRes.status()).toBe(200);
    expect((await pendingWebhookRes.json()).received).toBe(true);

    const replayPendingWebhook = await tutor.page.request.post('/api/payments/webhooks/provider', {
      headers: {
        'Content-Type': 'application/json',
        'X-Provider-Timestamp': ts,
        'X-Provider-Signature': validSig,
      },
      data: pendingEventBody.toString('utf8'),
    });
    expect(replayPendingWebhook.status()).toBe(200);
    expect((await replayPendingWebhook.json()).duplicate).toBe(true);

    // Verify UNKNOWN/pending did NOT complete payout and did NOT release held funds.
    const { rows: [opAfterPendingEvent] } = await db.query(
      'SELECT status, final_transaction_id FROM tnm_private.wallet_sandbox_operations WHERE id = $1',
      [racePayout.id],
    );
    expect(opAfterPendingEvent).toEqual({ status: 'pending', final_transaction_id: null });
    expect(await payoutLedgerTransactions(racePayout.id)).toHaveLength(1);
    expect(await available(tutor.id)).toBe(availableDuringRaceHold.toString());
    const walletAfterUnknown = await get(tutor, '/api/wallet/me', 200);
    expect(walletAfterUnknown.pending_balance_minor).toBe(totalPendingNow.toString());

    // 5. Concurrent cancel race with two distinct operationIds -> exactly ONE 201 cancelled and ONE 409, single payout_reversal.
    const cancelCsrf = await csrfTokenFor(tutor);
    const cancelOpA = randomUUID();
    const cancelOpB = randomUUID();
    const [cancelA, cancelB] = await Promise.all([
      postRaw(tutor, `/api/payout-requests/${racePayout.id}/cancel`, { operationId: cancelOpA }, { csrfToken: cancelCsrf }),
      postRaw(tutor, `/api/payout-requests/${racePayout.id}/cancel`, { operationId: cancelOpB }, { csrfToken: cancelCsrf }),
    ]);

    const cancelPair = [
      { opId: cancelOpA, res: cancelA },
      { opId: cancelOpB, res: cancelB },
    ];
    const cancelWinners = cancelPair.filter(item => item.res.status === 201);
    const cancelLosers = cancelPair.filter(item => item.res.status === 409);
    expect(cancelWinners).toHaveLength(1);
    expect(cancelLosers).toHaveLength(1);
    expect(cancelWinners[0].res.body).toMatchObject({
      id: racePayout.id,
      kind: 'payout',
      status: 'cancelled',
      amountMinor: raceAmount.toString(),
      currency: 'VND',
    });
    expect(codeOf(cancelLosers[0].res.body)).toBe('FINANCIAL_STATE_CONFLICT');

    const txsAfterCancel = await payoutLedgerTransactions(racePayout.id);
    expect(txsAfterCancel.map(row => row.type)).toEqual(['payout_hold', 'payout_reversal']);
    for (const row of txsAfterCancel) {
      expect(row.status).toBe('posted');
      expect(row.net_minor).toBe('0');
      expect(Number(row.net_exact)).toBe(0);
    }
    expect(txsAfterCancel[1].legs).toEqual([
      `payout_pending:-${raceAmount}`,
      `user_available:${raceAmount}`,
    ]);

    const availableAfterRaceCancel = ctx.expectedAvailableBase - FRACTIONAL_PAYOUT_MINOR;
    expect(await available(tutor.id)).toBe(availableAfterRaceCancel.toString());

    // 6. Cancel idempotency replay (same operationId & id -> 201, zero second reversal) and payload conflict (same operationId & different id -> 409).
    const countsAfterCancel = await globalCounts();
    const cancelReplay = await postRaw(tutor, `/api/payout-requests/${racePayout.id}/cancel`, {
      operationId: cancelWinners[0].opId,
    });
    expect(cancelReplay.status).toBe(201);
    expect(cancelReplay.body).toMatchObject({ id: racePayout.id, status: 'cancelled' });
    expect(await globalCounts()).toEqual(countsAfterCancel);

    const cancelOpReuseConflict = await postRaw(tutor, `/api/payout-requests/${ctx.fractionalPayout.id}/cancel`, {
      operationId: cancelWinners[0].opId,
    });
    expect(cancelOpReuseConflict.status).toBe(409);
    expect(codeOf(cancelOpReuseConflict.body)).toBe('CONFLICT');
    expect(await globalCounts()).toEqual(countsAfterCancel);

    // Release the pending fractional payout cleanly so UI test starts from full withdrawable earnings.
    const cleanCancel = await post(tutor, `/api/payout-requests/${ctx.fractionalPayout.id}/cancel`, {
      operationId: randomUUID(),
    }, 201);
    expect(cleanCancel).toMatchObject({ id: ctx.fractionalPayout.id, status: 'cancelled' });
    expect(await available(tutor.id)).toBe(ctx.expectedAvailableBase.toString());
  });

  test(`[API-269, API-270][T-API-269-WEB-SYNC, T-API-270-WEB-SYNC, FIN-16][${profile}] desktop /tutor/wallet: fractional keep-remainder, unconfirmed /process stays held without blind retry, server status governs buttons, paid cancel 409, reload and drift=0`, { timeout: 120_000 }, async () => {
    const ctx = await ready();
    const page = tutor.page;
    const processPattern = '**/api/payments/*/process';
    const payoutPosts = [];
    let failedProcessOnce = false;

    const onRequest = req => {
      if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/payout-requests') {
        payoutPosts.push(req.postDataJSON?.() ?? JSON.parse(req.postData() ?? '{}'));
      }
    };
    page.on('request', onRequest);

    let uiPayout;
    try {
      const initialWallet = responseFor(page, 'GET', '/api/wallet/me');
      await page.goto('/tutor/wallet', { timeout: 15_000 });
      expect((await initialWallet).status()).toBe(200);
      await expect(page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      // LGC-06: zero pre-rendered alerts on initial load.
      await expect(page.getByRole('alert')).toHaveCount(0);
      await assertNoDemoMarkers(page);

      // 1. Open payout form and submit positive fractional 100000.50 -> 409 remainder consent prompt.
      await page.locator('.tutor-wallet-balance--available').getByRole('button', { name: 'Rút về ngân hàng' }).click();
      const form = page.getByRole('form', { name: 'Yêu cầu rút sandbox' });
      await expect(form).toBeVisible();
      await form.getByLabel(/Số tiền VND/).fill(FRACTIONAL_PAYOUT_INPUT);

      const quotePromise = responseFor(page, 'POST', '/api/payout-requests');
      await form.getByRole('button', { name: 'Gửi yêu cầu sandbox', exact: true }).click();
      const quoteRes = await quotePromise;
      expect(quoteRes.status()).toBe(409);
      expect(codeOf(await quoteRes.json())).toBe('PAYOUT_REMAINDER_CONSENT_REQUIRED');

      const consentRegion = form.getByRole('region', { name: 'Xác nhận phần tiền lẻ' });
      await expect(consentRegion).toBeVisible();
      await expect(consentRegion).toContainText('100.000 VND');
      await expect(consentRegion).toContainText('0,50 VND');

      // 2. Intercept /process once with 503 SANDBOX_PROVIDER_DELIVERY_PENDING (UNKNOWN delivery) and click "Giữ lại trong ví".
      await page.route(processPattern, async route => {
        if (!failedProcessOnce && route.request().method() === 'POST') {
          failedProcessOnce = true;
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SANDBOX_PROVIDER_DELIVERY_PENDING',
              message: 'Provider result is not confirmed; reload or retry processing the same payment',
              requestId: 's4-payout-delivery-503',
            }),
          });
          return;
        }
        await route.fallback();
      });

      try {
        const createPromise = responseFor(page, 'POST', '/api/payout-requests');
        const processFailPromise = page.waitForResponse(response =>
          response.request().method() === 'POST'
          && /^\/api\/payments\/[0-9a-f-]{36}\/process$/i.test(new URL(response.url()).pathname));

        await consentRegion.getByRole('button', { name: 'Giữ lại trong ví', exact: true }).click();

        const createRes = await createPromise;
        const processFailRes = await processFailPromise;
        expect(createRes.status()).toBe(201);
        expect(processFailRes.status()).toBe(503);

        uiPayout = await createRes.json();
        expect(uiPayout).toMatchObject({
          kind: 'payout',
          status: 'pending',
          amountMinor: FRACTIONAL_PAYOUT_MINOR.toString(),
          requestedVnd: FRACTIONAL_PAYOUT_INPUT,
          wholeVnd: FRACTIONAL_PAYOUT_MINOR.toString(),
          remainderVnd: '0.50',
          donatedVnd: '0',
          currency: 'VND',
        });

        await expect(page.locator('.wallet-sandbox [role="alert"]')).toContainText('Chưa xác nhận được kết quả');
        await expect(page.locator('.wallet-sandbox [role="alert"]')).toContainText('s4-payout-delivery-503');
      } finally {
        await page.unroute(processPattern);
      }

      // No blind retry: exactly 2 POST /api/payout-requests calls total (1 quote + 1 create).
      expect(payoutPosts).toHaveLength(2);
      expect(payoutPosts[1]).toMatchObject({
        amountMinor: FRACTIONAL_PAYOUT_INPUT,
        currency: 'VND',
        donateRemainder: false,
      });

      const expectedAfterHoldAvailable = ctx.expectedAvailableBase - FRACTIONAL_PAYOUT_MINOR;
      const expectedAfterHoldWithdrawable = ctx.expectedNetMinor - FRACTIONAL_PAYOUT_MINOR;

      // Funds remain held in DB and wallet API across reload.
      expect(await available(tutor.id)).toBe(expectedAfterHoldAvailable.toString());
      const { rows: [heldRow] } = await db.query(
        'SELECT status, final_transaction_id FROM tnm_private.wallet_sandbox_operations WHERE id = $1',
        [uiPayout.id],
      );
      expect(heldRow).toEqual({ status: 'pending', final_transaction_id: null });

      const reloadWhilePending = responseFor(page, 'GET', '/api/wallet/me');
      await page.reload();
      expect((await reloadWhilePending).status()).toBe(200);
      await expect(page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
        .toContainText(vnd(expectedAfterHoldAvailable));
      await expect(page.locator('.tutor-wallet-balance--available'))
        .toContainText(`Thu nhập đủ điều kiện rút: ${vnd(expectedAfterHoldWithdrawable)}`);
      await expect(page.locator('.tutor-wallet-balance--escrow'))
        .toContainText(`Đang chờ giải ngân: ${vnd(FRACTIONAL_PAYOUT_MINOR)}`);

      // 3. Server status "pending" governs action buttons in "Yêu cầu rút" table.
      const payoutListLoaded = responseFor(page, 'GET', '/api/payout-requests');
      await page.locator('.wallet-sandbox').getByRole('button', { name: 'Yêu cầu rút', exact: true }).click();
      expect((await payoutListLoaded).status()).toBe(200);

      const payoutRow = page.locator('.wallet-sandbox__table tbody tr', { hasText: uiPayout.id });
      await expect(payoutRow).toBeVisible();
      await expect(payoutRow).toContainText(vnd(FRACTIONAL_PAYOUT_MINOR));
      await expect(payoutRow).toContainText('Đang chờ');
      const processBtn = payoutRow.getByRole('button', { name: 'Xử lý sandbox', exact: true });
      const cancelBtn = payoutRow.getByRole('button', { name: 'Hủy yêu cầu', exact: true });
      await expect(processBtn).toBeVisible();
      await expect(cancelBtn).toBeVisible();

      // 4. Process the SAME pending payout safely -> "paid" removes both action buttons.
      const retryProcessPromise = responseFor(page, 'POST', `/api/payments/${uiPayout.id}/process`);
      const refreshedWalletPromise = responseFor(page, 'GET', '/api/wallet/me');
      await processBtn.click();
      const retryProcessRes = await retryProcessPromise;
      expect(retryProcessRes.status()).toBe(201);
      expect(await retryProcessRes.json()).toMatchObject({
        id: uiPayout.id,
        kind: 'payout',
        status: 'paid',
        amountMinor: FRACTIONAL_PAYOUT_MINOR.toString(),
        currency: 'VND',
      });
      expect((await refreshedWalletPromise).status()).toBe(200);

      await expect(page.locator('.wallet-sandbox')).toContainText('Máy chủ xác nhận: Đã chi sandbox');
      await expect(payoutRow).toContainText('Đã chi sandbox');
      await expect(processBtn).toHaveCount(0);
      await expect(cancelBtn).toHaveCount(0);
      expect(payoutPosts).toHaveLength(2);

      // 5. Attempting to cancel a paid payout fails 409 FINANCIAL_STATE_CONFLICT with zero ledger writes.
      const countsAfterPaid = await globalCounts();
      const cancelPaid = await postRaw(tutor, `/api/payout-requests/${uiPayout.id}/cancel`, {
        operationId: randomUUID(),
      });
      expect(cancelPaid.status).toBe(409);
      expect(codeOf(cancelPaid.body)).toBe('FINANCIAL_STATE_CONFLICT');
      expect(await globalCounts()).toEqual(countsAfterPaid);

      const { rows: [paidOp] } = await db.query(
        'SELECT status, final_transaction_id FROM tnm_private.wallet_sandbox_operations WHERE id = $1',
        [uiPayout.id],
      );
      expect(paidOp.status).toBe('paid');
      assert.ok(paidOp.final_transaction_id);
      await assertLedgerTransactionBalanced(paidOp.final_transaction_id, 'payout');
      expect(await available(tutor.id)).toBe(expectedAfterHoldAvailable.toString());

      // 6. Reload persistence & Income Analytics sync (including disputed escrow + paid earnings).
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Giao dịch sandbox', exact: true })).toBeVisible();
      await expect(page.locator('.tutor-wallet-balance--available .wallet-card-amount'))
        .toContainText(vnd(expectedAfterHoldAvailable));
      await expect(page.locator('.tutor-wallet-balance--available'))
        .toContainText(`Đang tranh chấp: ${vnd(ESCROW_SLICE)}`);
      await expect(page.locator('.tutor-wallet-balance--available'))
        .toContainText(`Đã chi thu nhập: ${vnd(FRACTIONAL_PAYOUT_MINOR)}`);

      const earningsCard = label => page.locator('.tutor-income .income-summary section', {
        has: page.getByRole('heading', { name: label, exact: true }),
      });
      await page.getByRole('button', { name: 'Phân tích thu nhập' }).click();
      await expect(page.getByRole('heading', { name: 'Thu nhập từ buổi học đã xác nhận và quyết toán', exact: true })).toBeVisible();
      await expect(earningsCard('Đã quyết toán hợp lệ')).toContainText(vnd(ctx.expectedNetMinor));
      await expect(earningsCard('Đủ điều kiện rút')).toContainText(vnd(expectedAfterHoldWithdrawable));
      await expect(earningsCard('Khóa do tranh chấp')).toContainText(vnd(ESCROW_SLICE));
      await expect(earningsCard('Đang chờ chi')).toContainText(vnd(0));
      await expect(earningsCard('Đã rút')).toContainText(vnd(FRACTIONAL_PAYOUT_MINOR));

      await assertNoDemoMarkers(page);
      await assertGlobalLedgerDriftZero(ctx.admin);
      expect(pageErrors).toEqual([]);
    } finally {
      page.off('request', onRequest);
    }
  });
}
