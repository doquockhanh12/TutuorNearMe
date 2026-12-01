import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { parse } from 'dotenv';
import pg from 'pg';
import { PDFDocument } from 'pdf-lib';
import { launch, login, transport } from './class-lifecycle-journey-staging.mjs';

const project = 'gxplhjprdiomwdrmjwge';
const [apiEnvFile, migrationEnvFile, fixtureFile, mode = '--preflight', knownLesson, knownAssignment, knownSubmission, knownRejected] = process.argv.slice(2);
assert.ok(apiEnvFile && migrationEnvFile && fixtureFile
  && ['--preflight', '--run', '--serve', '--run-and-serve', '--verify-existing', '--verify-and-serve', '--verify-recovery', '--verify-state',
    '--verify-cleanup', '--run-approved'].includes(mode));
const approvedRun = mode === '--run-approved';
const execute = mode === '--run' || mode === '--run-and-serve' || approvedRun;
const verifyExisting = ['--verify-existing', '--verify-and-serve', '--verify-recovery'].includes(mode);
const verifyCleanup = mode === '--verify-cleanup';
const benchmarkFixture = mode === '--serve' && knownLesson !== undefined;
const gated = execute || verifyExisting || verifyCleanup || benchmarkFixture;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
if (verifyExisting || verifyCleanup || mode === '--verify-state') assert.ok([knownLesson, knownAssignment, knownSubmission].every(value => uuid.test(value ?? '')));
if (verifyCleanup) assert.ok(uuid.test(knownRejected ?? ''));
if (benchmarkFixture || approvedRun) assert.ok(uuid.test(knownLesson));
const serve = () => new Promise(resolve => { process.once('SIGTERM', resolve); process.once('SIGINT', resolve); });
const manifest = JSON.parse(readFileSync(fixtureFile, 'utf8'));
assert.equal(manifest.project, project);
const expected = { learner: '02550408-ce9f-4647-8def-a4e610537e6f', tutor: '1baac0d2-a9e4-43fe-9198-38357c27a7dd' };
const actors = Object.fromEntries(Object.entries(expected).map(([role, id]) => {
  const fixture = manifest.fixtures.find(row => row.role === role);
  assert.ok(fixture?.userId === id && fixture.password && fixture.email.includes('tnm-attendance'), 'Wrong sandbox fixtures');
  return [role, fixture];
}));
assert.notEqual(actors.learner.authId, actors.tutor.authId);
function compatibleCertificatePath(dsn) {
  const url = new URL(dsn);
  const certificate = url.searchParams.get('sslrootcert');
  const source = /^([a-z]):\\(.+)$/iu.exec(certificate ?? '');
  if (source && process.platform === 'linux') {
    const path = `/mnt/${source[1].toLowerCase()}/${source[2].replaceAll('\\', '/')}`;
    assert.ok(path.startsWith('/mnt/d/IE106_tutor_near_me/apps/api/certs/'), 'Certificate is outside the expected project');
    url.searchParams.set('sslrootcert', path);
  }
  return url.toString();
}

const dsn = compatibleCertificatePath(parse(readFileSync(migrationEnvFile)).TNM_STAGING_MIGRATION_DATABASE_URL);
const address = new URL(dsn);
assert.equal(address.username, `postgres.${project}`);
assert.equal(address.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(address.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(address.searchParams.get('sslmode')));
assert.ok([...address.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));

const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 12_000, statement_timeout: 20_000,
  application_name: 'tnm-security-v1-http-fixture' });
const port = 39158;
let app;
let phase = 'staging fixture preflight';
const sessions = [];
const allowed = transport(port);
const proof = [];
const scanEvents = [];
const auditLogger = {
  log(message, ...args) {
    if (!args.includes('SecurityScanGateService') || typeof message !== 'string' || !message.startsWith('{')) return;
    const event = JSON.parse(message);
    if (event.mode === 'LITE_REAL' && event.signatureProfile === 'LITE_DAILY_BYTECODE' && event.environment === 'staging') {
      const { fileId, sha256, sizeBytes, policyRevision, engineVersion, generation, instanceId, purpose, result, scanId } = event;
      scanEvents.push({ fileId, sha256, sizeBytes, policyRevision, engineVersion, generation, instanceId, purpose, result, scanId });
    }
  },
  error() {}, warn() {},
};

function scanProof(fileId, purpose, result, scanId) {
  const matches = scanEvents.filter(row => row.fileId === fileId && row.purpose === purpose && row.result === result
    && (scanId === undefined || row.scanId === scanId));
  assert.equal(matches.length, 1);
  assert.equal(matches[0].policyRevision, 'lesson-attachment-v1');
  return matches[0];
}

async function downloadWithRetry(path, tutor) {
  const first = await allowed('GET', path, tutor, undefined, 200, 503);
  if (Buffer.isBuffer(first)) return first;
  assert.equal(first?.code, 'FILE_SCAN_UNAVAILABLE');
  console.log(JSON.stringify({ transientDownloadStatus: 503, retryAfterSeconds: 5 }));
  await delay(5000);
  return allowed('GET', path, tutor, undefined, 200);
}

async function awaitScannerState(predicate, timeoutMs) {
  const limit = performance.now() + timeoutMs;
  do {
    const state = await readFile('/run/tnm-clamav-attestation/snapshot.json', 'utf8').then(JSON.parse).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (predicate(state)) return;
    await delay(250);
  } while (performance.now() < limit);
  throw new Error('Fixture scanner did not reach the expected state');
}

async function body(label, extra = {}, fixture) {
  let bytes = fixture?.bytes;
  if (!bytes) {
    const document = await PDFDocument.create();
    document.addPage().drawText(`TutorNearMe isolated Security V1 ${label}`);
    bytes = Buffer.from(await document.save({ useObjectStreams: false }));
  }
  const filename = `security-v1-${label}.${fixture?.extension ?? 'pdf'}`;
  const form = new FormData();
  for (const [key, val] of Object.entries({ originalName: filename, operationId: randomUUID(), ...extra })) {
    form.set(key, val);
  }
  form.set('file', new Blob([bytes], { type: fixture ? 'application/octet-stream' : 'application/pdf' }), filename);
  return { bytes, form };
}

// Replay cleanup evidence for the rejected attachment from the original fixture run.
async function rejectedFixture(lesson) {
  const { rows } = await db.query(`SELECT m.id,m.ready_at IS NULL AS pending,m.security_rejected_at,
    c.completed_at,c.retry_at,c.storage_object_id IS NOT NULL AND c.storage_version IS NOT NULL AS exact_cleanup_identity,
    EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='lesson-materials-private' AND o.name=c.storage_key) AS storage_present,
    EXISTS (SELECT 1 FROM public.lesson_materials v WHERE v.id=m.id) AS ready_reference_present
    FROM tnm_private.lesson_material_uploads m
    LEFT JOIN tnm_private.homework_storage_cleanup c ON c.storage_key=m.lesson_id::text||'/'||m.id
    WHERE m.lesson_id=$1 AND m.uploaded_by=$2 AND m.original_name='security-v1-not-a-pdf.pdf'
      AND ($3::uuid IS NULL OR m.id=$3)`, [lesson, expected.tutor, knownRejected ?? null]);
  assert.equal(rows.length, 1);
  const [job] = rows;
  assert.ok(job.pending && job.security_rejected_at && job.exact_cleanup_identity);
  assert.equal(job.ready_reference_present, false);
  return job;
}

try {
  await db.connect();
  await db.query(execute && !approvedRun ? 'BEGIN' : 'BEGIN READ ONLY');
  const { rows: [lesson] } = await db.query(`SELECT l.id,l.request_id FROM public.lessons l
    JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.tutoring_requests r ON r.id=l.request_id
    WHERE t.user_id=$1 AND l.learner_id=$2 AND r.status='accepted' AND l.status NOT IN ('cancelled','no_show')
      AND (($3::uuid IS NOT NULL AND l.id=$3) OR ($3::uuid IS NULL
        AND NOT EXISTS (SELECT 1 FROM tnm_private.lesson_material_uploads m WHERE m.lesson_id=l.id)))
    ORDER BY (l.status='completed') DESC,l.ends_at DESC,l.id LIMIT 1`, [expected.tutor, expected.learner, knownLesson ?? null]);
  if (!lesson && (mode !== '--serve' || benchmarkFixture)) {
    const { rows: [inventory] } = await db.query(`SELECT count(*)::int AS lessons, count(*) FILTER (WHERE r.status='accepted')::int AS accepted,
      count(*) FILTER (WHERE r.status='accepted' AND l.status NOT IN ('cancelled','no_show'))::int AS usable_state
      FROM public.lessons l JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.tutoring_requests r ON r.id=l.request_id
      WHERE t.user_id=$1 AND l.learner_id=$2`, [expected.tutor, expected.learner]);
    console.error(JSON.stringify({ code: 'NO_UNUSED_ISOLATED_LESSON', ...inventory }));
    throw new Error('No unused eligible lesson owned exclusively by the known Staging fixture pair');
  }
  if (mode === '--preflight') {
    await db.query('ROLLBACK');
    console.log(JSON.stringify({ mode, project, fixtureLessonId: lesson.id, requestId: lesson.request_id }));
  } else if (mode === '--verify-state') {
    phase = 'verify existing Staging scope and exact cleanup';
    const rejected = await rejectedFixture(lesson.id);
    assert.equal(rejected.storage_present, false);
    const { rows: [retained] } = await db.query(`SELECT count(*)::int AS ready_files FROM storage.objects o
      WHERE o.bucket_id='lesson-materials-private' AND (
       o.name=(SELECT storage_key FROM public.lesson_materials WHERE lesson_id=$1 AND id=$2) OR
       o.name=(SELECT storage_key FROM public.homework_submissions WHERE lesson_id=$1 AND id=$3 AND assignment_id=$2 AND learner_id=$4)
      )`, [lesson.id, knownAssignment, knownSubmission, expected.learner]);
    assert.equal(retained.ready_files, 2);
    await db.query('ROLLBACK');
    console.log(JSON.stringify({ mode, project, lessonId: lesson.id, legacyFixture: true, checkedAt: new Date().toISOString(),
      outcome: 'PASS', rejected, retainedReadyFiles: retained.ready_files }));
  } else {
    const { rows: [fence] } = await db.query(`SELECT to_regprocedure('tnm_private.learning_file_workflow_scope(uuid,uuid)') IS NOT NULL
      AND to_regprocedure('tnm_private.learning_file_reject_pending(uuid,text,text,text,bigint)') IS NOT NULL
      AND (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version IN
        ('20261202090500','20261202090600','20261202090700'))=3 AS available`);
    if (gated) assert.equal(fence.available, true, 'Staging migrations not verified');
    if (approvedRun) {
      const { rows } = await db.query(`SELECT a.account_id, s.scope,s.release_environment,s.storage_origin
        FROM unnest($2::uuid[]) AS a(account_id)
        CROSS JOIN LATERAL tnm_private.learning_file_workflow_scope($1,a.account_id) s`, [lesson.id, Object.values(expected)]);
      assert.equal(rows.length, 2);
      assert.ok(rows.every(row => row.scope === 3 && row.release_environment === 'staging'
        && row.storage_origin === `https://${project}.supabase.co`), 'Select an unmarked test lesson in the approved Staging workflow');
    } else if (execute) {
      await db.query('INSERT INTO tnm_private.learning_file_security_fixtures(lesson_id,account_id) VALUES ($1,$2),($1,$3) ON CONFLICT DO NOTHING',
        [lesson.id, expected.learner, expected.tutor]);
    }
    await db.query('COMMIT');
    phase = 'loopback Nest API';
    ({ app } = await launch('status', port, 'dist/', { envFile: apiEnvFile, loopbackHealth: true, logger: ['log', 'warn', 'error'], config: {
      DATABASE_URL: compatibleCertificatePath(parse(readFileSync(apiEnvFile)).DATABASE_URL),
      SECURITY_LEARNING_APPROVED_SCAN_ENV: approvedRun ? 'staging' : '',
      SECURITY_LEARNING_SCAN_CACHE_TTL_SECONDS: gated ? '86400' : '',
      SECURITY_LEARNING_FIXTURE_SCAN: gated && !approvedRun ? 'on' : 'off',
      ...(gated && !approvedRun && { SECURITY_LEARNING_FIXTURE_ENV: 'staging', SECURITY_LEARNING_FIXTURE_LESSONS: lesson.id,
        SECURITY_LEARNING_FIXTURE_ACCOUNTS: Object.values(expected).join(',') }),
    } }));
    // Nest's testing module suppresses log output during startup. Capture the
    // actual Backend scan audit explicitly and assert on it before claiming E2E.
    Logger.overrideLogger(auditLogger);
    assert.equal((await allowed('GET', '/health', null, undefined, 200)).service, 'tutornearme-api');
    if (mode === '--serve') {
      console.log(JSON.stringify({ mode, project, benchmarkReady: true, apiHealth: `http://127.0.0.1:${port}/api/health` }));
      await serve();
    } else if (verifyCleanup) {
      phase = 'retry exact rejected Staging material through Backend cleanup handler';
      const before = await rejectedFixture(lesson.id);
      const { LessonMaterialsService } = await import('../dist/lessons/lesson-materials.service.js');
      const cleanup = app.get(LessonMaterialsService);
      await cleanup.cleanupHomework({ materialId: before.id });
      const after = await rejectedFixture(lesson.id);
      assert.equal(after.storage_present, false);
      assert.ok(after.completed_at instanceof Date);
      if (before.completed_at) assert.deepEqual(after.completed_at, before.completed_at);
      await cleanup.cleanupHomework({ materialId: before.id });
      assert.deepEqual(await rejectedFixture(lesson.id), after);
      console.log(JSON.stringify({ mode, project, lessonId: lesson.id, legacyFixture: true, outcome: 'PASS', checkedAt: new Date().toISOString(),
        rejectedId: before.id, wasPresent: before.storage_present, beforeCompletedAt: before.completed_at,
        completedAt: after.completed_at, replayUnchanged: true }));
    } else {
      phase = 'real Tutor and Learner sessions';
      const tutor = await login(allowed, actors.tutor);
      sessions.push(tutor);
      const learner = await login(allowed, actors.learner);
      sessions.push(learner);
      const route = `/lessons/${lesson.id}/materials`;
      if (verifyExisting) {
        phase = 'verify existing Staging submission metadata';
        const { rows: [record] } = await db.query(`SELECT h.id,h.original_name,h.sha256,h.size_bytes,h.submitted_at,h.ready_at,h.tutor_download_requested_at
          FROM public.homework_submissions h JOIN tnm_private.lesson_material_uploads m ON m.id=h.assignment_id
          WHERE h.lesson_id=$1 AND h.learner_id=$2 AND m.id=$3 AND h.id=$4 AND h.deleted_at IS NULL
          AND m.original_name='security-v1-assignment.pdf'
          AND h.original_name IN ('security-v1-submission.pdf','security-v1-submission.wasm')`,
        [lesson.id, expected.learner, knownAssignment, knownSubmission]);
        assert.ok(record?.tutor_download_requested_at);
        assert.ok(record.submitted_at <= record.ready_at);
        phase = 'download existing Staging submission twice';
        const homework = `${route}/${knownAssignment}/submissions`;
        const link = `${homework}/${knownSubmission}/download`;
        const cold = await downloadWithRetry(link, tutor);
        assert.ok(Buffer.isBuffer(cold));
        assert.equal(cold.length, Number(record.size_bytes));
        assert.equal(createHash('sha256').update(cold).digest('hex'), record.sha256);
        assert.deepEqual(await allowed('GET', link, tutor, undefined, 200), cold);
        phase = 'compare trusted scan audit and original scan ID';
        const scanned = scanProof(knownSubmission, 'download', 'CLEAN');
        const miss = scanProof(knownSubmission, 'download', 'CACHE_MISS', scanned.scanId);
        const hit = scanProof(knownSubmission, 'download', 'CACHE_HIT');
        assert.equal(miss.scanId, scanned.scanId);
        assert.equal(hit.scanId, scanned.scanId);
        assert.equal(scanned.sha256, record.sha256);
        phase = 'compare the original Tutor lock across both requests';
        const { items } = await allowed('GET', homework, learner, undefined, 200);
        assert.equal(Date.parse(items.find(row => row.id === knownSubmission)?.tutorDownloadRequestedAt),
          record.tutor_download_requested_at.getTime());
        console.log(JSON.stringify({ mode, project, lessonId: lesson.id, assignmentId: knownAssignment, submissionId: knownSubmission,
          outcome: 'PASS', submissionName: record.original_name, download: ['CACHE_MISS', 'CLEAN', 'CACHE_HIT'],
          scan: scanned, lockUnchangedOnReplay: true }));
        if (mode === '--verify-recovery') {
          const previousEventCount = scanEvents.length;
          phase = 'verify warm cache fails closed while local scanner is offline';
          console.log(JSON.stringify({ recoveryPhase: 'stop-scanner', instanceId: scanned.instanceId }));
          await awaitScannerState(state => state === null, 30_000);
          const failed = await allowed('GET', link, tutor, undefined, 503);
          assert.equal(failed.code, 'FILE_SCAN_UNAVAILABLE');
          assert.equal(scanEvents.length, previousEventCount);
          assert.equal((await allowed('GET', '/health', null, undefined, 200)).service, 'tutornearme-api');
          console.log(JSON.stringify({ recoveryPhase: 'restart-scanner', offlineHttpStatus: 503 }));
          phase = 'verify recovery requires a new scan';
          await awaitScannerState(state => !!state && state.instanceId !== scanned.instanceId, 155_000);
          assert.deepEqual(await downloadWithRetry(link, tutor), cold);
          const resumed = scanEvents.slice(previousEventCount).filter(row => row.fileId === knownSubmission);
          const successful = resumed.filter(row => row.result === 'CLEAN');
          assert.equal(successful.length, 1);
          const resumedClean = successful[0];
          assert.equal(resumed.filter(row => row.result === 'CACHE_STALE' && row.scanId === resumedClean.scanId).length, 1);
          assert.notEqual(resumedClean.instanceId, scanned.instanceId);
          assert.notEqual(resumedClean.scanId, scanned.scanId);
          console.log(JSON.stringify({ recovery: 'PASS', offlineHttpStatus: 503, oldInstance: scanned.instanceId,
            newInstance: resumedClean.instanceId, newScanId: resumedClean.scanId }));
        }
        if (mode === '--verify-and-serve') {
          await Promise.allSettled(sessions.splice(0).map(session => allowed('POST', '/auth/logout', session, undefined, 204)));
          console.log(JSON.stringify({ benchmarkReady: true, apiHealth: `http://127.0.0.1:${port}/api/health` }));
          await serve();
        }
      } else {
      phase = 'Tutor assignment scan and attachment';
      const assignmentInput = await body('assignment', { kind: 'homework', submissionDeadlineAt: new Date(Date.now() + 20 * 60_000).toISOString() });
      const assignment = await allowed('POST', route, tutor, assignmentInput.form, 201);
      assert.ok(assignment.readyAt && assignment.submissionDeadlineAt);
      const found = await allowed('GET', `${route}/${assignment.id}/download`, learner, undefined, 200);
      assert.deepEqual(found, assignmentInput.bytes);
      const scannedAssignment = scanProof(assignment.id, 'upload', 'CLEAN');
      assert.equal(scanProof(assignment.id, 'download', 'CACHE_HIT').scanId, scannedAssignment.scanId);
      proof.push('assignment upload and exact attachment bytes');
      phase = 'Learner submission scan and Tutor lock';
      const homework = `${route}/${assignment.id}/submissions`;
      const submission = await body('submission', {}, { extension: 'wasm',
        bytes: Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]) });
      const saved = await allowed('POST', homework, learner, submission.form, 201);
      assert.ok(Date.parse(saved.submittedAt) < Date.parse(assignment.submissionDeadlineAt));
      assert.ok(Date.parse(saved.submittedAt) <= Date.parse(saved.readyAt));
      const link = `${homework}/${saved.id}/download`;
      assert.deepEqual(await allowed('GET', link, tutor, undefined, 200), submission.bytes);
      assert.deepEqual(await allowed('GET', link, tutor, undefined, 200), submission.bytes);
      const scannedSubmission = scanProof(saved.id, 'upload', 'CLEAN');
      assert.deepEqual(scanEvents.filter(event => event.fileId === saved.id && event.purpose === 'download')
        .map(event => [event.result, event.scanId]),
      ['CACHE_HIT', 'GATE_VERIFIED', 'CACHE_HIT', 'GATE_VERIFIED'].map(result => [result, scannedSubmission.scanId]));
      const { items } = await allowed('GET', homework, learner, undefined, 200);
      assert.ok(items.find(row => row.id === saved.id && row.tutorDownloadRequestedAt && !row.canEdit && !row.canDelete));
      proof.push('submission Storage timestamp, exact download, replay and durable edit lock');
      phase = 'original attachment admission for a benign script';
      const script = await body('reference', { kind: 'reference' }, { extension: 'js',
        bytes: Buffer.from('// TutorNearMe isolated attachment fixture.\n') });
      const storedScript = await allowed('POST', route, tutor, script.form, 201);
      assert.ok(storedScript.readyAt);
      const replayedScript = await allowed('POST', route, tutor, script.form, 201);
      assert.deepEqual(replayedScript, storedScript);
      const fetchedScript = await allowed('GET', `${route}/${storedScript.id}/download`, learner, undefined, 200);
      assert.deepEqual(fetchedScript, script.bytes);
      const scannedScript = scanProof(storedScript.id, 'upload', 'CLEAN');
      assert.equal(scanProof(storedScript.id, 'download', 'CACHE_HIT').scanId, scannedScript.scanId);
      proof.push('script and WebAssembly passed the same attachment scan path');
      console.log(JSON.stringify({ mode, project, lessonId: lesson.id, assignmentId: assignment.id, submissionId: saved.id,
        outcome: 'PASS', submissionName: saved.originalName, scriptMaterialId: storedScript.id,
        proof, scans: [scannedAssignment, scannedSubmission, scannedScript] }));
      if (mode === '--run-and-serve') {
        await Promise.allSettled(sessions.splice(0).map(session => allowed('POST', '/auth/logout', session, undefined, 204)));
        console.log(JSON.stringify({ benchmarkReady: true, apiHealth: `http://127.0.0.1:${port}/api/health` }));
        await serve();
      }
      }
    }
  }
} catch (error) {
  const code = error?.code;
  // Transport assertion failures can include response bodies. Only print the named stage and safe code.
  const http = / → ([1-5]\d\d)(?: ([A-Z0-9_]+))?$/u.exec(error instanceof Error ? error.message : '');
  console.error(JSON.stringify({ phase, result: 'FAIL_OR_BLOCKED', httpStatus: http?.[1],
    code: http?.[2] ?? (typeof code === 'string' && /^[A-Z0-9_]+$/u.test(code) ? code : 'ERROR'),
    scanResults: scanEvents.map(row => row.result) }));
  process.exitCode = 1;
} finally {
  if (app) await Promise.allSettled(sessions.map(session => allowed('POST', '/auth/logout', session, undefined, 204)));
  await app?.close();
  await db.end().catch(() => {});
  if (mode === '--serve') await delay(20);
}
