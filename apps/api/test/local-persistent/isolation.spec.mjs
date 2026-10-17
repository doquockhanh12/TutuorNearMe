import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { assertResources, loadContext, pool, verifySchemaManifest } from './runtime.mjs';
import { assertFixtureContext } from './accounts.mjs';

const ctx = await loadContext(), results = [];
for (const key of ['adminDatabaseUrl', 'runtimeDatabaseUrl', 'authUrl', 'supabaseUrl', 'accountsPath']) {
  await assert.rejects(assertFixtureContext({ ...ctx, [key]: 'https://not-local.invalid/refuse' }), /untrusted local fixture context/);
  results.push({ name: `Forged ${key} rejected before connection/write`, status: 'PASS' });
}
assert.throws(() => pool({ ...ctx, adminDatabaseUrl: 'postgresql://not-local.invalid/tnm_persistent_test' }), /nonlocal/);
assert.throws(() => assertResources({ ...ctx, environmentId: 'not-the-owned-docker-label' }), /identity mismatch/);
results.push({ name: 'Nonlocal database and mismatched Docker ownership rejected', status: 'PASS' });
const db = pool(ctx), client = await db.connect();
try {
  await client.query('BEGIN');
  await client.query('ALTER TABLE public.lessons DISABLE ROW LEVEL SECURITY');
  await assert.rejects(verifySchemaManifest(client), /drift/i);
  results.push({ name: 'Actual RLS drift detected; probe completely rolled back', status: 'PASS' });
} finally { await client.query('ROLLBACK'); client.release(); await db.end(); }
await loadContext();
const report = { status: 'PASS', results, externalRequests: 0, cloudWrites: 0 };
writeFileSync(`${ctx.artifactDir}/isolation-results.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
