import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';
import { launch, loadFixtures, login, readAdminFixture, transport } from './class-lifecycle-journey-staging.mjs';

const project = 'gxplhjprdiomwdrmjwge';
const env = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = env.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, `postgres.${project}`);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));
const newClient = () => new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 10000,
  application_name: 'tnm-super-admin-staging-qa' });
const db = newClient();
const one = async (query, args) => (await db.query(query, args)).rows[0];
const sessionIdOf = session => {
  const claims = JSON.parse(Buffer.from(session.tokens.accessToken.split('.')[1], 'base64url').toString());
  const id = claims.session_id ?? claims.sid ?? claims.sessionId;
  assert.ok(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 'Expected verified session ID claim');
  return id;
};
const provision = process.argv.includes('--provision-fixture');
const results = [];
let app;
let step = 'connect Staging';
let provisionedFixture;
try {
  await db.connect();
  step = 'load Staging fixture credentials';
  const { tutor, learner } = loadFixtures();
  const admin = readAdminFixture();
  const superAccount = await one("SELECT id AS \"userId\", email, role FROM public.users WHERE role='super_admin' AND status='active'");
  const superSecrets = parse(readFileSync(new URL('../.env.staging.super-admin.local', import.meta.url)));
  assert.ok(superAccount?.email && superSecrets.AUTH_STAGING_SUPER_ADMIN_PASSWORD);
  superAccount.password = superSecrets.AUTH_STAGING_SUPER_ADMIN_PASSWORD;

  step = 'start API on loopback against verified Staging';
  const port = 39149;
  ({ app } = await launch('status', port, 'dist/'));
  const call = transport(port);
  step = 'login Admin, Learner and Tutor fixtures';
  const adminSession = await login(call, admin);
  const tutorSession = await login(call, tutor);
  const learnerSession = await login(call, learner);

  step = 'verify Admin account scope';
  const directory = await call('GET', '/admin/users?limit=50', adminSession, undefined, 200);
  assert.ok(directory.data.every(row => ['learner', 'tutor'].includes(row.role)));
  const searched = await call('GET', `/admin/users?search=${encodeURIComponent(admin.email)}`, adminSession, undefined, 200);
  assert.equal(searched.data.length, 0);
  assert.equal(searched.meta.total, 0);
  await call('GET', `/admin/users/${superAccount.userId}`, adminSession, undefined, 404);
  const anotherAdmin = await one("SELECT id FROM public.users WHERE role='admin' AND id<>$1 ORDER BY id LIMIT 1", [admin.userId]);
  assert.ok(anotherAdmin);
  await call('PATCH', `/admin/users/${anotherAdmin.id}/status`, adminSession,
    { status: 'suspended', reason: 'Staging role boundary verification' }, 404);
  await call('GET', `/admin/users/${tutor.userId}/history`, adminSession, undefined, 200);
  results.push('SA-01/02/03/04/16');

  step = 'verify exclusive Super Admin HTTP routes';
  await call('GET', '/admin/audit', adminSession, undefined, 404);
  await call('GET', '/super-admin/audit', adminSession, undefined, 403);
  await call('PATCH', '/super-admin/settings', adminSession, { platformFeeBps: 2000, revision:
    '2000-01-01T00:00:00.000000Z', reason: 'Staging role boundary verification' }, 403);
  await call('PATCH', '/super-admin/settings', adminSession, { autoSuspendThreshold: 1 }, 403);
  await call('GET', '/super-admin/settings', tutorSession, undefined, 403);
  await call('GET', '/super-admin/audit', learnerSession, undefined, 403);
  await call('GET', '/super-admin/settings', null, undefined, 401);
  results.push('SA-07/11/13/17/18-anonymous');

  step = 'login Super Admin using guarded staging credentials';
  const superSession = await login(call, superAccount);
  step = 'verify settings, sanitized audit and target checks';
  const settings = await call('GET', '/super-admin/settings', superSession, undefined, 200);
  assert.equal(settings.accountSafety.editable, false);
  assert.ok(Number.isInteger(settings.platformFeeBps) && settings.platformFeeBps >= 0 && settings.platformFeeBps <= 10000);
  await call('PATCH', '/super-admin/settings', superSession, { autoSuspendThreshold: 1 }, 400);
  const audit = await call('GET', '/super-admin/audit?limit=2', superSession, undefined, 200);
  assert.ok(Array.isArray(audit.items) && audit.items.length <= 2);
  assert.ok(audit.items.every(row => Object.keys(row).every(key => ['id','actorId','actorRole','action','entityType','entityId','correlationId','createdAt','result','before','after'].includes(key))));
  await call('PATCH', '/super-admin/audit', superSession, {}, 404);
  await call('DELETE', '/super-admin/audit', superSession, undefined, 404);
  await call('PATCH', `/super-admin/admins/${tutor.userId}/lock`, superSession, { reason: 'Staging role boundary verification' }, 403, 404);
  await call('GET', '/admin/users', superSession, undefined, 403);
  await call('GET', '/admin/finance', superSession, undefined, 403);
  const finance = await call('GET', '/admin/finance', adminSession, undefined, 200);
  assert.equal(finance.platformFeeBps, settings.platformFeeBps);
  const reconciliations = await call('GET', '/admin/finance/class-reconciliation?limit=2', adminSession, undefined, 200);
  assert.ok(reconciliations.data.every(row => row.platform_fee_bps_snapshot === null || Number.isInteger(row.platform_fee_bps_snapshot)));
  results.push(`Finance Staging HTTP queue returned ${reconciliations.data.length} rows`);
  step = 'verify frozen finance fee on a staging fixture with rolled-back queue entry';
  const classFixture = await one(`SELECT s.request_id,s.platform_fee_bps FROM tnm_private.class_fee_snapshots s
    JOIN tnm_private.class_financial_closeouts c USING(request_id)
    WHERE EXISTS (SELECT 1 FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id
      WHERE l.request_id=s.request_id AND t.user_id=$1)
      AND NOT EXISTS (SELECT 1 FROM tnm_private.class_settlement_worker_retries r WHERE r.request_id=s.request_id)
    ORDER BY s.request_id LIMIT 1`, [tutor.userId]);
  if (classFixture) {
    step = 'identify current Admin test session for reconciliation';
    const financeSessionId = sessionIdOf(adminSession);
    step = 'write isolated rollback fixture and verify its frozen fee';
    await db.query('BEGIN');
    await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [admin.userId]);
    await db.query(`INSERT INTO tnm_private.class_settlement_worker_retries(request_id,failure_count,reconciliation_required,last_sqlstate)
      VALUES($1,5,true,'TF006')`, [classFixture.request_id]);
    const { rows } = await db.query(`SELECT request_id,platform_fee_bps_snapshot FROM tnm_private.admin_class_reconciliation_with_fee(
      $1,$2,NULL,NULL,'desc',10,0)`, [admin.userId, financeSessionId]);
    const verified = rows.find(row => row.request_id === classFixture.request_id);
    assert.equal(verified?.platform_fee_bps_snapshot, classFixture.platform_fee_bps, 'Rolled-back reconciliation fee did not match the stored snapshot');
    step = 'verify rollback removed test reconciliation row';
    await db.query('ROLLBACK');
    assert.equal(await one('SELECT request_id FROM tnm_private.class_settlement_worker_retries WHERE request_id=$1', [classFixture.request_id]), undefined,
      'The temporary reconciliation entry survived rollback');
    results.push(`Finance Staging SQL read frozen ${classFixture.platform_fee_bps} bps in an isolated rollback fixture`);
  }
  results.push('SA-06/12/14/15 and Finance read-only');

  step = 'verify fee change and audit without committing shared settings';
  const actorArgs = [superAccount.userId, sessionIdOf(superSession)];
  const feeSnapshotHash = () => one(`SELECT md5(coalesce(string_agg(request_id::text||'='||platform_fee_bps::text,',' ORDER BY request_id),'')) AS hash
    FROM tnm_private.class_fee_snapshots`);
  const snapshotBefore = await feeSnapshotHash();
  const updateSql = 'SELECT tnm_private.super_admin_update_settings($1,$2,$3,$4,$5) AS data';
  const alternate = settings.platformFeeBps === 10000 ? 0 : settings.platformFeeBps + 1;
  const reason = `Staging rollback QA ${randomUUID()}`;
  await db.query("BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='20s'");
  await db.query("SELECT set_config('tnm.actor_user_id',$1,true)", [superAccount.userId]);
  const next = (await one(updateSql, [...actorArgs, alternate, settings.revision, reason])).data;
  assert.equal(next.platformFeeBps, alternate);
  assert.notEqual(next.revision, settings.revision);
  assert.deepEqual(await feeSnapshotHash(), snapshotBefore);
  await db.query('SAVEPOINT stale');
  await assert.rejects(db.query(updateSql, [...actorArgs, alternate, settings.revision, reason]), { code: 'PT409' });
  await db.query('ROLLBACK TO SAVEPOINT stale');
  const change = await one(`SELECT before_data,after_data FROM public.audit_logs WHERE actor_user_id=$1
    AND entity_type='platform_settings' ORDER BY created_at DESC,id DESC LIMIT 1`, [superAccount.userId]);
  assert.ok(change?.before_data && change?.after_data);
  assert.ok(JSON.stringify(change.before_data).includes(String(settings.platformFeeBps)));
  assert.ok(JSON.stringify(change.after_data).includes(String(alternate)));
  const rival = newClient();
  try {
    await rival.connect();
    await rival.query("BEGIN; SET LOCAL lock_timeout='350ms'");
    await rival.query("SELECT set_config('tnm.actor_user_id',$1,true)", [superAccount.userId]);
    await assert.rejects(rival.query(updateSql, [...actorArgs, alternate, settings.revision, reason]), { code: '55P03' });
  } finally {
    await rival.query('ROLLBACK').catch(() => {});
    await rival.end();
  }
  await db.query('ROLLBACK');
  const reread = await call('GET', '/super-admin/settings', superSession, undefined, 200);
  assert.equal(reread.revision, settings.revision);
  assert.equal(reread.platformFeeBps, settings.platformFeeBps);
  results.push('SA-08/09/10 SQL rollback, exact stale revision and real parallel row lock');

  if (provision) {
    step = 'two real HTTP writes with the same revision and unchanged fee';
    const concurrentInput = { platformFeeBps: settings.platformFeeBps, revision: settings.revision,
      reason: 'Staging concurrent revision QA with unchanged fee' };
    const concurrent = await Promise.all([1, 2].map(() => call('PATCH', '/super-admin/settings', superSession, concurrentInput, 200, 409)));
    const winner = concurrent.filter(item => item.platformFeeBps === settings.platformFeeBps);
    assert.equal(winner.length, 1);
    assert.notEqual(winner[0].revision, settings.revision);
    assert.equal(concurrent.filter(item => item.code === 'SYSTEM_SETTINGS_STALE_REVISION').length, 1);
    const filtered = await call('GET', `/super-admin/audit?actorId=${superAccount.userId}&actorRole=super_admin&entityType=platform_settings&action=super_admin.settings.platform_fee.update&limit=1`,
      superSession, undefined, 200);
    assert.equal(filtered.items[0].before.revision, settings.revision);
    assert.equal(filtered.items[0].after.revision, winner[0].revision);
    assert.deepEqual(await feeSnapshotHash(), snapshotBefore);
    results.push('SA-08/10 real HTTP confirmation, one audit and unchanged numerical fee');

    step = 'provision isolated Staging Admin fixture';
    const existing = await call('GET', '/super-admin/admins?limit=50', superSession, undefined, 200);
    assert.ok(existing.data.every(row => row.role === 'admin'));
    const created = await call('POST', '/super-admin/admins', superSession,
      { email: `tnm-admin-boundary-${randomUUID().slice(0, 18)}@example.com`,
        fullName: 'Staging Admin Boundary Test', password: `Q!a7${randomBytes(21).toString('base64url')}` }, 201);
    provisionedFixture = created.id;
    assert.equal(created.role, 'admin');
    step = 'verify lock and unlock on new fixture';
    const statusUrl = `/super-admin/admins/${provisionedFixture}`;
    const body = { reason: 'Staging Admin boundary fixture verification' };
    const locked = await call('PATCH', `${statusUrl}/lock`, superSession, body, 200);
    assert.equal(locked.status, 'suspended');
    const unlocked = await call('PATCH', `${statusUrl}/unlock`, superSession, body, 200);
    assert.equal(unlocked.status, 'active');
    await call('PATCH', `${statusUrl}/lock`, superSession, body, 200);
    results.push('SA-05 provision, lock, unlock and final suspended fixture');
  }
  step = 'verify revocation of the test Super Admin session';
  await call('POST', '/auth/logout', superSession, undefined, 204);
  await call('GET', '/super-admin/settings', superSession, undefined, 401);
  results.push('SA-18 revoked session');
  console.log(JSON.stringify({ project, at: new Date().toISOString(), results, provisionedFixture }, null, 2));
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(JSON.stringify({ project, step, error: error.code ?? error.name,
    httpStatus: error.message?.match(/ → (\d{3}(?: [A-Z_0-9]+)?)$/u)?.[1], results, provisionedFixture }));
  process.exitCode = 1;
} finally {
  await app?.close();
  await db.end();
}
