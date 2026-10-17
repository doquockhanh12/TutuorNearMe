import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const evidence = new URL('./', import.meta.url);
const root = new URL('../../', import.meta.url);
function read(name) {
  const bytes = readFileSync(new URL(name, evidence));
  return (bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8')).replace(/^\uFEFF/, '');
}
for (const name of readdirSync(evidence).filter(name => name.endsWith('.log') || name === 'npm-audit.json')) {
  writeFileSync(new URL(name, evidence), read(name));
}
const unit = read('unit-http-final.log');
const db = read('db-final.log');
if (!/924 passed \| 129 skipped/.test(unit)) throw new Error('Unit evidence mismatch');
for (const count of [104, 32, 24, 5]) {
  if (!db.includes(`Tests  ${count} passed (${count})`)) throw new Error(`DB evidence missing ${count}`);
}
for (const marker of ['Additive lifecycle migration late-failure rollback gate PASS',
  'Phase12 migration late-failure rollback gate PASS', 'Local pg_dump/pg_restore drill PASS']) {
  if (!db.includes(marker)) throw new Error(`DB gate missing: ${marker}`);
}
if (!read('openapi-export-final.log').includes('82 operations, 90 schemas')) throw new Error('OpenAPI evidence mismatch');
if (JSON.parse(read('npm-audit.json')).metadata.vulnerabilities.total !== 0) throw new Error('Unexpected audit finding');
const run = db.match(/run (auth02-disposable-[a-f0-9]+)/)?.[1];
if (!run) throw new Error('Missing disposable run identifier');
const summary = {
  date: '2026-10-13', status: 'IMPLEMENTED_AND_VERIFIED_LOCAL_ONLY', localRun: run,
  checks: [
    { command: 'npx tsc --noEmit --incremental false', exitCode: 0, status: 'PASS', log: 'typecheck-final.log' },
    { command: 'npm run lint', exitCode: 0, status: 'PASS', warnings: 10, errors: 0, log: 'lint-final.log' },
    { command: 'npm run openapi:export', exitCode: 0, status: 'PASS', includesBuild: true,
      operations: 82, schemas: 90, log: 'openapi-export-final.log' },
    { command: 'npm test -- --pool=threads --maxWorkers=2', exitCode: 0, status: 'PASS',
      passed: 924, skipped: 129, log: 'unit-http-final.log', note: 'Default environment-gated cases run in DB harness.' },
    { command: 'AUTH02_TEST_NETWORK_SUBNET=172.16.254.16/28 node test/auth02-local.mjs', exitCode: 0,
      status: 'PASS', waves: [104, 32, 24, 5], log: 'db-final.log',
      environmentGatedCasesExecuted: 129, staticCasesOverlappingDefaultSuite: 31,
      newOfferingCases: 10, newIndependentSecurityCases: 14,
      note: 'Not additive unique-test totals; assertions include anon/authenticated note denial.' },
    { command: 'npx prisma generate --config prisma7.config.ts', exitCode: 0, status: 'PASS', log: 'prisma-generate.log' },
    { command: 'npx prisma validate --config prisma7.config.ts', exitCode: 0, status: 'PASS', log: 'prisma-validate.log' },
    { command: 'npm audit --json', exitCode: 0, status: 'PASS', vulnerabilities: 0, log: 'npm-audit.json' },
    { command: 'git diff --check', exitCode: 0, status: 'PASS', log: 'diff-check.log' },
  ],
  migration: { path: 'supabase/migrations/20261012222944_phase12_offerings_conversations_lessons.sql',
    local: 'APPLIED_TO_DISPOSABLE_DB', lateFailureRollback: 'PASS', cloud: 'NOT_APPLIED_BY_THIS_BATCH' },
  restore: { status: 'LOCAL_SUBSET_PASS', verified: ['table inventory', 'RLS enabled/forced flags',
    'row counts for five tables', 'restricted runtime SELECT and NOSUPERUSER/NOBYPASSRLS'],
    unverified: ['full policy/grant/FK/index definition equivalence', 'full content equivalence', 'Cloud backup/recovery'] },
  privacy: { anon: 'SQLSTATE_42501_AND_NO_COLUMN_SELECT', authenticated: 'SQLSTATE_42501_AND_NO_COLUMN_SELECT',
    serviceRole: 'EXISTING_TRUSTED_SERVER_ACCESS_RETAINED', otherApplicationUsers: 'OWNER_RLS_AND_API_DENIAL_TESTED' },
  cloudSnapshot: { project: 'pwvvbcmdgepxetczlbvg', readOnly: true, migrationCount: 23,
    latest: '20261012161615_production_auth_learner_tutor_lifecycle', fullDriftAndRecovery: 'UNVERIFIED' },
  confirmedCriticalHighInChangedScope: 0,
  blocked: ['confirmed-lesson cancellation/reschedule', 'refund/compensation/settlement',
    'provider financial integrations', 'unapproved KYC/governance policies', 'area/radius filtering',
    'shared rich notes/attachments/realtime/push/email delivery'],
  productionReady: false, commitPushDeployPerformed: false,
};
writeFileSync(new URL('verification-summary.json', evidence), JSON.stringify(summary, null, 2) + '\n');
const paths = [
  'apps/api/src/classes/class-tuition.dto.ts', 'apps/api/src/classes/classes.service.ts',
  'apps/api/src/classes/classes.service.spec.ts', 'apps/api/src/classes/classes.controller.ts',
  'apps/api/src/classes/classes.module.ts', 'apps/api/src/classes/classes-read.service.ts',
  'apps/api/src/classes/class-management.controller.ts', 'apps/api/src/classes/class-creation.guard.ts',
  'apps/api/src/classes/class-creation.guard.spec.ts',
  'apps/api/src/tutors/discovery/tutor-discovery.service.ts',
  'apps/api/src/tutors/discovery/tutor-discovery.service.spec.ts',
  'apps/api/src/offerings/offerings.controller.ts', 'apps/api/src/offerings/offering.dto.ts',
  'apps/api/src/messaging/messaging.service.ts', 'apps/api/src/messaging/messaging.controller.ts',
  'apps/api/src/messaging/messaging.module.ts', 'apps/api/src/messaging/message.dto.ts',
  'apps/api/src/messaging/invitation-lifecycle.controller.ts',
  'apps/api/src/lessons/lessons.service.ts', 'apps/api/src/lessons/lessons.controller.ts',
  'apps/api/src/lessons/lessons.module.ts', 'apps/api/src/lessons/lesson-mutations.dto.ts',
  'apps/api/src/common/database-error.ts', 'apps/api/src/common/api-error.filter.ts',
  'apps/api/prisma/schema.prisma', 'apps/api/test/auth02-local.mjs',
  'apps/api/test/offering-validation.spec.ts', 'apps/api/test/offering-lifecycle.integration.spec.ts',
  'apps/api/test/phase12-lifecycle.http.spec.ts', 'apps/api/test/phase12-security.integration.spec.ts',
  'apps/api/test/discovery-phase2.http.spec.ts', 'apps/api/test/learner-lifecycle.http.spec.ts',
  'apps/api/test/production-lifecycle.integration.spec.ts', 'apps/api/test/export-openapi.mjs',
  'apps/api/test/openapi-responses.mjs', 'apps/api/test/openapi.spec.ts',
  'apps/api/tsconfig.build.tsbuildinfo',
  'supabase/migrations/20261012222944_phase12_offerings_conversations_lessons.sql',
  'docs/api/USER_APPROVED_RULES.md', 'docs/api/DECISIONS_PENDING.md', 'docs/api/API_CHECKLIST.md',
  'docs/api/README.md', 'docs/api/API_CONVENTIONS.md', 'docs/api/modules/TUTORS.md',
  'docs/api/modules/CLASS_TUITION.md', 'docs/api/modules/SCHEDULING.md', 'docs/api/modules/MESSAGING.md',
  'docs/api/PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md',
  'docs/api/PRODUCTION_ENDPOINT_INVENTORY.md', 'docs/api/openapi.json',
];
const files = paths.map(path => {
  const url = new URL(path, root);
  if (!existsSync(url)) throw new Error(`Manifest path missing: ${path}`);
  return { path, sha256: createHash('sha256').update(readFileSync(url)).digest('hex') };
});
writeFileSync(new URL('changed-paths.json', evidence), JSON.stringify({
  note: 'Focused Phase 1-2 ownership manifest. Existing uncommitted changes were retained; not a complete Git status or a claim that all content was newly authored. The tracked tsbuildinfo cache generated by build is retained.',
  evidenceDirectory: 'artifacts/backend-phase12/', files,
}, null, 2) + '\n');
console.log(`Recorded ${files.length} scoped paths; ${run}; local verification only.`);
