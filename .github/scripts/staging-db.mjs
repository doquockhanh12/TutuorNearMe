// Opt-in integration tests against a fresh labelled local Supabase stack only.
// Writes synthetic fixtures into that disposable stack; never accepts an external DB URL.
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import { withAuth02Stack } from './staging-auth.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const api = join(repo, 'apps', 'api');
const require = createRequire(join(api, 'package.json'));
const { Pool } = require('pg');
const output = resolve(process.env.TNM_PG_RESULTS_DIR || join(repo, 'artifacts', 'ci', 'staging-db'));
const aggregatePath = process.argv[2] && resolve(process.argv[2]);
if (!aggregatePath) throw new Error('Pass the aggregate Vitest JSON output path as the first argument');
const reports = [];
const suites = [
  ['auth-admission.persistence', 'AUTH-02 real PostgreSQL hook/RLS tests', 9],
  ['class-tuition.persistence', 'creator tuition PostgreSQL execution', 5],
  ['discovery-query.http', 'Tutor discovery readonly PostgreSQL queries', 3],
  ['identity.persistence', 'Identity PostgreSQL integration', 10],
  ['session-revocation.persistence', 'AUTH-01 LIVE PostgreSQL integration', 13],
];

function localUrls(ctx) {
  const admin = new URL(ctx.adminDatabaseUrl), runtime = new URL(ctx.runtimeDatabaseUrl), auth = new URL(ctx.supabaseUrl);
  if (admin.hostname !== '127.0.0.1' || runtime.hostname !== '127.0.0.1' ||
      admin.pathname !== '/tnm_persistent_test' || runtime.pathname !== admin.pathname ||
      runtime.port !== admin.port || runtime.username !== 'tnm_backend' ||
      auth.hostname !== '127.0.0.1' || auth.protocol !== 'https:' ||
      !ctx.runId?.startsWith('auth02-disposable-')) throw new Error('Refusing an unverified non-disposable test stack');
  return { admin, runtime };
}

function createAuthUser(ctx, role) {
  const body = JSON.stringify({ email: `pg-${role}-${randomUUID()}@example.test`, password: randomBytes(24).toString('hex'), email_confirm: true });
  return new Promise((resolveUser, reject) => {
    const url = new URL('/auth/v1/admin/users', ctx.supabaseUrl);
    const req = request(url, { method: 'POST', ca: readFileSync(ctx.certificate),
      headers: { Authorization: `Bearer ${ctx.adminToken}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
      let data = ''; res.on('data', chunk => { data += chunk; }); res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`Local test Auth fixture failed (HTTP ${res.statusCode})`));
        try { const user = JSON.parse(data); if (!/^[0-9a-f-]{36}$/i.test(user.id)) throw new Error('Invalid fixture ID'); resolveUser(user.id); }
        catch (error) { reject(error); }
      });
    });
    req.on('error', reject); req.end(body);
  });
}

async function seed(ctx, pool) {
  const marker = await pool.query('SELECT run_id FROM public.auth02_test_environment');
  if (marker.rowCount !== 1 || marker.rows[0].run_id !== ctx.runId) throw new Error('Disposable database marker mismatch');
  // Local-only legal/onboarding records needed by the actual publication guards.
  await pool.query(`INSERT INTO tnm_private.role_policy_documents(role,kind,version,effective_at,content,content_hash,official_source_refs)
    SELECT role,kind,'ci-synthetic-v1',clock_timestamp()-interval '1 day','CI synthetic fixture',
      encode(sha256(convert_to('CI synthetic fixture','UTF8')),'hex'),ARRAY['https://example.test/ci-fixture']
    FROM unnest(ARRAY['learner','tutor']) AS r(role)
    CROSS JOIN unnest(ARRAY['terms_and_policy','role_commitment']) AS k(kind)`);
  const catalog = await pool.query(`SELECT d.id AS discipline, e.id AS level FROM public.disciplines d CROSS JOIN public.education_levels e
    WHERE d.is_active AND d.level_scheme IN ('academic','mixed') AND e.is_active AND e.is_selectable AND e.code='GRADE_6' ORDER BY d.id LIMIT 1`);
  if (catalog.rowCount !== 1) throw new Error('Required local discipline/level seed missing');
  const { discipline, level } = catalog.rows[0];
  for (const role of ['learner', 'tutor', 'tutor', 'tutor']) {
    const authId = await createAuthUser(ctx, role);
    const actor = await pool.query("INSERT INTO public.users(auth_user_id,role,full_name,display_name) VALUES($1,$2,'Synthetic PG fixture','Synthetic PG fixture') RETURNING id", [authId, role]);
    const userId = actor.rows[0].id;
    await pool.query(`INSERT INTO tnm_private.role_policy_acceptances(account_id,auth_user_id,role,kind,document_id,content_hash,
      session_id,login_method,grant_id,credential_revision,grant_revision,operation_id)
      SELECT $1,$2,d.role,d.kind,d.id,d.content_hash,gen_random_uuid(),'email_password',gen_random_uuid(),1,1,gen_random_uuid()
      FROM tnm_private.role_policy_documents d WHERE d.role=$3 AND d.version='ci-synthetic-v1'`, [userId, authId, role]);
    await pool.query(`INSERT INTO public.user_identity_documents(user_id,document_type,storage_key,document_number_ciphertext,
      document_number_hash,encryption_key_version,extracted_legal_name,extracted_date_of_birth,mime_type,size_bytes,sha256,verification_status,verification_method,verified_at)
      VALUES($1,'identity_card',$2,$3,$4,1,'Synthetic PG fixture','1995-01-01','image/png',1,$5,'verified','provider',now())`,
      [userId, `test-only/${randomUUID()}`, Buffer.from('synthetic-only'), randomBytes(32), randomBytes(32).toString('hex')]);
    if (role === 'learner') {
      await pool.query('INSERT INTO public.learner_profiles(user_id) VALUES($1)', [userId]);
      await pool.query(`INSERT INTO tnm_private.learner_student_profiles(account_id,full_name,age_category,school_attendance,authorized_to_enroll,voluntary_participation)
        VALUES($1,'CI synthetic adult','adult','not_enrolled',true,true)`, [userId]);
      continue;
    }
    const tutor = (await pool.query('INSERT INTO public.tutor_profiles(user_id) VALUES($1) RETURNING id', [userId])).rows[0].id;
    await pool.query(`INSERT INTO tnm_private.tutor_occupations(tutor_id,kind,occupation_name,workplace_name)
      VALUES($1,'other','CI synthetic tutor','CI fixture workplace')`, [tutor]);
    await pool.query("UPDATE public.tutor_profiles SET moderation_status='approved' WHERE id=$1", [tutor]);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const offering = (await client.query("INSERT INTO public.tutor_offerings(tutor_id,discipline_id,title,status,session_minutes) VALUES($1,$2,$3,'draft',45) RETURNING id", [tutor, discipline, `PG synthetic ${randomUUID()}`])).rows[0].id;
      await client.query('INSERT INTO public.class_listing_prices(tutor_offering_id,fee_per_session_minor) VALUES($1,$2)', [offering, 200000]);
      await client.query("INSERT INTO public.tutor_offering_formats(offering_id,format) VALUES($1,'online')", [offering]);
      await client.query('INSERT INTO public.tutor_offering_education_levels(offering_id,education_level_id) VALUES($1,$2)', [offering, level]);
      // A synthetic approved decision is fixture data for discovery; the real publication guard remains enabled.
      await client.query(`INSERT INTO tnm_private.offering_publication_moderation(offering_id,revision,status,decided_at)
        SELECT id,(extract(epoch FROM updated_at)*1000000)::bigint,'approved',now() FROM public.tutor_offerings WHERE id=$1`, [offering]);
      await client.query("UPDATE public.tutor_offerings SET status='active' WHERE id=$1", [offering]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
}

async function runSuite(name, title, minimumLive, env) {
  const file = join(output, `${name}.json`);
  const args = ['node_modules/vitest/vitest.mjs', 'run', '--no-file-parallelism', '--testTimeout=60000', '--hookTimeout=60000',
    '--reporter=default', '--reporter=json', `--outputFile.json=${file}`, `test/${name}.spec.ts`];
  const code = await new Promise((resolveCode, reject) => {
    const child = spawn(process.execPath, args, { cwd: api, env, stdio: 'inherit' });
    child.on('error', reject); child.on('close', code => resolveCode(code ?? 1));
  });
  let report;
  try { report = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error(`${name}: missing or invalid Vitest JSON report`); }
  reports.push(report);
  const results = report.testResults?.flatMap(result => result.assertionResults || []) || [];
  const live = results.filter(result => result.ancestorTitles?.some(ancestor => ancestor.startsWith(title)));
  if (code !== 0 || report.success !== true || report.numPendingTests !== 0 ||
      report.numFailedTests !== 0 || results.some(result => result.status !== 'passed') ||
      live.length !== minimumLive || live.some(result => result.status !== 'passed')) {
    throw new Error(`${name}: test failure, skip or missing live assertions (live=${live.length}, expected=${minimumLive})`);
  }
  console.log(`${name}: ${live.length} PostgreSQL assertions passed, zero skips`);
}

mkdirSync(output, { recursive: true });
mkdirSync(dirname(aggregatePath), { recursive: true });
let runnerError;
try {
await withAuth02Stack(async ctx => {
  const { admin } = localUrls(ctx);
  const pool = new Pool({ connectionString: admin.href });
  try {
    await seed(ctx, pool);
    const identityName = `idv01_test_${randomBytes(6).toString('hex')}`;
    await pool.query(`CREATE DATABASE ${identityName} OWNER postgres`);
    const identity = new URL(admin); identity.pathname = `/${identityName}`;
    const env = { ...process.env,
      AUTH01_TEST_DATABASE_URL: admin.href, AUTH01_PERSISTENCE_DB_TESTS: '1',
      AUTH02_TEST_DATABASE_URL: admin.href, AUTH02_PERSISTENCE_DB_TESTS: '1', AUTH02_TEST_AUTH_USER_ID: ctx.authUserId,
      CLASS_TUITION_TEST_DATABASE_URL: admin.href, CLASS_TUITION_DB_TESTS: '1',
      DISCOVERY_QUERY_DATABASE_URL: ctx.runtimeDatabaseUrl, DISCOVERY_QUERY_DB_TEST: '1',
      IDV01_TEST_DATABASE_URL: identity.href,
    };
    const failures = [];
    for (const [name, title, count] of suites) {
      try { await runSuite(name, title, count, env); }
      catch (error) { failures.push(error instanceof Error ? error.message : `${name}: unknown failure`); }
    }
    if (failures.length) throw new Error(failures.join('; '));
    console.log('40 PostgreSQL integration assertions passed across five suites; zero skips.');
  } finally { await pool.end(); }
}, { databaseName: 'tnm_persistent_test' });
if (process.exitCode) throw new Error('Disposable stack cleanup failed');
} catch (error) {
  runnerError = error instanceof Error ? error.message : 'Unknown PostgreSQL runner error';
  process.exitCode = 1;
  console.error(runnerError);
} finally {
  const sum = key => reports.reduce((total, report) => total + (Number(report[key]) || 0), 0);
  writeFileSync(aggregatePath, JSON.stringify({
    success: !runnerError && reports.length === suites.length,
    numFailedTests: sum('numFailedTests'),
    numFailedTestSuites: sum('numFailedTestSuites'),
    numTotalTests: sum('numTotalTests'),
    numPassedTests: sum('numPassedTests'),
    numPendingTests: sum('numPendingTests'),
    testResults: reports.flatMap(report => report.testResults || []),
    ...(runnerError ? { runnerError } : {}),
  }, null, 2));
}
