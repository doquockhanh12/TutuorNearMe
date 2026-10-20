import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import { createStagingRuntime } from './staging-wallet-runtime.mjs';
const parent = 'p0-closeout-20261019T052200';
const r = await createStagingRuntime({ testRun: `${parent}-security` });
const fixtures = JSON.parse(fs.readFileSync(new URL(`../../../artifacts/staging-test/${parent}/objects.json`, import.meta.url)));
const admins = dotenv.parse(fs.readFileSync(new URL('../.env.staging.admin-tests.local', import.meta.url)));
const owner = dotenv.parse(fs.readFileSync(new URL('../.env.staging.super-admin.local', import.meta.url)));
r.clients.admin = { role: 'admin', account: { email: admins.AUTH_STAGING_ADMIN02_EMAIL, password: admins.AUTH_STAGING_ADMIN02_PASSWORD }, jar: new Map(), csrf: null };
r.clients.superAdmin = { role: 'super_admin', account: { email: '24520779@gm.uit.edu.vn', password: owner.AUTH_STAGING_SUPER_ADMIN_PASSWORD }, jar: new Map(), csrf: null };
try {
  for (const actor of [r.learner, r.tutor, r.clients.admin, r.clients.superAdmin, r.clients.outsiderLearner, r.clients.outsiderTutor]) await r.login(actor);
  const before = await r.securitySnapshot();
  const endpoints = ['admin/dashboard', 'admin/users', 'admin/tutors', 'admin/identity', 'admin/reports', 'admin/classes', 'admin/reviews',
    'admin/appeals', 'admin/audit', 'admin/finance', 'admin/finance/transactions', 'admin/finance/escrows', 'admin/finance/payouts', 'admin/finance/disputes'];
  const noQuery = new Set(['admin/dashboard', 'admin/finance']);
  for (const endpoint of endpoints) {
    const path = endpoint + (noQuery.has(endpoint) ? '' : '?page=1&limit=1');
    await r.call(r.clients.admin, path, 200);
    for (const actor of [r.learner, r.tutor, r.clients.superAdmin]) await r.call(actor, path, 403);
    await r.call(null, path, 401);
  }
  const id = fixtures.completionLessons[0].requestId, path = `requests/${id}/fund`, body = { operationId: randomUUID() };
  await r.call(r.learner, path, 403, body, { csrf: false });
  await r.call(r.learner, path, 403, body, { headers: { 'X-CSRF-Token': 'forged' } });
  await r.call(r.learner, path, 400, { ...body, amountMinor: '1', sessionCount: 999, ownerId: r.tutor.account.appUserId, status: 'bound' });
  await r.call(r.clients.outsiderLearner, path, 404, body);
  await r.call(r.tutor, path, 403, body);
  await r.call(null, 'wallet/me', 401, undefined, { headers: { Authorization: 'Bearer forged.invalid.jwt' } });
  await r.call(r.clients.admin, 'super-admin/admins', 403);
  await r.call(r.clients.superAdmin, 'admin/finance/disputes/00000000-0000-4000-8000-000000000001/resolve', 403,
    { operationId: randomUUID(), outcome: 'release', reason: `${parent}: wrong-role financial decision must be rejected.` });
  const role = (await r.db.query('SELECT current_user,session_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
  assert.deepEqual(role, { current_user: 'tnm_backend', session_user: 'tnm_backend', rolsuper: false, rolbypassrls: false });
  for (const table of ['public.ledger_transactions', 'public.ledger_entries', 'public.financial_accounts', 'tnm_private.wallet_sandbox_operations', 'tnm_private.request_tuition_reservations', 'tnm_private.request_tuition_allocations']) {
    for (const roleName of ['tnm_backend', 'anon', 'authenticated']) {
      const row = (await r.db.query("SELECT has_table_privilege($1,$2,'INSERT') AS ins,has_table_privilege($1,$2,'UPDATE') AS upd,has_table_privilege($1,$2,'DELETE') AS del", [roleName, table])).rows[0];
      assert.deepEqual(row, { ins: false, upd: false, del: false });
    }
    const conn = await r.db.connect(); try { await conn.query('BEGIN'); await assert.rejects(conn.query(`INSERT INTO ${table} SELECT * FROM ${table} WHERE false`), e => e.code === '42501'); }
    finally { await conn.query('ROLLBACK'); conn.release(); }
    r.record(`Actual runtime SQL write denial and three-role grants verified: ${table}`);
  }
  const functions = await r.db.query("SELECT p.proname,p.prosecdef,p.proconfig,has_function_privilege('tnm_backend',p.oid,'EXECUTE') AS backend,has_function_privilege('anon',p.oid,'EXECUTE') AS anon,has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tnm_private' AND p.proname IN ('wallet_sandbox_post','request_tuition_lock','release_request_tuition') ORDER BY p.proname");
  assert.equal(functions.rows.length, 3);
  for (const f of functions.rows) { assert.equal(f.backend, false); assert.equal(f.anon, false); assert.equal(f.authenticated, false); assert.equal(f.prosecdef, true); assert.ok(f.proconfig.includes('search_path=pg_catalog')); }
  const hidden = await r.asActor(r.clients.outsiderLearner, tx => tx.query('SELECT id FROM tnm_private.lesson_evidence WHERE lesson_id=$1', [fixtures.completionLessons[0].id]));
  assert.equal(hidden.rows.length, 0);
  r.save('security-function-metadata.json', { role, internalFunctions: functions.rows, crossAccountEvidenceRows: hidden.rows.length });
  assert.deepEqual(await r.securitySnapshot(), before);
  r.record('All targeted RBAC/CSRF/IDOR/mass assignment/security probes left financial rows and receipts unchanged');
  await r.integrity('After role matrix and restricted-role SQL');
} catch (error) {
  r.record('P0 security stopped', 'FAIL', { reason: error.code ?? error.name,
    assertion: error instanceof assert.AssertionError ? error.message.slice(0, 250) : undefined }); process.exitCode = 1;
} finally { await r.close(); }
