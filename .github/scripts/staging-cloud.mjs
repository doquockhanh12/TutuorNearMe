import { writeFileSync, unlinkSync, readFileSync, mkdtempSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const url = new URL(process.env.STAGING_DATABASE_URL);
const cert = process.env.STAGING_DB_CA;
if (url.username !== 'tnm_backend.gxplhjprdiomwdrmjwge' || url.hostname !== 'aws-0-ap-southeast-1.pooler.supabase.com'
  || url.pathname !== '/postgres' || url.search !== '?sslmode=verify-full' || url.protocol !== 'postgresql:' ||
  !cert?.includes('BEGIN CERTIFICATE') || cert.includes('PRIVATE')) throw Error('Staging configuration mismatch');
const dir = mkdtempSync(join(tmpdir(), 'tnm-stage-'));
const ca = join(dir, 'root.crt');
const path = join(dir,'read.json');
writeFileSync(ca, cert, {mode: 0o600});
try {
  url.searchParams.set('sslrootcert', ca);
  const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs','run','--config','vitest.config.e2e.ts',
    'test/read-api.db.e2e-spec.ts','--reporter=json','--outputFile='+path],
    { cwd:'apps/api', stdio:'ignore', timeout:150000, env:{PATH:process.env.PATH, SystemRoot:process.env.SystemRoot,
      HOME:process.env.HOME, NODE_ENV:'test', DATABASE_URL:url.href, CI:'true'} });
  assert.equal(result.status, 0, 'Staging read-only profile failed. Raw database output suppressed.');
  const report = JSON.parse(readFileSync(path));
  assert(report.numTotalTests >= 3 && report.numTotalTests === report.numPassedTests && report.success);
  console.log('Read-only Staging API, ownership and ledger cases passed:',report.numPassedTests);
} finally {
  unlinkSync(ca);
  try { unlinkSync(path); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  rmdirSync(dir);
}
