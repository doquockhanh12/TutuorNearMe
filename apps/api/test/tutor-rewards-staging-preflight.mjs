import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const versions = [
  '20261130100000_official_tutor_rank_periods.sql',
  '20261130101000_tutor_rewards_qualified_weeks_pool.sql',
  '20261130102000_tutor_rewards_v2_policy_math.sql',
  '20261130102400_tutor_rewards_v2_storage.sql',
  '20261130102500_tutor_rewards_v2_sandbox_ledger.sql',
  '20261130102600_tutor_rewards_v2_runtime.sql',
  '20261130102700_tutor_rewards_v2_api.sql',
  '20261130102800_tutor_rewards_worker_failure_backoff.sql',
];
const mode = process.argv[2] ?? '--preflight';
assert.ok(['--preflight', '--apply', '--verify-applied'].includes(mode));
const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = config.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, `postgres.${project}`);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));

const migrationDir = new URL('../../../supabase/migrations/', import.meta.url);
const migrations = versions.map(file => {
  const sql = readFileSync(new URL(file, migrationDir), 'utf8').replaceAll('\r\n', '\n').trim();
  const begin = /^((?:--[^\n]*\n|\s)*)BEGIN;\s*/i;
  assert.equal(begin.test(sql), /\sCOMMIT;$/i.test(sql), file);
  const body = sql.replace(begin, '$1').replace(/\sCOMMIT;$/i, '');
  assert.ok(!/^(?:COMMIT|ROLLBACK)\s*;/im.test(body), file);
  return { version: file.slice(0, 14), file, sql, body, sha256: createHash('sha256').update(sql).digest('hex') };
});

const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 10_000,
  application_name: 'tnm-tutor-rewards-staging-preflight' });
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const history = async () => (await db.query(`SELECT version, name, statements FROM supabase_migrations.schema_migrations
  WHERE version = ANY($1::text[]) ORDER BY version`, [migrations.map(x => x.version)])).rows;
function verifyHistoryPrefix(recorded) {
  for (const [i, row] of recorded.entries()) {
    const migration = migrations[i];
    assert.equal(row.version, migration.version);
    assert.equal(row.name, migration.file.slice(15, -4));
    assert.ok(row.statements.some(statement => [migration.body, migration.sql].includes(statement.replaceAll('\r\n', '\n').trim())), migration.file);
  }
}
const schemaExists = () => one("SELECT to_regclass('tnm_private.tutor_rewards_cycles') IS NOT NULL AS present");
const state = () => one(`SELECT (SELECT count(*)::int FROM tnm_private.tutor_rank_history) AS rank_events,
  (SELECT count(*)::int FROM tnm_private.tutor_rewards_cycles) AS cycles,
  (SELECT count(*)::int FROM tnm_private.tutor_rewards_sandbox_policy) AS sandbox_policies,
  (SELECT count(*)::int FROM public.ledger_transactions WHERE transaction_type='tutor_reward_sandbox_allocation') AS reward_transactions`);

async function verifyConcurrentTutorLock() {
  const tutor = await one(`SELECT u.id FROM public.users u JOIN tnm_private.wallet_sandbox_users w ON w.user_id=u.id
    WHERE u.role='tutor' AND u.status='active' AND (coalesce(u.email,'') ~* '(tnm-attendance|fixture|staging|codex|test)'
      OR coalesce(u.display_name,'') ~* '(fixture|staging|codex|test)') ORDER BY u.id LIMIT 1`);
  assert.ok(tutor, 'No explicitly marked Staging Tutor fixture is allowlisted');
  const client = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 10_000,
    application_name: 'tnm-tutor-rewards-staging-lock-check' });
  const lock = 'SELECT tnm_private.tutor_rewards_lock($1,\'tutor_of_the_year_reward\')';
  try {
    await client.connect();
    await db.query('BEGIN');
    const a = await one('SELECT pg_backend_pid() pid');
    await db.query(lock, [tutor.id]);
    await client.query("BEGIN; SET LOCAL lock_timeout='300ms'");
    const b = (await client.query('SELECT pg_backend_pid() pid')).rows[0];
    await assert.rejects(client.query(lock, [tutor.id]), { code: '55P03' });
    await client.query('ROLLBACK');
    await db.query('ROLLBACK');
    await client.query("BEGIN; SET LOCAL lock_timeout='300ms'");
    await client.query(lock, [tutor.id]);
    const reserve = (await client.query(`SELECT tnm_private.tutor_rewards_reserve($1,'tutor_of_the_year_reward',$2) AS reserved`,
      [tutor.id, '26f382b8-6335-48b7-8a9c-30199479dc41'])).rows[0];
    assert.equal(reserve.reserved, null);
    await client.query('ROLLBACK');
    return { distinctPostgresSessions: a.pid !== b.pid, concurrentLockTimeout: '55P03', retryAfterRelease: 'passed',
      insufficientHistory: 'no reservation', rolledBack: true };
  } finally {
    await db.query('ROLLBACK').catch(() => {});
    await client.query('ROLLBACK').catch(() => {});
    await client.end();
  }
}

let inTransaction = false;
let step = 'connect';
let pending = [];
try {
  await db.connect();
  if (mode !== '--verify-applied') {
    step = 'check exact baseline';
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='25s'");
    inTransaction = true;
    if (mode === '--apply') await db.query('LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE');
    const recorded = await history();
    verifyHistoryPrefix(recorded);
    assert.equal((await schemaExists()).present, recorded.some(row => row.version === '20261130102400'));
    pending = migrations.slice(recorded.length);
    for (const migration of pending) {
      step = migration.file;
      await db.query(migration.body);
      if (mode === '--apply') await db.query(`INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
        VALUES ($1,$2,ARRAY[$3]::text[])`, [migration.version, migration.file.slice(15, -4), migration.sql]);
    }
    if (mode === '--preflight') {
      step = 'validate deferred PL/pgSQL bodies';
      await db.query('CREATE EXTENSION IF NOT EXISTS plpgsql_check WITH SCHEMA extensions');
      const errors = (await db.query(`SELECT p.proname AS function, e.lineno, e.sqlstate, e.message
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
        CROSS JOIN LATERAL extensions.plpgsql_check_function_tb(p.oid::regprocedure,fatal_errors=>false) e
        WHERE n.nspname='tnm_private' AND l.lanname='plpgsql' AND p.prorettype<>'trigger'::regtype
          AND (p.proname LIKE 'tutor_rewards_%' OR p.proname IN ('tutor_rank_projection_impl','tutor_class_evaluate_impl'))
          AND e.level='error' ORDER BY p.proname,e.lineno`)).rows;
      assert.equal(errors.length, 0, JSON.stringify(errors));
    }
  } else {
    step = 'compare recorded migrations';
    const recorded = await history();
    assert.equal(recorded.length, migrations.length);
    verifyHistoryPrefix(recorded);
    await db.query("BEGIN READ ONLY; SET LOCAL statement_timeout='20s'");
    inTransaction = true;
  }

  step = 'verify gate and segregation';
  const status = await state();
  if (mode !== '--verify-applied') assert.deepEqual([status.cycles, status.sandbox_policies, status.reward_transactions], [0, 0, 0]);
  const acl = await one(`SELECT bool_and(c.relrowsecurity) AS row_level_security, count(*)::int AS tables,
    bool_and(NOT has_table_privilege('authenticated',c.oid,'SELECT') AND NOT has_table_privilege('anon',c.oid,'SELECT')
      AND NOT has_table_privilege('tnm_backend',c.oid,'SELECT')) AS private_tables
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='tnm_private' AND c.relkind='r' AND c.relname LIKE 'tutor_rewards_%'`);
  assert.ok(acl.tables >= 10 && acl.row_level_security && acl.private_tables);
  const ledger = await one(`SELECT count(*)::int as settlements,
    count(*) FILTER (WHERE tnm_private.tutor_rank_fee_evidence(s.request_id,s.tutor_user_id) IS NOT NULL)::int as verified_fees
    FROM tnm_private.class_financial_settlements s`);
  await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  inTransaction = false;
  if (mode === '--preflight') {
    step = 'verify rollback';
    const recorded = await history();
    verifyHistoryPrefix(recorded);
    assert.equal(recorded.length, migrations.length - pending.length);
    assert.equal((await schemaExists()).present, recorded.some(row => row.version === '20261130102400'));
  }
  let concurrency;
  if (mode === '--verify-applied') {
    step = 'verify real concurrent Postgres connections on a marked fixture';
    concurrency = await verifyConcurrentTutorLock();
    assert.equal(concurrency.distinctPostgresSessions, true);
  }
  console.log(JSON.stringify({ project, mode, at: new Date().toISOString(), pendingAtStart: pending.map(({ version }) => version),
    migrations: migrations.map(({ file, sha256 }) => ({ file, sha256 })), status, acl, ledger, concurrency }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ project, mode, step, code: error.code ?? error.name,
    message: step === 'connect' ? 'Staging connection failed' : error.message }));
  process.exitCode = 1;
} finally {
  if (inTransaction) await db.query('ROLLBACK').catch(() => {});
  await db.end();
}
