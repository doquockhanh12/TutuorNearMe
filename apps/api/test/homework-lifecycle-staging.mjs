import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { parse } from 'dotenv';
import pg from 'pg';
import { PDFDocument } from 'pdf-lib';
import { launch, loadFixtures, login, transport } from './class-lifecycle-journey-staging.mjs';

const project = 'gxplhjprdiomwdrmjwge';
const runtime = parse(readFileSync(new URL('../.env.staging.runtime.local', import.meta.url)));
const dsn = runtime.TNM_STAGING_MIGRATION_DATABASE_URL;
const target = new URL(dsn);
assert.equal(target.username, `postgres.${project}`);
assert.equal(target.hostname, 'aws-0-ap-southeast-1.pooler.supabase.com');
assert.equal(target.pathname, '/postgres');
assert.ok(['require', 'verify-full'].includes(target.searchParams.get('sslmode')));
assert.ok([...target.searchParams.keys()].every(key => ['sslmode', 'sslrootcert'].includes(key)));

const port = Number(process.argv.find((arg,index) => index>1 && /^\d+$/u.test(arg)) ?? 39151);
const resumeAssignment = process.argv.find(arg => arg.startsWith('--resume='))?.slice('--resume='.length);
const settledOnly = process.argv.includes('--settled-only');
const verifyResubmissionEdits = process.argv.includes('--resubmission-edits');
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
assert.ok(!resumeAssignment || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(resumeAssignment));
const db = new pg.Client({ connectionString: dsn, connectionTimeoutMillis: 10000, application_name: 'tnm-homework-staging-qa' });
const one = async (sql, parameters) => (await db.query(sql, parameters)).rows[0];
const ledger = request => one(`SELECT status::text AS request_status,
  (SELECT count(*)::int FROM tnm_private.class_financial_settlements WHERE request_id=r.id) AS settlement_count,
  (SELECT md5(coalesce(string_agg(id::text||':'||status::text,',' ORDER BY id),''))
    FROM public.ledger_transactions t WHERE t.reference_id=r.id) AS ledger_ref_checksum
  FROM public.tutoring_requests r WHERE r.id=$1`, [request]);

async function file(label, attributes = {}) {
  const document = await PDFDocument.create();
  document.setTitle(`TutorNearMe QA ${label}`);
  document.addPage().drawText(`TutorNearMe test ${label}`, { size: 14 });
  const bytes = Buffer.from(await document.save());
  const body = new FormData();
  const name = `HW-QA-${label}.pdf`;
  for (const [key, value] of Object.entries({ operationId: randomUUID(), originalName: name, ...attributes })) body.set(key, String(value));
  body.set('file', new Blob([bytes], { type: 'application/pdf' }), name);
  return { body, bytes };
}

async function download(path, session, expectedStatus, method = 'GET') {
  const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method, signal: AbortSignal.timeout(30_000), headers: {
    Authorization: `Bearer ${session.tokens.accessToken}`, 'X-TNM-Client': 'native',
    'X-Account-Id': session.context.accountId, 'X-Account-Context': session.context.context,
  } });
  assert.ok((Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus]).includes(response.status), `Download HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

let app;
let assignmentId;
let lesson;
let cleanupSessions;
let step = 'connect';
const results = [];
try {
  await db.connect();
  step = 'find actual lesson owned by the existing Staging QA account pair';
  const actors = loadFixtures();
  lesson = await one(`SELECT l.id,l.request_id,l.status::text FROM public.lessons l
    JOIN public.tutor_profiles t ON t.id=l.tutor_id JOIN public.tutoring_requests r ON r.id=l.request_id
    WHERE t.user_id=$1 AND l.learner_id=$2 AND r.status='accepted' AND l.status='completed'
      AND (NOT $3::boolean OR EXISTS (SELECT 1 FROM tnm_private.class_financial_settlements s
        JOIN public.ledger_transactions tr ON tr.id=s.ledger_transaction_id AND tr.status='posted' WHERE s.request_id=r.id))
    ORDER BY l.ends_at,l.id LIMIT 1`, [actors.tutor.userId, actors.learner.userId, settledOnly]);
  assert.ok(lesson, settledOnly ? 'No eligible settled lesson is owned by this isolated Staging QA account pair' : 'No eligible Staging QA lesson found');
  const ledgerBefore = await ledger(lesson.request_id);
  step = 'start local API and create real Staging sessions';
  ({ app } = await launch('status', port, 'dist/'));
  const call = transport(port);
  const tutor = await login(call, actors.tutor);
  const learner = await login(call, actors.learner);
  cleanupSessions = () => Promise.allSettled([tutor,learner].map(session => call('POST','/auth/logout',session,undefined,204)));
  const materials = `/lessons/${lesson.id}/materials`;
  let dueAt;
  let initialId;
  if (resumeAssignment) {
    step = 'resume the same isolated homework after the upload throttle window';
    const { items } = await call('GET',materials,tutor,undefined,200);
    const assignment = items.find(row => row.id===resumeAssignment && row.kind==='homework' && row.originalName==='HW-QA-assignment.pdf');
    assert.ok(assignment);
    assignmentId=assignment.id;
    dueAt=assignment.submissionDeadlineAt;
    const history=await call('GET',`${materials}/${assignmentId}/submissions?page=1&limit=20`,learner,undefined,200);
    const first=history.items.find(row => row.attemptKind==='initial'&&row.originalName==='HW-QA-initial-active.pdf'&&row.grade?.score===0);
    assert.ok(first);
    initialId=first.id;
  } else {
  step = 'assign a new independent immutable homework';
  dueAt = new Date((await one('SELECT clock_timestamp() AS now')).now.getTime() + 65_000).toISOString();
  const assignedInput = await file('assignment', { kind: 'homework', submissionDeadlineAt: dueAt });
  const assignment = await call('POST', materials, tutor, assignedInput.body, 201);
  assignmentId = assignment.id;
  assert.ok(assignmentId);
  assert.equal(Date.parse(assignment.submissionDeadlineAt), Date.parse(dueAt));
  assert.deepEqual(await call('POST', materials, tutor, assignedInput.body, 201), assignment);
  await call('PATCH', `${materials}/${assignmentId}`, tutor, {}, 404, 405);
  await call('DELETE', `${materials}/${assignmentId}`, tutor, undefined, 404, 405);
  const submissions = `${materials}/${assignmentId}/submissions`;
  const get = (actor = learner, limit = 20) => call('GET', `${submissions}?page=1&limit=${limit}`, actor, undefined, 200);
  const readItem = async id => (await get()).items.find(row => row.id === id);
  assert.deepEqual(Object.fromEntries(Object.entries((await get(learner, 1)).submissionState).filter(([k]) => ['canSubmit','kind'].includes(k))),
    { canSubmit: true, kind: 'initial' });
  results.push('immutable assignment, Tutor upload receipt replay and initial server permission');

  step = 'compete for the first submission and preserve replay';
  const candidates = await Promise.all([file('first-candidate-a'),file('first-candidate-b')]);
  const competing = await Promise.all(candidates.map(candidate => call('POST', submissions, learner, candidate.body, 201, 409)));
  const winningIndex = competing.findIndex(x => x.id);
  assert.equal(competing.filter(x => x.id).length, 1);
  assert.equal((await get()).items.length, 1);
  const first = competing[winningIndex];
  assert.equal(first.grade, null);
  assert.equal((await call('POST', submissions, learner, candidates[winningIndex].body, 201)).id, first.id);
  results.push('one winner across two initial multipart operations and stable exact replay');

  step = 'replace and delete an unlocked first version';
  const old = await readItem(first.id);
  assert.ok(old.canEdit && old.canDelete);
  const replacementFile = await file('first-replacement', { expectedRevision: old.contentRevision });
  const replacement = await call('PATCH', `${submissions}/${first.id}`, learner, replacementFile.body, 200);
  assert.equal(replacement.id, first.id);
  assert.equal(replacement.contentRevision, old.contentRevision + 1);
  assert.equal(replacement.attemptNumber, old.attemptNumber);
  await call('DELETE', `${submissions}/${first.id}`, learner,
    { operationId: randomUUID(), expectedRevision: replacement.contentRevision }, 200, 204);
  assert.equal((await get()).items.some(row => row.id === first.id), false);
  assert.equal((await get()).submissionState.kind, 'initial');
  assert.equal((await call('POST', submissions, learner, candidates[winningIndex].body, 201)).id, first.id);
  assert.equal((await get()).items.some(row => row.id === first.id), false);
  await download(`${submissions}/${first.id}/download`, tutor, 404);
  results.push('replace preserves ID and order, delete revokes and replay cannot resurrect');

  step = 'submit initial again, verify role-specific lock, grade zero and verify cutoff';
  const initialInput = await file('initial-active');
  const initial = await call('POST', submissions, learner, initialInput.body, 201);
  initialId=initial.id;
  const path = `${submissions}/${initial.id}/download`;
  assert.equal((await get(tutor)).items[0].tutorDownloadRequestedAt, null);
  assert.deepEqual(await download(path, learner, 200), initialInput.bytes);
  await download(path, tutor, [400, 404, 405], 'HEAD');
  assert.equal((await readItem(initial.id)).tutorDownloadRequestedAt, null);
  assert.deepEqual(await download(path, tutor, 200), initialInput.bytes);
  assert.ok((await readItem(initial.id)).tutorDownloadRequestedAt);
  const blockedInput = await file('wait-for-grade');
  await call('POST', submissions, learner, blockedInput.body, 409);
  await call('DELETE', `${submissions}/${initial.id}`, learner,
    { operationId: randomUUID(), expectedRevision: initial.contentRevision }, 409);
  const firstGradeBody = { score: 0, feedback: 'Điểm 0 hợp lệ trong ca Staging.', operationId: randomUUID(), expectedRevision: 0 };
  const firstGrade = await call('POST', `${submissions}/${initial.id}/grade`, tutor, firstGradeBody, 200);
  assert.equal(firstGrade.score, 0);
  assert.deepEqual(await call('POST', `${submissions}/${initial.id}/grade`, tutor, firstGradeBody, 200), firstGrade);
  assert.equal((await get(learner, 1)).submissionState.kind, 'resubmission');
  for (;;) {
    const clock = (await one('SELECT clock_timestamp() AS now')).now.getTime();
    if (clock >= Date.parse(dueAt)) break;
    await delay(Math.min(10_000, Date.parse(dueAt) - clock + 300));
  }
  results.push('Learner download and Tutor HEAD unlock-neutral, explicit Tutor download locks, 0 score enables next attempt');
  }

  step = 'three independent resubmissions after the original deadline';
  const submissions = `${materials}/${assignmentId}/submissions`;
  const get = (actor = learner, limit = 20) => call('GET', `${submissions}?page=1&limit=${limit}`, actor, undefined, 200);
  const later = [];
  for (let i = 1; i <= 3; i++) {
    const stored = (await get()).items.find(row=>row.originalName===`HW-QA-resubmission-${i}.pdf`);
    const input=stored?null:await file(`resubmission-${i}`);
    const next = stored ?? await call('POST', submissions, learner, input.body, 201);
    assert.equal(next.attemptKind, 'resubmission');
    assert.ok(Date.parse(next.submittedAt) >= Date.parse(dueAt));
    if (next.grade===null) {
      assert.equal((await get(learner, 1)).submissionState.canSubmit, false);
      const bytes=await download(`${submissions}/${next.id}/download`, tutor, 200);
      if(input)assert.deepEqual(bytes,input.bytes);
      else assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
      const competingInput = await file(`wait-${i}`);
      await call('POST', submissions, learner, competingInput.body, 409);
      await call('POST', `${submissions}/${next.id}/grade`, tutor,
        { score: i + 0.25, feedback: `Lượt kiểm thử ${i}.`, operationId: randomUUID(), expectedRevision: 0 }, 200);
      assert.equal((await get(learner, 1)).submissionState.kind, 'resubmission');
    } else assert.equal(next.grade.score,i+0.25);
    later.push(next.id);
  }
  assert.equal(new Set([initialId, ...later]).size, 4);
  assert.equal((await get()).items.find(row=>row.id===initialId).grade.score, 0);
  const ledgerAfter = await ledger(lesson.request_id);
  assert.deepEqual(ledgerAfter, ledgerBefore);
  results.push('three resubmissions past deadline, gate between grades, retained old grade and class Ledger');

  if (verifyResubmissionEdits) {
    step = 'replace and delete a resubmission after the initial cutoff';
    const initialInput = await file('late-edit-resubmission');
    const candidate = await call('POST', submissions, learner, initialInput.body, 201);
    assert.equal(candidate.attemptKind, 'resubmission');
    assert.ok(Date.parse(candidate.submittedAt) >= Date.parse(dueAt));
    assert.ok(candidate.canEdit && candidate.canDelete);
    const replacementFile = await file('late-edit-replacement', { expectedRevision: candidate.contentRevision });
    const replacement = await call('PATCH', `${submissions}/${candidate.id}`, learner, replacementFile.body, 200);
    assert.equal(replacement.contentRevision, candidate.contentRevision + 1);
    assert.ok(Date.parse(replacement.submittedAt) >= Date.parse(dueAt));
    assert.deepEqual(await download(`${submissions}/${candidate.id}/download`, learner, 200), replacementFile.bytes);
    await call('DELETE', `${submissions}/${candidate.id}`, learner,
      { operationId: randomUUID(), expectedRevision: replacement.contentRevision }, 200, 204);
    const latest = await get();
    assert.equal(latest.items.some(row => row.id === candidate.id), false);
    assert.equal(latest.submissionState.kind, 'resubmission');
    results.push('replace, read and delete an unlocked resubmission after the original cutoff');
  }

  console.log(JSON.stringify({ project, at: new Date().toISOString(), lessonId: lesson.id, requestId: lesson.request_id, assignmentId,
    recordedOnExistingSettledClass: ledgerBefore.settlement_count > 0, ledgerBefore, ledgerAfter, results }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ project, step, code: error.code ?? error.name,
    httpStatus: error.message?.match(/ → (\d{3}(?: [A-Z_0-9]+)?)$/u)?.[1], lessonId: lesson?.id, assignmentId, results }));
  process.exitCode = 1;
} finally {
  await cleanupSessions?.();
  await app?.close();
  await db.end();
}
