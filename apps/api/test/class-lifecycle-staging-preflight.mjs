import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

// Run the reviewed migrations inside a transaction and always roll it back.
// After publication, --verify runs only the catalog, accounting and history checks.
const verify = process.argv[2] === '--verify';
assert.ok(process.argv.length === 2 || (verify && process.argv.length === 3));
const project = 'gxplhjprdiomwdrmjwge';
const files = [
  ['20261127044121_school_catalog.sql', 'f83b1b333ffb681b9e288abcac29cdaed1701bec'],
  ['20261127092254_scheduling_feasible_incumbent.sql', '39d46ee0cda92aa9bd16784a9b414d2b168afb0a'],
  ['20261127092623_exact_vnd_ledger.sql', '7109390dfe3850a3862001128c007797d6805c5b'],
];
const migrations = files.map(([file, hash]) => {
  const sql = readFileSync(new URL('../../../supabase/migrations/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha1').update('blob ' + Buffer.byteLength(sql) + '\0').update(sql).digest('hex'), hash);
  const body = sql.trim().replace(/^BEGIN;\s*/i, '').replace(/\s*COMMIT;$/i, '');
  assert.ok(!/^(?:COMMIT|ROLLBACK)\s*;/im.test(body));
  return { version: file.slice(0, 14), body };
});
const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = config.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, 'postgres.' + project);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(k => ['sslrootcert', 'sslmode'].includes(k)));
const client = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 12000, application_name: 'class-lifecycle-preflight' });
const report = { project, mode: verify ? 'verify' : 'rollback', checks: [] };
let step = 'connect';
const row = async (sql, params) => (await client.query(sql, params)).rows[0];
async function check(label, fn) {
  step = label;
  const evidence = await fn();
  report.checks.push({ label, evidence });
}
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query("SET LOCAL lock_timeout = '4s'");
  await client.query("SET LOCAL statement_timeout = '30s'");
  await check('migration history', async () => {
    const versions = migrations.map(m => m.version);
    const found = (await client.query('SELECT version FROM supabase_migrations.schema_migrations WHERE version = ANY($1::text[]) ORDER BY version', [versions])).rows.map(r => r.version);
    assert.deepEqual(found, verify ? versions : []);
    return found;
  });
  const fingerprint = () => row(`SELECT count(*)::int AS entries, coalesce(sum(amount_minor),0)::text AS net,
    md5(coalesce(string_agg(md5(concat_ws('|',id::text,transaction_id::text,financial_account_id::text,amount_minor::text)),'' ORDER BY id),'')) AS checksum FROM public.ledger_entries`);
  const before = await fingerprint();
  if (!verify) for (const migration of migrations) {
    await check('execute ' + migration.version, async () => {
      await client.query(migration.body);
      return 'transaction open';
    });
  }
  await check('legacy ledger fingerprint preserved', async () => {
    const after = await fingerprint();
    assert.deepEqual(after, before);
    const exact = await row('SELECT count(*) FILTER (WHERE fraction_hundredths=0 AND amount_exact=amount_minor)::int AS historical_whole_rows FROM public.ledger_entries');
    if (!verify) assert.equal(exact.historical_whole_rows, before.entries);
    return { ...after, ...exact };
  });
  await check('posted exact double-entry and owner available balance', async () => {
    const observed = await row(`SELECT
      (SELECT count(*)::int FROM (SELECT t.id FROM public.ledger_transactions t LEFT JOIN public.ledger_entries e ON e.transaction_id=t.id WHERE t.status='posted' GROUP BY t.id HAVING count(e.id)<2 OR sum(e.amount_exact)<>0) invalid) AS unbalanced,
      (SELECT count(*)::int FROM public.financial_account_balances WHERE account_type='user_available' AND balance_exact<0) AS negative`);
    assert.deepEqual(observed, { unbalanced: 0, negative: 0 });
    return observed;
  });
  await check('catalog and scheduling privileges', async () => {
    const observed = await row(`SELECT
      NOT has_table_privilege('authenticated','tnm_private.school_catalog','SELECT') AS private_catalog,
      NOT has_table_privilege('tnm_backend','tnm_private.school_catalog','UPDATE') AS no_direct_catalog_edit,
      has_function_privilege('tnm_backend','tnm_private.complete_scheduling_batch(uuid,uuid,jsonb)','EXECUTE') AS worker_exec,
      NOT has_function_privilege('anon','tnm_private.complete_scheduling_batch(uuid,uuid,jsonb)','EXECUTE') AS no_anon_exec,
      NOT has_function_privilege('authenticated','tnm_private.complete_scheduling_batch(uuid,uuid,jsonb)','EXECUTE') AS no_client_exec`);
    assert.ok(Object.values(observed).every(v => v === true));
    return observed;
  });
  await check('precision boundaries on temporary copy of actual column contracts', async () => {
    await client.query('CREATE TEMP TABLE ledger_precision_test (LIKE public.ledger_entries INCLUDING CONSTRAINTS INCLUDING GENERATED INCLUDING DEFAULTS) ON COMMIT DROP');
    const write = (whole, fraction) => row(`INSERT INTO ledger_precision_test(transaction_id,financial_account_id,amount_minor,fraction_hundredths)
      VALUES(gen_random_uuid(),gen_random_uuid(),$1,$2) RETURNING amount_exact::text AS exact`, [whole, fraction]);
    assert.equal((await write('0', 50)).exact, '0.50');
    assert.equal((await write('0', -50)).exact, '-0.50');
    assert.equal((await write('-9223372036854775808', -99)).exact, '-9223372036854775808.99');
    for (const [whole, fraction] of [['0', 0], ['1', -1], ['0', 100]]) {
      await client.query('SAVEPOINT bad_input');
      await assert.rejects(write(whole, fraction), e => e.code === '23514');
      await client.query('ROLLBACK TO SAVEPOINT bad_input');
    }
    return '3 exact representations and 3 rejected inputs';
  });
  await client.query('ROLLBACK');
  await check('final remote schema state', async () => {
    const actual = await row("SELECT to_regclass('tnm_private.school_catalog') IS NOT NULL AS installed");
    assert.equal(actual.installed, verify);
    return actual;
  });
  report.status = 'PASS';
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  report.status = 'FAIL';
  report.failedCheck = step;
  report.code = error.code ?? error.name;
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
  console.log(JSON.stringify(report, null, 2));
}
