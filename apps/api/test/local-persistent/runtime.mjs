import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { importJWK, SignJWT } from 'jose';

export const namespace = 'TutorNearMe-Persistent-Test';
export const labelKey = 'tnm.persistent-test';
export const dbName = 'tnm_persistent_test';
export const names = { db: 'tnm-persistent-test-db', auth: 'tnm-persistent-test-auth', network: 'tnm-persistent-test', volume: 'tnm-persistent-test-postgres' };
export const ports = { db: 55432, auth: 55433, proxy: 55434, api: 55435 };
export const artifactDir = fileURLToPath(new URL('../../../../artifacts/local-test/', import.meta.url));
export const environmentPath = `${artifactDir}/environment.local.json`;
export const accountsPath = `${artifactDir}/accounts.local.json`;
export const migrationsDir = new URL('../../../../supabase/migrations/', import.meta.url);
export const images = { db: 'public.ecr.aws/supabase/postgres:17.11.0.002', auth: 'public.ecr.aws/supabase/gotrue:v2.197.0' };

export function docker(args, env = {}) {
  try { return execFileSync('docker', args, { encoding: 'utf8', timeout: 120000,
    windowsHide: true, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
  catch { throw new Error(`Docker ${args[0]} failed; command details suppressed to protect credentials`); }
}
export function inspect(kind, name) {
  try { return JSON.parse(docker([kind, 'inspect', name]))[0]; } catch { return null; }
}
export function readEnvironment() {
  let env;
  try { env = JSON.parse(readFileSync(environmentPath, 'utf8')); } catch { throw new Error('Local environment file missing or invalid; run test:local:up'); }
  if (env.namespace !== namespace || !/^[a-f0-9]{64}$/.test(env.markerSecret) || !/^[a-f0-9-]{36}$/.test(env.environmentId)
    || !/^[a-f0-9]{64}$/.test(env.databasePassword) || !/^[a-f0-9]{64}$/.test(env.runtimePassword)) throw new Error('Invalid persistent environment identity');
  return env;
}
export function assertResources(env, { allowStopped = false } = {}) {
  const net = inspect('network', names.network), vol = inspect('volume', names.volume);
  if (net?.Labels?.[labelKey] !== env.environmentId || vol?.Labels?.[labelKey] !== env.environmentId
    || net.Driver !== 'bridge' || net.IPAM?.Config?.[0]?.Subnet !== '172.16.253.0/28'
    || vol.Driver !== 'local' || (vol.Options && Object.keys(vol.Options).length)) throw new Error('Persistent network/volume identity mismatch');
  for (const [kind, internal, host] of [['db', 5432, ports.db], ['auth', 9999, ports.auth]]) {
    const item = inspect('container', names[kind]);
    if (item?.Config?.Labels?.[labelKey] !== env.environmentId || item.Config.Image !== images[kind]
      || !item.NetworkSettings.Networks[names.network] || Object.keys(item.NetworkSettings.Networks).length !== 1) throw new Error(`Untrusted ${kind} container`);
    const binding = item.HostConfig.PortBindings[`${internal}/tcp`];
    if (binding?.length !== 1 || binding[0].HostIp !== '127.0.0.1' || Number(binding[0].HostPort) !== host) throw new Error(`Nonisolated ${kind} port`);
    if (!allowStopped && !item.State.Running) throw new Error(`Persistent ${kind} container is stopped; run test:local:up`);
    if (kind === 'db' && !item.Mounts.some(mount => mount.Type === 'volume' && mount.Name === names.volume && mount.Destination === '/var/lib/postgresql/data')) throw new Error('Database persistence mount mismatch');
    if (kind === 'auth') {
      const authEnv = Object.fromEntries(item.Config.Env.map(value => [value.slice(0, value.indexOf('=')), value.slice(value.indexOf('=') + 1)]));
      if (authEnv.GOTRUE_DB_DATABASE_URL !== `postgresql://supabase_auth_admin:${env.databasePassword}@${names.db}:5432/${dbName}`
        || authEnv.GOTRUE_JWT_ISSUER !== `https://127.0.0.1:${ports.proxy}/auth/v1`
        || authEnv.GOTRUE_JWT_KEYS !== JSON.stringify([env.signingKey])
        || authEnv.GOTRUE_HOOK_CUSTOM_ACCESS_TOKEN_URI !== `pg-functions://${dbName}/public/auth02_session_admission`
        || authEnv.GOTRUE_DISABLE_SIGNUP !== 'true') throw new Error('Local Auth database/issuer isolation mismatch');
    }
  }
}
export function contextFromEnvironment(env) {
  return { ...env, namespace, dbName, artifactDir, accountsPath, environmentPath, containers: names,
    adminDatabaseUrl: `postgresql://supabase_admin:${env.databasePassword}@127.0.0.1:${ports.db}/${dbName}`,
    runtimeDatabaseUrl: `postgresql://tnm_backend:${env.runtimePassword}@127.0.0.1:${ports.db}/${dbName}`,
    supabaseUrl: `https://127.0.0.1:${ports.proxy}`, authUrl: `http://127.0.0.1:${ports.auth}`,
    certificate: `${artifactDir}/localhost.crt`, apiUrl: `http://127.0.0.1:${ports.api}` };
}
export function pool(ctx, { runtime = false } = {}) {
  const connectionString = runtime ? ctx.runtimeDatabaseUrl : ctx.adminDatabaseUrl;
  const url = new URL(connectionString);
  if (url.hostname !== '127.0.0.1' || Number(url.port) !== ports.db || url.pathname !== `/${dbName}` || url.protocol !== 'postgresql:') throw new Error('Refusing a nonlocal persistent-test database URL');
  return new Pool({ connectionString, connectionTimeoutMillis: 5000, max: 5 });
}
export const migrationFiles = () => readdirSync(migrationsDir).filter(name => /^\d+_.*\.sql$/.test(name)).sort();
export const migrationHash = name => createHash('sha256').update(readFileSync(new URL(name, migrationsDir))).digest('hex');
export async function verifyMigrations(db) {
  const rows = (await db.query('SELECT name,sha256 FROM local_test_control.migrations ORDER BY name')).rows;
  const files = migrationFiles();
  if (rows.length !== files.length || rows.some((row, i) => row.name !== files[i] || row.sha256 !== migrationHash(row.name))) throw new Error('Persistent migration history/hash drift; run up to apply pending additive migrations');
}
export async function schemaSignature(db) {
  const schemas = "n.nspname IN ('public','tnm_private')";
  const queries = [
    `SELECT n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${schemas} AND c.relkind IN ('r','p','v','m','S') ORDER BY 1,2`,
    `SELECT n.nspname,c.relname,a.attname,a.attnum,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid) AS expression FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE ${schemas} AND a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p','v','m') ORDER BY 1,2,4`,
    `SELECT n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid,true) AS definition,k.convalidated FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${schemas} ORDER BY 1,2,3`,
    `SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes WHERE schemaname IN ('public','tnm_private') ORDER BY 1,2,3`,
    `SELECT n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,true) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${schemas} AND NOT t.tgisinternal ORDER BY 1,2,3`,
    `SELECT n.nspname,p.proname,p.oid::regprocedure::text AS signature,pg_get_functiondef(p.oid) AS definition,p.proacl::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE ${schemas} AND p.prokind IN ('f','p') ORDER BY 1,2,3`,
    "SELECT * FROM pg_policies WHERE schemaname IN ('public','tnm_private') ORDER BY schemaname,tablename,policyname",
    "SELECT nspname,nspacl::text FROM pg_namespace WHERE nspname IN ('public','tnm_private') ORDER BY 1",
    "SELECT n.nspname,d.defaclrole::regrole::text AS owner,d.defaclobjtype,d.defaclacl::text FROM pg_default_acl d JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname IN ('public','tnm_private') ORDER BY 1,2,3",
    "SELECT rolname,rolsuper,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls FROM pg_roles WHERE rolname='tnm_backend'",
    "SELECT schemaname,viewname,definition FROM pg_views WHERE schemaname IN ('public','tnm_private') ORDER BY 1,2",
  ];
  const rows = [];
  for (const query of queries) rows.push((await db.query(query)).rows);
  return { sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'), objects: rows.map(result => result.length) };
}
export async function verifySchemaManifest(db) {
  const baseline = (await db.query('SELECT sha256 FROM local_test_control.schema_manifest WHERE singleton=true')).rows;
  const actual = await schemaSignature(db);
  if (baseline.length !== 1 || baseline[0].sha256 !== actual.sha256) throw new Error('Live schema/index/trigger/function/RLS/grant drift detected; refusing test writes');
  return actual;
}
export async function loadContext({ requireProxy = true } = {}) {
  const env = readEnvironment();
  assertResources(env);
  const ctx = contextFromEnvironment(env), db = pool(ctx);
  try {
    const result = await db.query('SELECT environment_id,secret,namespace FROM local_test_control.environment');
    if (result.rowCount !== 1 || result.rows[0].environment_id !== env.environmentId || result.rows[0].secret !== env.markerSecret || result.rows[0].namespace !== namespace) throw new Error('Persistent database marker mismatch');
    const version = Number((await db.query('SHOW server_version_num')).rows[0].server_version_num);
    if (version < 170000 || version >= 180000) throw new Error('Expected PostgreSQL 17');
    await verifyMigrations(db);
    await verifySchemaManifest(db);
    const runtime = pool(ctx, { runtime: true });
    try {
      const role = (await runtime.query('SELECT current_user,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
      if (role.current_user !== 'tnm_backend' || role.rolsuper || role.rolbypassrls) throw new Error('Unsafe runtime DB role');
    } finally { await runtime.end(); }
  } finally { await db.end(); }
  const health = await (await fetch(`${ctx.authUrl}/health`, { signal: AbortSignal.timeout(5000) })).json();
  if (health.version !== 'v2.197.0') throw new Error('Unexpected local Auth version');
  if (requireProxy) {
    const { request } = await import('node:https');
    const health = await new Promise((resolve, reject) => {
      const req = request(`${ctx.supabaseUrl}/_local-test/health`, { ca: readFileSync(ctx.certificate), timeout: 5000 }, response => {
        let body = ''; response.on('data', chunk => body += chunk); response.on('end', () => { try { resolve(JSON.parse(body)); } catch { reject(new Error('Local HTTPS proxy unhealthy')); } });
      }); req.on('error', reject); req.on('timeout', () => req.destroy(new Error('Local HTTPS proxy timeout'))); req.end();
    });
    if (health.environmentId !== ctx.environmentId) throw new Error('Local HTTPS proxy identity mismatch');
  }
  return ctx;
}
export async function token(ctx, role) {
  const privateKey = { ...ctx.signingKey };
  delete privateKey.key_ops;
  return new SignJWT({ role }).setProtectedHeader({ alg: 'ES256', kid: ctx.signingKey.kid })
    .setIssuer(`${ctx.supabaseUrl}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('1h')
    .sign(await importJWK(privateKey, 'ES256'));
}
export const adminToken = ctx => token(ctx, 'service_role');
export async function backendEnvironment(ctx) {
  return { NODE_ENV: 'development', PORT: String(ports.api), DATABASE_URL: ctx.runtimeDatabaseUrl,
    SUPABASE_URL: ctx.supabaseUrl, SUPABASE_PUBLISHABLE_KEY: await token(ctx, 'anon'),
    FRONTEND_URL: 'http://127.0.0.1:5173', NODE_EXTRA_CA_CERTS: ctx.certificate,
    CSRF_HMAC_KEY: ctx.csrfHmacKey, AUTH_SESSION_REGISTRY_MODE: 'enforced', AUTH_SESSION_ADMISSION_READY: 'true' };
}
