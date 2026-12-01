import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const mode = process.argv[2] ?? '--preflight';
assert.ok(['--preflight', '--check', '--apply', '--verify'].includes(mode));
const { TNM_STAGING_MIGRATION_DATABASE_URL: dsn } = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const target = new URL(dsn);
assert.equal(target.username, `postgres.${project}`);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));

const migrations = [['20261202090000', 'learning_file_security_boundaries'], ['20261202090100', 'learning_file_infection_fence'],
  ['20261202090200', 'learning_file_fixture_rpc_fence'], ['20261202090300', 'learning_material_cleanup_claim'],
  ['20261202090400', 'learning_material_cleanup_sweep_guard'], ['20261202090500', 'learning_file_workflow_approval'],
  ['20261202090600', 'learning_file_block_cleanup'], ['20261202090700', 'homework_historical_storage_readback']];
const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 12_000, statement_timeout: 30_000,
  application_name: 'tnm-security-v1-stage-migration' });
try {
  await db.connect();
  const write = mode === '--apply' || mode === '--check';
  await db.query(write ? 'BEGIN' : 'BEGIN READ ONLY');
  if (write) await db.query('SET LOCAL lock_timeout = \'5s\'');
  const prerequisite = await db.query('SELECT version FROM supabase_migrations.schema_migrations WHERE version = ANY($1::text[])',
    [['20261201100000', '20261201101500', '20261201102000']]);
  assert.equal(prerequisite.rowCount, 3, 'Staging homework migration prerequisites are missing');
  const statuses = [];
  for (const [version, name] of migrations) {
    const source = readFileSync(new URL(`../../../supabase/migrations/${version}_${name}.sql`, import.meta.url), 'utf8')
      .replaceAll('\r\n', '\n').trim();
    assert.match(source, /^BEGIN;\n[\s\S]+\nCOMMIT;$/u);
    const { rows: [known] } = await db.query('SELECT name, statements FROM supabase_migrations.schema_migrations WHERE version=$1', [version]);
    if (known) {
      assert.equal(known.name, name);
      assert.deepEqual(known.statements, [source]);
    }
    if (write && !known) {
      await db.query(source.replace(/^BEGIN;\n/u, '').replace(/\nCOMMIT;$/u, ''));
      await db.query('INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES($1,$2,$3)', [version, name, [source]]);
    }
    statuses.push({ version, name, state: known ? 'present' : mode === '--check' ? 'checked_rollback' : write ? 'applied' : 'pending' });
  }
  let workflow;
  if (mode !== '--preflight') {
    assert.ok(statuses.every(row => row.state !== 'pending'));
    const { rows: [grants] } = await db.query(`SELECT
      has_function_privilege('tnm_backend','tnm_private.learning_file_fixture_scope(uuid,uuid)','EXECUTE') AS backend_scope,
      has_function_privilege('authenticated','tnm_private.learning_file_fixture_scope(uuid,uuid)','EXECUTE') AS client_scope,
      has_table_privilege('tnm_backend','tnm_private.learning_file_security_blocks','UPDATE') AS backend_direct_block,
      has_table_privilege('tnm_backend','tnm_private.learning_file_security_fixtures','INSERT') AS backend_fixture_write,
      has_function_privilege('tnm_backend','tnm_private.learning_material_cleanup_claim(uuid)','EXECUTE') AS backend_cleanup,
      has_function_privilege('authenticated','tnm_private.learning_material_cleanup_claim(uuid)','EXECUTE') AS client_cleanup,
      has_function_privilege('tnm_backend','tnm_private.learning_file_workflow_scope(uuid,uuid)','EXECUTE') AS backend_workflow_scope,
      has_function_privilege('authenticated','tnm_private.learning_file_workflow_scope(uuid,uuid)','EXECUTE') AS client_workflow_scope,
      has_function_privilege('tnm_backend','tnm_private.learning_file_reject_pending(uuid,text,text,text,bigint)','EXECUTE') AS backend_reject_pending,
      has_function_privilege('authenticated','tnm_private.learning_file_reject_pending(uuid,text,text,text,bigint)','EXECUTE') AS client_reject_pending,
      has_table_privilege('tnm_backend','tnm_private.learning_file_workflow_approval','INSERT,UPDATE,DELETE') AS backend_approval_write`);
    assert.deepEqual(grants, { backend_scope: true, client_scope: false, backend_direct_block: false, backend_fixture_write: false,
      backend_cleanup: true, client_cleanup: false, backend_workflow_scope: true, client_workflow_scope: false,
      backend_reject_pending: true, client_reject_pending: false,
      backend_approval_write: false });
    const { rows: [approval] } = await db.query(`SELECT count(*)::int AS approvals FROM tnm_private.learning_file_workflow_approval`);
    workflow = { approvalCount: approval.approvals };
    if (mode === '--check' && approval.approvals === 0) {
      const { rows: [fixture] } = await db.query(`SELECT lesson_id,account_id FROM tnm_private.learning_file_security_fixtures
        ORDER BY lesson_id,account_id LIMIT 1`);
      assert.ok(fixture, 'No enrolled Security staging fixture');
      const { rows: [{ lesson, account }] } = await db.query('SELECT gen_random_uuid() AS lesson,gen_random_uuid() AS account');
      const scope = async (lessonId, accountId) => (await db.query(
        'SELECT scope FROM tnm_private.learning_file_workflow_scope($1,$2)', [lessonId, accountId])).rows[0].scope;
      assert.equal(await scope(lesson, account), 0);
      await db.query(`INSERT INTO tnm_private.learning_file_workflow_approval(policy_revision,release_environment,storage_origin)
        VALUES('lesson-attachment-v1','staging',$1)`, [`https://${project}.supabase.co`]);
      assert.equal(await scope(lesson, account), 3);
      assert.equal(await scope(fixture.lesson_id, fixture.account_id), 1);
      assert.equal(await scope(fixture.lesson_id, account), 2);
      await db.query("SELECT set_config('tnm.learning_file_protocol_lesson',$1,true)", [lesson]);
      for (const action of ['complete', 'download']) {
        await db.query('SAVEPOINT rejected_protocol');
        await assert.rejects(db.query('SELECT tnm_private.learning_file_require_protocol($1,$2,$3)', [lesson, account, action]),
          { code: 'TF006' });
        await db.query('ROLLBACK TO SAVEPOINT rejected_protocol');
        await db.query('RELEASE SAVEPOINT rejected_protocol');
      }
      await db.query("SELECT set_config('tnm.learning_file_protocol_revision','lesson-attachment-v1',true)");
      await db.query('SELECT tnm_private.learning_file_require_protocol($1,$2,$3)', [lesson, account, 'download']);
      workflow.checked = ['off_by_default', 'approved_workflow', 'fixture_precedence', 'legacy_protocol_rejected', 'revised_protocol_accepted'];
    }
  }
  await db.query(mode === '--apply' ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ project, mode, migrations: statuses, workflow }));
} catch (error) {
  await db.query('ROLLBACK').catch(() => {});
  const code = error?.code;
  console.error(`Staging migration failed (${typeof code === 'string' && /^[A-Z0-9_]+$/u.test(code) ? code : 'verification'}).`);
  process.exitCode = 1;
} finally { await db.end().catch(() => {}); }
