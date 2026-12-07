import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createMigrationSnapshot, digest, readSql, resetToSnapshot, startTestCluster } from './database.mjs';

const repository = new URL('../../../../../', import.meta.url);
const migrationsDirectory = new URL('supabase/migrations/', repository);
const fixture = await readSql(new URL('fixture-seed.sql', import.meta.url));
const dependencies = await readSql(new URL('hosted-dependencies.sql', import.meta.url));
const seedTimestamp = '2030-01-05T00:00:00.000Z';
const identifier = name => '"' + name.replaceAll('"', '""') + '"';

async function fingerprint(db) {
  const { rows: tables } = await db.query(
    "SELECT schemaname, tablename FROM pg_tables WHERE schemaname = ANY($1) ORDER BY schemaname, tablename",
    [['auth', 'public', 'storage', 'tnm_private']],
  );
  const qualifiedNames = tables.map(({ schemaname, tablename }) =>
    identifier(schemaname) + '.' + identifier(tablename));
  const statements = qualifiedNames.map(name =>
    'SELECT to_jsonb(t)::text AS data FROM ' + name + ' t ORDER BY (to_jsonb(t)::text) COLLATE "C"');
  // The result sets retain statement order while using one database round trip.
  const response = await db.query(statements.join(';\n'));
  const results = Array.isArray(response) ? response : [response];
  assert.equal(results.length, qualifiedNames.length, 'Every snapshot table must have one result set');
  const digest = createHash('sha256');
  let rowCount = 0;
  for (const [index, { rows }] of results.entries()) {
    digest.update(qualifiedNames[index] + '\0');
    for (const { data } of rows) digest.update(data + '\0');
    rowCount += rows.length;
  }
  return { sha256: digest.digest('hex'), tableCount: tables.length, rowCount };
}

const cluster = await startTestCluster();
let proof;
try {
  const ledger = await createMigrationSnapshot(cluster);
  const expected = (await readdir(migrationsDirectory)).filter(name => /^\d{14}_.+\.sql$/.test(name)).sort();
  assert.deepEqual(ledger.map(({ name }) => name), expected);
  const rounds = [];
  for (const round of [1, 2]) {
    const started = performance.now();
    const { database, db } = await resetToSnapshot(cluster, round);
    try {
      const before = await fingerprint(db);
      await db.query(fixture);
      const after = await fingerprint(db);
      assert.equal(after.rowCount - before.rowCount, 14, 'Seed must create 7 identities and 7 active accounts');
      assert.notEqual(after.sha256, before.sha256);
      const { rows: roles } = await db.query(
        `SELECT u.role, count(*)::integer AS accounts, min(u.created_at) AS first_created_at,
          max(u.created_at) AS last_created_at
          FROM public.users u JOIN auth.users a ON a.id = u.auth_user_id
          WHERE a.email LIKE 's0-%@example.invalid' AND u.status = 'active'
          GROUP BY u.role ORDER BY u.role`,
      );
      assert.deepEqual(roles.map(({ role, accounts }) => [role, accounts]), [
        ['admin', 2], ['learner', 2], ['super_admin', 1], ['tutor', 2],
      ]);
      for (const row of roles) {
        assert.equal(row.first_created_at.toISOString(), seedTimestamp);
        assert.equal(row.last_created_at.toISOString(), seedTimestamp);
      }
      // Exercise a second SuperAdmin identity in isolation while preserving the singleton index.
      await db.query('BEGIN');
      try {
        const primary = await db.query("SELECT id, auth_user_id FROM public.users WHERE role = 'super_admin'");
        assert.equal(primary.rowCount, 1);
        const alternateAuth = await db.query(`
          INSERT INTO auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
          VALUES (md5('tnm-s0-auth-super_admin-2')::uuid, 'authenticated', 'authenticated',
                  's0-super_admin-2@example.invalid', $1, $1, $1)
          RETURNING id
        `, [seedTimestamp]);
        const removed = await db.query('DELETE FROM public.users WHERE id = $1', [primary.rows[0].id]);
        assert.equal(removed.rowCount, 1);
        const alternate = await db.query(`
          INSERT INTO public.users (id, auth_user_id, username, email, full_name, display_name, role, status,
                                    email_verified_at, created_at, updated_at)
          VALUES (md5('tnm-s0-account-super_admin-2')::uuid, $1, 's0_super_admin_2',
                  's0-super_admin-2@example.invalid', 'S0 alternate SuperAdmin', 'S0 alternate SuperAdmin',
                  'super_admin', 'active', $2, $2, $2)
          RETURNING id, auth_user_id, email
        `, [alternateAuth.rows[0].id, seedTimestamp]);
        assert.equal(alternate.rowCount, 1);
        assert.notEqual(alternate.rows[0].id, primary.rows[0].id);
        assert.notEqual(alternate.rows[0].auth_user_id, primary.rows[0].auth_user_id);
        assert.equal(alternate.rows[0].email, 's0-super_admin-2@example.invalid');
      } finally {
        await db.query('ROLLBACK');
      }
      assert.deepEqual(await fingerprint(db), after, 'Alternate SuperAdmin simulation must leave the seed unchanged');
      const elapsedMs = Math.ceil(performance.now() - started);
      assert(elapsedMs < 10_000, 'One reset, seed and verification exceeded the 10-second S0 reset budget');
      rounds.push({
        round, database, elapsedMs, before, after, alternateSuperAdminRolledBack: true,
        accountsByRole: roles.map(({ role, accounts }) => ({ role, accounts })),
      });
    } finally {
      await db.end();
    }
  }
  assert.deepEqual(rounds[0].before, rounds[1].before);
  assert.deepEqual(rounds[0].after, rounds[1].after);
  const lockfiles = {};
  for (const file of ['apps/api/package-lock.json', 'apps/web/package-lock.json']) {
    lockfiles[file] = digest(await readFile(new URL(file, repository)));
  }
  proof = {
    id: 'BASE-02 / TF-OPS-05 reset portion',
    run: cluster.run,
    postgres: cluster.version,
    mode: 'Loopback only. Two local database clones of one LF migration snapshot. Managed Auth/Storage schemas are local stand-ins.',
    migrations: { applied: ledger.filter(row => !row.excluded).length, byFile: ledger },
    fixture: { timestamp: seedTimestamp, seedSha256: digest(fixture), hostedDependenciesSha256: digest(dependencies) },
    lockfiles,
    rounds,
  };
} finally {
  await cluster.stop();
}
if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(proof, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({
  test: proof.id,
  status: 'PASS',
  runId: proof.run,
  postgres: proof.postgres,
  appliedMigrations: proof.migrations.applied,
  excludedMigrations: proof.migrations.byFile.filter(row => row.excluded).map(row => row.name),
  rounds: proof.rounds.map(({ database, elapsedMs, after, accountsByRole }) => ({ database, elapsedMs, after, accountsByRole })),
  seedTimestamp,
}, null, 2));
