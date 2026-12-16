import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, realpath, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { readSql, startTestCluster } from '../../../../../docs/planning/v4/acceptance/s0-infra/database.mjs';

const repository = new URL('../../../../../', import.meta.url);
const packageRequire = createRequire(new URL('apps/api/package.json', repository));
const { importJWK, SignJWT } = await import(pathToFileURL(packageRequire.resolve('jose')));
const { Client } = packageRequire('pg');
const exec = promisify(execFile);
const host = '127.0.0.1';
const version = 'v2.197.0';
const database = 'tnm_s1_auth';
const authUser = 'supabase_auth_admin';
const runtimeUser = 'tnm_backend';
const readinessPhone = '+12025550100';
const phone = '+12025550101';
const excluded = [
  '20261026120635_ekyc_tester_30_attempts_10_hour_allowance_20261026.sql',
  '20261027020241_ekyc_tester_30_attempts_5_hour_allowance_20261027.sql',
];

function loopbackOrigin(value, protocols) {
  const url = new URL(value);
  if (url.hostname !== host || !protocols.includes(url.protocol) || !url.port || url.href !== url.origin + '/') {
    throw new Error('The isolated Auth profile requires an explicit numeric-loopback origin and port');
  }
  return url.origin;
}

async function portableBinary(binaryPath) {
  const root = await realpath(fileURLToPath(new URL('tmp/s1-auth-portable/', repository)));
  const binary = await realpath(binaryPath);
  const location = relative(root, binary);
  if (!location || location === '..' || location.startsWith('..' + sep) || isAbsolute(location)
      || (process.platform === 'win32' && extname(binary) !== '.exe') || !(await stat(binary)).isFile()) {
    throw new Error('Expected the pinned real GoTrue executable under tmp/s1-auth-portable');
  }
  return binary;
}

async function availablePort() {
  const server = createServer();
  server.listen(0, host);
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

function redactError(error, secrets) {
  let text = String(error);
  for (const secret of secrets) text = text.replaceAll(secret, '[redacted]');
  return text.replace(/postgres(?:ql)?:\/\/[^\s"'\\]+/gu, '[local database URL]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/gu, '[redacted JWT]');
}

async function hostedInfrastructure(operator, authPassword) {
  const path = new URL('docs/planning/v4/acceptance/s0-infra/hosted-dependencies.sql', repository);
  const source = await readSql(path);
  const sql = source
    .replace('CREATE SCHEMA auth;', 'CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;')
    .replace(/^CREATE TABLE auth\.(users|sessions|identities) \([\s\S]*?^\);\n/gm, '')
    .replace(/^GRANT SELECT ON auth\.users, auth\.sessions, auth\.identities TO postgres;\n?/m, '');
  assert.notEqual(sql, source, 'Missing the S0 hosted-dependency split');
  assert.doesNotMatch(sql, /CREATE TABLE auth\./u, 'GoTrue must own its Auth tables');
  await operator.query(sql);
  await operator.query(`
    ALTER ROLE supabase_auth_admin LOGIN PASSWORD '${authPassword}';
    ALTER ROLE supabase_auth_admin IN DATABASE tnm_s1_auth SET search_path TO auth;
    GRANT CREATE ON DATABASE tnm_s1_auth TO supabase_auth_admin;
  `);
}

async function applyRepositoryMigrations(operator, beforeMigration) {
  await operator.query('GRANT SELECT ON auth.users, auth.sessions, auth.identities TO postgres');
  const path = new URL('supabase/migrations/', repository);
  const files = (await readdir(path)).filter(name => /^\d{14}_.+\.sql$/u.test(name)).sort();
  const pending = files.filter(name => !excluded.includes(name));
  for (const name of pending) {
    try {
      await beforeMigration?.(name, operator);
      await operator.query(await readSql(new URL(name, path)));
    } catch (error) {
      throw new Error(`Repository migration ${name} failed [${error.code ?? 'unknown'}]: ${error.message}`);
    }
  }
  return pending.length;
}

async function waitForHealth(authUrl, child, getOutput) {
  const attempts = 60;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`GoTrue exited on startup: ${getOutput()}`);
    try {
      const response = await fetch(authUrl + '/health', { redirect: 'error', signal: AbortSignal.timeout(300) });
      if (response.ok) return await response.json();
    } catch (error) {
      if (attempt + 1 === attempts) throw new Error(`GoTrue loopback health failed: ${getOutput() || error.message}`);
    }
    await sleep(150);
  }
  throw new Error('GoTrue loopback health timed out');
}

export async function startPortableAuthProfile({
  binaryPath = process.env.S1_AUTH_BINARY || fileURLToPath(new URL('tmp/s1-auth-portable/auth-v2.197.0.exe', repository)),
  frontendOrigin = 'http://127.0.0.1:5173',
  authGatewayOrigin,
  smtpPort,
  beforeMigration,
} = {}) {
  const binary = await portableBinary(binaryPath);
  const frontend = loopbackOrigin(frontendOrigin, ['http:', 'https:']);
  const gateway = authGatewayOrigin && loopbackOrigin(authGatewayOrigin, ['https:']);
  if (smtpPort !== undefined && (!Number.isSafeInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)) {
    throw new Error('Expected the listening port of a loopback SMTP fixture');
  }
  const cwd = fileURLToPath(new URL('./', import.meta.url));
  const systemEnvironment = { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR };
  const reportedVersion = await exec(binary, ['version'], { cwd, env: systemEnvironment, windowsHide: true, timeout: 5000 });
  assert.match(reportedVersion.stdout + reportedVersion.stderr, /\bv2\.197\.0\b/u, 'Unexpected portable GoTrue version');
  const cluster = await startTestCluster();
  let operator, child, childExit, stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      if (child?.exitCode === null && child?.signalCode === null) {
        child.kill();
        await childExit;
      }
      await operator?.end();
    } finally {
      await cluster.stop();
    }
  };
  const authPassword = randomBytes(32).toString('hex');
  const runtimePassword = randomBytes(32).toString('hex');
  const legacySecret = randomBytes(32).toString('hex');
  const otp = String(randomInt(100000, 1000000));
  const smokeOtp = String(randomInt(100000, 1000000));
  const secrets = [authPassword, runtimePassword, legacySecret, otp, smokeOtp];
  try {
    const dbAdmin = await cluster.connect();
    try {
      await dbAdmin.query('CREATE DATABASE tnm_s1_auth TEMPLATE template0');
    } finally {
      await dbAdmin.end();
    }
    operator = await cluster.connect(database);
    await hostedInfrastructure(operator, authPassword);
    const dbUrl = (user, password) => `postgresql://${user}:${password}@${host}:${cluster.port}/${database}?sslmode=disable`;
    const authPort = await availablePort();
    const authUrl = `http://${host}:${authPort}`;
    const issuer = gateway ? gateway + '/auth/v1' : authUrl;
    const key = { ...generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }),
      kid: randomUUID(), alg: 'ES256', use: 'sig' };
    secrets.push(key.d);
    const signingKey = await importJWK(key, 'ES256');
    const createToken = role => new SignJWT({ role }).setProtectedHeader({ alg: 'ES256', kid: key.kid })
      .setIssuer(issuer).setAudience('authenticated').setIssuedAt().setExpirationTime('1h').sign(signingKey);
    const publishableKey = await createToken('anon');
    const serviceRoleKey = await createToken('service_role');
    secrets.push(publishableKey, serviceRoleKey);
    const authEnv = {
      ...systemEnvironment,
      GOTRUE_API_HOST: host,
      PORT: String(authPort),
      API_EXTERNAL_URL: issuer,
      GOTRUE_SITE_URL: frontend,
      GOTRUE_URI_ALLOW_LIST: frontend + '/auth/callback',
      GOTRUE_DB_DRIVER: 'postgres',
      ...(process.platform === 'linux' ? { GOTRUE_DB_MIGRATIONS_PATH: join(dirname(binary), 'migrations') } : {}),
      GOTRUE_DB_DATABASE_URL: dbUrl(authUser, authPassword),
      DB_NAMESPACE: 'auth',
      GOTRUE_JWT_ISSUER: issuer,
      GOTRUE_JWT_SECRET: legacySecret,
      GOTRUE_JWT_KEYS: JSON.stringify([{ ...key, key_ops: ['sign', 'verify'] }]),
      GOTRUE_JWT_ADMIN_ROLES: 'service_role',
      GOTRUE_JWT_AUD: 'authenticated',
      GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated',
      GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
      GOTRUE_EXTERNAL_PHONE_ENABLED: 'true',
      GOTRUE_DISABLE_SIGNUP: 'false',
      GOTRUE_MAILER_AUTOCONFIRM: 'false',
      ...(smtpPort === undefined ? {} : {
        GOTRUE_SMTP_HOST: host,
        GOTRUE_SMTP_PORT: String(smtpPort),
        GOTRUE_SMTP_ADMIN_EMAIL: 'no-reply@example.invalid',
      }),
      GOTRUE_SMS_AUTOCONFIRM: 'false',
      // GoTrue resolves the delivery provider only after checking its test OTP map.
      GOTRUE_SMS_PROVIDER: 'fixture-only',
      GOTRUE_SMS_TEST_OTP: `${readinessPhone}:${smokeOtp},${phone}:${otp}`,
      GOTRUE_SMS_TEST_OTP_VALID_UNTIL: new Date(Date.now() + 3_600_000).toISOString().replace(/\.\d+Z$/u, 'Z'),
      GOTRUE_LOG_LEVEL: 'warn',
      GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED: 'true',
    };
    try {
      await exec(binary, ['migrate'], { env: authEnv, cwd, windowsHide: true, timeout: 45000 });
    } catch (error) {
      throw new Error(`GoTrue Auth migration failed: ${redactError(error.stderr || error.message, secrets)}`);
    }
    const migrationCount = await applyRepositoryMigrations(operator, beforeMigration);
    await operator.query(`ALTER ROLE tnm_backend WITH PASSWORD '${runtimePassword}'`);
    const runtimeDatabaseUrl = dbUrl(runtimeUser, runtimePassword);
    const runtime = new Client({ connectionString: runtimeDatabaseUrl, connectionTimeoutMillis: 1500 });
    try {
      await runtime.connect();
      const { rows: [role] } = await runtime.query('SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user');
      assert.deepEqual(role, { current_user: runtimeUser, rolsuper: false, rolbypassrls: false });
    } finally {
      await runtime.end();
    }

    child = spawn(binary, ['serve'], {
      env: { ...authEnv,
        GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED: 'true',
        GOTRUE_HOOK_BEFORE_USER_CREATED_URI: `pg-functions://${database}/tnm_private/auth_v5_before_user_created`,
        GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_ENABLED: 'true',
        GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI: `pg-functions://${database}/public/auth02_session_admission` },
      cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
    childExit = new Promise(resolve => child.once('close', resolve));
    let output = '';
    const remember = chunk => { output = (output + String(chunk)).slice(-2000); };
    child.stdout.on('data', remember);
    child.stderr.on('data', remember);
    const spawned = once(child, 'spawn');
    await spawned;
    const checkReadiness = async () => {
      const health = await waitForHealth(authUrl, child, () => redactError(output, secrets));
      assert.equal(health.version, version, 'Unexpected GoTrue build version');
      const { rows: [schemas] } = await operator.query(`SELECT
        to_regclass('auth.schema_migrations')::text AS auth_migrations,
        to_regclass('auth.sessions')::text AS auth_sessions,
        to_regprocedure('tnm_private.auth_v5_session_lookup(uuid)')::text AS account_lookup`);
      assert.ok(schemas.auth_migrations && schemas.auth_sessions && schemas.account_lookup);
      return { version: health.version, migrationCount, runtimeRole: runtimeUser };
    };
    await checkReadiness();
    const verifyFixtureOtp = async () => {
      const headers = { 'Content-Type': 'application/json', apikey: publishableKey };
      const request = (path, body) => fetch(authUrl + path, {
        method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      const sent = await request('/otp', { phone: readinessPhone, create_user: true, channel: 'sms' });
      assert.equal(sent.status, 200, `GoTrue fixture OTP issuance returned HTTP ${sent.status}`);
      const verified = await request('/verify', { phone: readinessPhone, token: smokeOtp, type: 'sms' });
      assert.equal(verified.status, 200, `GoTrue fixture OTP verification returned HTTP ${verified.status}`);
      const result = await verified.json();
      assert.ok(result.user?.id && result.user.phone_confirmed_at && result.access_token && result.refresh_token,
        'GoTrue issued no verified phone session');
      const { rows: [session] } = await operator.query(`SELECT count(*)::int AS count
        FROM auth.sessions AS s JOIN public.app_session_bindings AS b ON b.session_id=s.id
        WHERE s.user_id=$1::uuid AND b.auth_user_id=s.user_id`, [result.user.id]);
      assert.equal(session.count, 1, 'GoTrue OTP did not admit the isolated Auth session');
      return { otpStatus: 'verified', authSessions: session.count };
    };
    return {
      operator, runtimeDatabaseUrl, authUrl, authPort, authGatewayOrigin: gateway, issuer,
      publishableKey, serviceRoleKey, phone, otp, migrationCount, checkReadiness, verifyFixtureOtp, stop,
    };
  } catch (error) {
    await stop();
    throw new Error(redactError(error.message, secrets));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ctx = await startPortableAuthProfile();
  try {
    console.log(JSON.stringify({ ...await ctx.checkReadiness(), ...await ctx.verifyFixtureOtp() }, null, 2));
  } finally {
    await ctx.stop();
  }
}
