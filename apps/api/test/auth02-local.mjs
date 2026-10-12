// Run with: node test/auth02-local.mjs. Only new, labelled Supabase Docker resources are used.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:https';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const root = fileURLToPath(new URL('../', import.meta.url));
const run = randomUUID().slice(0, 8);
const label = `auth02-disposable-${run}`;
const dbContainer = `tnm-auth02-test-db-${run}`;
const authContainer = `tnm-auth02-test-auth-${run}`;
const network = `tnm-auth02-test-${run}`;
const password = randomBytes(32).toString('hex');
const runtimePassword = randomBytes(32).toString('hex');
const temporary = mkdtempSync(join(tmpdir(), 'tnm-auth02-test-'));
const certificate = join(temporary, 'localhost.crt');
const key = join(temporary, 'localhost.key');
const containers = [];
let pool;
let proxy;
let authPort;

function docker(args, env = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 120000,
    env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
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

async function main() {
  docker(['info', '--format', '{{.ServerVersion}}']);
  docker(['network', 'create', '--label', `tnm.auth02.test=${label}`,
    ...(process.env.AUTH02_TEST_NETWORK_SUBNET ? ['--subnet', process.env.AUTH02_TEST_NETWORK_SUBNET] : []), network]);
  docker(['run', '-d', '--name', dbContainer, '--label', `tnm.auth02.test=${label}`,
    '--network', network, '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD',
    'public.ecr.aws/supabase/postgres:17.11.0.002',
    // Docker grants postgres managed-table policy DDL through supautils; test without that Cloud-dependent override.
    // Preserve the pinned image's configuration directory when overriding its command.
    'postgres', '-D', '/etc/postgresql', '-c', 'supautils.policy_grants={}'], { POSTGRES_PASSWORD: password });
  containers.push(dbContainer);
  const dbPort = port(dbContainer, 5432);
  const origin = `postgresql://supabase_admin:${password}@127.0.0.1:${dbPort}/`;
  const bootstrap = new Pool({ connectionString: `${origin}postgres`, connectionTimeoutMillis: 1000 });
  await ready(async () => (await bootstrap.query('SELECT 1')).rowCount === 1, 'Supabase PostgreSQL');
  // Match Cloud: postgres owns application DDL, GoTrue owns the managed auth schema.
  await bootstrap.query('CREATE DATABASE auth02_test OWNER postgres');
  await bootstrap.query(`ALTER ROLE supabase_auth_admin WITH LOGIN PASSWORD '${password}'`);
  await bootstrap.end();
  const databaseUrl = `${origin}auth02_test`;
  const identityDatabaseName = `idv01_test_${run}`;
  pool = new Pool({ connectionString: databaseUrl });
  await pool.query(`CREATE DATABASE ${identityDatabaseName} OWNER postgres`);
  await pool.query('CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin');
  // Marker plus Docker label prove this is this run's disposable DB, not an existing local project.
  await pool.query('CREATE TABLE public.auth02_test_environment (run_id text PRIMARY KEY)');
  await pool.query('INSERT INTO public.auth02_test_environment VALUES ($1)', [label]);
  await pool.query('CREATE SCHEMA extensions');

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
  await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const supabaseUrl = `https://127.0.0.1:${proxy.address().port}`;
  const { privateKey } = await generateKeyPair('ES256', { extractable: true });
  const signingKey = { ...await exportJWK(privateKey), kid: `auth02-test-${run}`, alg: 'ES256', use: 'sig', key_ops: ['sign', 'verify'] };
  const authEnv = {
    GOTRUE_API_HOST: '0.0.0.0', GOTRUE_API_PORT: '9999', API_EXTERNAL_URL: `${supabaseUrl}/auth/v1`,
    GOTRUE_SITE_URL: 'http://127.0.0.1:3000', GOTRUE_DB_DRIVER: 'postgres',
    GOTRUE_DB_DATABASE_URL: `postgresql://supabase_auth_admin:${password}@${dbContainer}:5432/auth02_test`,
    GOTRUE_JWT_SECRET: randomBytes(32).toString('hex'), GOTRUE_JWT_KEYS: JSON.stringify([signingKey]),
    GOTRUE_JWT_ISSUER: `${supabaseUrl}/auth/v1`, GOTRUE_JWT_AUD: 'authenticated', GOTRUE_JWT_EXP: '3600',
    GOTRUE_JWT_ADMIN_ROLES: 'service_role', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
    GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_MAILER_AUTOCONFIRM: 'true',
    GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED: 'true', GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL: '10',
    GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED: 'true',
    GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI: 'pg-functions://auth02_test/public/auth02_session_admission',
    GOTRUE_RATE_LIMIT_TOKEN_REFRESH: '1000', GOTRUE_RATE_LIMIT_EMAIL_SENT: '1000',
    GOTRUE_RATE_LIMIT_SIGN_IN_SIGN_UPS: '1000', GOTRUE_LOG_LEVEL: 'error',
  };
  docker(['run', '-d', '--name', authContainer, '--label', `tnm.auth02.test=${label}`,
    '--network', network, '-p', '127.0.0.1::9999',
    ...Object.keys(authEnv).flatMap((name) => ['-e', name]), 'public.ecr.aws/supabase/gotrue:v2.197.0'], authEnv);
  containers.push(authContainer);
  authPort = port(authContainer, 9999);
  await ready(async () => (await fetch(`http://127.0.0.1:${authPort}/health`)).ok, 'GoTrue v2.197.0');
  const health = await (await fetch(`http://127.0.0.1:${authPort}/health`)).json();
  if (health.version !== 'v2.197.0') throw new Error('Unexpected GoTrue runtime version');
  // GoTrue supplies its real auth schema first. Apply every application migration verbatim,
  // including the baseline seed, tuition constraints and registry; never a reduced test schema.
  const migrations = new URL('../../../supabase/migrations/', import.meta.url);
  await pool.query('CREATE TABLE public.auth02_test_migrations (name text PRIMARY KEY, sha256 text NOT NULL)');
  for (const name of readdirSync(migrations).filter((name) => /^\d+_.*\.sql$/.test(name)).sort()) {
    const sql = readFileSync(new URL(name, migrations), 'utf8');
    try {
      await pool.query(sql);
      await pool.query('INSERT INTO public.auth02_test_migrations VALUES ($1,$2)', [name, createHash('sha256').update(sql).digest('hex')]);
    }
    catch (error) { throw new Error(`Migration ${name} failed (${error.code ?? 'unknown'}): ${error.message.split('\n')[0]}`); }
  }
  await pool.query(`ALTER ROLE tnm_backend PASSWORD '${runtimePassword}'`);
  const adminToken = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'ES256', kid: signingKey.kid })
    .setIssuer(`${supabaseUrl}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('1h').sign(privateKey);
  const ownerResponse = await fetch(`http://127.0.0.1:${authPort}/admin/users`, { method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `auth02-probe-${run}@example.test`, password: randomBytes(20).toString('hex'), email_confirm: true }) });
  if (!ownerResponse.ok) throw new Error(`Local Auth test-user creation failed (${ownerResponse.status})`);
  const owner = await ownerResponse.json();
  console.log(`Supabase Local test stack ready: PostgreSQL 17 / GoTrue v2.197.0; run ${label}`);
  // Real multi-request Docker journeys need more than Vitest's 5s unit-test default.
  const testEnvironment = { ...process.env,
      NODE_EXTRA_CA_CERTS: certificate, AUTH02_LOCAL_INTEGRATION: '1', AUTH02_TEST_RUN_ID: label,
      AUTH02_TEST_SUPABASE_URL: supabaseUrl, AUTH02_TEST_ADMIN_TOKEN: adminToken,
      AUTH02_TEST_RUNTIME_DATABASE_URL: `postgresql://tnm_backend:${runtimePassword}@127.0.0.1:${dbPort}/auth02_test`,
      AUTH01_TEST_DATABASE_URL: databaseUrl, AUTH01_PERSISTENCE_DB_TESTS: '1',
      AUTH02_TEST_DATABASE_URL: databaseUrl, AUTH02_PERSISTENCE_DB_TESTS: '1', AUTH02_TEST_AUTH_USER_ID: owner.id,
      CLASS_TUITION_DB_TESTS: '1', CLASS_TUITION_TEST_DATABASE_URL: databaseUrl,
      IDV01_TEST_DATABASE_URL: `${origin}${identityDatabaseName}`,
    };
  // Tuition persistence needs the runtime journey's committed synthetic role fixtures.
  for (const files of [
    ['test/session-revocation.persistence.spec.ts', 'test/auth-admission.persistence.spec.ts', 'test/auth-local.integration.spec.ts',
      'test/backend-role.integration.spec.ts', 'test/identity.persistence.spec.ts'],
    ['test/class-tuition.persistence.spec.ts'],
  ]) {
    const child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--no-file-parallelism',
      '--testTimeout=30000', ...files], { cwd: root, stdio: 'inherit', env: testEnvironment });
    process.exitCode = await new Promise((resolve) => child.on('exit', (code) => resolve(code ?? 1)));
    if (process.exitCode !== 0) break;
  }
  if (process.exitCode === 0) {
    const e2e = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.config.e2e.ts',
      '--no-file-parallelism', '--testTimeout=30000'], {
      cwd: root, stdio: 'inherit', env: { ...process.env,
        DATABASE_URL: `postgresql://tnm_backend:${runtimePassword}@127.0.0.1:${dbPort}/auth02_test`,
      },
    });
    process.exitCode = await new Promise((resolve) => e2e.on('exit', (code) => resolve(code ?? 1)));
  }
}

try { await main(); } catch (error) {
  // Never print Docker env, raw tokens or connection strings on a setup failure.
  console.error(`AUTH-02 local setup failed: ${error.message.split('\n')[0]}`);
  process.exitCode = 1;
} finally {
  if (proxy) { proxy.closeAllConnections(); await new Promise((resolve) => proxy.close(resolve)); }
  if (pool) await pool.end();
  for (const name of containers.reverse()) {
    const actual = docker(['inspect', '--format', '{{index .Config.Labels "tnm.auth02.test"}}', name]);
    if (actual !== label) {
      console.error('Refusing to stop an unowned container');
      process.exitCode = 1;
      continue;
    }
    docker(['stop', name]);
  }
  // Keep stopped containers, volumes and security history. Never delete existing local data.
}
