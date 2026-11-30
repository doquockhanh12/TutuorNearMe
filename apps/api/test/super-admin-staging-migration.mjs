import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const finance = process.argv.includes('--finance-snapshot');
const name = finance ? 'admin_finance_fee_snapshot_read' : 'admin_super_admin_boundaries';
const version = finance ? '20261201090100' : '20261201090000';
const mode = process.argv[2] ?? '--preflight';
assert.ok(['--preflight', '--apply', '--verify'].includes(mode));
const env = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = env.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, `postgres.${project}`);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));
const sql = readFileSync(new URL(`../../../supabase/migrations/${version}_${name}.sql`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim();
const opening = /^((?:--[^\n]*\n|\s)*)BEGIN;\s*/i;
assert.equal(opening.test(sql), /\sCOMMIT;$/i.test(sql));
const body = sql.replace(opening, '$1').replace(/\sCOMMIT;$/i, '');
assert.ok(!/^(?:COMMIT|ROLLBACK)\s*;/im.test(body));

const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 10000, application_name: 'tnm-super-admin-boundary-check' });
const one = async (query, args) => (await db.query(query, args)).rows[0];
const history = () => one('SELECT name, statements FROM supabase_migrations.schema_migrations WHERE version=$1', [version]);
const state = () => one(`SELECT
  (SELECT jsonb_build_object('value',value,'updatedAt',updated_at,'updatedBy',updated_by) FROM public.platform_settings WHERE key='platform_fee_bps') AS fee,
  (SELECT count(*)::int FROM tnm_private.class_fee_snapshots) AS fee_snapshots,
  (SELECT count(*)::int FROM tnm_private.class_financial_settlements) AS class_settlements,
  (SELECT count(*)::int FROM public.ledger_transactions WHERE status='posted') AS posted_transactions`);

let step = 'connect';
try {
  await db.connect();
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='25s'");
  if (mode === '--apply') await db.query('LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE');
  step = 'check migration history';
  const recorded = await history();
  if (mode === '--verify') {
    assert.equal(recorded?.name, name);
    assert.ok(recorded.statements.some(s => s.replaceAll('\r\n', '\n').trim() === sql));
  } else {
    assert.equal(recorded, undefined);
    const baseline = await one('SELECT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=$1) AS known',
      [finance ? '20261201090000' : '20261130102800']);
    assert.ok(baseline.known);
  }

  const before = await state();
  if (mode !== '--verify') {
    step = 'apply exact scoped SQL';
    await db.query(body);
  }
  if (mode === '--preflight') {
    step = 'analyze PL/pgSQL functions';
    await db.query('CREATE EXTENSION IF NOT EXISTS plpgsql_check WITH SCHEMA extensions');
    const errors = (await db.query(`SELECT p.proname,e.lineno,e.message FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
      CROSS JOIN LATERAL extensions.plpgsql_check_function_tb(p.oid::regprocedure,fatal_errors=>false) e
      WHERE n.nspname='tnm_private' AND l.lanname='plpgsql' AND p.prorettype<>'trigger'::regtype
        AND p.proname IN ('super_admin_get_settings','super_admin_update_settings','super_admin_list_audit',
          'admin_audit_history','admin_set_user_status') AND e.level='error'`)).rows;
    assert.deepEqual(errors, []);
  }
  step = 'compare unchanged fee, snapshot and Ledger state';
  const after = await state();
  assert.deepEqual(after, before);
  const grants = await one(`SELECT count(*)::int AS functions,
    bool_and(has_function_privilege('tnm_backend',p.oid,'EXECUTE')) AS backend,
    bool_and(NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')) AS private
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tnm_private'
      AND p.proname=ANY($1::text[])`, [finance ? ['admin_class_reconciliation_with_fee'] :
    ['super_admin_get_settings','super_admin_update_settings','super_admin_list_audit']]);
  assert.deepEqual(grants, { functions: finance ? 1 : 3, backend: true, private: true });
  if (mode === '--apply') {
    step = 'record exact migration';
    await db.query(`INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES($1,$2,ARRAY[$3]::text[])`, [version, name, sql]);
  }
  await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ project, version, mode, at: new Date().toISOString(),
    sha256: createHash('sha256').update(sql).digest('hex'), deployed: mode !== '--preflight',
    platformFeeBps: after.fee.value, feeSnapshots: after.fee_snapshots, classSettlements: after.class_settlements,
    postedTransactions: after.posted_transactions, grants }));
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(JSON.stringify({ mode, step, code: error.code ?? error.name, message: step === 'connect' ? undefined : error.message }));
  process.exitCode = 1;
} finally {
  await db.end();
}
