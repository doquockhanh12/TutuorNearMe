import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const evidence = new URL('./', import.meta.url);
const root = new URL('../../', import.meta.url);
function read(url) {
  const bytes = readFileSync(url);
  return (bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8')).replace(/^\uFEFF/, '');
}
const log = name => read(new URL(name, evidence));
for (const name of readdirSync(evidence).filter(name => name.endsWith('.log'))) {
  writeFileSync(new URL(name, evidence), log(name));
}
if (!/983 passed \| 148 skipped/.test(log('unit-final.log'))) throw new Error('Unexpected unit evidence');
const db = log('db-final.log');
const counts = [...db.matchAll(/Tests\s+(\d+) passed \((\d+)\)/g)].map(match => Number(match[1]));
if (JSON.stringify(counts) !== JSON.stringify([109, 32, 24, 12, 2, 5])) throw new Error('Unexpected DB evidence');
for (const gate of ['Additive lifecycle migration late-failure rollback gate PASS',
  'Phase12 migration late-failure rollback gate PASS', 'D07 migration late-failure rollback gate PASS',
  'Local pg_dump/pg_restore drill PASS']) if (!db.includes(gate)) throw new Error(`Missing ${gate}`);
if (!log('openapi-build.log').includes('82 operations, 90 schemas')) throw new Error('OpenAPI mismatch');
const coverage = JSON.parse(read(new URL('endpoint-runtime-coverage.json', evidence)));
if (coverage.operations.length !== 82 || coverage.counts.runtimeDB !== 65 || coverage.counts.none !== 1) throw new Error('QA coverage mismatch');
const run = db.match(/run (auth02-disposable-[a-f0-9]+)/)?.[1];
if (!run) throw new Error('Missing run ID');
const summary = {
  localDate: '2026-10-14', status: 'LOCAL_REMEDIATION_PASS_PRODUCTION_UNVERIFIED', localRun: run,
  commands: [
    { command: 'npm test -- --pool=threads --maxWorkers=2', status: 'PASS', exitCode: 0,
      passed: 983, skipped: 148, failed: 0, log: 'unit-final.log' },
    { command: 'AUTH02_TEST_NETWORK_SUBNET=172.16.254.80/28 node test/auth02-local.mjs', status: 'PASS',
      exitCode: 0, waves: counts, environmentGatedExecuted: 148, staticOverlapWithUnit: 31,
      separateE2E: 5, note: 'Do not sum default and DB counts as unique tests.', log: 'db-final.log' },
    { command: 'npx tsc --noEmit --incremental false', status: 'PASS', exitCode: 0, log: 'typecheck-final.log' },
    { command: 'npm run lint', status: 'PASS', exitCode: 0, errors: 0, existingWarnings: 10, log: 'lint.log' },
    { command: 'npm run openapi:export', status: 'PASS', exitCode: 0, includesBuild: true,
      operations: 82, schemaComponents: 90, log: 'openapi-build.log' },
    { command: 'npx prisma generate --config prisma7.config.ts', status: 'PASS', exitCode: 0,
      evidence: 'Observed generate completed before typecheck/build/DB execution; generated client exercised by tests.' },
    { command: 'npx prisma validate --config prisma7.config.ts', status: 'PASS', exitCode: 0, log: 'prisma-validate.log' },
    { command: 'git diff --check', status: 'PASS', exitCode: 0, log: 'diff-check.log' },
  ],
  migration: { version: '20261013170223', localVerbatimMigrationsApplied: 25,
    lateFailureRollback: 'PASS', cloudAppliedByThisBatch: false },
  restore: { status: 'LOCAL_SUBSET_PASS', limits: 'Table/RLS flags, five row counts, restricted runtime SELECT/role attributes; not full schema/content or Cloud recovery.' },
  endpointCoverage: { ...coverage.counts, fullRecursiveJsonSchemaValidation: 0,
    note: 'Real and mocked assertions are partial; boundary-only and unverified operations are not claimed PASS.' },
  cloud: JSON.parse(read(new URL('cloud-migration-snapshot.json', evidence))),
  newRuntimeD07Cases: 12, newBuiltProductionBootstrapCases: 2,
  changedScopeConfirmedHighOrCriticalRemaining: 0,
  blockedPolicies: ['entirely outside Tutor availability', 'confirmed cancellation/reschedule/refund/compensation/settlement',
    'unapproved KYC/provider governance and financial integrations'],
  productionReadiness: false, frontendMobileAdminEdited: false, commitPushDeployPerformed: false,
};
writeFileSync(new URL('verification-summary.json', evidence), JSON.stringify(summary, null, 2) + '\n');
const paths = [
  'apps/api/src/auth/provisioning/provisioning.service.ts', 'apps/api/src/auth/auth-session.service.ts',
  'apps/api/src/auth/auth.controller.ts', 'apps/api/src/auth/supabase-jwt.verifier.ts',
  'apps/api/src/auth/provisioning/provisioning.service.spec.ts', 'apps/api/src/auth/auth-session.service.spec.ts',
  'apps/api/src/auth/auth.controller.spec.ts', 'apps/api/test/supabase-jwt.verifier.spec.ts',
  'apps/api/test/api-error.http.spec.ts', 'apps/api/test/auth-registry.http.spec.ts', 'apps/api/test/auth-local.integration.spec.ts',
  'apps/api/src/tutors/tutors.service.ts', 'apps/api/src/tutors/dto/update-tutor-profile.dto.ts',
  'apps/api/src/tutors/tutor-profile-update.spec.ts', 'apps/api/src/tutors/tutor-profile-read.spec.ts',
  'apps/api/test/profiles-phase2-availability.spec.ts', 'apps/api/test/tutor-setup.integration.spec.ts',
  'apps/api/src/classes/class-tuition.dto.ts', 'apps/api/src/tutors/discovery/tutor-discovery.service.ts',
  'apps/api/src/tutors/discovery/tutor-discovery.service.spec.ts', 'apps/api/test/discovery-phase2.http.spec.ts',
  'apps/api/test/offering-validation.spec.ts',
  'apps/api/src/classes/classes.service.ts', 'apps/api/src/classes/classes.service.spec.ts',
  'apps/api/src/classes/classes-read.service.ts', 'apps/api/src/classes/learner-class-cancellation.service.ts',
  'apps/api/src/classes/learner-class-cancellation.service.spec.ts', 'apps/api/src/lessons/lessons.service.ts',
  'apps/api/src/requests/requests.service.ts', 'apps/api/src/main.ts', 'apps/api/src/common/api-error.filter.ts',
  'apps/api/src/common/http-logging.middleware.ts', 'apps/api/src/common/http-logging.middleware.spec.ts',
  'apps/api/prisma/schema.prisma', 'supabase/migrations/20261013170223_production_api_d07_remediation.sql',
  'apps/api/test/auth02-local.mjs', 'apps/api/test/backend-role.integration.spec.ts', 'apps/api/test/participant-reads.spec.ts',
  'apps/api/test/export-openapi.mjs', 'apps/api/test/openapi-responses.mjs', 'apps/api/test/openapi.spec.ts',
  'apps/api/test/d07-remediation.integration.spec.ts', 'apps/api/test/bootstrap-remediation.integration.spec.ts',
  'docs/api/PRODUCTION_API_REMEDIATION_2026-10-14.md', 'docs/api/PRODUCTION_ENDPOINT_INVENTORY.md',
  'docs/api/openapi.json', 'apps/api/tsconfig.build.tsbuildinfo',
];
const files = paths.map(path => {
  const url = new URL(path, root);
  if (!existsSync(url)) throw new Error(`Missing scoped path ${path}`);
  return { path, sha256: createHash('sha256').update(readFileSync(url)).digest('hex') };
});
writeFileSync(new URL('changed-paths.json', evidence), JSON.stringify({
  note: 'Focused remediation ownership manifest, not complete Git status or a claim that every line was newly authored. Prior dirty work preserved; generated tracked build cache retained.',
  evidenceDirectory: 'artifacts/backend-remediation/', files,
}, null, 2) + '\n');
console.log(`Recorded ${files.length} scoped paths, ${run}, 983 unit PASS and DB waves ${counts.join('/')}.`);
