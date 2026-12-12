import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const mode = process.argv[2] ?? '--inspect';
const migrationsToApply = [
  ['20261207090000','auth_web_uid_selection'],
  ['20261207100000','auth_uid_password_storage'],
];
const prerequisites = ['20261111105513','20261112055342','20261129115000','20261129133000','20261129136000'];
const expectedArg = process.argv.find(value => value.startsWith('--expect-conflicts='));
const expected = expectedArg?.slice('--expect-conflicts='.length);
const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8').replaceAll('\r\n','\n');
const sqlBody = (sql) => {
  assert.match(sql, /^BEGIN;\n/);
  assert.match(sql.trimEnd(), /\nCOMMIT;$/);
  const body = sql.replace(/^BEGIN;\n/, '').trimEnd().replace(/\nCOMMIT;$/, '');
  assert.doesNotMatch(body, /^(?:COMMIT|ROLLBACK);/im);
  return body;
};
const ambiguityCount = `SELECT count(*)::int AS count FROM (
  SELECT u.auth_user_id FROM public.users u JOIN tnm_private.account_auth_state s ON s.account_id=u.id
  WHERE u.role IN ('learner','tutor') GROUP BY u.auth_user_id HAVING count(DISTINCT s.password_record)>1
) legacy`;
let step = 'configure';
let db;
try {
  assert.ok(['--inspect','--preflight','--apply'].includes(mode));
  if (mode === '--apply') assert.match(expected ?? '', /^(0|[1-9][0-9]*)$/);
  const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
  const migrationDsn = process.env.TNM_STAGING_MIGRATION_DATABASE_URL ?? config.TNM_STAGING_MIGRATION_DATABASE_URL;
  if (mode !== '--inspect' && !migrationDsn) throw new Error('STAGING_MIGRATION_ROLE_REQUIRED');
  const target = new URL(migrationDsn ?? config.TNM_STAGING_RUNTIME_DATABASE_URL);
  assert.ok(['postgresql:','postgres:'].includes(target.protocol));
  assert.ok((mode === '--inspect' ? [`postgres.${project}`, `tnm_backend.${project}`] : [`postgres.${project}`]).includes(target.username));
  assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
  assert.ok((mode === '--inspect' ? ['5432','6543'] : ['5432']).includes(target.port || '5432'));
  assert.equal(target.pathname, '/postgres');
  assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
  assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));
  db = new pg.Client({ connectionString: target.href, connectionTimeoutMillis: 10000, application_name: 'tnm-uid-auth-staging' });
  step = 'connect';
  await db.connect();
  step = 'inspect migration history';
  await db.query(mode === '--inspect' ? 'BEGIN READ ONLY' : 'BEGIN');
  const one = async (sql, parameters) => (await db.query(sql, parameters)).rows[0];
  const { rows: [access] } = await db.query(`SELECT current_user = 'postgres' AS migration_role,
    to_regclass('tnm_private.account_auth_state') IS NOT NULL AS role_auth_state,
    to_regclass('tnm_private.auth_uid_passwords') IS NOT NULL AS uid_credentials`);
  if (mode === '--inspect') {
    const legacyConflicts = access.migration_role && access.role_auth_state ? (await one(ambiguityCount)).count : undefined;
    await db.query('ROLLBACK');
    console.log(JSON.stringify({ project, mode, state: access, legacyConflicts }));
  } else {
    assert.equal(access.migration_role, true);
    await db.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='40s'; LOCK TABLE supabase_migrations.schema_migrations IN SHARE ROW EXCLUSIVE MODE");
    const { count: present } = await one(`SELECT count(*)::int AS count FROM supabase_migrations.schema_migrations WHERE version=ANY($1::text[])`, [prerequisites]);
    assert.equal(present, prerequisites.length);
    await db.query('LOCK TABLE tnm_private.account_auth_state IN SHARE ROW EXCLUSIVE MODE');
    const counts = `SELECT (SELECT count(*)::int FROM public.users) AS accounts,
      (SELECT count(*)::int FROM tnm_private.account_login_grants) AS grants`;
    const before = await one(counts);
    const { count } = await one(ambiguityCount);
    if (mode === '--apply') assert.equal(count, Number(expected));
    const applied = [];
    let clearedLegacy = false;
    for (const [version,name] of migrationsToApply) {
      step = version;
      const sql = read(`../../../supabase/migrations/${version}_${name}.sql`);
      const prior = await one('SELECT name FROM supabase_migrations.schema_migrations WHERE version=$1', [version]);
      if (prior) { assert.equal(prior.name, name); continue; }
      if (name === 'auth_uid_password_storage' && count > 0) {
        await db.query("SELECT set_config('tnm.auth_staging_cleanup_ref',$1,true)", [project]);
        await db.query(read('./auth-web-uid-staging-cleanup.sql'));
        const cleared = await one(`SELECT count(*)::int AS count FROM legacy_uid_password_reset t
          JOIN auth.users a ON a.id=t.auth_user_id WHERE a.encrypted_password IS NULL
          AND NOT EXISTS(SELECT 1 FROM public.app_session_bindings b WHERE b.auth_user_id=t.auth_user_id AND b.revoked_at IS NULL)`);
        assert.equal(cleared.count, count);
        clearedLegacy = true;
      }
      await db.query(sqlBody(sql));
      if (mode === '--apply') await db.query(`INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
        VALUES($1,$2,ARRAY[$3]::text[])`, [version,name,sql]);
      applied.push(version);
    }
    step = 'verify UID storage';
    assert.equal((await one(ambiguityCount)).count, 0);
    const final = await one(`SELECT
      to_regclass('tnm_private.auth_uid_passwords') IS NOT NULL AS uid_credentials,
      NOT has_table_privilege('tnm_backend','tnm_private.auth_uid_passwords','SELECT') AS credentials_private,
      NOT EXISTS(SELECT 1 FROM tnm_private.account_auth_state s JOIN public.users u ON u.id=s.account_id
        WHERE u.role IN ('learner','tutor') AND s.password_record IS NOT NULL) AS role_passwords_empty`);
    assert.deepEqual(final, { uid_credentials: true, credentials_private: true, role_passwords_empty: true });
    assert.deepEqual(await one(counts), before);
    if (clearedLegacy) assert.equal((await one(`SELECT NOT EXISTS(
      SELECT 1 FROM legacy_uid_password_reset c JOIN tnm_private.auth_uid_passwords p USING(auth_user_id)
    ) AS cleared`)).cleared, true);
    await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
    console.log(JSON.stringify({ project, mode, legacyConflictUids: count, applied, rolledBack: mode === '--preflight', state: final }));
  }
} catch (error) {
  await db?.query('ROLLBACK').catch(() => {});
  console.error(JSON.stringify({ project, mode, step, code: error.code ?? (/^[A-Z_]+$/.test(error.message) ? error.message : error.name) }));
  process.exitCode = 1;
} finally {
  await db?.end().catch(() => {});
}
