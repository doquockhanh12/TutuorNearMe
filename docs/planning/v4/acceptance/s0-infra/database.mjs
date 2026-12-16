import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const repository = new URL('../../../../../', import.meta.url);
const require = createRequire(new URL('apps/api/package.json', repository));
const { Client, Pool } = require('pg');
const migrations = new URL('supabase/migrations/', repository);
const scratch = fileURLToPath(new URL('tmp/s0-postgres/', repository));
const portable = join(scratch, 'pg-17.12', 'pgsql', 'bin');
const localExclusions = {
  '20261026120635_ekyc_tester_30_attempts_10_hour_allowance_20261026.sql':
    'Hosted Staging one-off for a specific eKYC test account and a historic allowance window.',
  '20261027020241_ekyc_tester_30_attempts_5_hour_allowance_20261027.sql':
    'Hosted follow-up adjusting the expiration of the same historic single-account allowance.',
};
const user = 'tnm_s0_bootstrap';
const host = '127.0.0.1';
const normalizeLf = sql => sql.replace(/\r\n/g, '\n');

export const readSql = async file => normalizeLf(await readFile(file, 'utf8'));
export const digest = content => createHash('sha256').update(content).digest('hex');

function invoke(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${basename(command)} failed: ${result.stderr || result.stdout}`);
  return result.stdout;
}

async function availablePort() {
  const server = createServer();
  return await new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(0, host, () => {
      const { port } = server.address();
      server.close(error => error ? reject(error) : accept(port));
    });
  });
}

export async function startTestCluster({ connectionTimeoutMillis = 1500 } = {}) {
  await mkdir(scratch, { recursive: true });
  const scratchRoot = await realpath(scratch);
  const run = await mkdtemp(join(scratchRoot, 'tnm-s0-'));
  const data = join(run, 'data');
  const bindir = process.env.TNM_S0_PG_BIN || portable;
  const bin = name => join(bindir, process.platform === 'win32' ? `${name}.exe` : name);
  const version = invoke(bin('postgres'), ['--version']).trim();
  if (!/^postgres \(PostgreSQL\) 17\./.test(version)) throw new Error('S0 requires PostgreSQL 17.');

  const password = randomBytes(32).toString('hex');
  const passwordFile = join(run, '.pg-password');
  await writeFile(passwordFile, `${password}\n`, { flag: 'wx', mode: 0o600 });
  invoke(bin('initdb'), ['-D', data, '-U', user, '--encoding=UTF8', '--no-locale',
    '--auth-host=scram-sha-256', '--auth-local=scram-sha-256', `--pwfile=${passwordFile}`]);
  const port = await availablePort();
  // All clients use loopback TCP. Packaged Linux builds may default to a socket
  // directory owned by the system postgres user rather than the CI runner.
  // Match the non-LLVM Supabase fixture images on Linux runners that ship LLVM.
  const server = spawn(bin('postgres'), ['-D', data, '-h', host, '-p', String(port),
    '-c', 'timezone=UTC', '-c', 'unix_socket_directories=', '-c', 'jit=off'], {
    stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
  });
  let startupLog = '';
  const collectStartup = chunk => { startupLog = (startupLog + chunk).slice(-2048); };
  server.stderr.setEncoding('utf8').on('data', collectStartup);
  const failure = new Promise((_, reject) => server.once('error', reject));
  const connection = database => ({ host, port, user, password, database, connectionTimeoutMillis });
  const connect = async (database = 'postgres') => {
    const client = new Client(connection(database));
    await client.connect();
    return client;
  };
  const stop = async () => {
    if (server.exitCode === null) invoke(bin('pg_ctl'), ['-D', data, 'stop', '-m', 'fast', '-w']);
    const owned = await realpath(run);
    if (dirname(owned) !== scratchRoot || !basename(owned).startsWith('tnm-s0-')) {
      throw new Error('Refusing to clean a directory outside the S0 scratch root.');
    }
    await rm(owned, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };

  try {
    await Promise.race([failure, (async () => {
      for (let attempt = 0; attempt < 60; attempt += 1) {
        let client;
        try {
          client = await connect();
        } catch (error) {
          if (server.exitCode !== null || server.signalCode || attempt === 59) {
            const reason = startupLog.split(/\r?\n/).filter(line => /FATAL:|PANIC:|could not bind/.test(line)).slice(-3);
            const state = server.signalCode ?? server.exitCode ?? 'timeout';
            throw new Error(`Local PostgreSQL startup failed (${state}): ${reason.join(' ') || error.message}`, { cause: error });
          }
          await sleep(100);
          continue;
        }
        try {
          const { rows: [identity] } = await client.query(`SELECT current_user AS username,
            current_setting('data_directory') AS directory, current_setting('listen_addresses') AS addresses,
            current_setting('unix_socket_directories') AS sockets, current_setting('jit') AS jit`);
          if (identity.username !== user || resolve(identity.directory) !== resolve(data) ||
              identity.addresses !== host || identity.sockets !== '' || identity.jit !== 'off') {
            throw new Error('S0 will only use the local PostgreSQL process it started.');
          }
          server.stderr.off('data', collectStartup);
          server.stderr.resume();
          return;
        } finally {
          await client.end();
        }
      }
    })()]);
  } catch (error) {
    await stop();
    throw error;
  }

  const createPool = database => new Pool({ ...connection(database), max: 4 });
  return { connect, createPool, host, port, version, run: basename(run), stop };
}

export async function createMigrationSnapshot(cluster) {
  const admin = await cluster.connect();
  try {
    await admin.query('CREATE DATABASE tnm_s0_snapshot TEMPLATE template0');
  } finally {
    await admin.end();
  }
  const db = await cluster.connect('tnm_s0_snapshot');
  try {
    await db.query(await readSql(new URL('hosted-dependencies.sql', import.meta.url)));
    const ledger = [];
    for (const name of (await readdir(migrations)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort()) {
      const sql = await readSql(new URL(name, migrations));
      if (sql.includes('\r')) throw new Error(`Non-LF migration artifact: ${name}`);
      if (localExclusions[name]) {
        ledger.push({ name, sha256: digest(sql), excluded: localExclusions[name] });
        continue;
      }
      try {
        await db.query(sql);
      } catch (error) {
        throw new Error(`Migration ${name} failed [${error.code ?? 'unknown'}]: ${error.message}`);
      }
      ledger.push({ name, sha256: digest(sql) });
    }
    return ledger;
  } finally {
    await db.end();
  }
}

export async function resetToSnapshot(cluster, round) {
  if (round !== 1 && round !== 2) throw new Error('S0 reset only accepts rounds 1 and 2.');
  const database = `tnm_s0_round_${round}`;
  const admin = await cluster.connect();
  try {
    await admin.query(`CREATE DATABASE ${database} TEMPLATE tnm_s0_snapshot`);
  } finally {
    await admin.end();
  }
  return { database, db: await cluster.connect(database) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const cluster = await startTestCluster();
  try {
    const ledger = await createMigrationSnapshot(cluster);
    console.log(JSON.stringify({ version: cluster.version, migrationCount: ledger.filter(entry => !entry.excluded).length,
      excluded: ledger.filter(entry => entry.excluded) }, null, 2));
  } finally {
    await cluster.stop();
  }
}
