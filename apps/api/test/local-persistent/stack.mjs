import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { exportJWK, generateKeyPair } from 'jose';
import { namespace, labelKey, names, ports, images, dbName, artifactDir, environmentPath,
  migrationsDir, docker, inspect, readEnvironment, contextFromEnvironment, assertResources,
  migrationFiles, migrationHash, schemaSignature, verifySchemaManifest, loadContext, pool } from './runtime.mjs';

async function ready(probe, description) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if (await probe()) return; } catch { /* Retry startup only. */ }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`${description} unavailable`);
}
function assertLabel(resource, env, kind) {
  const labels = kind === 'container' ? resource?.Config?.Labels : resource?.Labels;
  if (labels?.[labelKey] !== env.environmentId) throw new Error(`Refusing existing unowned ${kind}`);
}
function localProxy(ctx, path = '/_local-test/health', stop = false) {
  return new Promise((resolve, reject) => {
    const req = request(`${ctx.supabaseUrl}${path}`, { ca: readFileSync(ctx.certificate), timeout: 3000,
      method: stop ? 'POST' : 'GET', headers: stop ? { 'X-Local-Test-Control': ctx.markerSecret } : {} }, response => {
      let body = ''; response.on('data', chunk => body += chunk); response.on('end', () => {
        try { resolve(stop ? response.statusCode === 200 : JSON.parse(body).environmentId === ctx.environmentId); }
        catch { reject(new Error('Unexpected proxy identity')); }
      });
    }); req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Proxy timeout'))); req.end();
  });
}
export async function up() {
  docker(['info', '--format', '{{.ServerVersion}}']);
  mkdirSync(artifactDir, { recursive: true });
  if (!existsSync(environmentPath)) {
    for (const [kind, name] of [['container', names.db], ['container', names.auth], ['network', names.network], ['volume', names.volume]]) {
      if (inspect(kind, name)) throw new Error('Existing persistent resource without environment identity; refusing adoption');
    }
    const { privateKey } = await generateKeyPair('ES256', { extractable: true });
    const env = { namespace, environmentId: randomUUID(), markerSecret: randomBytes(32).toString('hex'),
      databasePassword: randomBytes(32).toString('hex'), runtimePassword: randomBytes(32).toString('hex'),
      jwtSecret: randomBytes(32).toString('hex'), csrfHmacKey: randomBytes(32).toString('base64url'),
      signingKey: { ...await exportJWK(privateKey), kid: `persistent-${randomUUID()}`, alg: 'ES256', use: 'sig', key_ops: ['sign', 'verify'] } };
    writeFileSync(environmentPath, `${JSON.stringify(env, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  }
  const env = readEnvironment(), ctx = contextFromEnvironment(env);
  for (const [kind, name] of [['network', names.network], ['volume', names.volume]]) {
    const resource = inspect(kind, name);
    if (resource) assertLabel(resource, env, kind);
    else docker([kind, 'create', '--label', `${labelKey}=${env.environmentId}`,
      ...(kind === 'network' ? ['--subnet', '172.16.253.0/28'] : []), name]);
  }
  const existingDb = inspect('container', names.db);
  if (existingDb) { assertLabel(existingDb, env, 'container'); if (!existingDb.State.Running) docker(['start', names.db]); }
  else docker(['run', '-d', '--name', names.db, '--label', `${labelKey}=${env.environmentId}`, '--network', names.network,
    '-p', `127.0.0.1:${ports.db}:5432`, '-v', `${names.volume}:/var/lib/postgresql/data`, '-e', 'POSTGRES_PASSWORD',
    images.db, 'postgres', '-D', '/etc/postgresql', '-c', 'supautils.policy_grants={}'], { POSTGRES_PASSWORD: env.databasePassword });
  const bootstrap = new Pool({ connectionString: ctx.adminDatabaseUrl.replace(`/${dbName}`, '/postgres'), connectionTimeoutMillis: 1000 });
  try {
    await ready(async () => (await bootstrap.query('SELECT 1')).rowCount === 1, 'PostgreSQL 17');
    const exists = (await bootstrap.query('SELECT 1 FROM pg_database WHERE datname=$1', [dbName])).rowCount === 1;
    if (!exists) await bootstrap.query(`CREATE DATABASE ${dbName} OWNER postgres`);
    await bootstrap.query(`ALTER ROLE supabase_auth_admin WITH LOGIN PASSWORD '${env.databasePassword}'`);
  } finally { await bootstrap.end(); }
  const db = pool(ctx);
  try {
    const markerExists = (await db.query("SELECT to_regclass('local_test_control.environment') AS marker")).rows[0].marker;
    if (!markerExists) {
      const count = (await db.query("SELECT count(*)::int AS count FROM pg_tables WHERE schemaname='public'")).rows[0].count;
      if (count !== 0) throw new Error('Unmarked nonempty database; refusing to initialize');
      await db.query('BEGIN');
      try {
        await db.query('CREATE SCHEMA local_test_control; REVOKE ALL ON SCHEMA local_test_control FROM PUBLIC; CREATE TABLE local_test_control.environment(environment_id uuid PRIMARY KEY,secret text NOT NULL,namespace text NOT NULL); CREATE TABLE local_test_control.migrations(name text PRIMARY KEY,sha256 text NOT NULL)');
        await db.query('INSERT INTO local_test_control.environment VALUES($1,$2,$3)', [env.environmentId, env.markerSecret, namespace]);
        await db.query('CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION supabase_auth_admin; CREATE SCHEMA IF NOT EXISTS extensions');
        await db.query('COMMIT');
      } catch (error) { await db.query('ROLLBACK'); throw error; }
    }
    const marker = (await db.query('SELECT * FROM local_test_control.environment')).rows;
    if (marker.length !== 1 || marker[0].environment_id !== env.environmentId || marker[0].secret !== env.markerSecret || marker[0].namespace !== namespace) throw new Error('Database identity mismatch');
    if (!existsSync(ctx.certificate)) {
      const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
      execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${artifactDir}/localhost.key`,
        '-out', ctx.certificate, '-days', '365', '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    }
    const existingAuth = inspect('container', names.auth);
    if (existingAuth) { assertLabel(existingAuth, env, 'container'); if (!existingAuth.State.Running) docker(['start', names.auth]); }
    else {
      const authEnv = { GOTRUE_API_HOST: '0.0.0.0', GOTRUE_API_PORT: '9999', API_EXTERNAL_URL: `${ctx.supabaseUrl}/auth/v1`,
        GOTRUE_SITE_URL: 'http://127.0.0.1:5173', GOTRUE_DB_DRIVER: 'postgres',
        GOTRUE_DB_DATABASE_URL: `postgresql://supabase_auth_admin:${env.databasePassword}@${names.db}:5432/${dbName}`,
        GOTRUE_JWT_SECRET: env.jwtSecret, GOTRUE_JWT_KEYS: JSON.stringify([env.signingKey]), GOTRUE_JWT_ISSUER: `${ctx.supabaseUrl}/auth/v1`,
        GOTRUE_JWT_AUD: 'authenticated', GOTRUE_JWT_EXP: '3600', GOTRUE_JWT_ADMIN_ROLES: 'service_role', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
        GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_MAILER_AUTOCONFIRM: 'true', GOTRUE_DISABLE_SIGNUP: 'true',
        GOTRUE_EXTERNAL_PHONE_ENABLED: 'false', GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED: 'true', GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL: '10',
        GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED: 'true', GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI: `pg-functions://${dbName}/public/auth02_session_admission`,
        GOTRUE_RATE_LIMIT_SIGN_IN_SIGN_UPS: '1000', GOTRUE_RATE_LIMIT_TOKEN_REFRESH: '1000', GOTRUE_RATE_LIMIT_EMAIL_SENT: '1000', GOTRUE_LOG_LEVEL: 'error' };
      docker(['run', '-d', '--name', names.auth, '--label', `${labelKey}=${env.environmentId}`, '--network', names.network,
        '-p', `127.0.0.1:${ports.auth}:9999`, ...Object.keys(authEnv).flatMap(key => ['-e', key]), images.auth], authEnv);
    }
    assertResources(env);
    await ready(async () => (await fetch(`${ctx.authUrl}/health`)).ok, 'GoTrue v2.197.0');
    const client = await db.connect();
    try {
      await client.query("SELECT pg_advisory_lock(hashtext('tnm-persistent-test-migrations'))");
      const history = (await client.query('SELECT * FROM local_test_control.migrations ORDER BY name')).rows;
      const files = migrationFiles();
      if (history.some((row, index) => row.name !== files[index] || row.sha256 !== migrationHash(row.name))) throw new Error('Migration history drift; refusing automatic repair');
      const hasManifest = (await client.query("SELECT to_regclass('local_test_control.schema_manifest') AS manifest")).rows[0].manifest;
      if (hasManifest) await verifySchemaManifest(client);
      for (const name of files.slice(history.length)) {
        try { await client.query(readFileSync(new URL(name, migrationsDir), 'utf8')); }
        catch (error) { await client.query('ROLLBACK'); throw new Error(`Migration ${name} failed (SQLSTATE ${error.code ?? 'unknown'})`); }
        await client.query('INSERT INTO local_test_control.migrations VALUES($1,$2)', [name, migrationHash(name)]);
      }
      await client.query(`ALTER ROLE tnm_backend PASSWORD '${env.runtimePassword}'`);
      const manifest = await schemaSignature(client);
      await client.query('CREATE TABLE IF NOT EXISTS local_test_control.schema_manifest(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),sha256 text NOT NULL)');
      await client.query('INSERT INTO local_test_control.schema_manifest VALUES(true,$1) ON CONFLICT(singleton) DO UPDATE SET sha256=EXCLUDED.sha256', [manifest.sha256]);
      writeFileSync(`${artifactDir}/schema-manifest.local.json`, `${JSON.stringify({ environmentId: env.environmentId, ...manifest }, null, 2)}\n`, { mode: 0o600 });
    } finally { await client.query("SELECT pg_advisory_unlock(hashtext('tnm-persistent-test-migrations'))"); client.release(); }
  } finally { await db.end(); }
  let proxyRunning = false;
  try { proxyRunning = await localProxy(ctx); } catch { /* Start only this dedicated loopback listener. */ }
  if (!proxyRunning) {
    const child = spawn(process.execPath, [fileURLToPath(new URL('./auth-proxy.mjs', import.meta.url))], { detached: true, windowsHide: true, stdio: 'ignore' }); child.unref();
    await ready(() => localProxy(ctx), 'Local HTTPS Auth proxy');
  }
  await loadContext();
  console.log(`Persistent local stack ready: PostgreSQL 17 :${ports.db}, GoTrue :${ports.auth}, HTTPS Auth :${ports.proxy}. TEST MONEY — NO REAL VALUE.`);
  return ctx;
}
export async function down() {
  const env = readEnvironment(); assertResources(env, { allowStopped: true });
  const ctx = contextFromEnvironment(env);
  try { if (await localProxy(ctx)) await localProxy(ctx, '/_local-test/stop', true); } catch { /* Proxy may already be stopped. */ }
  for (const name of [names.auth, names.db]) {
    const item = inspect('container', name); assertLabel(item, env, 'container'); if (item.State.Running) docker(['stop', name]);
  }
  console.log('Persistent local containers stopped; named volume and all data retained.');
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'up') await up();
    else if (process.argv[2] === 'down') await down();
    else throw new Error('Usage: node test/local-persistent/stack.mjs up|down');
  } catch (error) { console.error(`Persistent local stack FAILED: ${error.message.split('\n')[0]}`); process.exitCode = 1; }
}
