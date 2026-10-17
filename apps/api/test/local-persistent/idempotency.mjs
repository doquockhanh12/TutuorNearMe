import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadContext } from './runtime.mjs';
import { seedAccounts } from './accounts.mjs';
import { snapshot } from './persistence.mjs';

const ctx = await loadContext(), before = await snapshot(ctx);
execFileSync(process.execPath, [fileURLToPath(new URL('./cli.mjs', import.meta.url)), 'seed'], { stdio: 'pipe', windowsHide: true });
assert.deepEqual(await snapshot(ctx), before, 'Reseed changed data, passwords or funding');
const original = readFileSync(ctx.accountsPath);
try {
  // Simulate interruption after Auth creation, before its ID was checkpointed.
  const manifest = JSON.parse(original); delete manifest.accounts[0].authUserId;
  writeFileSync(ctx.accountsPath, JSON.stringify(manifest), { mode: 0o600 });
  await seedAccounts(ctx);
  assert.deepEqual(await snapshot(ctx), before, 'Interrupted Auth recovery changed identities or passwords');
} finally { writeFileSync(ctx.accountsPath, original, { mode: 0o600 }); }
const report = { status: 'PASS', repeatedSeed: 'Exact business/Auth/password/ledger digests unchanged',
  interruptedAuthCheckpoint: 'Existing namespace-owned identity recovered without resetting password', before };
writeFileSync(`${ctx.artifactDir}/idempotency-results.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
