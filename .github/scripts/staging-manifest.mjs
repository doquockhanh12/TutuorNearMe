import assert from 'node:assert/strict';
import { readFileSync, appendFileSync } from 'node:fs';
import { basename } from 'node:path';

const [profile, file] = process.argv.slice(2);
const inventory = JSON.parse(readFileSync(new URL('./staging-cases.json', import.meta.url)));
const expected = inventory[profile];
assert(expected, 'Unknown profile');
const report = JSON.parse(readFileSync(file));
assert.equal(report.numFailedTests, 0);
assert.equal(report.numFailedTestSuites, 0);
const actual = [];
for (const suite of report.testResults) {
  assert.notEqual(suite.status, 'failed');
  for (const t of suite.assertionResults) {
    assert.equal(t.status, 'passed', t.fullName);
    actual.push(basename(suite.name) + ' / ' + t.fullName);
  }
}
assert.equal(report.numTotalTests, actual.length);
assert.equal(report.numPassedTests, actual.length);
assert.equal(new Set(actual).size, actual.length, 'Duplicate tests');
const missing = expected.filter(t => !actual.includes(t));
assert.deepEqual(missing, [], 'Missing mandatory integration tests');
const line = profile + ' — ' + expected.length + '/' + expected.length + ' mandatory cases passed. Total passed including shared tests ' + actual.length + '\n';
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line);
