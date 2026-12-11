import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { expect } from '@playwright/test';
import { db, learner, live, post, tutor } from './s2-learner-direct-fixture.mjs';

async function expect403(res, label, sensitive) {
  expect(res.status(), label).toBe(403);
  const body = await res.json();
  expect(body, `${label} body`).toMatchObject({ statusCode: 403, code: expect.any(String) });
  const text = JSON.stringify(body);
  for (const id of sensitive) expect(text, `${label} leak`).not.toContain(id);
}

test('S4 signed Admin/SuperAdmin finance role boundaries', { timeout: 120000 }, async () => {
  expect(process.env.TNM_S4_SIMULATED, 'TNM_S4_SIMULATED').toBe('1');
  expect(new URL(live.origin).hostname, 'live.origin hostname').toBe('127.0.0.1');
  expect(new URL(live.profile.runtimeDatabaseUrl).hostname, 'runtimeDatabaseUrl hostname').toBe('127.0.0.1');
  const signed = [];
  const { hashAccountPassword } = await import(pathToFileURL(resolve(process.env.S1_API_DIST || 'apps/api/dist', 'auth/account-password.js')));
  try {
    for (const [index, role] of ['admin', 'super_admin'].entries()) {
      const id = randomUUID(), uid = randomUUID(), email = `s4-${role}-${uid}@example.test`, password = `fixture-${randomBytes(16).toString('hex')}`;
      await db.query(`INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,phone,phone_confirmed_at,created_at,updated_at)
        VALUES($1,'authenticated','authenticated',$2,now(),$3,now(),now(),now())`, [uid, email, `1202555090${index}`]);
      await db.query(`INSERT INTO public.users(id,auth_user_id,role,username,full_name,display_name)
        VALUES($1,$2,$3,$4,'Synthetic account','Synthetic account')`, [id, uid, role, `role_${id.replaceAll('-', '').slice(0, 20)}`]);
      await db.query('INSERT INTO tnm_private.account_auth_state(account_id,password_record) VALUES($1,$2)', [id, await hashAccountPassword(password)]);
      await db.query("INSERT INTO tnm_private.account_login_grants(account_id,method,primary_fingerprint) VALUES($1,'email_password',$2)", [id, createHash('sha256').update(email).digest('hex')]);
      const context = await tutor.context.browser().newContext({ baseURL: live.origin });
      const page = await context.newPage(), csrf = await page.request.get('/api/auth/csrf');
      const login = await page.request.post('/api/auth/login', { headers: { Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken }, data: { email, password, role } });
      expect(login.status(), `${role} login`).toBe(200);
      const me = await (await page.request.get('/api/auth/me')).json();
      expect(me.user.role, `${role} me.user.role`).toBe(role);
      signed.push({ role, context, page, headers: { 'X-Account-Id': me.context.accountId, 'X-Account-Context': me.context.context } });
    }
    const admin = signed.find((a) => a.role === 'admin'), superAdmin = signed.find((a) => a.role === 'super_admin');
    const intent = await post(learner, '/api/payments/intents', { operationId: randomUUID(), amountMinor: '12345', currency: 'VND' }, 201);
    const depositId = intent?.id ?? intent?.paymentIntentId ?? intent?.intent?.id;
    expect(depositId, 'depositId').toBeTruthy();
    await post(learner, `/api/payments/${depositId}/process`, { operationId: randomUUID() }, 201);
    const ledgerRes = await db.query("SELECT id FROM public.ledger_transactions WHERE reference_id=$1 AND status='posted' LIMIT 1", [depositId]);
    let ledgerId = ledgerRes.rows[0]?.id;
    if (!ledgerId) {
      const listRes = await admin.page.request.get('/api/admin/finance/transactions', { headers: admin.headers });
      expect(listRes.status(), 'API-027 fallback admin').toBe(200);
      const listBody = await listRes.json();
      const rows = Array.isArray(listBody) ? listBody : (listBody.items ?? listBody.transactions ?? listBody.data ?? []);
      ledgerId = rows[0]?.id ?? rows[0]?.transactionId;
    }
    expect(ledgerId, 'ledgerTransactionId').toBeTruthy();
    const cycleId = randomUUID(), courseId = randomUUID(), sensitive = [depositId, ledgerId, tutor.id, courseId, cycleId];
    const learnerTutorRoutes = [
      ['API-101', `/api/payments/${depositId}`],
      ['API-102', '/api/payments/intents'],
      ['API-103', '/api/payout-requests'],
      ['API-117', '/api/tutor/rewards'],
      ['API-118', `/api/tutor/rewards/cycles/${cycleId}`],
      ['API-146', '/api/wallet/me'],
      ['API-147', '/api/wallet/me/earnings'],
      ['API-148', '/api/wallet/me/escrows'],
      ['API-149', '/api/wallet/me/transactions'],
      ['API-150', `/api/wallet/me/transactions/${ledgerId}`],
    ];
    for (const actor of signed) {
      for (const [apiId, path] of learnerTutorRoutes) await expect403(await actor.page.request.get(path, { headers: actor.headers }), `${apiId} ${actor.role}`, sensitive);
    }
    const adminFinanceRoutes = [
      ['API-020', '/api/admin/finance'],
      ['API-021', '/api/admin/finance/class-reconciliation'],
      ['API-025', '/api/admin/finance/escrows'],
      ['API-026', '/api/admin/finance/payouts'],
      ['API-027', '/api/admin/finance/transactions'],
      ['API-028', `/api/admin/finance/transactions/${ledgerId}`],
      ['API-029', `/api/admin/finance/transactions/${ledgerId}/entries`],
      ['API-050', '/api/admin/tutor-rewards'],
      ['API-051', `/api/admin/tutor-rewards/tutors/${tutor.id}`],
    ];
    for (const [apiId, path] of adminFinanceRoutes) {
      await expect403(await superAdmin.page.request.get(path, { headers: superAdmin.headers }), `${apiId} super_admin`, sensitive);
      expect((await admin.page.request.get(path, { headers: admin.headers })).status(), `${apiId} admin`).toBe(200);
    }
    const csrf = await superAdmin.page.request.get('/api/auth/csrf/session', { headers: superAdmin.headers });
    expect(csrf.status(), 'API-188 super_admin csrf').toBe(200);
    const deny = await superAdmin.page.request.post(`/api/admin/tutor-rewards/tutors/${tutor.id}/courses/${courseId}/decisions`, {
      headers: { ...superAdmin.headers, Origin: live.origin, 'X-CSRF-Token': (await csrf.json()).csrfToken },
      data: { operationId: randomUUID(), state: 'hold', reason: 'Cần đối chiếu hồ sơ khóa học', evidence: 'S4-SYNTHETIC' },
    });
    await expect403(deny, 'API-188 super_admin', sensitive);
  } finally {
    await Promise.all(signed.map((actor) => actor.context.close()));
  }
});
