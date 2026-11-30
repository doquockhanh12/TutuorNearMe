import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const mode = process.argv[2] ?? '--preflight';
assert.ok(['--preflight', '--apply', '--verify'].includes(mode));
const [version, name, required] = process.argv.includes('--cleanup-signal')
  ? ['20261201102000', 'homework_cleanup_overdue_signal', ['20261201100000', '20261201101500']]
  : process.argv.includes('--unknown-receipt')
    ? ['20261201101500', 'homework_unknown_storage_receipt', ['20261201100000']]
    : ['20261201100000', 'homework_submission_lifecycle', ['20261130090000','20261130091000','20261130092000','20261130093000']];
const sql = readFileSync(new URL(`../../../supabase/migrations/${version}_${name}.sql`, import.meta.url), 'utf8').replaceAll('\r\n', '\n').trim();
const opening = /^((?:--[^\n]*\n|\s)*)BEGIN;\s*/i;
assert.equal(opening.test(sql), /\sCOMMIT;$/i.test(sql));
const body = sql.replace(opening, '$1').replace(/\sCOMMIT;$/i, '');
assert.ok(!/^(?:COMMIT|ROLLBACK)\s*;/im.test(body));

const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = config.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, `postgres.${project}`);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));

const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 10000, application_name: 'tnm-homework-staging-migration' });
const one = async (query, args) => (await db.query(query, args)).rows[0];
const history = () => one('SELECT name,statements FROM supabase_migrations.schema_migrations WHERE version=$1', [version]);
const state = () => one(`SELECT
  (SELECT count(*)::int FROM public.homework_submissions) AS submissions,
  (SELECT count(*)::int FROM tnm_private.homework_submission_grades) AS grade_revisions,
  (SELECT count(*)::int FROM tnm_private.class_financial_settlements) AS settled_classes,
  (SELECT count(*)::int FROM public.ledger_transactions WHERE status='posted') AS posted_transactions,
  (SELECT md5(coalesce(string_agg(md5(concat_ws('|',id,lesson_id,learner_id,assignment_id,submitted_at,ready_at,sha256,storage_key)),'' ORDER BY id),''))
    FROM public.homework_submissions) AS prior_submission_checksum`);

let step = 'connect';
try {
  await db.connect();
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='25s'");
  if (mode === '--apply') await db.query('LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE');
  step = 'verify migration history';
  const recorded = await history();
  if (mode === '--verify') {
    assert.equal(recorded?.name, name);
    assert.ok(recorded.statements.some(statement => statement.replaceAll('\r\n', '\n').trim() === sql));
  } else {
    assert.equal(recorded, undefined);
    const prerequisite = await one('SELECT count(*)::int AS matches FROM supabase_migrations.schema_migrations WHERE version=ANY($1::text[])', [required]);
    assert.equal(prerequisite.matches, required.length);
  }
  const before = await state();
  if (mode !== '--verify') {
    step = 'apply exact homework migration';
    await db.query(body);
  }
  if (mode === '--preflight') {
    step = 'lint deferred SQL statements';
    await db.query('CREATE EXTENSION IF NOT EXISTS plpgsql_check WITH SCHEMA extensions');
    const findings = (await db.query(`SELECT p.proname AS function,e.lineno,e.sqlstate,e.message FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
      CROSS JOIN LATERAL extensions.plpgsql_check_function_tb(p.oid::regprocedure,fatal_errors=>false) e
      WHERE n.nspname='tnm_private' AND l.lanname='plpgsql' AND p.prorettype<>'trigger'::regtype
        AND (p.proname LIKE 'homework_%' OR p.proname='lesson_material_command') AND e.level='error'
      ORDER BY p.proname,e.lineno`)).rows;
    assert.deepEqual(findings, []);
  }
  step = 'check content preservation and private RPC grant';
  const after = await state();
  assert.deepEqual(after, before);
  const grants = await one(`SELECT has_function_privilege('tnm_backend',p.oid,'EXECUTE') AS backend,
    NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE') AS private
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='tnm_private' AND p.proname='homework_submission_command'`);
  assert.deepEqual(grants, { backend: true, private: true });
  const cleanupSignal = name === 'homework_cleanup_overdue_signal' ? await one(`SELECT
    tnm_private.homework_storage_cleanup_overdue() AS overdue,
    has_function_privilege('tnm_backend','tnm_private.homework_storage_cleanup_overdue()','EXECUTE') AS backend,
    NOT has_function_privilege('authenticated','tnm_private.homework_storage_cleanup_overdue()','EXECUTE') AS private`) : undefined;
  if (cleanupSignal) assert.ok(cleanupSignal.backend && cleanupSignal.private && typeof cleanupSignal.overdue === 'boolean');
  if (mode === '--apply') {
    step = 'record exact homework migration';
    await db.query('INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES($1,$2,ARRAY[$3]::text[])', [version, name, sql]);
  }
  await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  if (mode === '--preflight') assert.equal(await history(), undefined);
  console.log(JSON.stringify({ project, mode, version, sha256: createHash('sha256').update(sql).digest('hex'),
    at: new Date().toISOString(), state: after, grants, cleanupSignal }, null, 2));
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(JSON.stringify({ project, mode, step, code: error.code ?? error.name, message: step === 'connect' ? undefined : error.message }));
  process.exitCode = 1;
} finally {
  await db.end();
}
