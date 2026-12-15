// Run with: node .github/scripts/staging-auth.mjs /absolute/path/staging-auth.json. Only new, labelled Supabase Docker resources are used.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:https';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { images, migrationFiles, migrationsDir } from '../../apps/api/test/local-persistent/runtime.mjs';

const root = fileURLToPath(new URL('../../apps/api/', import.meta.url));
const apiRequire = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const { Pool } = apiRequire('pg');
const { exportJWK, generateKeyPair, SignJWT } = apiRequire('jose');

export async function withAuth02Stack(runTests, { databaseName = 'auth02_test' } = {}) {
  if (!['auth02_test', 'tnm_persistent_test'].includes(databaseName)) throw new Error('Unsupported disposable database name');
  const run = randomUUID().slice(0, 8);
  const label = `auth02-disposable-${run}`;
  const dbContainer = `tnm-auth02-test-db-${run}`;
  const authContainer = `tnm-auth02-test-auth-${run}`;
  const mailContainer = `tnm-auth02-test-mail-${run}`;
  const network = `tnm-auth02-test-${run}`;
  const password = randomBytes(32).toString('hex');
  const runtimePassword = randomBytes(32).toString('hex');
  const temporary = mkdtempSync(join(tmpdir(), 'tnm-auth02-test-'));
  const certificate = join(temporary, 'localhost.crt');
  const key = join(temporary, 'localhost.key');
  const containers = [];
  let networkCreated = false;
  let bootstrap;
  let pool;
  let proxy;
  let authPort;

  function docker(args, env = {}) {
    const host = process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock';
    const dockerEnv = { ...process.env, ...env };
    delete dockerEnv.DOCKER_HOST;
    delete dockerEnv.DOCKER_CONTEXT;
    try {
      return execFileSync('docker', ['--host', host, ...args], { encoding: 'utf8', timeout: 180000,
        env: dockerEnv, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    } catch (error) {
      throw new Error('Local Docker ' + args[0] + ' failed (' + (error.code ?? error.status ?? 'unknown') + ')');
    }
  }

  async function ready(probe, description) {
    for (let attempt = 0; attempt < 180; attempt++) {
      try { if (await probe()) return; } catch { /* Retry startup, never test assertions. */ }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`${description} unavailable; integration tests NOT RUN`);
  }

  function port(container, internal) {
    const binding = docker(['port', container, `${internal}/tcp`]);
    if (!/^127\.0\.0\.1:\d+$/.test(binding)) throw new Error('Test container must bind loopback only');
    return Number(binding.split(':')[1]);
  }

  // This clock is read only by the disposable PostgreSQL process. The host,
  // GoTrue and the application stay on real time. Never mount the TLS directory.
  const clockDir = join(temporary, 'db-clock');
  function databaseClock() {
    if (databaseName !== 'auth02_test') return [];
    mkdirSync(clockDir, { mode: 0o755 });
    writeFileSync(join(clockDir, 'run'), label);
    writeFileSync(join(clockDir, 'offset'), '+0\n');
    // Only the postgres executable uses glibc. The Alpine entrypoint tools use musl.
    writeFileSync(join(clockDir, 'postgres'),
      [ '#!/bin/sh', 'set -eu', 'server=$(readlink -f /nix/var/nix/profiles/default/bin/postgres)',
        'export NIX_PGLIBDIR=$(dirname "$(dirname "$server")")/lib',
        'exec /nix/store/*glibc-2.40-66/lib/ld-linux-x86-64.so.2 --preload /tnm-clock/clock.so --argv0 "$server" "$(dirname "$server")/.postgres-wrapped" "$@"',
        '' ].join('\n'), { mode: 0o755 });
    const lib = join(clockDir, 'clock.so');
    const cached = process.env.AUTH02_TEST_CLOCK_LIBRARY;
    if (cached) {
      writeFileSync(lib, readFileSync(cached), { mode: 0o755 });
    } else {
      // The pinned PostgreSQL server is a glibc executable even on the Alpine image.
      docker(['run', '--rm', '--user', '0', '--entrypoint', '/bin/sh',
        '--mount', 'type=bind,source=' + clockDir + ',target=/out', 'node:24.23.0-bookworm-slim',
        '-ec', 'cd /tmp && apt-get update -qq && apt-get download libfaketime=0.9.10-2.1 && dpkg-deb -x libfaketime*.deb /tmp/tools && cp /tmp/tools/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 /out/clock.so']);
    }
    const digest = createHash('sha256').update(readFileSync(lib)).digest('hex');
    if (digest !== '45c4822a7516e9c41ec1b5498b0f08665ba4877330e9e9573c1213d16d6629a0')
      throw new Error('Unexpected disposable database clock library');
    return ['--mount', 'type=bind,source=' + clockDir + ',target=/tnm-clock,readonly',
      '--entrypoint', '/bin/bash', '-e', 'FAKETIME_DONT_FAKE_MONOTONIC=1',
      '-e', 'FAKETIME_TIMESTAMP_FILE=/tnm-clock/offset', '-e', 'FAKETIME_CACHE_DURATION=1'];
  }

  async function main() {
    docker(['info', '--format', '{{.ServerVersion}}']);
    docker(['network', 'create', '--label', `tnm.auth02.test=${label}`,
      network]);
    networkCreated = true;
    docker(['run', '-d', '--name', dbContainer, '--label', `tnm.auth02.test=${label}`,
      '--network', network, '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD',
      ...databaseClock(), images.db,
      ...(databaseName === 'auth02_test' ? ['-ec', 'export PATH=/tnm-clock:$PATH; exec docker-entrypoint.sh "$@"', '--'] : []),
      // Docker grants postgres managed-table policy DDL through supautils; test without that Cloud-dependent override.
      // Preserve the pinned image's configuration directory when overriding its command.
      'postgres', '-D', '/etc/postgresql', '-c', 'supautils.policy_grants={}'], { POSTGRES_PASSWORD: password });
    containers.push(dbContainer);
    const dbPort = port(dbContainer, 5432);
    const origin = `postgresql://supabase_admin:${password}@127.0.0.1:${dbPort}/`;
    bootstrap = new Pool({ connectionString: `${origin}postgres`, connectionTimeoutMillis: 1000 });
    await ready(async () => (await bootstrap.query('SELECT 1')).rowCount === 1, 'Supabase PostgreSQL');
    // Match Cloud: postgres owns application DDL, GoTrue owns the managed auth schema.
    await bootstrap.query('CREATE DATABASE ' + databaseName + ' OWNER postgres');
    await bootstrap.query(`ALTER ROLE supabase_auth_admin WITH LOGIN PASSWORD '${password}'`);
    await bootstrap.end();
    bootstrap = undefined;
    const adminDatabaseUrl = origin + databaseName;
    pool = new Pool({ connectionString: adminDatabaseUrl });
    await pool.query('CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin');
    // Marker plus Docker label prove this is this run's disposable DB, not an existing local project.
    await pool.query('CREATE TABLE public.auth02_test_environment (run_id text PRIMARY KEY)');
    await pool.query('INSERT INTO public.auth02_test_environment VALUES ($1)', [label]);
    await pool.query('CREATE SCHEMA extensions');
    // The separate database has GoTrue but no Storage API. Install the tables and RLS
    // required by application migrations, following the embedded media fixture.
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS storage;
      CREATE TABLE storage.buckets (
        id text PRIMARY KEY,
        name text NOT NULL,
        public boolean NOT NULL DEFAULT false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );
      CREATE TABLE storage.objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        bucket_id text REFERENCES storage.buckets(id),
        name text,
        metadata jsonb,
        version text,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (bucket_id, name)
      );
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    `);

    const openssl = process.env.AUTH02_TEST_OPENSSL ?? (process.platform === 'win32'
      ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl');
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key,
      '-out', certificate, '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'],
    { stdio: ['ignore', 'pipe', 'pipe'] });
    proxy = createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, (incoming, outgoing) => {
      if (!incoming.url?.startsWith('/auth/v1/')) { outgoing.writeHead(404).end(); return; }
      const upstream = httpRequest({ hostname: '127.0.0.1', port: authPort,
        path: incoming.url.slice('/auth/v1'.length), method: incoming.method, headers: incoming.headers }, (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      });
      upstream.on('error', () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end(); });
      incoming.pipe(upstream);
    });
    await new Promise((resolve, reject) => {
      proxy.once('error', reject);
      proxy.listen(0, '127.0.0.1', resolve);
    });
    const supabaseUrl = `https://127.0.0.1:${proxy.address().port}`;
    const { privateKey } = await generateKeyPair('ES256', { extractable: true });
    const signingKey = { ...await exportJWK(privateKey), kid: `auth02-test-${run}`, alg: 'ES256', use: 'sig', key_ops: ['sign', 'verify'] };
    // Capture synthetic recovery messages entirely inside this disposable Docker network.
    docker(['run', '-d', '--name', mailContainer, '--label', `tnm.auth02.test=${label}`,
      '--network', network, 'axllent/mailpit:v1.24.0']);
    containers.push(mailContainer);
    const authEnv = {
      GOTRUE_API_HOST: '0.0.0.0', GOTRUE_API_PORT: '9999', API_EXTERNAL_URL: `${supabaseUrl}/auth/v1`,
      GOTRUE_SITE_URL: 'http://127.0.0.1:3000', GOTRUE_DB_DRIVER: 'postgres',
      GOTRUE_DB_DATABASE_URL: `postgresql://supabase_auth_admin:${password}@${dbContainer}:5432/${databaseName}`,
      GOTRUE_JWT_SECRET: randomBytes(32).toString('hex'), GOTRUE_JWT_KEYS: JSON.stringify([signingKey]),
      GOTRUE_JWT_ISSUER: `${supabaseUrl}/auth/v1`, GOTRUE_JWT_AUD: 'authenticated', GOTRUE_JWT_EXP: '3600',
      GOTRUE_JWT_ADMIN_ROLES: 'service_role', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
      GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_MAILER_AUTOCONFIRM: 'true',
      GOTRUE_SMTP_HOST: mailContainer, GOTRUE_SMTP_PORT: '1025', GOTRUE_SMTP_ADMIN_EMAIL: 'no-reply@example.test',
      GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED: 'true', GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL: '10',
      GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED: 'true',
      GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI: `pg-functions://${databaseName}/public/auth02_session_admission`,
      GOTRUE_RATE_LIMIT_TOKEN_REFRESH: '1000', GOTRUE_RATE_LIMIT_EMAIL_SENT: '1000',
      GOTRUE_RATE_LIMIT_SIGN_IN_SIGN_UPS: '1000', GOTRUE_LOG_LEVEL: 'error',
    };
    docker(['run', '-d', '--name', authContainer, '--label', `tnm.auth02.test=${label}`,
      '--network', network, '-p', '127.0.0.1::9999',
      ...Object.keys(authEnv).flatMap((name) => ['-e', name]), images.auth], authEnv);
    containers.push(authContainer);
    authPort = port(authContainer, 9999);
    await ready(async () => (await fetch(`http://127.0.0.1:${authPort}/health`, { signal: AbortSignal.timeout(5000) })).ok, 'GoTrue v2.197.0');
    const health = await (await fetch(`http://127.0.0.1:${authPort}/health`, { signal: AbortSignal.timeout(5000) })).json();
    if (health.version !== 'v2.197.0') throw new Error('Unexpected GoTrue runtime version');
    // GoTrue supplies its real auth schema first. Apply every application migration verbatim,
    // including the baseline seed, tuition constraints and registry; never a reduced test schema.
    await pool.query('CREATE TABLE public.auth02_test_migrations (name text PRIMARY KEY, sha256 text NOT NULL)');
    for (const name of migrationFiles()) {
      const sql = readFileSync(new URL(name, migrationsDir), 'utf8').replaceAll('\r\n', '\n'); // Match Git blob line endings for PG function fingerprints.
      try {
        if(name.endsWith('_production_auth_learner_tutor_lifecycle.sql')) {
          let rolledBack=false;
          try {await pool.query(sql.replace(/COMMIT;\s*$/,'SELECT 1/0; COMMIT;'));}
          catch(error) {if(error.code!=='22012')throw error;await pool.query('ROLLBACK');rolledBack=true;}
          if(!rolledBack)throw new Error('Migration failure injection did not roll back');
          const proof=await pool.query("SELECT to_regclass('tnm_private.api_rate_limit_buckets') AS rate_table,pg_get_constraintdef(oid) AS receipt_check FROM pg_constraint WHERE conrelid='public.core_api_mutation_receipts'::regclass AND conname='core_api_mutation_receipts_operation_kind_check'");
          if(proof.rows[0]?.rate_table!==null||proof.rows[0]?.receipt_check.includes('chat_message')) throw new Error('Migration failure left partial schema changes');
          console.log('Additive lifecycle migration late-failure rollback gate PASS');
        }
        if(name.endsWith('_phase12_offerings_conversations_lessons.sql')) {
          let rolledBack=false;
          try {await pool.query(sql.replace(/COMMIT;\s*$/,'SELECT 1/0; COMMIT;'));}
          catch(error) {if(error.code!=='22012')throw error;await pool.query('ROLLBACK');rolledBack=true;}
          const proof=await pool.query(`SELECT count(*)::int AS added_columns FROM information_schema.columns
            WHERE table_schema='public' AND ((table_name='conversations' AND column_name IN ('tutor_user_id','learner_user_id'))
            OR (table_name='lesson_learning_records' AND column_name='note_revision'))`);
          const receipt=await pool.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.core_api_mutation_receipts'::regclass AND conname='core_api_mutation_receipts_operation_kind_check'");
          if(!rolledBack||proof.rows[0].added_columns!==0||receipt.rows[0].definition.includes('conversation_start'))throw new Error('Phase12 migration failure left partial schema changes');
          console.log('Phase12 migration late-failure rollback gate PASS');
        }
        if(name.endsWith('_production_api_d07_remediation.sql')) {
          let rolledBack=false;
          try {await pool.query(sql.replace(/COMMIT;\s*$/,'SELECT 1/0; COMMIT;'));}
          catch(error) {if(error.code!=='22012')throw error;await pool.query('ROLLBACK');rolledBack=true;}
          const proof=await pool.query(`SELECT count(*)::int AS added_columns FROM information_schema.columns
            WHERE table_schema='public' AND ((table_name='lessons' AND column_name='education_level_ids_snapshot')
            OR (table_name='offer_session_slots' AND column_name='source_tutor_availability_slot_id'))`);
          const legacy=await pool.query(`SELECT is_nullable FROM information_schema.columns WHERE table_schema='public'
            AND table_name='tutor_availability_slots' AND column_name='session_minutes_snapshot'`);
          if(!rolledBack||proof.rows[0].added_columns!==0||legacy.rows[0].is_nullable!=='NO')throw new Error('D07 rollback left partial schema changes');
          console.log('D07 migration late-failure rollback gate PASS');
        }
        // Replay the missing historical clock values in the disposable container only.
        // The migration still checks the full original pg_get_functiondef digest.
        if (name.startsWith('20261026120635_')) {
          await pool.query(`DO $fixture$
            DECLARE definition text;
            BEGIN
              definition := pg_get_functiondef('tnm_private.ekyc_start(uuid,uuid,boolean,text)'::regprocedure);
              definition := replace(definition,'2026-10-26 05:46:03.797+00','2026-10-26 10:50:48.705931+00');
              definition := replace(definition,'2026-10-26 06:46:03.797+00','2026-10-26 11:50:48.705931+00');
              EXECUTE definition;
            END $fixture$`);
          await pool.query(sql.replace('v_start timestamptz := clock_timestamp();',
            "v_start timestamptz := timestamptz '2026-10-26 12:06:35.962367+00';"));
        } else {
          await pool.query(sql);
        }
        await pool.query('INSERT INTO public.auth02_test_migrations VALUES ($1,$2)', [name, createHash('sha256').update(sql).digest('hex')]);
      }
      catch (error) { throw new Error(`Migration ${name} failed (${error.code ?? 'unknown'}): ${error.message.split('\n')[0]}`); }
    }
    await pool.query(`ALTER ROLE tnm_backend PASSWORD '${runtimePassword}'`);
    const adminToken = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'ES256', kid: signingKey.kid })
      .setIssuer(`${supabaseUrl}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('1h').sign(privateKey);
    const ownerResponse = await fetch(`http://127.0.0.1:${authPort}/admin/users`, { method: 'POST', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `auth02-probe-${run}@example.test`, password: randomBytes(20).toString('hex'), email_confirm: true }) });
    if (!ownerResponse.ok) throw new Error(`Local Auth test-user creation failed (${ownerResponse.status})`);
    const owner = await ownerResponse.json();
    console.log(`Supabase Local test stack ready: PostgreSQL 17 / GoTrue v2.197.0; run ${label}`);
    return runTests({ adminDatabaseUrl, clockDir, runtimeDatabaseUrl: `postgresql://tnm_backend:${runtimePassword}@127.0.0.1:${dbPort}/${databaseName}`,
      supabaseUrl, adminToken, certificate, runId: label, authUserId: owner.id });
  }

  try {
    return await main();
  } finally {
    const cleanup = [];
    if (proxy?.listening) {
      proxy.closeAllConnections();
      await new Promise(resolve => proxy.close(resolve));
    }
    if (bootstrap) await bootstrap.end().catch(error => cleanup.push(error));
    if (pool) await pool.end().catch(error => cleanup.push(error));
    for (const name of containers.reverse()) {
      try {
        const actual = docker(['inspect', '--format', '{{index .Config.Labels "tnm.auth02.test"}}', name]);
        if (actual !== label) throw new Error('Refusing to remove an unowned test container');
        docker(['rm', '-fv', name]);
      } catch (error) { cleanup.push(error); }
    }
    if (networkCreated) {
      try {
        const actual = docker(['network', 'inspect', '--format', '{{index .Labels "tnm.auth02.test"}}', network]);
        if (actual !== label) throw new Error('Refusing to remove an unowned test network');
        docker(['network', 'rm', network]);
      } catch (error) { cleanup.push(error); }
    }
    rmSync(temporary, { recursive: true, force: true });
    if (cleanup.length) {
      for (const error of cleanup) console.error('AUTH02 cleanup: ' + error.message);
      process.exitCode = 1;
    }
  }
}

const suites = [
  'auth-local.integration.spec.ts',
  'backend-role.integration.spec.ts',
  'bootstrap-remediation.integration.spec.ts',
  'd07-remediation.integration.spec.ts',
  'offering-lifecycle.integration.spec.ts',
  'phase12-security.integration.spec.ts',
  'platform-security.integration.spec.ts',
  'production-lifecycle.integration.spec.ts',
  'tutor-setup.integration.spec.ts',
].map(file => 'test/' + file);

function runNode(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node .github/scripts/staging-auth.mjs <vitest-json-path>');
    const output = resolve(process.argv[2]);
    if (existsSync(output)) throw new Error('AUTH02 output path already exists. Use a new JSON path.');
    if (!existsSync(join(root, 'dist/main.js'))) throw new Error('Build apps/api with npm run build first');
    mkdirSync(dirname(output), { recursive: true });
    await withAuth02Stack(async (ctx) => {
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
        /^(?:PATH|PATHEXT|SystemRoot|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LANG|LC_ALL|TZ|CI|NO_COLOR|FORCE_COLOR)$/i.test(name)));
      const vitest = await runNode([
        'node_modules/vitest/vitest.mjs', 'run', '--no-file-parallelism', '--testTimeout=60000', '--hookTimeout=60000',
        '--reporter=default', '--reporter=json', '--outputFile.json=' + output, ...suites,
      ], {
        ...env,
        NODE_EXTRA_CA_CERTS: ctx.certificate,
        DATABASE_URL: ctx.runtimeDatabaseUrl,
        AUTH02_LOCAL_INTEGRATION: '1',
        AUTH02_TEST_RUN_ID: ctx.runId,
        AUTH02_TEST_CLOCK_DIR: ctx.clockDir,
        AUTH02_TEST_SUPABASE_URL: ctx.supabaseUrl,
        AUTH02_TEST_ADMIN_TOKEN: ctx.adminToken,
        AUTH02_TEST_RUNTIME_DATABASE_URL: ctx.runtimeDatabaseUrl,
        AUTH02_TEST_DATABASE_URL: ctx.adminDatabaseUrl,
      });
      if (!existsSync(output)) throw new Error('Vitest did not write the AUTH02 JSON report');
      const report = JSON.parse(readFileSync(output, 'utf8'));
      const files = report.testResults.map(suite => relative(root, suite.name).replaceAll('\\', '/'));
      const cases = report.testResults.flatMap(suite => suite.assertionResults);
      console.log('AUTH02 JSON: %s, %d files, %d passed, %d failed, %d skipped or pending',
        output, files.length, cases.filter(test => test.status === 'passed').length,
        cases.filter(test => test.status === 'failed').length,
        cases.filter(test => !['passed', 'failed'].includes(test.status)).length);
      const manifestCheck = await runNode([fileURLToPath(new URL('./staging-manifest.mjs', import.meta.url)), 'auth', output],
        { ...env, ...(process.env.GITHUB_STEP_SUMMARY ? { GITHUB_STEP_SUMMARY: process.env.GITHUB_STEP_SUMMARY } : {}) });
      if (vitest || manifestCheck || files.length !== suites.length || new Set(files).size !== files.length ||
          !suites.every(file => files.includes(file)) || cases.length !== 108 || cases.some(test => test.status !== 'passed')) {
        throw new Error('AUTH02 requires all 108 passing cases from the nine expected spec files');
      }
    });
  } catch (error) {
    console.error('AUTH02 runner failed: ' + error.message.split('\n')[0]);
    process.exitCode = 1;
  }
}
