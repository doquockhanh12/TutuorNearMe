import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'dotenv';
import pg from 'pg';

const project = 'gxplhjprdiomwdrmjwge';
const startingVersion = '20261127134131';
const testAccounts = process.argv.slice(2);
assert.ok(testAccounts.length === 0 || (testAccounts.length === 2 && testAccounts.every(id =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))));
const config = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = config.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, 'postgres.' + project);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));

const directory = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(directory).filter(name => /^\d{14}_[a-z0-9_]+\.sql$/.test(name)
  && name.slice(0,14) > startingVersion).sort();
assert.ok(files.length > 0);
assert.equal(new Set(files.map(name => name.slice(0,14))).size, files.length);
const migrations = files.map(name => {
  const sql = readFileSync(new URL(name, directory), 'utf8').replaceAll('\r\n','\n').trim();
  const opening = /^((?:--[^\n]*\n|\s)*)BEGIN;\s*/i;
  assert.equal(opening.test(sql), /\sCOMMIT;$/i.test(sql), name);
  const body = sql.replace(opening,'$1').replace(/\sCOMMIT;$/i,'');
  assert.ok(!/^(?:COMMIT|ROLLBACK)\s*;/im.test(body), name);
  return { name, body, sha256:createHash('sha256').update(sql).digest('hex') };
});
const db = new pg.Client({ connectionString:dsn, connectionTimeoutMillis:12000,
  application_name:'tnm-financial-lifecycle-preflight' });
const one = async (sql, parameters) => (await db.query(sql,parameters)).rows[0];
const ledger = () => one(`SELECT count(*)::int AS lines,coalesce(sum(amount_exact),0)::text AS net,
  md5(coalesce(string_agg(md5(concat_ws('|',id::text,transaction_id::text,financial_account_id::text,
    amount_exact::text)),'' ORDER BY id),'')) AS checksum FROM public.ledger_entries`);
let connected = false;
let step = 'connect';
let open = false;
try {
  await db.connect();
  connected = true;
  step = 'migration history';
  const before = await one('SELECT max(version) AS version FROM supabase_migrations.schema_migrations');
  assert.equal(before.version,startingVersion);
  const verifier = () => one("SELECT extversion FROM pg_extension WHERE extname='plpgsql_check'");
  const beforeVerifier = await verifier();
  const originalLedger = await ledger();
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  open = true;
  await db.query("SET LOCAL statement_timeout='20s'");
  for (const { name,body } of migrations) {
    step = name;
    await db.query(body);
  }

  step = 'PL/pgSQL bodies against hosted schema';
  await db.query('CREATE EXTENSION IF NOT EXISTS plpgsql_check WITH SCHEMA extensions');
  const signatures = [
    ['tnm_private.bind_lesson_completion_windows()','public.tutoring_requests'],
    ['tnm_private.advance_timetable_versions()','public.confirmed_schedule_slots'],
    ['tnm_private.cancel_lesson_from_absence(uuid,timestamptz)',null],
    ['tnm_private.lesson_absence_notice_command(uuid,uuid,text,uuid,jsonb)',null],
    ['tnm_private.class_termination_command(uuid,uuid,uuid,text,jsonb)',null],
    ['tnm_private.confirm_lesson_teaching(uuid,uuid,uuid,jsonb)',null],
    ['tnm_private.submit_early_teaching_appeal(uuid,uuid,uuid,jsonb)',null],
    ['tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)',null],
    ['tnm_private.submit_canonical_lesson_fact_appeal(uuid,uuid,uuid,uuid,jsonb)',null],
    ['tnm_private.canonical_class_appeal_evidence(uuid,uuid,uuid)',null],
    ['tnm_private.finalize_due_teaching_appeals()',null],
    ['tnm_private.adjudicate_class_absence(uuid,uuid,uuid,jsonb)',null],
    ['tnm_private.reconcile_class_absence_warnings(uuid)',null],
    ['tnm_private.reconcile_class_absence_warnings_from_lesson()','tnm_private.lesson_absence_resolutions'],
    ['tnm_private.reconcile_class_absence_warnings_from_appeal()','tnm_private.class_appeal_cases'],
    ['tnm_private.finalize_due_class_closeout_marker()',null],
    ['tnm_private.class_financial_closeout_try(uuid)',null],
    ['tnm_private.class_settlement_post_clean(uuid)',null],
    ['tnm_private.class_settlement_earnings_summary(uuid)',null],
    ['tnm_private.current_role_policies(uuid,uuid,uuid)',null],
    ['tnm_private.accept_role_policy(uuid,uuid,uuid,text,text,text,uuid,boolean)',null],
    ['tnm_private.learner_student_profile_for_owner(uuid)',null],
    ['tnm_private.learner_student_profile_replace(uuid,jsonb)',null],
    ['tnm_private.assert_new_class_identity(uuid,uuid)',null],
    ['tnm_private.write_learner_lesson_rating(uuid,smallint,text)',null],
    ['tnm_private.guard_settled_lesson_rating()','public.lesson_reviews'],
    ['tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb)',null],
    ['tnm_private.scheduling_batch_snapshot_v4(uuid,uuid)',null],
    ['tnm_private.require_tutor_prior_checkout(uuid,timestamptz,uuid[])',null],
    // guard_tutor_new_obligation is shared by five relations with different NEW
    // fields. Its relation-specific branches execute in the migration regression suite.
    ['tnm_private.lock_class_restriction_account()','public.account_restrictions'],
    ['tnm_private.notify_due_class_renewal()',null],
    ['tnm_private.close_next_restricted_class_relationship(integer,uuid)',null],
    ['tnm_private.create_renewal_proposal(uuid,uuid,uuid,uuid,jsonb)',null],
    ['tnm_private.accept_renewal_proposal(uuid,uuid,uuid,uuid,boolean)',null],
    ['tnm_private.reserve_payout_earning_sources(uuid,uuid)',null],
    ['tnm_private.wallet_sandbox_before_tuition_command(uuid,text,jsonb)',null],
    ['tnm_private.wallet_sandbox_event(uuid,uuid,text,text,text,text)',null],
    ['tnm_private.try_settle_next_sandbox_class(uuid)',null],
    ['tnm_private.admin_class_settlement_reconciliation(uuid,uuid,timestamptz,timestamptz,text,integer,integer)',null],
    ['tnm_private.tutor_earnings(uuid)',null],
    ['tnm_private.attendance_capture_command(uuid,uuid,text,uuid,uuid,uuid,jsonb)',null],
    ['tnm_private.validate_lesson_attendance_event()','tnm_private.lesson_attendance_events'],
  ];
  const lint = [];
  for (const [name,relation] of signatures) {
    const {rows} = await db.query(`SELECT lineno,sqlstate,message FROM extensions.plpgsql_check_function_tb(
        $1::regprocedure, coalesce($2::regclass,0::regclass), fatal_errors=>false)
      WHERE level='error'`, [name,relation]);
    lint.push(...rows.map(row=>({name,...row})));
  }
  if (lint.length) throw new Error(JSON.stringify(lint));

  step = 'appeal deadlines and grants';
  const rules = await one(`SELECT
    tnm_private.teaching_appeal_time_allowed('2026-11-27 19:00+07','2026-11-27 18:00+07',
      '2026-11-27 20:00+07',NULL) AS early,
    NOT tnm_private.teaching_appeal_time_allowed('2026-11-27 20:00+07','2026-11-27 18:00+07',
      '2026-11-27 20:00+07','2026-11-28 18:00+07') AS closed_gap,
    tnm_private.teaching_appeal_time_allowed('2026-11-29 17:59:59.999999+07','2026-11-27 18:00+07',
      '2026-11-27 20:00+07','2026-11-28 18:00+07') AS ordinary_last_instant,
    NOT tnm_private.teaching_appeal_time_allowed('2026-11-29 18:00+07','2026-11-27 18:00+07',
      '2026-11-27 20:00+07','2026-11-28 18:00+07') AS ordinary_boundary_closed,
    has_function_privilege('tnm_backend','tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)','EXECUTE') AS backend_appeal,
    NOT has_function_privilege('authenticated','tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)','EXECUTE') AS no_client_appeal,
    has_function_privilege('tnm_backend','tnm_private.finalize_due_class_closeout_marker()','EXECUTE') AS backend_closeout_marker,
    NOT has_function_privilege('authenticated','tnm_private.finalize_due_class_closeout_marker()','EXECUTE') AS no_client_closeout_marker,
    NOT has_function_privilege('tnm_backend','tnm_private.class_settlement_post_clean(uuid)','EXECUTE') AS no_backend_posting,
    NOT has_function_privilege('authenticated','tnm_private.class_settlement_post_clean(uuid)','EXECUTE') AS no_client_posting,
    has_function_privilege('tnm_backend','tnm_private.try_settle_next_sandbox_class(uuid)','EXECUTE') AS backend_sandbox_settlement,
    NOT has_function_privilege('authenticated','tnm_private.try_settle_next_sandbox_class(uuid)','EXECUTE') AS no_client_sandbox_settlement,
    NOT has_function_privilege('authenticated','tnm_private.admin_class_settlement_reconciliation(uuid,uuid,timestamptz,timestamptz,text,integer,integer)','EXECUTE') AS no_client_class_reconciliation,
    has_function_privilege('tnm_backend','tnm_private.write_learner_lesson_rating(uuid,smallint,text)','EXECUTE') AS backend_rating,
    NOT has_function_privilege('authenticated','tnm_private.write_learner_lesson_rating(uuid,smallint,text)','EXECUTE') AS no_client_rating,
    NOT has_function_privilege('tnm_backend','tnm_private.require_tutor_prior_checkout(uuid,timestamptz,uuid[])','EXECUTE') AS internal_prior_checkout,
    has_function_privilege('tnm_backend','tnm_private.current_role_policies(uuid,uuid,uuid)','EXECUTE') AS backend_policy_read,
    NOT has_function_privilege('authenticated','tnm_private.current_role_policies(uuid,uuid,uuid)','EXECUTE') AS no_client_policy_read,
    NOT has_table_privilege('tnm_backend','tnm_private.role_policy_documents','INSERT') AS no_backend_policy_publish,
    NOT has_table_privilege('tnm_backend','tnm_private.learner_student_profiles','SELECT') AS no_backend_student_table,
    NOT has_function_privilege('tnm_backend','tnm_private.learner_student_declaration_for_admission(uuid)','EXECUTE') AS private_student_admission,
    NOT has_function_privilege('authenticated','tnm_private.notify_due_class_renewal()','EXECUTE') AS no_client_renewal_reminder,
    has_function_privilege('tnm_backend','tnm_private.create_renewal_proposal(uuid,uuid,uuid,uuid,jsonb)','EXECUTE') AS backend_renewal_proposal,
    NOT has_function_privilege('authenticated','tnm_private.create_renewal_proposal(uuid,uuid,uuid,uuid,jsonb)','EXECUTE') AS no_client_renewal_proposal,
    NOT has_function_privilege('authenticated','tnm_private.guard_tutor_new_obligation()','EXECUTE') AS no_client_admission_guard,
    has_function_privilege('tnm_backend','tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb)','EXECUTE') AS backend_materials,
    NOT has_function_privilege('authenticated','tnm_private.lesson_material_command(uuid,uuid,uuid,text,jsonb)','EXECUTE') AS no_client_materials,
    EXISTS (SELECT 1 FROM storage.buckets WHERE id='lesson-materials-private' AND NOT public
      AND allowed_mime_types IS NULL AND file_size_limit=6291456) AS opaque_material_bucket`);
  assert.ok(Object.values(rules).every(value=>value===true));

  step = 'existing funded rows and ledger';
  const priorFunding = await one(`SELECT count(*)::int AS bound_before_fee_snapshot,
      (count(*) FILTER(WHERE tnm_private.canonical_bound_funding_valid(r.request_id)))::int AS reconciles_original_hold
    FROM tnm_private.request_tuition_reservations r
    WHERE r.status='bound' AND NOT EXISTS(SELECT 1 FROM tnm_private.class_fee_snapshots f WHERE f.request_id=r.request_id)`);
  const accountEligibility = testAccounts.length ? await one(`SELECT
    tnm_private.new_class_identity_failure($1::uuid,$2::uuid) AS identity_failure,
    (SELECT count(*)::int FROM public.users WHERE id=ANY(ARRAY[$1::uuid,$2::uuid]) AND status='active'
      AND identity_verification_status='verified') AS verified,
    (SELECT count(*)::int FROM tnm_private.wallet_sandbox_users WHERE user_id=ANY(ARRAY[$1::uuid,$2::uuid])) AS sandbox_enabled`,testAccounts) : null;
  const marker = await one('SELECT tnm_private.finalize_due_class_closeout_marker() AS produced');
  assert.equal(marker.produced,0, 'Previous Staging classes do not have the required original lifecycle evidence');
  assert.equal((await one('SELECT count(*)::int AS candidates FROM tnm_private.try_settle_next_sandbox_class(NULL)')).candidates,0);
  assert.deepEqual(await ledger(),originalLedger);
  await db.query('ROLLBACK');
  open = false;

  step = 'rollback verification';
  assert.deepEqual(await one('SELECT max(version) AS version FROM supabase_migrations.schema_migrations'),before);
  assert.deepEqual(await ledger(),originalLedger);
  assert.deepEqual(await verifier(),beforeVerifier);
  const rollback = await one(`SELECT
    to_regclass('tnm_private.class_financial_closeouts') IS NULL
      AND to_regclass('tnm_private.lesson_absence_resolutions') IS NULL
      AND to_regprocedure('tnm_private.canonical_teaching_appeal_mutate(uuid,uuid,uuid,text,jsonb)') IS NULL
      AND NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='lesson-materials-private') AS reverted`);
  assert.equal(rollback.reverted,true);
  console.log(JSON.stringify({project,baseline:startingVersion,files:migrations.map(({name,sha256})=>({name,sha256})),
    rules,checkedFunctionBodies:signatures.length,priorFunding,accountEligibility,
    closureMarkersProduced:marker.produced,ledgerPreserved:true,rolledBack:true}));
} catch (error) {
  if (open) await db.query('ROLLBACK').catch(()=>{});
  console.error(JSON.stringify({project,step,code:error.code ?? error.name,
    detail:String(error.message).split('\n')[0].slice(0,250)}));
  process.exitCode=1;
} finally {
  if (connected) await db.end();
}
