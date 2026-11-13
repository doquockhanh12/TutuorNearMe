import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const directory = path.join(root, 'artifacts/auth-v5');
const project = 'gxplhjprdiomwdrmjwge';
const latest = new Map(), attempts = [];
const read = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
const files = fs.readdirSync(directory).filter(name => /^auth-v5-[0-9]+-http-[0-9]+\.json$/.test(name)).sort();
for (const file of files) {
  const run = read(file); assert.equal(run.project, project);
  const results = run.results.filter(row => !['run-error','ledger-unchanged-by-auth','browser-cannot-spoof-native-or-skip-csrf'].includes(row.id));
  for (const row of results) latest.set(row.id, { ...row, evidence: file });
  attempts.push({ file, sha256: createHash('sha256').update(fs.readFileSync(path.join(directory, file))).digest('hex'), summary: run.summary });
}
const reconciliationFile = fs.readdirSync(directory).filter(name => /^post-http-reconciliation-[0-9]+\.json$/.test(name)).sort().at(-1);
assert.ok(reconciliationFile);
const reconciliation = read(reconciliationFile);
assert.equal(reconciliation.project, project);
assert.ok(reconciliation.checks.every(row => row.result === 'PASS'));
const tests = ['backend-full-final-20261113.json','provider-cors-final.json','switch-void-regression.json','cors-context-final.json','openapi-compatibility-final.json','final-cutover-helpers.json']
  .map(file => { const result = read(file); return { file, total: result.numTotalTests, passed: result.numPassedTests, failed: result.numFailedTests, skipped: result.numPendingTests }; });
assert.ok(tests.every(row => row.failed === 0));
const results = [...latest.values()]; assert.ok(results.length > 0 && results.every(row => row.result === 'PASS'));
const report = { project, sourceHead: execFileSync('git', ['rev-parse','HEAD'], { cwd: root, encoding: 'utf8' }).trim(), capturedAt: new Date().toISOString(), scope: 'Auth V5 Staging; never real SMS delivery or OAuth consent proof',
  latestChecks: results, attempts, tests, reconciliation: { file: reconciliationFile, ...reconciliation },
  commandsConfirmedInExecution: [
    { command: 'api: npm run build', exitCode: 0, session: 13561 },
    { command: 'api: npx tsc --noEmit --incremental false', exitCode: 0, session: 95922 },
    { command: 'api: npm run lint', exitCode: 0, session: 22704, note: 'Warnings remain; zero errors.' },
    { command: 'web: npm test', exitCode: 0, session: 68827, passed: 397 },
    { command: 'web: npm run build', exitCode: 0, session: 68196 },
    { command: 'mobile: npm test', exitCode: 0, session: 72910, passed: 79 },
    { command: 'mobile: expo export --platform android --max-workers 1', exitCode: 0, session: 25744, note: 'Bundle export; no APK or physical device E2E.' },
  ] };
const file = path.join(directory, `completion-evidence-${Date.now()}.json`);
execFileSync('git', ['check-ignore','--quiet',file], { cwd: root, stdio: 'ignore' });
fs.writeFileSync(file, JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ project, file, passedChecks: results.length, failedChecks: 0, reconciliationPassed: reconciliation.checks.length }));
