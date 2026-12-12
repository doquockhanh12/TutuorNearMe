import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, request as playwrightRequest } from '@playwright/test';
import { hash, seedAccount, signIn } from './s2-live/marketplace-fixture.mjs';

const direct = await import('./s2-learner-direct-fixture.mjs');

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const API_DIST = resolve(REPO_ROOT, process.env.S1_API_DIST || 'apps/api/dist');

const TUTOR_REWARDS_BASE = '/api/tutor/rewards';
const ADMIN_REWARDS_BASE = '/api/admin/tutor-rewards';
const REWARD_CAP_HUNDREDTHS = 40_000_000n * 100n;
const NORMAL_SESSION_FEE = 180_000n;
const CAPPED_SESSION_FEE = 30_000_000n;
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEEKLY_SLOTS = [
  [1, '07:00'], [1, '08:30'], [1, '12:00'],
  [2, '07:00'], [2, '08:30'], [2, '12:00'],
  [3, '07:00'], [3, '08:30'], [3, '12:00'],
  [4, '07:00'], [4, '08:30'],
  [5, '07:00'], [5, '08:30'],
  [6, '07:00'], [6, '08:30'],
  [7, '07:00'], [7, '08:30'],
];

function toHundredths(value) {
  const raw = String(value ?? '0').trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) throw new Error(`Expected exact VND numeric value, got: ${raw}`);
  const [, sign, whole, frac = ''] = match;
  const magnitude = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return sign === '-' ? -magnitude : magnitude;
}

function nextQuarterlyReviewInstant(afterDate) {
  const vnOffsetMs = 7 * 3_600_000;
  const vn = new Date(afterDate.getTime() + vnOffsetMs);
  const year = vn.getUTCFullYear();
  const candidates = [
    [year, 1, 1], [year, 3, 1], [year, 6, 1], [year, 9, 1],
    [year + 1, 1, 1],
  ];
  for (const [y, m, d] of candidates) {
    // 01:00:00+07:00 on review day (1 hour after 00:00 VN boundary).
    const instant = new Date(Date.UTC(y, m - 1, d, 1, 0, 0) - vnOffsetMs);
    if (instant.getTime() > afterDate.getTime()) return instant;
  }
  throw new Error('Could not compute next quarterly review instant');
}

function extractCycles(statusPayload) {
  if (!statusPayload || typeof statusPayload !== 'object') return [];
  const candidates = [
    statusPayload.cycles,
    statusPayload.rewardCycles,
    statusPayload.reward_cycles,
    statusPayload.history,
    statusPayload.recentCycles,
    statusPayload.recent_cycles,
  ];
  const list = [];
  for (const item of candidates) {
    if (Array.isArray(item)) list.push(...item);
  }
  for (const single of [
    statusPayload.currentCycle,
    statusPayload.current_cycle,
    statusPayload.activeCycle,
    statusPayload.active_cycle,
    statusPayload.latestCycle,
    statusPayload.latest_cycle,
  ]) {
    if (single && typeof single === 'object') list.push(single);
  }
  const seen = new Set();
  const unique = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const id = extractCycleId(entry);
    const key = id || JSON.stringify(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(entry);
  }
  return unique;
}

function extractCycleId(cycle) {
  for (const key of ['cycleId', 'cycle_id', 'id']) {
    if (typeof cycle?.[key] === 'string' && UUID_RE.test(cycle[key])) return cycle[key];
  }
  return null;
}

function extractNumericField(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

function parseJsonSafe(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}

async function openDesktopContext(browser, origin) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: DESKTOP_VIEWPORT,
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await context.route('**/*', route => (
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  ));
  return context;
}

async function openStaff(db, browser, origin, role, fullName, phoneDigits) {
  const id = randomUUID();
  const uid = randomUUID();
  const email = `${role.replace('_', '-')}-${uid}@example.test`;
  const password = `test-${randomBytes(16).toString('hex')}`;
  const { hashAccountPassword } = await import(pathToFileURL(resolve(API_DIST, 'auth/account-password.js')).href);
  await db.query(
    `INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
     VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`,
    [uid, email, `1202555${phoneDigits}`],
  );
  await db.query(
    `INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
     VALUES($1,$2,$3,$4,$5,$5)`,
    [id, uid, role, `s4_${role.slice(0, 3)}_${id.replaceAll('-', '').slice(0, 16)}`, fullName],
  );
  await db.query(
    'INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)',
    [id, await hashAccountPassword(password)],
  );
  await db.query(
    "INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",
    [id, hash(email)],
  );
  const context = await openDesktopContext(browser, origin);
  const page = await context.newPage();
  const csrf = await page.request.get('/api/auth/csrf');
  expect(csrf.status()).toBe(200);
  const login = await page.request.post('/api/auth/login', {
    headers: { Origin: origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
    data: { email, password, role },
  });
  expect(login.status(), `${role} login`).toBe(200);
  const me = await page.request.get('/api/auth/me');
  expect(me.status()).toBe(200);
  const identity = await me.json();
  return {
    id,
    role,
    email,
    password,
    context,
    page,
    headers: {
      'X-Account-Id': identity.context.accountId,
      'X-Account-Context': identity.context.context,
    },
  };
}

async function openSeededMember(db, browser, origin, role, fullName, phoneSuffix, landingPath) {
  const account = await seedAccount(db, role, fullName, phoneSuffix);
  await db.query('INSERT INTO tnm_private.wallet_sandbox_users(user_id) VALUES($1) ON CONFLICT DO NOTHING', [account.id]);
  await ensureFinancialAccount(db, account.id, 'user_available', 'VND');
  const context = await openDesktopContext(browser, origin);
  const page = await context.newPage();
  const headers = await signIn(page, account, role, landingPath);
  await expect(page.getByRole('main')).toBeVisible();
  return { ...account, role, context, page, headers };
}

async function ensureFinancialAccount(db, ownerUserId, accountType, currency = 'VND') {
  if (ownerUserId) {
    await db.query(
      `INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
       SELECT $1::uuid,$2::text,$3::text
       WHERE NOT EXISTS (
         SELECT 1 FROM public.financial_accounts
         WHERE owner_user_id=$1::uuid AND account_type=$2::text AND currency=$3::text
       )`,
      [ownerUserId, accountType, currency],
    );
    const { rows: [row] } = await db.query(
      `SELECT id FROM public.financial_accounts
       WHERE owner_user_id=$1::uuid AND account_type=$2::text AND currency=$3::text`,
      [ownerUserId, accountType, currency],
    );
    return row.id;
  }
  await db.query(
    `INSERT INTO public.financial_accounts(owner_user_id,account_type,currency)
     SELECT NULL,$1::text,$2::text
     WHERE NOT EXISTS (
       SELECT 1 FROM public.financial_accounts
       WHERE owner_user_id IS NULL AND account_type=$1::text AND currency=$2::text
     )`,
    [accountType, currency],
  );
  const { rows: [row] } = await db.query(
    `SELECT id FROM public.financial_accounts
     WHERE owner_user_id IS NULL AND account_type=$1::text AND currency=$2::text`,
    [accountType, currency],
  );
  return row.id;
}

async function depositFor(db, userId, amountMinor) {
  const opId = randomUUID();
  await db.query(
    `SELECT tnm_private.wallet_sandbox_post('deposit',$2,
      (SELECT id FROM public.financial_accounts WHERE owner_user_id IS NULL AND account_type='payment_clearing' AND currency='VND'),
      (SELECT id FROM public.financial_accounts WHERE owner_user_id=$1 AND account_type='user_available' AND currency='VND'),
      $3,$4)`,
    [userId, opId, String(amountMinor), `s4-rewards-deposit-${opId}`],
  );
}

async function seedOfferings(db, tutorProfileId, slug, levelCode, feePerSession, count, consecutivePeriods = false) {
  const { rows: [discipline] } = await db.query(
    `INSERT INTO public.disciplines(name,slug,level_scheme) VALUES($1,$2,'academic') RETURNING id`,
    [`Toán xét thưởng ${slug}`, slug],
  );
  const { rows: [level] } = await db.query(
    `INSERT INTO public.education_levels(name,code) VALUES($1,$2) RETURNING id`,
    [`Lớp xét thưởng ${levelCode}`, levelCode],
  );
  const offerings = [];
  for (let i = 0; i < count; i++) {
    const [weekday, time] = consecutivePeriods ? [1, '07:00'] : WEEKLY_SLOTS[i];
    const id = randomUUID();
    const slot = randomUUID();
    await db.query('BEGIN');
    try {
      await db.query(
        `INSERT INTO public.tutor_offerings(id,tutor_id,discipline_id,title,description,session_minutes,status)
         VALUES($1,$2,$3,$4,'Khóa 4 tuần phục vụ kiểm thử đối soát xét thưởng định kỳ.',45,'active')`,
        [id, tutorProfileId, discipline.id, `Khóa 4 tuần #${i + 1} (${slug})`],
      );
      await db.query(
        'INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)',
        [id, String(feePerSession)],
      );
      await db.query(
        'INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)',
        [id, level.id],
      );
      await db.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [id]);
      await db.query(
        `INSERT INTO tnm_private.offering_schedule_proposals(id,offering_id,weekday,starts_local,timezone,revision)
         VALUES($1,$2,$3,$4,'Asia/Ho_Chi_Minh',1)`,
        [slot, id, weekday, time],
      );
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
    offerings.push({ id, slot, feePerSession: BigInt(feePerSession) });
  }
  return offerings;
}

describe('S4 Tutor Rewards — live API-050/051/117/118/188, TF-REWARDS-01..04, TE-E07-04 & TE-E11-04', () => {
  const extraContexts = [];
  const frozenDefinitions = new Map();
  let db;
  let live;
  let browser;
  let learner;
  let tutor;
  let admin;
  let admin2;
  let superAdmin;
  let outsiderTutor;
  let rewardsLearner;
  let cappedTutor;
  let cappedLearner;
  let guest;
  let priorEvaluationDefault;

  // Shared integration facts populated by TF-REWARDS-02 / TF-REWARDS-03 for downstream subtests.
  const state = {
    normalClasses: [],
    normalExpectedFeeH: 0n,
    normalPostedCycleId: null,
    normalPostedTxIds: [],
    normalCycleT: null,
    normalCycleD: null,
    normalCycleP: null,
    unpostedClassId: null,
    cappedClasses: [],
    cappedExpectedFeeH: 0n,
    cappedPostedCycleId: null,
    extraOfferings: [],
    decisionCourseId: null,
    ineligibleCourseId: null,
    heldBrowserCourseId: null,
  };

  async function freezeFunction(signature, instant, expression = 'clock_timestamp()') {
    if (!frozenDefinitions.has(signature)) {
      const { rows: [row] } = await db.query('SELECT pg_get_functiondef($1::regprocedure) AS source', [signature]);
      assert.ok(row?.source, `Missing SQL function ${signature}`);
      frozenDefinitions.set(signature, row.source);
    }
    const source = frozenDefinitions.get(signature);
    if (!source.includes(expression)) return false;
    await db.query(source.replaceAll(expression, `TIMESTAMPTZ '${instant.toISOString()}'`));
    return true;
  }

  async function freezeRewardsFunctions(instant) {
    const { rows } = await db.query(
      `SELECT oid::regprocedure::text AS sig, pg_get_functiondef(oid) AS source
       FROM pg_proc
       WHERE pronamespace = 'tnm_private'::regnamespace
         AND proname LIKE 'tutor_rewards%'
       ORDER BY oid`,
    );
    const frozen = [];
    for (const row of rows) {
      if (!frozenDefinitions.has(row.sig)) frozenDefinitions.set(row.sig, row.source);
      const original = frozenDefinitions.get(row.sig);
      let updated = original;
      updated = updated.replace(/\bclock_timestamp\(\)/g, `TIMESTAMPTZ '${instant.toISOString()}'`);
      updated = updated.replace(/\bnow\(\)/g, `TIMESTAMPTZ '${instant.toISOString()}'`);
      if (updated !== original) {
        await db.query(updated);
        frozen.push(row.sig);
      }
    }
    return frozen;
  }

  async function restoreAllFrozenFunctions() {
    for (const source of frozenDefinitions.values()) {
      await db.query(source);
    }
    frozenDefinitions.clear();
  }

  async function getJson(actor, path, expectedStatus = 200) {
    const response = await actor.page.request.get(path, { headers: actor.headers });
    const body = parseJsonSafe(await response.text());
    expect(
      response.status(),
      `GET status ${response.status()}`,
    ).toBe(expectedStatus);
    if (expectedStatus === 200) {
      expect(response.headers()['cache-control']).toBe('private, no-store');
    }
    return { response, body };
  }

  async function postJson(actor, path, data, expectedStatus, { csrfOverride, originOverride, extraHeaders } = {}) {
    let csrfToken = csrfOverride;
    if (csrfToken === undefined) {
      let csrf;
      for (let attempt = 0; attempt < 6; attempt++) {
        csrf = await actor.page.request.get('/api/auth/csrf/session', { headers: actor.headers });
        if (csrf.status() !== 429 || attempt === 5) break;
        await new Promise(resolveDelay => setTimeout(resolveDelay, 60_000));
      }
      expect(csrf.status()).toBe(200);
      ({ csrfToken } = await csrf.json());
    }
    const headers = {
      ...actor.headers,
      ...(originOverride === null ? {} : { Origin: originOverride ?? live.origin }),
      ...(csrfToken === null ? {} : { 'X-CSRF-Token': csrfToken }),
      ...(extraHeaders || {}),
    };
    let response;
    for (let attempt = 0; attempt < 6; attempt++) {
      response = await actor.page.request.post(path, { headers, data });
      if (response.status() !== 429 || expectedStatus === 429 || attempt === 5) break;
      // Respect the real loopback endpoint's rate limit; reuse the same operationId.
      await new Promise(resolveDelay => setTimeout(resolveDelay, 60_000));
    }
    const body = parseJsonSafe(await response.text());
    expect(
      response.status(),
      `POST status ${response.status()} code ${typeof body?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(body.code) ? body.code : 'UNKNOWN'}`,
    ).toBe(expectedStatus);
    if (expectedStatus === 200) {
      expect(response.headers()['cache-control']).toBe('private, no-store');
    }
    return { response, body };
  }

  async function expectBoundClass(requestId, expectedTotalMinor) {
    await expect.poll(async () => {
      const { rows } = await db.query('SELECT id FROM public.lessons WHERE request_id=$1', [requestId]);
      return rows.length;
    }, { timeout: 25_000 }).toBe(4);
    const { rows: reservations } = await db.query(
      'SELECT amount_minor::text AS amount, session_count AS sessions, status FROM tnm_private.request_tuition_reservations WHERE request_id=$1',
      [requestId],
    );
    expect(reservations).toEqual([{ amount: String(expectedTotalMinor), sessions: 4, status: 'bound' }]);
    const { rows: windows } = await db.query(
      'SELECT lesson_id, opens_at, deadline_at, revision FROM tnm_private.lesson_completion_windows WHERE request_id=$1 ORDER BY original_ordinal',
      [requestId],
    );
    expect(windows).toHaveLength(4);
    return windows;
  }

  async function runFourWeekClass({
    tutorActor,
    learnerActor,
    offering,
    postSettlement = true,
    evaluate = true,
    evalOffsetMs = 0,
    periodIndex = 0,
  }) {
    const periodStartedAt = Date.now();
    const totalMinor = offering.feePerSession * 4n;
    await depositFor(db, learnerActor.id, totalMinor);
    assert.ok(globalThis[Symbol.for('tnm.s4.rewards.clock.hook')], 'Isolated Rewards schedule clock hook required');
    globalThis[Symbol.for('tnm.s4.rewards.schedule.now')] = Date.now() + periodIndex * 28 * 86_400_000;
    let created;
    try {
      ({ body: created } = await postJson(learnerActor, '/api/requests', {
        operationId: randomUUID(),
        offeringId: offering.id,
        scheduleSlotIds: [offering.slot],
        format: 'online',
        goal: 'Khóa học 4 tuần kiểm tra chu kỳ xét thưởng định kỳ.',
      }, 201));
    } catch (error) {
      console.error(`S4_REWARDS_SCHEDULE_PERIOD ${periodIndex}`);
      throw error;
    } finally {
      delete globalThis[Symbol.for('tnm.s4.rewards.schedule.now')];
    }
    const requestId = created.id;
    await postJson(tutorActor, `/api/requests/${requestId}/accept`, { operationId: randomUUID() }, 200);
    await postJson(learnerActor, `/api/requests/${requestId}/fund`, { operationId: randomUUID() }, 200);
    const windows = await expectBoundClass(requestId, totalMinor);

    const isSimulatedLoopback = Boolean(
      process.env.TNM_S4_SIMULATED === '1'
      && live?.origin
      && new URL(live.origin).hostname === '127.0.0.1',
    );
    const confirmSig = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';
    for (const win of windows) {
      if (evaluate) {
        assert.ok(isSimulatedLoopback, 'Simulated attendance capture requires TNM_S4_SIMULATED=1 on 127.0.0.1 loopback');
        const runCaptureCommand = async (action, captureId, captureNonce, operationId, payload) => {
          const { rows: [row] } = await db.query(
            `SELECT tnm_private.attendance_capture_command($1::uuid,$2::uuid,$3::text,$4::uuid,$5::uuid,$6::uuid,$7::jsonb) AS data`,
            [tutorActor.id, win.lesson_id, action, captureId, captureNonce, operationId, JSON.stringify(payload)],
          );
          return row?.data;
        };
        await db.query('BEGIN');
        try {
          await db.query('SET LOCAL ROLE tnm_backend');
          await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [tutorActor.id]);
          const intent = await runCaptureCommand('intent', null, null, randomUUID(), {
            eventType: 'check_in',
          });
          assert.ok(intent?.captureId && intent?.captureNonce, `Expected captureId and captureNonce for lesson ${win.lesson_id}`);
          await runCaptureCommand('photo', intent.captureId, intent.captureNonce, randomUUID(), {
            sha256: randomBytes(32).toString('hex'),
            pixelSha256: randomBytes(32).toString('hex'),
            size: 64,
          });
          await runCaptureCommand('photo-stored', intent.captureId, intent.captureNonce, randomUUID(), {
            etag: 'synthetic-original',
          });
          const submitOperationId = randomUUID();
          const prepared = await runCaptureCommand('prepare', intent.captureId, intent.captureNonce, submitOperationId, {});
          assert.ok(prepared?.processingLease, `Expected processingLease for lesson ${win.lesson_id}`);
          const completed = await runCaptureCommand('complete', intent.captureId, intent.captureNonce, submitOperationId, {
            processingLease: prepared.processingLease,
            sha256: randomBytes(32).toString('hex'),
            size: 64,
            etag: 'synthetic-watermark',
          });
          assert.strictEqual(completed?.state, 'completed');
          assert.strictEqual(completed?.result?.verificationResult, 'verified');
          await db.query('COMMIT');
        } catch (err) {
          await db.query('ROLLBACK');
          throw err;
        }
      }
      await freezeFunction(confirmSig, new Date(win.opens_at.getTime() + 1));
      const { body: receipt } = await postJson(learnerActor, `/api/lessons/${win.lesson_id}/completion-review`, {
        operationId: randomUUID(),
        expectedRevision: win.revision,
        decision: 'approve',
        assessment: 'Buổi học diễn ra đúng giờ và hoàn thành đầy đủ nội dung theo kế hoạch.',
        ...(evaluate ? {} : { tutorOnTime: true, tutorTaughtFullDuration: true }), // Evaluated fixtures have a verified check-in
      }, 200);
      expect(receipt.status).toBe('completed');
    }

    const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
    await freezeFunction('tnm_private.class_financial_closeout_try(uuid)', closeout);
    const { rows: [closeoutRow] } = await db.query(
      'SELECT tnm_private.class_financial_closeout_try($1) AS marked',
      [requestId],
    );
    expect(closeoutRow.marked).toBe(true);

    let settlementTxId = null;
    let platformFeeH = 0n;
    const settledAt = new Date(closeout.getTime() + 24 * 3_600_000 + 1);
    if (postSettlement) {
      await freezeFunction('tnm_private.class_settlement_post_clean(uuid)', settledAt);
      await db.query(
        `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settledAt.toISOString()}'`,
      );
      try {
        const { rows: [settled] } = await db.query(
          'SELECT tnm_private.class_settlement_post_clean($1) AS id',
          [requestId],
        );
        settlementTxId = settled.id;
        expect(settlementTxId).toBeTruthy();
        const { rows: [replaySettled] } = await db.query(
          'SELECT tnm_private.class_settlement_post_clean($1) AS id',
          [requestId],
        );
        expect(replaySettled.id).toBe(settlementTxId);
      } finally {
        await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
      }

      const { rows: [feeRow] } = await db.query(
        `SELECT coalesce(sum(e.amount_exact), 0)::text AS fee_exact
         FROM public.ledger_entries e
         JOIN public.ledger_transactions t ON t.id = e.transaction_id
         JOIN public.financial_accounts a ON a.id = e.financial_account_id
         WHERE t.id = $1 AND t.status = 'posted'
           AND a.owner_user_id IS NULL AND a.account_type = 'platform_revenue' AND a.currency = 'VND'`,
        [settlementTxId],
      );
      platformFeeH = toHundredths(feeRow.fee_exact);
      expect(platformFeeH > 0n, `Expected positive posted platform fee for class ${requestId}`).toBe(true);
    }

    let evaluation = null;
    let assessmentTime = null;
    if (evaluate && postSettlement) {
      assessmentTime = new Date(settledAt.getTime() + 14 * 24 * 3_600_000 + evalOffsetMs);
      await freezeFunction('tnm_private.tutor_class_evaluate_impl(uuid,uuid,boolean,boolean)', assessmentTime);
      await freezeFunction('tnm_private.tutor_rank_projection_impl(uuid,uuid,boolean,boolean)', assessmentTime);
      if (process.env.TNM_S4_SIMULATED === '1') {
        await db.query('ANALYZE public.lessons, public.tutoring_requests, tnm_private.tutor_class_evaluations');
      }
      await db.query(
        `ALTER TABLE tnm_private.tutor_class_evaluations ALTER COLUMN evaluated_at SET DEFAULT TIMESTAMPTZ '${assessmentTime.toISOString()}'`,
      );
      try {
        let published;
        // Historical fixture only (TNM_S4_SIMULATED==='1', periodIndex>0); does not prove HTTP performance.
        // W6 P2028 at multi-period HTTP evaluation needs independent performance retest.
        if (process.env.TNM_S4_SIMULATED === '1' && periodIndex > 0) {
          const isPool = typeof db.totalCount === 'number' && typeof db.connect === 'function';
          const tx = isPool ? await db.connect() : db;
          let txOpen = false;
          let rollbackFailed = false;
          try {
            await tx.query('BEGIN');
            txOpen = true;
            await tx.query('SET LOCAL ROLE tnm_backend');
            await tx.query(`SELECT set_config('tnm.actor_user_id', $1, true)`, [admin.id]);
            const { rows: [evalRow] } = await tx.query(`SELECT tnm_private.tutor_class_evaluate($1::uuid, $2::uuid, true) AS data`, [admin.id, requestId]);
            const { rows: [rankRow] } = await tx.query(`SELECT tnm_private.tutor_rank_projection($1::uuid, $2::uuid, true) AS data`, [admin.id, requestId]);
            assert.ok(evalRow?.data && typeof evalRow.data === 'object', `Expected evaluation data for class ${requestId}`);
            assert.ok(rankRow?.data && typeof rankRow.data === 'object', `Expected rank projection for class ${requestId}`);
            await tx.query('COMMIT');
            txOpen = false;
            published = { ...evalRow.data, rankProjection: rankRow.data };
          } catch (err) {
            if (txOpen) await tx.query('ROLLBACK').catch(() => { rollbackFailed = true; });
            throw err;
          } finally {
            if (isPool) tx.release(rollbackFailed || undefined);
          }
        } else {
          ({ body: published } = await postJson(
            admin,
            `/api/admin/tutor-evaluations/classes/${requestId}/evaluate`,
            { operationId: randomUUID() },
            200,
          ));
        }
        expect(published).toMatchObject({
          requestId,
          evaluationComplete: true,
          assessmentStatus: 'finalized',
        });
        evaluation = published;
        if (isSimulatedLoopback && periodIndex === 0) {
          const { rows: [historyRow] } = await db.query(
            `SELECT period_snapshot->>'officialQualifiedPeriod' AS official_qualified_period, event_type
             FROM tnm_private.tutor_rank_history
             WHERE tutor_user_id = $1
             ORDER BY occurred_at DESC
             LIMIT 1`,
            [tutorActor.id],
          );
          if (historyRow?.official_qualified_period !== 'true') {
            console.error('S4_PERIOD_0_QUALIFICATION_FAILED', JSON.stringify({
              hasHistoryRow: Boolean(historyRow),
              officialQualifiedPeriod: historyRow?.official_qualified_period === 'true',
              eventType: historyRow?.event_type ?? null,
              evaluationComplete: Boolean(published?.evaluationComplete),
            }));
          }
          expect(historyRow?.official_qualified_period).toBe('true');
        }
      } finally {
        await db.query(
          `ALTER TABLE tnm_private.tutor_class_evaluations ALTER COLUMN evaluated_at SET DEFAULT ${priorEvaluationDefault}`,
        );
        console.log('S4_PERIOD', periodIndex, Date.now() - periodStartedAt);
      }
    } else {
      console.log('S4_PERIOD', periodIndex, Date.now() - periodStartedAt);
    }

    return { requestId, settlementTxId, platformFeeH, settledAt, assessmentTime, evaluation };
  }

  async function charityNetBalanceH() {
    const { rows: [row] } = await db.query(
      `SELECT round(coalesce(sum(balance_exact), 0), 2)::text AS balance_exact
       FROM public.financial_account_balances
       WHERE account_type = 'tutor_reward_sandbox_donation' AND owner_user_id IS NULL AND currency = 'VND'`,
    );
    return toHundredths(row.balance_exact);
  }

  async function postedLedgerTxIds() {
    const { rows } = await db.query("SELECT id FROM public.ledger_transactions WHERE status = 'posted'");
    return new Set(rows.map(r => r.id));
  }

  async function runRewardsCycleJobFor(tutorAccountId, reviewInstant) {
    try {
      await freezeFunction('tnm_private.tutor_class_evaluate_impl(uuid,uuid,boolean,boolean)', reviewInstant);
      await freezeFunction('tnm_private.tutor_rank_projection_impl(uuid,uuid,boolean,boolean)', reviewInstant);
      await freezeRewardsFunctions(reviewInstant);
      let queueRows;
      await db.query('BEGIN');
      try {
        await db.query('SET LOCAL ROLE tnm_backend');
        ({ rows: queueRows } = await db.query(
          'SELECT tutor_account_id FROM tnm_private.tutor_rewards_review_queue_internal(20)',
        ));
        await db.query('COMMIT');
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }

      let tickResult;
      await db.query('BEGIN');
      try {
        await db.query('SET LOCAL ROLE tnm_backend');
        ({ rows: tickResult } = await db.query(
          'SELECT tnm_private.tutor_rewards_tick($1::uuid) AS result',
          [tutorAccountId],
        ));
        await db.query('COMMIT');
      } catch (error) {
        await db.query('ROLLBACK');
        throw error;
      }

      const { rows: [latest] } = await db.query(
        'SELECT status, status_reason FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id = $1 ORDER BY qualified_at DESC LIMIT 1',
        [tutorAccountId],
      );
      console.info('S4_TICK', tickResult[0]?.result, latest?.status_reason ?? '-');
      return { queueTutorIds: queueRows.map(r => r.tutor_account_id), tickResult };
    } finally {
      await restoreAllFrozenFunctions();
    }
  }

  before(async () => {
    ({ db, live, learner, tutor } = direct);
    assert.equal(process.env.TNM_S4_SIMULATED, '1');
    assert.equal(new URL(live.origin).hostname, '127.0.0.1');
    assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1');
    assert.ok(globalThis[Symbol.for('tnm.s4.simulated.profile')]);
    // The migration intentionally leaves Rewards disabled; enable a synthetic policy only in this owned cluster.
    await db.query(`INSERT INTO tnm_private.tutor_rewards_sandbox_policy
      (effective_at,legal_policy_version,approval_reference,budget_hundredths)
      VALUES ('2000-01-01','local-v2-test','isolated-test-fixture',1000000000000000)`);
    browser = tutor.context.browser();

    const { rows: [evalDefault] } = await db.query(
      `SELECT pg_get_expr(d.adbin, d.adrelid) AS source
       FROM pg_attrdef d
       JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
       WHERE d.adrelid = 'tnm_private.tutor_class_evaluations'::regclass AND a.attname = 'evaluated_at'`,
    );
    priorEvaluationDefault = evalDefault?.source || 'clock_timestamp()';

    await ensureFinancialAccount(db, tutor.id, 'user_available', 'VND');
    await ensureFinancialAccount(db, null, 'platform_revenue', 'VND');
    await ensureFinancialAccount(db, null, 'tutor_reward_sandbox_donation', 'VND');

    guest = await playwrightRequest.newContext({ baseURL: live.origin });
    admin = await openStaff(db, browser, live.origin, 'admin', 'Admin xét thưởng chính', '0811');
    if (process.env.TNM_S4_REWARDS_CYCLE_ONLY !== '1') {
      admin2 = await openStaff(db, browser, live.origin, 'admin', 'Admin xét thưởng phụ', '0812');
      superAdmin = await openStaff(db, browser, live.origin, 'super_admin', 'Super Admin đối chiếu', '0813');
      // The shared loopback IP has already used five legitimate login attempts.
      await new Promise(resolveDelay => setTimeout(resolveDelay, 60_000));
    }
    if (process.env.TNM_S4_REWARDS_CYCLE_ONLY === '1') {
      rewardsLearner = learner;
    } else {
      outsiderTutor = await openSeededMember(db, browser, live.origin, 'tutor', 'Gia sư ngoài luồng', 814, '/tutor/requests');
      rewardsLearner = await openSeededMember(db, browser, live.origin, 'learner', 'Học viên xét thưởng', 817, '/requests');
    }
    if (process.env.TNM_S4_REWARDS_CYCLE_ONLY !== '1') {
      cappedTutor = await openSeededMember(db, browser, live.origin, 'tutor', 'Gia sư kiểm tra trần 40 triệu', 815, '/tutor/requests');
      cappedLearner = await openSeededMember(db, browser, live.origin, 'learner', 'Học viên kiểm tra trần 40 triệu', 816, '/requests');
    }

    extraContexts.push(
      admin.context,
      admin2?.context,
      superAdmin?.context,
      outsiderTutor?.context,
      process.env.TNM_S4_REWARDS_CYCLE_ONLY === '1' ? undefined : rewardsLearner.context,
      cappedTutor?.context,
      cappedLearner?.context,
    );
  }, { timeout: 150_000 });

  after(async () => {
    try {
      await restoreAllFrozenFunctions();
      if (priorEvaluationDefault) {
        await db.query(
          `ALTER TABLE tnm_private.tutor_class_evaluations ALTER COLUMN evaluated_at SET DEFAULT ${priorEvaluationDefault}`,
        );
      }
      await db.query('ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()');
    } finally {
      await guest?.dispose();
      await Promise.all(extraContexts.filter(Boolean).map(ctx => ctx.close()));
      delete process.env.TNM_S3_EVALUATION_FIXTURE;
    }
  });

  // =========================================================================
  // TF-REWARDS-01: Actual API Auth, RBAC, Query/Path, CSRF, DTO, No Manual F/R
  // Covers API-117, API-118, API-050, API-051, API-188
  // =========================================================================
  test('TF-REWARDS-01 [API-050/051/117/118/188]: auth 401, role 403, path/query 400, CSRF 403, DTO & no manual F/R', { timeout: 90_000 }, async (t) => {
    const sampleCycleId = randomUUID();
    const sampleCourseId = randomUUID();
    const unknownTutorId = randomUUID();
    const decidePath = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}/courses/${sampleCourseId}/decisions`;
    const validDecisionBody = () => ({
      operationId: randomUUID(),
      state: 'hold',
      reason: 'Cần đối chiếu hồ sơ quyết toán phí nền tảng cho khóa 4 tuần.',
      evidence: 'REF-S4-REWARDS-001',
    });

    await t.test('API-117 GET /api/tutor/rewards enforces 401/403/400 and returns 200 private,no-store for tutor', async () => {
      expect((await guest.get(TUTOR_REWARDS_BASE)).status()).toBe(401);
      await getJson(learner, TUTOR_REWARDS_BASE, 403);
      await getJson(admin, TUTOR_REWARDS_BASE, 403);
      await getJson(superAdmin, TUTOR_REWARDS_BASE, 403);
      await getJson(tutor, `${TUTOR_REWARDS_BASE}?page=1`, 400);
      await getJson(tutor, `${TUTOR_REWARDS_BASE}?tutorId=${outsiderTutor.id}`, 400);

      const { body } = await getJson(tutor, TUTOR_REWARDS_BASE, 200);
      expect(body && typeof body === 'object' && !Array.isArray(body)).toBe(true);
    });

    await t.test('API-118 GET /api/tutor/rewards/cycles/:cycleId enforces 401/403/400/404', async () => {
      const path = `${TUTOR_REWARDS_BASE}/cycles/${sampleCycleId}`;
      expect((await guest.get(path)).status()).toBe(401);
      await getJson(learner, path, 403);
      await getJson(admin, path, 403);
      await getJson(superAdmin, path, 403);
      await getJson(tutor, `${TUTOR_REWARDS_BASE}/cycles/not-a-uuid`, 400);
      await getJson(tutor, `${path}?extra=1`, 400);
      await getJson(tutor, path, 404);
    });

    await t.test('API-050 GET /api/admin/tutor-rewards enforces 401/403, pagination bounds & NoUnknownQuery 400, returns array', async () => {
      expect((await guest.get(ADMIN_REWARDS_BASE)).status()).toBe(401);
      await getJson(learner, ADMIN_REWARDS_BASE, 403);
      await getJson(tutor, ADMIN_REWARDS_BASE, 403);
      await getJson(superAdmin, ADMIN_REWARDS_BASE, 403);

      for (const badQuery of [
        '?page=0',
        '?page=10001',
        '?limit=0',
        '?limit=51',
        '?page=abc',
        '?limit=abc',
        '?order=asc',
        '?status=hold',
        '?extra=1',
      ]) {
        await getJson(admin, `${ADMIN_REWARDS_BASE}${badQuery}`, 400);
      }

      const { body: defaultQueue } = await getJson(admin, ADMIN_REWARDS_BASE, 200);
      expect(Array.isArray(defaultQueue)).toBe(true);

      const { body: pagedQueue } = await getJson(admin, `${ADMIN_REWARDS_BASE}?page=1&limit=10`, 200);
      expect(Array.isArray(pagedQueue)).toBe(true);
    });

    await t.test('API-051 GET /api/admin/tutor-rewards/tutors/:tutorId enforces 401/403/400/404 and returns 200 for real tutor', async () => {
      const targetPath = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}`;
      expect((await guest.get(targetPath)).status()).toBe(401);
      await getJson(learner, targetPath, 403);
      await getJson(tutor, targetPath, 403);
      await getJson(superAdmin, targetPath, 403);
      await getJson(admin, `${ADMIN_REWARDS_BASE}/tutors/not-a-uuid`, 400);
      await getJson(admin, `${targetPath}?extra=1`, 400);
      await getJson(admin, `${ADMIN_REWARDS_BASE}/tutors/${unknownTutorId}`, 404);

      const { body } = await getJson(admin, targetPath, 200);
      expect(body && typeof body === 'object' && !Array.isArray(body)).toBe(true);
    });

    await t.test('API-188 POST .../decisions enforces 401, role 403, CSRF 403, UUID/query 400, state whitelist & rejects manual F/R/T/D/P', async () => {
      expect((await guest.post(decidePath, { data: validDecisionBody() })).status()).toBe(401);
      await postJson(learner, decidePath, validDecisionBody(), 403);
      await postJson(tutor, decidePath, validDecisionBody(), 403);
      await postJson(superAdmin, decidePath, validDecisionBody(), 403);

      // CSRF & Origin guards
      await postJson(admin, decidePath, validDecisionBody(), 403, { csrfOverride: null });
      await postJson(admin, decidePath, validDecisionBody(), 403, { csrfOverride: 'invalid-csrf-token' });
      await postJson(admin, decidePath, validDecisionBody(), 403, { originOverride: null });
      await postJson(admin, decidePath, validDecisionBody(), 403, { originOverride: 'https://evil.example.test' });
      await postJson(admin, decidePath, validDecisionBody(), 403, {
        extraHeaders: { 'Sec-Fetch-Site': 'cross-site' },
      });

      // Path UUID & unknown query checks
      await postJson(admin, `${ADMIN_REWARDS_BASE}/tutors/not-a-uuid/courses/${sampleCourseId}/decisions`, validDecisionBody(), 400);
      await postJson(admin, `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}/courses/not-a-uuid/decisions`, validDecisionBody(), 400);
      await postJson(admin, `${decidePath}?extra=1`, validDecisionBody(), 400);

      // Disallowed states (only hold | cleared | ineligible are allowed)
      for (const badState of ['paid', 'claimed', 'approved', 'rejected', 'revoked', 'settled', 'eligible', '']) {
        await postJson(admin, decidePath, { ...validDecisionBody(), state: badState }, 400);
      }

      // operationId, reason, evidence DTO bounds
      await postJson(admin, decidePath, { ...validDecisionBody(), operationId: 'not-a-uuid' }, 400);
      await postJson(admin, decidePath, { ...validDecisionBody(), operationId: '10000000-0000-1000-8000-000000000001' }, 400);
      await postJson(admin, decidePath, { ...validDecisionBody(), reason: '' }, 400);
      await postJson(admin, decidePath, { ...validDecisionBody(), reason: 'x'.repeat(2001) }, 400);
      await postJson(admin, decidePath, { ...validDecisionBody(), evidence: '' }, 400);
      await postJson(admin, decidePath, { ...validDecisionBody(), evidence: 'e'.repeat(251) }, 400);

      // Drive 4.18: NO manual F/R/T/D/P amounts accepted at the API boundary
      for (const forbiddenManualPatch of [
        { eligiblePlatformFeeMinor: '1000000' },
        { rewardRateBps: 5000 },
        { rewardAmountMinor: '500000' },
        { charityContributionMinor: '0' },
        { platformRetainedMinor: '500000' },
        { rateBps: 4500 },
        { amountMinor: '500000' },
        { manualFeeMinor: '1000000' },
      ]) {
        await postJson(admin, decidePath, { ...validDecisionBody(), ...forbiddenManualPatch }, 400);
      }
    });
  });

  // =========================================================================
  // TF-REWARDS-02: Drive 4.18 Nonzero Integration (12 periods / 48 weeks,
  // only posted fees, cycle job posts F = T + D + P once, 40M VND cap,
  // net charity VND separate from cycle D)
  // =========================================================================
  test('TF-REWARDS-02 [Drive 4.18 / API-117/118/051]: 12 periods/48w, posted fees only, F=T+D+P once, 40M cap & net charity VND', { timeout: 2_400_000 }, async (t) => {
    // Only the Rewards job may post to the charity liability account.
    const platformAccountId = await ensureFinancialAccount(db, null, 'platform_revenue', 'VND');
    const charityBeforeCycleH = await charityNetBalanceH();

    // Seed 16 non-overlapping offerings for normal tutor:
    // - 0..11: exactly 12 settled + evaluated (48 qualified weeks) for TF-REWARDS-02 cycle job
    // - 12: completed/closed but UNPOSTED settlement (verifies only posted fees enter F)
    // - 13..15: reserved for TF-REWARDS-03 (hold->cleared, ineligible, and active hold for TE-E11-04 browser E2E)
    const normalOfferings = await seedOfferings(db, tutor.tutorId, 's4-rw-norm', 'S4_RW_NORM', NORMAL_SESSION_FEE, 16, true);
    state.extraOfferings = normalOfferings.slice(13);
    let lastAssessment = new Date();
    let normalReady = false;

    await t.test('completes exactly 12 settled+evaluated 4-week periods (48w) and 1 unposted-fee class', async () => {
      const diagnosticPeriods = process.env.TNM_S4_REWARDS_DIAG_TWO === '1' ? 2 : 12;
      for (let i = 0; i < diagnosticPeriods; i++) {
        const cls = await runFourWeekClass({
          tutorActor: tutor,
          learnerActor: rewardsLearner,
          offering: normalOfferings[i],
          periodIndex: i,
          postSettlement: true,
          evaluate: true,
          evalOffsetMs: (i + 1) * 1000,
        });
        state.normalClasses.push(cls);
        state.normalExpectedFeeH += cls.platformFeeH;
        lastAssessment = cls.assessmentTime;
      }

      // 13th class: closeout marked, NO posted settlement + a pending ledger tx crediting platform_revenue.
      const unposted = await runFourWeekClass({
        tutorActor: tutor,
        learnerActor: rewardsLearner,
        offering: normalOfferings[12],
        periodIndex: 12,
        postSettlement: false,
        evaluate: false,
      });
      state.unpostedClassId = unposted.requestId;

      const { rows: [pendingFeeTx] } = await db.query(
        `INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
         VALUES('class_settlement','VND','class_financial_closeout',$1,$2,'Unposted synthetic platform fee','{"namespace":"class-closeout-v1","sandbox":true}'::jsonb)
         RETURNING id, status`,
        [unposted.requestId, 'class-closeout-v1:' + unposted.requestId],
      );
      await db.query(
        `INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
         VALUES($1,$2,-999000),($1,$3,999000)`,
        [pendingFeeTx.id, await ensureFinancialAccount(db, rewardsLearner.id, 'user_available', 'VND'), platformAccountId],
      );
      expect(pendingFeeTx.status).toBe('pending');
      const { rows: pendingEntries } = await db.query(
        `SELECT amount_minor FROM public.ledger_entries WHERE transaction_id=$1`,
        [pendingFeeTx.id],
      );
      expect(pendingEntries).toHaveLength(2);
      expect(pendingEntries.reduce((sum, entry) => sum + BigInt(entry.amount_minor), 0n)).toBe(0n);

      expect(state.normalClasses).toHaveLength(12);
      expect(state.normalExpectedFeeH > 0n).toBe(true);
      const { rows: [periods] } = await db.query(`SELECT
          count(*)::int AS total_rows,
          count(*) FILTER (WHERE period_snapshot @> '{"officialQualifiedPeriod":true,"weeksIncrement":4}'::jsonb)::int AS qualified_rows,
          count(DISTINCT period_snapshot->>'periodIndex') FILTER (WHERE period_snapshot @> '{"officialQualifiedPeriod":true,"weeksIncrement":4}'::jsonb)::int AS count
        FROM tnm_private.tutor_rank_history WHERE tutor_user_id=$1`, [tutor.id]);
      console.info('[TF-REWARDS-02] qualified periods diagnostic counts:', {
        seededClasses: state.normalClasses.length,
        totalRows: periods.total_rows,
        qualifiedRows: periods.qualified_rows,
        distinctQualifiedPeriods: periods.count,
      });
      expect(periods.count, 'Twelve classes must produce twelve distinct qualified 28-day periods').toBe(12);
      normalReady = true;
    });

    await t.test('cycle job posts F = T + D + P once per cycle, excludes unposted fees, and keeps net charity VND separate from D', async () => {
      assert.ok(normalReady, 'Prerequisite 12 periods must complete before running the cycle');
      const reviewInstant = nextQuarterlyReviewInstant(lastAssessment);
      const beforeTxIds = await postedLedgerTxIds();

      const qualified = await runRewardsCycleJobFor(tutor.id, reviewInstant);
      expect(qualified.tickResult?.[0]?.result).toBe('qualified');
      const { rows: [cycle] } = await db.query(
        "SELECT next_review_at FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id=$1 AND closed_at IS NULL",
        [tutor.id],
      );
      assert.ok(cycle?.next_review_at);
      const drawInstant = new Date(Math.max(cycle.next_review_at.getTime(), reviewInstant.getTime() + 45_000) + 1);
      const drawn = await runRewardsCycleJobFor(tutor.id, drawInstant);
      expect(drawn.tickResult?.[0]?.result).toBe('draw_recorded');
      const postingInstant = new Date(drawInstant.getTime() + 45_001);
      const completed = await runRewardsCycleJobFor(tutor.id, postingInstant);
      expect(completed.tickResult?.[0]?.result).toBe('completed');
      const afterFirstTxIds = await postedLedgerTxIds();
      const newTxIds = [...afterFirstTxIds].filter(id => !beforeTxIds.has(id));

      expect(newTxIds.length, 'Expected tutor_rewards_tick to post exactly one balanced reward cycle ledger transaction').toBe(1);
      const [postedTxId] = newTxIds;
      state.normalPostedTxIds = newTxIds;

      // Re-run cycle job immediately -> MUST be idempotent (zero additional posted transactions).
      await runRewardsCycleJobFor(tutor.id, new Date(postingInstant.getTime() + 45_001));
      const afterSecondTxIds = await postedLedgerTxIds();
      const secondNewTxIds = [...afterSecondTxIds].filter(id => !afterFirstTxIds.has(id));
      expect(secondNewTxIds, 'Second tutor_rewards_tick must not double-post the same cycle').toEqual([]);

      // Inspect every posted ledger transaction created by the cycle job.
      const { rows: txSummaries } = await db.query(
        `SELECT t.id, t.status, t.transaction_type,
                sum(e.amount_exact)::text AS balance_sum,
                count(e.id)::int AS entry_count
         FROM public.ledger_transactions t
         JOIN public.ledger_entries e ON e.transaction_id = t.id
         WHERE t.id = ANY($1::uuid[])
         GROUP BY t.id`,
        [newTxIds],
      );
      expect(txSummaries.length).toBe(1);
      for (const tx of txSummaries) {
        expect(tx.status).toBe('posted');
        expect(toHundredths(tx.balance_sum)).toBe(0n);
        expect(tx.entry_count).toBeGreaterThanOrEqual(2);
      }

      const { rows: entries } = await db.query(
        `SELECT a.owner_user_id, a.account_type, a.currency, sum(e.amount_exact)::text AS net_exact
         FROM public.ledger_entries e
         JOIN public.financial_accounts a ON a.id = e.financial_account_id
         WHERE e.transaction_id = ANY($1::uuid[])
         GROUP BY a.owner_user_id, a.account_type, a.currency`,
        [newTxIds],
      );

      let postedT = 0n;
      let postedD = 0n;
      let platformDelta = 0n;
      let userAvailableCount = 0;
      for (const row of entries) {
        expect(row.currency).toBe('VND');
        const net = toHundredths(row.net_exact);
        if (row.account_type === 'user_available') userAvailableCount += 1;
        else if (row.account_type === 'tutor_reward_sandbox_credit') {
          expect(row.owner_user_id, 'tutor_reward_sandbox_credit must be ownerless').toBe(null);
          postedT += net;
        } else if (row.account_type === 'tutor_reward_sandbox_donation') {
          expect(row.owner_user_id, 'tutor_reward_sandbox_donation must be ownerless').toBe(null);
          postedD += net;
        } else if (row.account_type === 'platform_revenue') {
          expect(row.owner_user_id, 'platform_revenue must be ownerless').toBe(null);
          platformDelta += net;
        }
      }
      expect(userAvailableCount, 'V2 sandbox cycle must post zero user_available entries').toBe(0);

      const F = state.normalExpectedFeeH;
      const P = F - postedT - postedD;
      state.normalCycleT = postedT;
      state.normalCycleD = postedD;
      state.normalCycleP = P;

      expect(postedT > 0n, 'Expected nonzero tutor reward T posted to ownerless tutor_reward_sandbox_credit').toBe(true);
      expect(postedT <= REWARD_CAP_HUNDREDTHS, 'Tutor reward T must not exceed 40,000,000 VND cap').toBe(true);
      expect(postedD > 0n, 'Rewards job must post a nonzero charity contribution').toBe(true);
      expect(P >= 0n, 'Platform retained P must be non-negative').toBe(true);
      expect(postedT + postedD, 'Platform revenue debit must equal T + D').toBe(-platformDelta);
      expect(postedT + postedD + P, 'Exact conservation T + D + P === F (excluding unposted fees)').toBe(F);

      // Net charity VND in public.financial_account_balances MUST equal baseline + D (separate from single cycle D).
      const charityAfterCycleH = await charityNetBalanceH();
      expect(charityAfterCycleH).toBe(charityBeforeCycleH + postedD);

      // Compare the live balance to posted entries independently; pending entries are excluded.
      const { rows: [postedCharity] } = await db.query(`SELECT coalesce(sum(e.amount_exact),0)::text AS total
        FROM public.ledger_entries e JOIN public.ledger_transactions t ON t.id=e.transaction_id
        JOIN public.financial_accounts a ON a.id=e.financial_account_id
        WHERE t.status='posted' AND a.account_type='tutor_reward_sandbox_donation'
          AND a.owner_user_id IS NULL AND a.currency='VND'`);
      const independentCharityH = toHundredths(postedCharity.total);
      expect(independentCharityH).toBe(charityAfterCycleH);
      expect(independentCharityH > charityBeforeCycleH).toBe(true);
      for (const actor of [learner, tutor]) {
        const { body: charity } = await getJson(actor, '/api/charity-fund/balance', 200);
        expect(charity.currency).toBe('VND');
        expect(toHundredths(charity.balanceExact)).toBe(independentCharityH);
        const whole = independentCharityH / 100n;
        const fraction = independentCharityH % 100n;
        const formatted = `${whole.toLocaleString('vi-VN')}${fraction ? `,${String(fraction).padStart(2, '0')}` : ''} đ`;
        await actor.page.goto(actor === learner ? '/learner/charity' : '/tutor/charity');
        await expect(actor.page.getByTestId('charity-total-allocated')).toHaveText(formatted);
      }

      // Verify API-117 (GET /api/tutor/rewards), API-118 (GET /api/tutor/rewards/cycles/:cycleId), API-051 (admin detail)
      const { body: tutorStatus } = await getJson(tutor, TUTOR_REWARDS_BASE, 200);
      const { body: adminStatus } = await getJson(admin, `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}`, 200);
      expect(tutorStatus.tutorAccountId).toBe(tutor.id);
      expect(adminStatus.tutorAccountId).toBe(tutor.id);

      const cycleId = tutorStatus.cycle?.cycleId;
      expect(typeof cycleId === 'string' && cycleId.length > 0, 'tutorStatus.cycle.cycleId must be present').toBe(true);
      expect(adminStatus.cycle?.cycleId).toBe(cycleId);
      expect('evidence' in tutorStatus.cycle, 'Tutor status cycle must not expose evidence').toBe(false);
      expect(Boolean(adminStatus.cycle?.evidence && typeof adminStatus.cycle.evidence === 'object'), 'Admin status cycle must expose evidence').toBe(true);
      state.normalPostedCycleId = cycleId;

      const { body: cycleDetail } = await getJson(tutor, `${TUTOR_REWARDS_BASE}/cycles/${cycleId}`, 200);
      expect(cycleDetail && typeof cycleDetail === 'object').toBe(true);
      expect(cycleDetail.cycleId).toBe(cycleId);
      expect(cycleDetail.status).toBe('completed');
      expect('evidence' in cycleDetail, 'Tutor cycle detail must not expose evidence').toBe(false);
      expect(cycleDetail.result?.currency).toBe('VND');
      for (const [field, expected] of [
        ['feeHundredths', F],
        ['rewardHundredths', postedT],
        ['donationHundredths', postedD],
        ['retainedHundredths', P],
      ]) {
        const value = cycleDetail.result?.[field];
        expect(typeof value === 'string' && /^\d+$/.test(value), `cycleDetail.result.${field} must be a required integer string`).toBe(true);
        expect(BigInt(value), `cycleDetail.result.${field} must match ledger/conservation`).toBe(expected);
      }
      expect(cycleDetail.reconciliation?.ledgerTransactionId).toBe(postedTxId);

      // Outsider tutor MUST NOT read another tutor's posted cycle (404 isolation).
      if (!outsiderTutor) {
        outsiderTutor = await openSeededMember(db, browser, live.origin, 'tutor', 'Gia sư ngoài luồng', 814, '/tutor/requests');
        extraContexts.push(outsiderTutor.context);
      }
      await getJson(outsiderTutor, `${TUTOR_REWARDS_BASE}/cycles/${cycleId}`, 404);
    });

    await t.test('enforces deterministic 40,000,000 VND reward cap (T === 40M) when 12-period F*R exceeds cap',
      { skip: process.env.TNM_S4_REWARDS_CYCLE_ONLY === '1' ? 'Separate cap fixture; cycle-only diagnostic' : false }, async () => {
      assert.ok(normalReady, 'Prerequisite 12 periods must complete before testing the cap');
      const highOfferings = await seedOfferings(db, cappedTutor.tutorId, 's4-rw-cap', 'S4_RW_CAP', CAPPED_SESSION_FEE, 12, true);
      let capLastAssessment = new Date();

      for (let i = 0; i < 12; i++) {
        const cls = await runFourWeekClass({
          tutorActor: cappedTutor,
          learnerActor: cappedLearner,
          offering: highOfferings[i],
          periodIndex: i,
          postSettlement: true,
          evaluate: true,
          evalOffsetMs: (i + 1) * 1000,
        });
        state.cappedClasses.push(cls);
        state.cappedExpectedFeeH += cls.platformFeeH;
        capLastAssessment = cls.assessmentTime;
      }

      // Even at minimum possible R = 30.00%, 0.30 * F > 40,000,000 VND.
      expect(state.cappedExpectedFeeH * 30n / 100n > REWARD_CAP_HUNDREDTHS).toBe(true);

      const beforeTxIds = await postedLedgerTxIds();
      const reviewInstant = nextQuarterlyReviewInstant(capLastAssessment);
      const capQualified = await runRewardsCycleJobFor(cappedTutor.id, reviewInstant);
      expect(capQualified.tickResult?.[0]?.result).toBe('qualified');
      const { rows: [capCycle] } = await db.query(
        "SELECT next_review_at FROM tnm_private.tutor_rewards_cycles WHERE tutor_account_id=$1 AND closed_at IS NULL",
        [cappedTutor.id],
      );
      assert.ok(capCycle?.next_review_at);
      const capDrawInstant = new Date(Math.max(capCycle.next_review_at.getTime(), reviewInstant.getTime() + 45_000) + 1);
      const capDrawn = await runRewardsCycleJobFor(cappedTutor.id, capDrawInstant);
      expect(capDrawn.tickResult?.[0]?.result).toBe('draw_recorded');
      const capPostingInstant = new Date(capDrawInstant.getTime() + 45_001);
      const capCompleted = await runRewardsCycleJobFor(cappedTutor.id, capPostingInstant);
      expect(capCompleted.tickResult?.[0]?.result).toBe('completed');
      const afterTxIds = await postedLedgerTxIds();
      const newTxIds = [...afterTxIds].filter(id => !beforeTxIds.has(id));
      expect(newTxIds.length, 'Expected capped tutor_rewards_tick to post exactly one reward cycle ledger transaction').toBe(1);
      const [capPostedTxId] = newTxIds;

      const { rows: entries } = await db.query(
        `SELECT a.owner_user_id, a.account_type, a.currency, sum(e.amount_exact)::text AS net_exact
         FROM public.ledger_entries e
         JOIN public.financial_accounts a ON a.id = e.financial_account_id
         WHERE e.transaction_id = ANY($1::uuid[])
         GROUP BY a.owner_user_id, a.account_type, a.currency`,
        [newTxIds],
      );

      let cappedT = 0n;
      let cappedD = 0n;
      let platformDelta = 0n;
      let capUserAvailableCount = 0;
      for (const row of entries) {
        expect(row.currency).toBe('VND');
        const net = toHundredths(row.net_exact);
        if (row.account_type === 'user_available') capUserAvailableCount += 1;
        else if (row.account_type === 'tutor_reward_sandbox_credit') {
          expect(row.owner_user_id, 'tutor_reward_sandbox_credit must be ownerless').toBe(null);
          cappedT += net;
        } else if (row.account_type === 'tutor_reward_sandbox_donation') {
          expect(row.owner_user_id, 'tutor_reward_sandbox_donation must be ownerless').toBe(null);
          cappedD += net;
        } else if (row.account_type === 'platform_revenue') {
          expect(row.owner_user_id, 'platform_revenue must be ownerless').toBe(null);
          platformDelta += net;
        }
      }
      expect(capUserAvailableCount, 'V2 sandbox cap cycle must post zero user_available entries').toBe(0);

      const cappedP = state.cappedExpectedFeeH - cappedT - cappedD;
      expect(cappedT, 'Reward T MUST be capped at exactly 40,000,000 VND').toBe(REWARD_CAP_HUNDREDTHS);
      expect(cappedD >= 0n).toBe(true);
      expect(cappedP >= 0n).toBe(true);
      expect(cappedT + cappedD).toBe(-platformDelta);
      expect(cappedT + cappedD + cappedP).toBe(state.cappedExpectedFeeH);

      const { body: cappedStatus } = await getJson(cappedTutor, TUTOR_REWARDS_BASE, 200);
      expect(cappedStatus.tutorAccountId).toBe(cappedTutor.id);
      const cappedCycleId = cappedStatus.cycle?.cycleId;
      expect(typeof cappedCycleId === 'string' && cappedCycleId.length > 0, 'cappedStatus.cycle.cycleId must be present').toBe(true);
      expect(cappedStatus.cycle.status).toBe('completed');
      expect('evidence' in cappedStatus.cycle, 'Tutor capped status cycle must not expose evidence').toBe(false);
      expect(cappedStatus.cycle.result?.currency).toBe('VND');
      for (const [field, expected] of [
        ['feeHundredths', state.cappedExpectedFeeH],
        ['rewardHundredths', cappedT],
        ['donationHundredths', cappedD],
        ['retainedHundredths', cappedP],
      ]) {
        const value = cappedStatus.cycle.result?.[field];
        expect(typeof value === 'string' && /^\d+$/.test(value), `cappedStatus.cycle.result.${field} must be a required integer string`).toBe(true);
        expect(BigInt(value), `cappedStatus.cycle.result.${field} must match ledger/conservation`).toBe(expected);
      }
      expect(cappedStatus.cycle.reconciliation?.ledgerTransactionId).toBe(capPostedTxId);
      state.cappedPostedCycleId = cappedCycleId;
    });
  });

  // =========================================================================
  // TF-REWARDS-03: Admin Review Queue, Decisions (hold/cleared/ineligible),
  // Idempotent Replay/Race, Mutated/Cross-Admin Conflict 409,
  // Tampered Reconciliation Rejection
  // =========================================================================
  test('TF-REWARDS-03 [API-050/051/188]: admin decisions hold/cleared/ineligible, replay/race, conflict 409 & tampered reconciliation rejection', { timeout: 180_000 }, async (t) => {
    await t.test('API-188 hold decision, idempotent parallel race, mutated/cross-admin replay 409, cleared & ineligible transitions', async () => {
      assert.ok(state.extraOfferings.length >= 3, 'Prerequisite: 3 unconsumed offerings from TF-REWARDS-02');
      // Complete 3 unconsumed settled+evaluated periods so hold->cleared, ineligible, and browser-queue hold are isolated.
      const courseA = await runFourWeekClass({
        tutorActor: tutor,
        learnerActor: rewardsLearner,
        offering: state.extraOfferings[0],
        postSettlement: true,
        evaluate: true,
        evalOffsetMs: 21_000,
      });
      const courseB = await runFourWeekClass({
        tutorActor: tutor,
        learnerActor: rewardsLearner,
        offering: state.extraOfferings[1],
        postSettlement: true,
        evaluate: true,
        evalOffsetMs: 22_000,
      });
      const courseC = await runFourWeekClass({
        tutorActor: tutor,
        learnerActor: rewardsLearner,
        offering: state.extraOfferings[2],
        postSettlement: true,
        evaluate: true,
        evalOffsetMs: 23_000,
      });
      state.decisionCourseId = courseA.requestId;
      state.ineligibleCourseId = courseB.requestId;
      state.heldBrowserCourseId = courseC.requestId;

      const decisionPathA = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}/courses/${state.decisionCourseId}/decisions`;
      const holdOp = {
        operationId: randomUUID(),
        state: 'hold',
        reason: 'Tạm giữ khóa học để đối chiếu bổ sung chứng từ phí nền tảng.',
        evidence: 'AUDIT-HOLD-2026-01',
      };

      // Concurrent replay race with identical operationId + fields -> BOTH must return 200 with identical payload.
      const [first, raced] = await Promise.all([
        postJson(admin, decisionPathA, holdOp, 200),
        postJson(admin, decisionPathA, holdOp, 200),
      ]);
      expect(raced.body).toEqual(first.body);

      // Replaying same operationId with mutated state, reason, evidence, or different admin -> MUST return 409.
      await postJson(admin, decisionPathA, { ...holdOp, state: 'cleared' }, 409);
      await postJson(admin, decisionPathA, { ...holdOp, reason: 'Lý do khác trên cùng operationId.' }, 409);
      await postJson(admin, decisionPathA, { ...holdOp, evidence: 'AUDIT-OTHER-EVIDENCE' }, 409);
      await postJson(admin2, decisionPathA, holdOp, 409);

      // Verify admin review queue (API-050) and tutor detail (API-051) reflect the active hold.
      const { body: queue } = await getJson(admin, `${ADMIN_REWARDS_BASE}?page=1&limit=20`, 200);
      expect(Array.isArray(queue)).toBe(true);
      expect(JSON.stringify(queue)).toContain(tutor.id);

      const { body: detailAfterHold } = await getJson(admin, `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}`, 200);
      expect(JSON.stringify(detailAfterHold)).toContain(state.decisionCourseId);

      // Transition courseA to cleared with a fresh operationId + verify idempotent replay.
      const clearOp = {
        operationId: randomUUID(),
        state: 'cleared',
        reason: 'Đã đối chiếu sổ cái phí nền tảng khớp hoàn toàn, mở khóa khóa học.',
        evidence: 'AUDIT-CLEAR-2026-02',
      };
      const { body: cleared } = await postJson(admin, decisionPathA, clearOp, 200);
      const { body: clearedReplay } = await postJson(admin, decisionPathA, clearOp, 200);
      expect(clearedReplay).toEqual(cleared);

      // Mark courseB ineligible with a fresh operationId + verify idempotent replay.
      const decisionPathB = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}/courses/${state.ineligibleCourseId}/decisions`;
      const ineligibleOp = {
        operationId: randomUUID(),
        state: 'ineligible',
        reason: 'Khóa học không đủ điều kiện xét thưởng sau đối chiếu nghiệp vụ.',
        evidence: 'AUDIT-INELIGIBLE-2026-03',
      };
      const { body: ineligible } = await postJson(admin, decisionPathB, ineligibleOp, 200);
      const { body: ineligibleReplay } = await postJson(admin, decisionPathB, ineligibleOp, 200);
      expect(ineligibleReplay).toEqual(ineligible);

      // Keep courseC in active hold so TE-E11-04 browser tests observe a live review-queue entry.
      const decisionPathC = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}/courses/${state.heldBrowserCourseId}/decisions`;
      await postJson(admin, decisionPathC, {
        operationId: randomUUID(),
        state: 'hold',
        reason: 'Khóa học đang chờ đối chiếu trên giao diện Admin Tài chính.',
        evidence: 'AUDIT-QUEUE-2026-04',
      }, 200);
    });

    await t.test('rejects tampered ledger reconciliation (unbalanced posting, single-entry posting, mutating/deleting posted reward tx)', async () => {
      const platformAccountId = await ensureFinancialAccount(db, null, 'platform_revenue', 'VND');
      const tutorAccountId = await ensureFinancialAccount(db, tutor.id, 'user_available', 'VND');
      const charityAccountId = await ensureFinancialAccount(db, null, 'tutor_reward_sandbox_donation', 'VND');

      // 1. Unbalanced F != T + D + P posting MUST be rejected by public.guard_ledger_transaction_posting().
      await db.query('BEGIN');
      try {
        const { rows: [badTx] } = await db.query(
          `INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
           VALUES('deposit','VND','s4_tamper_unbalanced',$1,$2,'Tampered unbalanced rewards posting',jsonb_build_object('tamper',true))
           RETURNING id`,
          [randomUUID(), `s4-tamper-unbalanced-${randomUUID()}`],
        );
        await db.query(
          `INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor)
           VALUES($1,$2,-100000),($1,$3,60000),($1,$4,50000)`,
          [badTx.id, platformAccountId, tutorAccountId, charityAccountId],
        );
        await assert.rejects(
          db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [badTx.id]),
          /not balanced/i,
        );
      } finally {
        await db.query('ROLLBACK');
      }

      // 2. Single-entry (missing counterparty) posting MUST be rejected.
      await db.query('BEGIN');
      try {
        const { rows: [singleTx] } = await db.query(
          `INSERT INTO public.ledger_transactions(transaction_type,currency,reference_type,reference_id,idempotency_key,description,metadata)
           VALUES('deposit','VND','s4_tamper_single',$1,$2,'Tampered single-entry posting',jsonb_build_object('tamper',true))
           RETURNING id`,
          [randomUUID(), `s4-tamper-single-${randomUUID()}`],
        );
        await db.query(
          `INSERT INTO public.ledger_entries(transaction_id,financial_account_id,amount_minor) VALUES($1,$2,50000)`,
          [singleTx.id, tutorAccountId],
        );
        await assert.rejects(
          db.query("UPDATE public.ledger_transactions SET status='posted' WHERE id=$1", [singleTx.id]),
          /at least two entries/i,
        );
      } finally {
        await db.query('ROLLBACK');
      }

      // 3. Mutating or deleting a posted reward cycle transaction MUST be rejected (immutable ledger).
      if (state.normalPostedTxIds.length > 0) {
        const postedRewardTxId = state.normalPostedTxIds[0];
        await assert.rejects(
          db.query("UPDATE public.ledger_transactions SET status='voided' WHERE id=$1", [postedRewardTxId]),
          /immutable/i,
        );
        await assert.rejects(
          db.query('DELETE FROM public.ledger_transactions WHERE id=$1', [postedRewardTxId]),
          /cannot be deleted/i,
        );
      }

      // 4. Finance reconciliation summary MUST still show zero unbalanced/empty posted transactions.
      const { body: financeSummary } = await getJson(admin, '/api/admin/finance', 200);
      expect(financeSummary.reconciliation).toEqual({ unbalanced_posted: 0, empty_posted: 0 });
    });
  });

  // =========================================================================
  // TF-REWARDS-04 / TE-E07-04 (rewards half) & TE-E11-04 (rewards half):
  // Independent RED Desktop Live Browser Tests (1440x900, NO mock API!)
  // Each UI gap is isolated into its own subtest.
  // =========================================================================
  describe('TF-REWARDS-04: Independent Desktop Live Browser E2E (no mock API)', () => {
    test('TE-E07-04a [Tutor /tutor/rewards]: renders without pageerror and calls live GET /api/tutor/rewards (not /evaluation)', { timeout: 60_000 }, async () => {
      const page = tutor.page;
      const pageErrors = [];
      const apiCalls = [];
      const onPageError = err => pageErrors.push(err.message);
      const onResponse = response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/')) {
          apiCalls.push({
            method: response.request().method(),
            path: url.pathname,
            status: response.status(),
            cacheControl: response.headers()['cache-control'],
          });
        }
      };

      page.on('pageerror', onPageError);
      page.on('response', onResponse);
      try {
        const rewardsPromise = page.waitForResponse(
          response => response.request().method() === 'GET' && new URL(response.url()).pathname === TUTOR_REWARDS_BASE,
          { timeout: 8_000 },
        ).catch(() => null);

        await page.goto('/tutor/rewards', { waitUntil: 'domcontentloaded' });
        const rewardsResponse = await rewardsPromise;

        expect(pageErrors, `Uncaught pageerror on /tutor/rewards: ${pageErrors.join(' | ')}`).toEqual([]);
        expect(
          rewardsResponse,
          `Expected /tutor/rewards to call live GET ${TUTOR_REWARDS_BASE}. Observed API calls: ${JSON.stringify(apiCalls)}`,
        ).not.toBeNull();
        expect(rewardsResponse.status()).toBe(200);
        expect(rewardsResponse.headers()['cache-control']).toBe('private, no-store');

        const wrongEvalCalls = apiCalls.filter(c => /^\/api\/tutor\/classes\/[^/]+\/evaluation$/.test(c.path));
        expect(wrongEvalCalls, 'TutorRewardsPage must not substitute /api/tutor/classes/:id/evaluation for /api/tutor/rewards').toEqual([]);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow, 'Desktop 1440px /tutor/rewards must have zero horizontal overflow').toBe(false);
      } finally {
        page.off('pageerror', onPageError);
        page.off('response', onResponse);
      }
    });

    test('TE-E07-04b [Tutor /tutor/rewards]: opening a posted cycle calls live GET /api/tutor/rewards/cycles/:cycleId', { timeout: 60_000 }, async () => {
      assert.ok(state.normalPostedCycleId, 'Prerequisite: posted cycleId from TF-REWARDS-02');
      const expectedPath = `${TUTOR_REWARDS_BASE}/cycles/${state.normalPostedCycleId}`;
      const page = tutor.page;
      const pageErrors = [];
      const apiCalls = [];
      const onPageError = err => pageErrors.push(err.message);
      const onResponse = response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/')) {
          apiCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
        }
      };

      page.on('pageerror', onPageError);
      page.on('response', onResponse);
      try {
        const cyclePromise = page.waitForResponse(
          response => response.request().method() === 'GET' && new URL(response.url()).pathname === expectedPath,
          { timeout: 8_000 },
        ).catch(() => null);

        await page.goto('/tutor/rewards', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(500);
        expect(pageErrors, `Uncaught pageerror on /tutor/rewards: ${pageErrors.join(' | ')}`).toEqual([]);

        // Try clicking either a cycle-specific receipt/detail trigger or the release/receipt valve button.
        const cycleTrigger = page.locator(`[data-cycle-id="${state.normalPostedCycleId}"], [data-testid="release-valve-button"]`).first();
        if (await cycleTrigger.isVisible().catch(() => false)) {
          await cycleTrigger.click();
        }

        const cycleResponse = await cyclePromise;
        expect(
          cycleResponse,
          `Expected /tutor/rewards to fetch live GET ${expectedPath}. Observed API calls: ${JSON.stringify(apiCalls)}`,
        ).not.toBeNull();
        expect(cycleResponse.status()).toBe(200);
        expect(cycleResponse.headers()['cache-control']).toBe('private, no-store');
      } finally {
        page.off('pageerror', onPageError);
        page.off('response', onResponse);
      }
    });

    test('TE-E11-04a [Admin /admin/finance Xét thưởng & Quỹ]: tab calls live GET /api/admin/tutor-rewards (not /api/admin/finance/rewards 404)', { timeout: 60_000 }, async () => {
      const page = admin.page;
      const pageErrors = [];
      const apiCalls = [];
      const onPageError = err => pageErrors.push(err.message);
      const onResponse = response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/')) {
          apiCalls.push({
            method: response.request().method(),
            path: url.pathname,
            search: url.search,
            status: response.status(),
          });
        }
      };

      page.on('pageerror', onPageError);
      page.on('response', onResponse);
      try {
        await page.goto('/admin/finance', { waitUntil: 'domcontentloaded' });
        const rewardsTab = page.getByRole('tab', { name: 'Xét thưởng & Quỹ', exact: true });
        await expect(rewardsTab).toBeVisible({ timeout: 15_000 });

        const queuePromise = page.waitForResponse(
          response => response.request().method() === 'GET' && new URL(response.url()).pathname === ADMIN_REWARDS_BASE,
          { timeout: 8_000 },
        ).catch(() => null);

        await rewardsTab.click();
        const queueResponse = await queuePromise;
        await page.waitForTimeout(300);

        expect(pageErrors, `Uncaught pageerror on /admin/finance: ${pageErrors.join(' | ')}`).toEqual([]);

        const wrongLegacyCalls = apiCalls.filter(c => c.path.startsWith('/api/admin/finance/rewards'));
        expect(
          wrongLegacyCalls,
          `AdminApiWorkspace must not call nonexistent /api/admin/finance/rewards endpoints: ${JSON.stringify(wrongLegacyCalls)}`,
        ).toEqual([]);

        expect(
          queueResponse,
          `Expected clicking "Xét thưởng & Quỹ" to call live GET ${ADMIN_REWARDS_BASE}. Observed API calls: ${JSON.stringify(apiCalls)}`,
        ).not.toBeNull();
        expect(queueResponse.status()).toBe(200);
        await expect(page.getByText(/Endpoint đối soát xét thưởng.*chưa mở/i)).toHaveCount(0);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow, 'Desktop 1440px /admin/finance Xét thưởng & Quỹ must have zero horizontal overflow').toBe(false);
      } finally {
        page.off('pageerror', onPageError);
        page.off('response', onResponse);
      }
    });

    test('TE-E11-04b [Admin /admin/finance Xét thưởng & Quỹ]: tutor detail calls live GET /api/admin/tutor-rewards/tutors/:tutorId with no manual F/R inputs', { timeout: 60_000 }, async () => {
      const expectedDetailPath = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}`;
      const page = admin.page;
      const apiCalls = [];
      const onResponse = response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/')) {
          apiCalls.push({ method: response.request().method(), path: url.pathname, status: response.status() });
        }
      };

      page.on('response', onResponse);
      try {
        await page.goto('/admin/finance', { waitUntil: 'domcontentloaded' });
        const rewardsTab = page.getByRole('tab', { name: 'Xét thưởng & Quỹ', exact: true });
        await expect(rewardsTab).toBeVisible({ timeout: 15_000 });
        const queueLoaded = page.waitForResponse(
          response => response.request().method() === 'GET' && new URL(response.url()).pathname === ADMIN_REWARDS_BASE,
          { timeout: 5_000 },
        ).catch(() => null);
        await rewardsTab.click();
        await queueLoaded;

        const detailPromise = page.waitForResponse(
          response => response.request().method() === 'GET' && new URL(response.url()).pathname === expectedDetailPath,
          { timeout: 8_000 },
        ).catch(() => null);

        const tutorRow = page.locator('tr', { hasText: tutor.id }).first();
        if (await tutorRow.isVisible().catch(() => false)) {
          const viewBtn = tutorRow.getByRole('button', { name: /Xem|Chi tiết/i }).first();
          if (await viewBtn.isVisible().catch(() => false)) await viewBtn.click();
        }

        const detailResponse = await detailPromise;
        expect(
          detailResponse,
          `Expected opening tutor detail to call live GET ${expectedDetailPath}. Observed API calls: ${JSON.stringify(apiCalls)}`,
        ).not.toBeNull();
        expect(detailResponse.status()).toBe(200);

        // Drive 4.18: Admin UI MUST NOT expose manual F/R/T/D/P amount inputs.
        const forbiddenInputs = page.locator(
          'input[name*="platformFee" i], input[name*="rewardRate" i], input[name*="rateBps" i], input[name*="rewardAmount" i], input[name*="manual" i]',
        );
        await expect(forbiddenInputs).toHaveCount(0);
      } finally {
        page.off('response', onResponse);
      }
    });

    test('TE-E11-04c [Admin /admin/finance Xét thưởng & Quỹ]: course decision calls POST /api/admin/tutor-rewards/tutors/:tutorId/courses/:courseId/decisions (hold/cleared/ineligible only)', { timeout: 60_000 }, async () => {
      const targetCourseId = state.heldBrowserCourseId || state.decisionCourseId;
      assert.ok(targetCourseId, 'Prerequisite: evaluated course ID from TF-REWARDS-03');
      const expectedPostPath = `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}/courses/${targetCourseId}/decisions`;
      const page = admin.page;
      const capturedPosts = [];
      const onRequest = request => {
        const url = new URL(request.url());
        if (url.pathname.startsWith('/api/') && ['POST', 'PATCH'].includes(request.method())) {
          capturedPosts.push({
            method: request.method(),
            path: url.pathname,
            body: parseJsonSafe(request.postData()),
          });
        }
      };

      page.on('request', onRequest);
      try {
        await page.goto('/admin/finance', { waitUntil: 'domcontentloaded' });
        const rewardsTab = page.getByRole('tab', { name: 'Xét thưởng & Quỹ', exact: true });
        await expect(rewardsTab).toBeVisible({ timeout: 15_000 });
        const queueLoaded = page.waitForResponse(
          response => response.request().method() === 'GET' && new URL(response.url()).pathname === ADMIN_REWARDS_BASE,
          { timeout: 5_000 },
        ).catch(() => null);
        await rewardsTab.click();
        await queueLoaded;

        const decisionResponsePromise = page.waitForResponse(
          response => response.request().method() === 'POST' && new URL(response.url()).pathname === expectedPostPath,
          { timeout: 8_000 },
        ).catch(() => null);

        // Open tutor detail if rendered, then attempt to submit a hold/cleared/ineligible decision via UI controls.
        const tutorRow = page.locator('tr', { hasText: tutor.id }).first();
        if (await tutorRow.isVisible().catch(() => false)) {
          const viewBtn = tutorRow.getByRole('button', { name: /Xem|Chi tiết/i }).first();
          if (await viewBtn.isVisible().catch(() => false)) {
            const detailLoaded = page.waitForResponse(
              response => response.request().method() === 'GET' && new URL(response.url()).pathname === `${ADMIN_REWARDS_BASE}/tutors/${tutor.id}`,
              { timeout: 5_000 },
            ).catch(() => null);
            await viewBtn.click();
            await detailLoaded;
          }
        }
        const courseRow = page.locator(`[data-course-id="${targetCourseId}"], tr:has-text("${targetCourseId}")`).first();
        if (await courseRow.isVisible().catch(() => false)) {
          const actionBtn = courseRow.getByRole('button', { name: /Mở khóa|Cleared|Tạm giữ|Hold|Quyết định/i }).first();
          if (await actionBtn.isVisible().catch(() => false)) {
            await actionBtn.click();
            const reasonField = page.getByLabel(/Lý do/i).first();
            const evidenceField = page.getByLabel(/Bằng chứng|Chứng cứ|Mã chứng từ/i).first();
            if (await reasonField.isVisible().catch(() => false)) {
              await reasonField.fill('Kiểm tra đối chiếu khóa học 4 tuần qua giao diện quản trị.');
            }
            if (await evidenceField.isVisible().catch(() => false)) {
              await evidenceField.fill('UI-EVIDENCE-S4-001');
            }
            const confirmBtn = page.getByRole('button', { name: /Xác nhận|Lưu quyết định/i }).first();
            if (await confirmBtn.isVisible().catch(() => false)) await confirmBtn.click();
          }
        }

        const decisionResponse = await decisionResponsePromise;
        const legacyReconcilePosts = capturedPosts.filter(p => p.path.startsWith('/api/admin/finance/rewards'));
        expect(
          legacyReconcilePosts,
          `AdminApiWorkspace must not call legacy PATCH /api/admin/finance/rewards/:id/reconcile: ${JSON.stringify(legacyReconcilePosts)}`,
        ).toEqual([]);

        expect(
          decisionResponse,
          `Expected course decision UI to submit live POST ${expectedPostPath}. Observed mutations: ${JSON.stringify(capturedPosts)}`,
        ).not.toBeNull();
        expect(decisionResponse.status()).toBe(200);

        const sent = capturedPosts.find(p => p.method === 'POST' && p.path === expectedPostPath);
        expect(sent?.body).toBeTruthy();
        expect(['hold', 'cleared', 'ineligible']).toContain(sent.body.state);
        expect(UUID_RE.test(String(sent.body.operationId || ''))).toBe(true);
        expect(String(sent.body.reason || '').trim().length).toBeGreaterThan(0);
        expect(String(sent.body.evidence || '').trim().length).toBeGreaterThan(0);
        expect(Object.keys(sent.body).sort()).toEqual(['evidence', 'operationId', 'reason', 'state']);
      } finally {
        page.off('request', onRequest);
      }
    });
  });
});

