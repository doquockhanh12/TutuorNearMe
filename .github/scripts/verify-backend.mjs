import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../apps/api/', import.meta.url));
const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const paths = ['src', 'test'].flatMap(dir =>
  readdirSync(new URL('../../apps/api/' + dir + '/', import.meta.url), { recursive: true })
    .filter(path => path.endsWith('.spec.ts')).map(path => dir + '/' + path.replaceAll('\\', '/')));
const seen = new Set();
const skipped = [];
const failed = [];
// Current opt-in cases need disposable service profiles or an attested scanner.
// Fail closed on any new skip outside this inventory, even if Vitest exits zero.
const skipLimits = {
  'test/auth-admission.persistence.spec.ts': 9,
  'test/auth-local.integration.spec.ts': 18,
  'test/backend-role.integration.spec.ts': 24,
  'test/bootstrap-remediation.integration.spec.ts': 2,
  'test/class-tuition.persistence.spec.ts': 5,
  'test/d07-remediation.integration.spec.ts': 12,
  'test/discovery-query.http.spec.ts': 3,
  'test/identity.persistence.spec.ts': 10,
  'test/offering-lifecycle.integration.spec.ts': 10,
  'test/phase12-security.integration.spec.ts': 14,
  'test/platform-security.integration.spec.ts': 9,
  'test/production-lifecycle.integration.spec.ts': 12,
  'test/security-v1-real-scan.spec.ts': 1,
  'test/session-revocation.persistence.spec.ts': 13,
  'test/tutor-setup.integration.spec.ts': 7,
};
for (const file of report.testResults) {
  const name = relative(root, file.name).replaceAll('\\', '/');
  seen.add(name);
  const count = file.assertionResults.filter(t => !['passed', 'failed'].includes(t.status)).length;
  if (count) skipped.push([name, count]);
  if (file.status === 'failed' || !file.assertionResults.length) failed.push(name);
}
const missing = paths.filter(path => !seen.has(path));
const unexpected = skipped.filter(([name, count]) => count > (skipLimits[name] ?? 0));
const summary = [
  '### Backend Vitest', '',
  `Discovered **${paths.length}** spec files in src and test. Missing results **${missing.length}**.`,
  `Cases **${report.numTotalTests}** · Passed **${report.numPassedTests}** · Failed **${report.numFailedTests}** · Skipped **${skipped.reduce((sum, [, count]) => sum + count, 0)}**`,
  '', ...missing.map(name => '- Missing ' + name), ...failed.map(name => '- Failed or empty ' + name),
  ...skipped.map(([name,count]) => `- Skipped ${count} in \`${name}\``),
  ...unexpected.map(([name]) => '- Unexpected skips in ' + name), '',
].join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
if (!paths.length || missing.length || failed.length || unexpected.length || report.numFailedTests || !report.numPassedTests) {
  throw Error('Backend test run incomplete or failing');
}
