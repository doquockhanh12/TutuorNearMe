import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { expect } from '@playwright/test';
import {
  approve,
  create,
  createClockFreezer,
  db,
  deposit,
  expectBound,
  launchedOfferings,
  learner,
  live,
  pathFor,
  post,
  prepare,
  total,
  tutor,
} from './s4-e07-fixture.mjs';

const REASON = 'Kiểm định biểu phí lớp trên dữ liệu tổng hợp.';

function toHundredths(value) {
  const s = String(value).trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) throw new Error(`Unexpected decimal amount: ${s}`);
  const [, sign, whole, frac = ''] = match;
  if (frac.slice(2) && !/^0+$/.test(frac.slice(2))) throw new Error(`Sub-hundredth amount: ${s}`);
  const scaled = BigInt(whole) * 100n + BigInt(frac.slice(0, 2).padEnd(2, '0'));
  return sign === '-' ? -scaled : scaled;
}

async function openSuperAdmin() {
  const { hashAccountPassword } = await import(
    pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')).href
  );
  const id = randomUUID();
  const uid = randomUUID();
  const email = `s4-super-admin-${uid}@example.test`;
  const password = `fixture-${randomBytes(16).toString('hex')}`;
  const phone = `1202555${String(1000 + (randomBytes(2).readUInt16BE(0) % 9000))}`;

  await db.query(
    `INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
     VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`,
    [uid, email, phone],
  );
  await db.query(
    `INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
     VALUES($1,$2,'super_admin',$3,'Synthetic SuperAdmin','Synthetic SuperAdmin')`,
    [id, uid, `sa_fee_${id.replaceAll('-', '').slice(0, 18)}`],
  );
  await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [
    id,
    await hashAccountPassword(password),
  ]);
  await db.query(
    "INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)",
    [id, createHash('sha256').update(email).digest('hex')],
  );

  const context = await tutor.context.browser().newContext({ baseURL: live.origin, serviceWorkers: 'block' });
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
  expect(me.user.role, 'super_admin role').toBe('super_admin');
  expect(me.context.accountId, 'super_admin accountId').toBe(id);

  return {
    context,
    page,
    headers: { 'X-Account-Id': me.context.accountId, 'X-Account-Context': me.context.context },
  };
}

async function readSettings(superAdmin) {
  const res = await superAdmin.page.request.get('/api/super-admin/settings', { headers: superAdmin.headers });
  expect(res.status(), 'GET /api/super-admin/settings').toBe(200);
  const body = await res.json();
  expect(Number.isInteger(body.platformFeeBps), 'platformFeeBps integer').toBe(true);
  expect(body.revision, 'settings revision').toBeDefined();
  expect(body.updatedAt, 'settings updatedAt').toBeTruthy();
  expect(body.accountSafety, 'settings accountSafety').toBeDefined();
  return body;
}

async function createAndFundClass(offering, note) {
  const requestId = await create(offering, note);
  await approve(requestId);
  await post(learner, pathFor(requestId, 'fund'), { operationId: randomUUID() }, 200);
  await expectBound(requestId);

  const { rows: allocations } = await db.query(
    `SELECT a.escrow_id, o.status, o.amount_minor::text AS amount_minor
     FROM tnm_private.request_tuition_allocations a
     JOIN tnm_private.wallet_sandbox_operations o ON o.id = a.escrow_id
     WHERE a.request_id = $1
     ORDER BY a.escrow_id`,
    [requestId],
  );
  expect(allocations, '4 lesson escrow allocations').toHaveLength(4);
  expect(allocations.every((row) => row.status === 'held'), 'allocations held').toBe(true);
  const grossMinor = allocations.reduce((sum, row) => sum + BigInt(row.amount_minor), 0n);
  expect(grossMinor > 0n, 'positive class gross').toBe(true);
  return { requestId, grossMinor };
}

test('S4 DV-25 FIN-12 platform fee change isolates class fee snapshots across settlement', { timeout: 150000 }, async () => {
  await prepare();
  const clock = createClockFreezer();
  let superAdmin;
  let settlementDefaultRestored = true;

  try {
    superAdmin = await openSuperAdmin();
    const beforeSettings = await readSettings(superAdmin);
    const feeA = beforeSettings.platformFeeBps;
    const feeB = feeA === 1234 ? 1500 : 1234;
    expect(feeB, 'distinct target fee bps').not.toBe(feeA);

    await deposit(Number(BigInt(total) * 2n));

    const classA = await createAndFundClass(
      launchedOfferings[0],
      'Kiểm định biểu phí lớp A trước khi thay đổi cấu hình hệ thống.',
    );

    const sessionCsrfRes = await superAdmin.page.request.get('/api/auth/csrf/session', {
      headers: superAdmin.headers,
    });
    expect(sessionCsrfRes.status(), 'GET /api/auth/csrf/session').toBe(200);
    const { csrfToken } = await sessionCsrfRes.json();
    expect(csrfToken, 'session csrfToken').toBeTruthy();

    const patchRes = await superAdmin.page.request.patch('/api/super-admin/settings', {
      headers: { ...superAdmin.headers, Origin: live.origin, 'X-CSRF-Token': csrfToken },
      data: { revision: beforeSettings.revision, platformFeeBps: feeB, reason: REASON },
    });
    expect(patchRes.status(), 'PATCH /api/super-admin/settings').toBe(200);

    const afterSettings = await readSettings(superAdmin);
    expect(afterSettings.platformFeeBps, 'updated platformFeeBps').toBe(feeB);
    expect(afterSettings.revision, 'incremented settings revision').not.toBe(beforeSettings.revision);

    const classB = await createAndFundClass(
      launchedOfferings[1],
      'Kiểm định biểu phí lớp B sau khi thay đổi cấu hình hệ thống.',
    );
    expect(classB.requestId, 'distinct class IDs').not.toBe(classA.requestId);

    const { rows: snapshots } = await db.query(
      `SELECT request_id, platform_fee_bps
       FROM tnm_private.class_fee_snapshots
       WHERE request_id = ANY($1::uuid[])`,
      [[classA.requestId, classB.requestId]],
    );
    expect(snapshots, 'fee snapshots for both classes').toHaveLength(2);
    const snapshotByRequest = new Map(snapshots.map((row) => [row.request_id, Number(row.platform_fee_bps)]));
    expect(snapshotByRequest.get(classA.requestId), 'class A snapshot fee bps').toBe(feeA);
    expect(snapshotByRequest.get(classB.requestId), 'class B snapshot fee bps').toBe(feeB);

    const closeoutFn = 'tnm_private.class_financial_closeout_try(uuid)';
    const settleFn = 'tnm_private.class_settlement_post_clean(uuid)';
    const confirmFn = 'tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)';

    const settleAndVerify = async (label, { requestId, grossMinor }, expectedFeeBps) => {
      const { rows: windows } = await db.query(
        `SELECT lesson_id, opens_at, deadline_at, revision
         FROM tnm_private.lesson_completion_windows
         WHERE request_id = $1
         ORDER BY original_ordinal`,
        [requestId],
      );
      expect(windows, `${label} 4 completion windows`).toHaveLength(4);

      const { rows: [funding] } = await db.query(
        'SELECT tnm_private.canonical_bound_funding_valid($1) AS valid',
        [requestId],
      );
      expect(funding.valid, `${label} canonical bound funding`).toBe(true);

      for (const window of windows) {
        const instant = new Date(window.opens_at.getTime() + 1);
        await clock.freeze(confirmFn, instant);
        const receipt = await post(
          learner,
          `/api/lessons/${window.lesson_id}/completion-review`,
          {
            operationId: randomUUID(),
            expectedRevision: window.revision,
            decision: 'approve',
            assessment: 'Buổi học hoàn thành đúng lịch và đầy đủ nội dung theo thỏa thuận.',
            tutorOnTime: true,
            tutorTaughtFullDuration: true,
          },
          200,
        );
        expect(receipt.status, `${label} lesson completed`).toBe('completed');
      }
      await clock.restore();

      const closeout = new Date(windows.at(-1).deadline_at.getTime() + 48 * 3_600_000);
      await clock.freeze(closeoutFn, closeout);
      const { rows: [readiness] } = await db.query(
        `SELECT tnm_private.canonical_bound_funding_valid($1) AS funded,
                tnm_private.class_material_obligations_ready($1, $2) AS materials,
                (SELECT count(*)::int FROM tnm_private.class_absence_liability_rows($1) WHERE state = 'clear') AS cleared`,
        [requestId, closeout],
      );
      expect(readiness, `${label} closeout readiness`).toEqual({ funded: true, materials: true, cleared: 8 });
      expect(
        (await db.query('SELECT tnm_private.class_financial_closeout_try($1) AS marked', [requestId])).rows,
        `${label} closeout marked`,
      ).toEqual([{ marked: true }]);

      const postSettlement = async () =>
        (await db.query('SELECT tnm_private.class_settlement_post_clean($1) AS id', [requestId])).rows[0].id;

      const { rows: priorPosted } = await db.query(
        "SELECT id FROM public.ledger_transactions WHERE status = 'posted'",
      );
      const priorPostedIds = priorPosted.map((row) => row.id);

      const settlementInstant = new Date(closeout.getTime() + 24 * 3_600_000 + 1);
      await clock.freeze(settleFn, settlementInstant);
      await db.query(
        `ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT TIMESTAMPTZ '${settlementInstant.toISOString()}'`,
      );
      settlementDefaultRestored = false;
      let settlementTxId;
      try {
        settlementTxId = await postSettlement();
      } finally {
        await db.query(
          'ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()',
        );
        settlementDefaultRestored = true;
      }
      expect(settlementTxId, `${label} settlementTxId`).toBeTruthy();
      expect(await postSettlement(), `${label} settlement replay idempotency`).toBe(settlementTxId);

      const { rows: newPostedTxs } = await db.query(
        "SELECT id, status FROM public.ledger_transactions WHERE status = 'posted' AND NOT (id = ANY($1::uuid[]))",
        [priorPostedIds],
      );
      expect(newPostedTxs, `${label} exact one posted tx`).toHaveLength(1);
      expect(newPostedTxs[0].id, `${label} posted tx id`).toBe(settlementTxId);

      const { rows: [drift] } = await db.query(
        `SELECT count(*)::int AS entry_count,
                coalesce(sum(amount_minor), 0)::text AS minor_drift,
                coalesce(sum(amount_exact), 0)::text AS exact_drift
         FROM public.ledger_entries
         WHERE transaction_id = $1`,
        [settlementTxId],
      );
      expect(drift.entry_count, `${label} entry count`).toBeGreaterThanOrEqual(2);
      expect(drift.minor_drift, `${label} minor ledger drift`).toBe('0');
      expect(toHundredths(drift.exact_drift), `${label} exact ledger drift`).toBe(0n);

      const { rows: entries } = await db.query(
        `SELECT a.account_type, a.owner_user_id,
                sum(e.amount_minor)::text AS minor_sum,
                sum(e.amount_exact)::text AS exact_sum
         FROM public.ledger_entries e
         JOIN public.financial_accounts a ON a.id = e.financial_account_id
         WHERE e.transaction_id = $1
         GROUP BY a.account_type, a.owner_user_id`,
        [settlementTxId],
      );
      const tutorEntry = entries.find((r) => r.account_type === 'user_available' && r.owner_user_id === tutor.id);
      const revenueEntry = entries.find((r) => r.account_type === 'platform_revenue' && r.owner_user_id === null);
      const escrowEntries = entries.filter(
        (r) => r.account_type !== 'user_available' && r.account_type !== 'platform_revenue',
      );

      const grossHundredths = grossMinor * 100n;
      const expectedFeeHundredths = (grossMinor * BigInt(expectedFeeBps) + 50n) / 100n;
      const expectedNetHundredths = grossHundredths - expectedFeeHundredths;

      expect(toHundredths(tutorEntry?.exact_sum), `${label} tutor credit hundredths`).toBe(expectedNetHundredths);
      if (expectedFeeHundredths > 0n) {
        expect(toHundredths(revenueEntry?.exact_sum), `${label} platform revenue hundredths`).toBe(
          expectedFeeHundredths,
        );
      } else {
        expect(revenueEntry, `${label} zero-fee revenue entry`).toBeUndefined();
      }
      expect(
        toHundredths(tutorEntry?.exact_sum) + toHundredths(revenueEntry?.exact_sum ?? '0'),
        `${label} credit+revenue equals gross hundredths`,
      ).toBe(grossHundredths);

      const tutorMinor = BigInt(tutorEntry?.minor_sum ?? '0');
      const revenueMinor = BigInt(revenueEntry?.minor_sum ?? '0');
      expect(tutorMinor + revenueMinor, `${label} minor split equals gross`).toBe(grossMinor);
      if (expectedFeeHundredths % 100n === 0n) {
        expect(tutorMinor, `${label} tutor minor`).toBe(expectedNetHundredths / 100n);
        expect(revenueMinor, `${label} revenue minor`).toBe(expectedFeeHundredths / 100n);
      } else {
        const feeFloor = expectedFeeHundredths / 100n;
        const feeRound = (expectedFeeHundredths + 50n) / 100n;
        expect([feeFloor, feeRound].includes(revenueMinor), `${label} rounded revenue minor`).toBe(true);
      }

      expect(
        escrowEntries.reduce((sum, row) => sum + BigInt(row.minor_sum), 0n),
        `${label} escrow minor debit`,
      ).toBe(-grossMinor);
      expect(
        escrowEntries.reduce((sum, row) => sum + toHundredths(row.exact_sum), 0n),
        `${label} escrow hundredths debit`,
      ).toBe(-grossHundredths);

      await clock.restore();
      return settlementTxId;
    };

    const txA = await settleAndVerify('class A', classA, feeA);
    const txB = await settleAndVerify('class B', classB, feeB);
    expect(txA, 'distinct settlement tx per class').not.toBe(txB);
  } finally {
    try {
      if (!settlementDefaultRestored) {
        await db.query(
          'ALTER TABLE tnm_private.class_financial_settlements ALTER COLUMN settled_at SET DEFAULT clock_timestamp()',
        );
      }
    } finally {
      try {
        await clock.restore();
      } finally {
        if (superAdmin?.context) await superAdmin.context.close();
      }
    }
  }
});
