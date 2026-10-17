import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContext, backendEnvironment, pool } from './runtime.mjs';

const command = process.argv[2];
const apiRoot = fileURLToPath(new URL('../../', import.meta.url));
const child = (file, env, ctx) => new Promise((resolve, reject) => {
  if (existsSync(join(ctx.artifactDir, '.env'))) throw new Error('Unexpected .env in isolated runtime directory');
  const operatingSystemKeys = ['SystemRoot', 'WINDIR', 'PATH', 'Path', 'PATHEXT', 'COMSPEC', 'TEMP', 'TMP',
    'USERPROFILE', 'HOME', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'DOCKER_CONFIG', 'DOCKER_CONTEXT'];
  const cleanEnvironment = Object.fromEntries(operatingSystemKeys.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  const proc = spawn(process.execPath, [join(apiRoot, file), ...process.argv.slice(3)], {
    cwd: ctx.artifactDir, env: { ...cleanEnvironment, ...env }, stdio: 'inherit', windowsHide: true,
  });
  proc.on('error', reject); proc.on('exit', code => resolve(code ?? 1));
});

export async function preflight(ctx) {
  const db = pool(ctx);
  try {
    const schema = (await db.query(`SELECT
      (SELECT count(*)::int FROM pg_constraint WHERE connamespace='public'::regnamespace) AS constraints,
      (SELECT count(*)::int FROM pg_indexes WHERE schemaname='public') AS indexes,
      (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
        WHERE c.relnamespace='public'::regnamespace AND NOT t.tgisinternal) AS triggers,
      (SELECT count(*)::int FROM pg_policy) AS policies,
      (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid
        WHERE c.relnamespace='public'::regnamespace AND NOT i.indisvalid) AS invalid_indexes`)).rows[0];
    if (!schema.constraints || !schema.indexes || !schema.triggers || !schema.policies || schema.invalid_indexes) {
      throw new Error('Schema preflight failed');
    }
    const protectedTables = (await db.query(`SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity
      FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY($1::text[])`,
    [['users', 'tutor_profiles', 'tutor_availability_slots', 'lessons', 'financial_accounts', 'ledger_entries', 'ledger_transactions']])).rows;
    if (protectedTables.length !== 7 || protectedTables.some(row => !row.relrowsecurity)) throw new Error('Missing RLS');
    return { ...schema, protectedTables };
  } finally { await db.end(); }
}

async function run() {
  if (command === 'up' || command === 'down') {
    const stack = await import('./stack.mjs'); await stack[command](); return;
  }
  const ctx = await loadContext();
  if (command === 'persistence') {
    const { verifyPersistence } = await import('./persistence.mjs'); await verifyPersistence(); return;
  }
  if (command === 'start' || command === 'security') {
    process.exitCode = await child(`test/local-persistent/${command === 'start' ? 'serve' : 'security'}.mjs`, await backendEnvironment(ctx), ctx);
    return;
  }
  if (command === 'seed') {
    const schema = await preflight(ctx);
    if (process.argv.includes('--dry-run')) {
      console.log(JSON.stringify({ status: 'PASS', dryRun: true, namespace: ctx.namespace,
        schema, plannedAccounts: 40, testMoneyPerAccount: '30000000', externalPayments: 'no endpoints/providers started' }, null, 2));
      return;
    }
    const { seedAccounts } = await import('./accounts.mjs');
    const { seedData } = await import('./data.mjs');
    const { seedFinance } = await import('./finance.mjs');
    const db = pool(ctx), client = await db.connect();
    let finance, data, locked = false;
    try {
      locked = (await client.query("SELECT pg_try_advisory_lock(hashtext('tnm-persistent-seed')) AS locked")).rows[0].locked;
      if (!locked) throw new Error('Another persistent seed is already running');
      await seedAccounts(ctx);
      data = await seedData(ctx);
      await client.query('BEGIN'); ctx.client = client;
      finance = await seedFinance(ctx); await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally {
      if (locked) await client.query("SELECT pg_advisory_unlock(hashtext('tnm-persistent-seed'))");
      client.release(); await db.end(); delete ctx.client;
    }
    const result = { status: 'PASS', namespace: ctx.namespace, accounts: ctx.users.length, data, finance,
      moneyNotice: 'TEST MONEY — NO REAL VALUE', rollback: 'Each service operation is atomic; committed checkpoints are safely resumed on retry.' };
    writeFileSync(`${ctx.artifactDir}/seed-result.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2)); return;
  }
  if (command === 'verify') {
    const { verifyAccounts } = await import('./accounts.mjs');
    const { verifyData } = await import('./data.mjs');
    const { verifyFinance } = await import('./finance.mjs');
    const result = { status: 'PASS', schema: await preflight(ctx), accounts: await verifyAccounts(ctx),
      data: await verifyData(ctx), finance: await verifyFinance(ctx) };
    writeFileSync(`${ctx.artifactDir}/verification.json`, JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2)); return;
  }
  throw new Error('Use up, seed [--dry-run], verify, security, persistence, start or down');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run().catch(error => {
    console.error(`Persistent local ${command ?? 'command'} failed (${error.code ?? error.name ?? 'error'}). ${String(error.message).replace(/postgres(?:ql)?:\/\/\S+/g, '[redacted database URL]').slice(0, 240)}`);
    process.exitCode = 1;
  });
}
