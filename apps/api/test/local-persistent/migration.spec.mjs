import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Pool } from 'pg';
import { assertResources, readEnvironment, contextFromEnvironment, pool, names } from './runtime.mjs';

// The only DROP target is a fresh random probe created by this invocation.
const env = readEnvironment(); assertResources(env);
const ctx = contextFromEnvironment(env), source = pool(ctx);
const probeName = `tnm_persistent_probe_${randomUUID().replaceAll('-', '')}`;
const docker = (args, input) => execFileSync('docker', args, { input, env: { ...process.env, PGPASSWORD: env.databasePassword },
  stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, windowsHide: true });
let created = false, probe;
try {
  const marker = (await source.query('SELECT environment_id,secret FROM local_test_control.environment')).rows;
  assert.equal(marker[0].environment_id, ctx.environmentId); assert.equal(marker[0].secret, ctx.markerSecret);
  await source.query(`CREATE DATABASE ${probeName} OWNER postgres`); created = true;
  const dump = docker(['exec', '-e', 'PGPASSWORD', names.db, 'pg_dump', '-h', '127.0.0.1', '-U', 'supabase_admin', '-Fc', ctx.dbName]);
  docker(['exec', '-i', '-e', 'PGPASSWORD', names.db, 'pg_restore', '-h', '127.0.0.1', '-U', 'supabase_admin', '--exit-on-error', '-d', probeName], dump);
  const url = new URL(ctx.adminDatabaseUrl); url.pathname = `/${probeName}`;
  probe = new Pool({ connectionString: url.href, max: 1 });
  const client = await probe.connect();
  try {
    const old = (await client.query("SELECT pg_get_functiondef('public.validate_class_post_dependent_owner_v3()'::regprocedure) AS definition")).rows[0].definition;
    const migration = readFileSync(new URL('../../../../supabase/migrations/20261015104911_persistent_fixture_guard_short_circuit.sql', import.meta.url), 'utf8');
    await assert.rejects(client.query(migration.replace(/COMMIT;\s*$/, 'SELECT 1/0; COMMIT;')), error => error.code === '22012');
    await client.query('ROLLBACK');
    assert.equal((await client.query("SELECT pg_get_functiondef('public.validate_class_post_dependent_owner_v3()'::regprocedure) AS definition")).rows[0].definition, old);
    await client.query(`CREATE TEMP TABLE guard_probe (LIKE public.class_posts INCLUDING DEFAULTS);
      CREATE TRIGGER guard_probe BEFORE INSERT ON guard_probe FOR EACH ROW EXECUTE FUNCTION public.validate_class_post_dependent_owner_v3();
      GRANT INSERT ON guard_probe TO tnm_backend; SET plan_cache_mode=force_generic_plan; SET ROLE tnm_backend`);
    const insert = 'INSERT INTO guard_probe SELECT * FROM public.class_posts WHERE dependent_id IS NULL LIMIT 1';
    const alreadyFixed = /IF NEW\.dependent_id IS NOT NULL THEN/i.test(old);
    if (!alreadyFixed) await assert.rejects(client.query(insert), error => error.code === '42501');
    await client.query('RESET ROLE');
    const grants = (await client.query("SELECT has_table_privilege('tnm_backend','public.guardian_relationships','SELECT') AS allowed")).rows[0];
    assert.equal(grants.allowed, false);
    await client.query(migration);
    await client.query('SET ROLE tnm_backend');
    for (let i = 0; i < 15; i++) assert.equal((await client.query(insert)).rowCount, 1);
    await client.query('RESET ROLE');
    assert.deepEqual((await client.query("SELECT has_table_privilege('tnm_backend','public.guardian_relationships','SELECT') AS allowed")).rows[0], grants);
    await assert.rejects(client.query(`INSERT INTO guard_probe SELECT (jsonb_populate_record(NULL::public.class_posts,
      to_jsonb(c)||jsonb_build_object('dependent_id',$1::text))).* FROM public.class_posts c LIMIT 1`, [randomUUID()]), /must belong to an active dependent/);
    const result = { status: 'PASS', disposableClone: true, lateFailureRollback: 'PASS',
      oldGenericPlanPermissionFailure: alreadyFixed ? 'ALREADY FIXED in source; regression exercised below' : 'REPRODUCED SQLSTATE42501',
      restrictedRoleInserts: 15, guardianReadGrant: false, invalidDependentRejected: true };
    writeFileSync(`${ctx.artifactDir}/migration-results.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { client.release(); }
} finally {
  await probe?.end();
  if (created) {
    assert.match(probeName, /^tnm_persistent_probe_[a-f0-9]{32}$/); assert.notEqual(probeName, ctx.dbName);
    await source.query(`DROP DATABASE ${probeName}`);
  }
  await source.end();
}
