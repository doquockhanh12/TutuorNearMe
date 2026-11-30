import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { launch, loadFixtures, login, readStaging, transport } from './class-lifecycle-journey-staging.mjs';

// Existing isolated Direct fixture used in the homework and grading regressions.
const requestId = '93715ce0-146e-4ffc-9e10-391de562de3b';
const lessonId = '441b3312-8bc6-4238-bced-42b3ef82acda';
const bucket = 'lesson-materials-private';
const project = 'gxplhjprdiomwdrmjwge';
const materials = `/lessons/${lessonId}/materials`;
const storagePrefix = `/storage/v1/object/${bucket}/${lessonId}/homework-submissions/`;

function form(content, originalName, fields) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ originalName, ...fields })) data.set(key, value);
  data.set('file', new Blob([content], { type: 'text/plain' }), originalName);
  return data;
}

function storageRow(key) {
  return readStaging(`SELECT o.created_at::text AS created_at FROM storage.objects o
    WHERE o.bucket_id=$1 AND o.name=$2 AND to_jsonb(o)->>'archived_at' IS NULL
      AND coalesce(to_jsonb(o)->>'is_delete_marker','false')='false'`, bucket, key);
}

async function run() {
  const { learner, tutor } = loadFixtures();
  const fixture = await readStaging(`
    SELECT l.id FROM public.lessons l JOIN public.tutoring_requests r ON r.id=l.request_id AND r.status='accepted'
    JOIN public.tutor_profiles t ON t.id=l.tutor_id
    WHERE l.request_id=$1 AND l.id=$2 AND l.learner_id=$3 AND t.user_id=$4 AND l.status='scheduled'
  `, requestId, lessonId, learner.userId, tutor.userId);
  assert.equal(fixture?.id, lessonId);
  const port = 44594;
  const { app } = await launch('status', port, './dist/');
  const { LessonMaterialsService } = await import('../dist/lessons/lesson-materials.service.js');
  const call = transport(port);
  const providerFetch = globalThis.fetch;
  const sessions = [];
  try {
    const learnerSession = await login(call, learner); sessions.push(learnerSession);
    const tutorSession = await login(call, tutor); sessions.push(tutorSession);
    // Keep the controlled delay below the application's 20-second Storage request timeout.
    const { due } = await readStaging("SELECT date_trunc('milliseconds',clock_timestamp()+interval '12 seconds') AS due");
    const assignment = await call('POST', materials, tutorSession, form('Explain how the sources differ.', 'exercise-storage-clock.txt', {
      kind: 'homework', operationId: randomUUID(), submissionDeadlineAt: due.toISOString(),
    }), 201);
    const submissions = `${materials}/${assignment.id}/submissions`;
    const answer = { timely: 'Source A gives a date.', late: 'Source B gives a location.' };
    const operations = { timely: randomUUID(), late: randomUUID() };
    const saved = {};
    const lateReachedCutoff = Promise.withResolvers();
    const allowLateUpload = Promise.withResolvers();
    const waitForCutoff = async () => {
      const { delay } = await readStaging(`
        SELECT greatest(ceil(extract(epoch FROM ($1::timestamptz-clock_timestamp()))*1000),0)::int AS delay
      `, due.toISOString());
      await wait(delay + 150);
    };

    // Control only the timing of transport for the two local fixture requests. Storage itself writes both files.
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.origin !== `https://${project}.supabase.co` || !url.pathname.startsWith(storagePrefix) || init?.method !== 'POST') {
        return providerFetch(input, init);
      }
      const content = Buffer.from(init.body).toString('utf8');
      const kind = content === answer.timely ? 'timely' : content === answer.late ? 'late' : null;
      if (!kind) return providerFetch(input, init);
      const key = decodeURIComponent(url.pathname.slice(`/storage/v1/object/${bucket}/`.length));
      if (kind === 'late') {
        await waitForCutoff();
        lateReachedCutoff.resolve(key);
        await allowLateUpload.promise;
      }
      const response = await providerFetch(input, init);
      assert.ok(response.ok, `Storage fixture upload failed for ${kind}`);
      const { created_at } = await storageRow(key);
      saved[kind] = { key, created_at };
      if (kind === 'timely') {
        // Simulate a lost ACK after the provider has stored the bytes. The API recovers after the cutoff.
        await waitForCutoff();
        await allowLateUpload.promise;
        const { verifiedAfterCutoff } = await readStaging('SELECT clock_timestamp()>=$1::timestamptz AS "verifiedAfterCutoff"', due.toISOString());
        assert.equal(verifiedAfterCutoff, true);
        await response.body?.cancel();
        throw new TypeError('Fixture discards the Storage upload response');
      }
      return response;
    };
    const submit = (kind, status) => call('POST', submissions, learnerSession,
      form(answer[kind], `${kind}-storage-clock.txt`, { operationId: operations[kind] }), status);
    const assertUnknownReplay = async () => {
      try {
        const key = await Promise.race([lateReachedCutoff.promise, wait(17_000, null, { ref: false })]);
        assert.ok(key, 'Timed out waiting for the fixture to reach cutoff');
        assert.equal(await storageRow(key), undefined);
        const pending = await submit('late', 503);
        assert.equal(pending.code, 'SERVICE_UNAVAILABLE');
      } finally { allowLateUpload.resolve(); }
    };
    const attempts = await Promise.allSettled([submit('timely', 201), submit('late', 409), assertUnknownReplay()]);
    globalThis.fetch = providerFetch;
    const [accepted, rejected] = attempts.map(result => {
      if (result.status === 'rejected') throw result.reason;
      return result.value;
    });
    assert.equal(rejected.code, 'HOMEWORK_SUBMISSION_CLOSED');
    assert.ok(Date.parse(saved.timely.created_at) < due.getTime());
    assert.ok(Date.parse(saved.late.created_at) >= due.getTime());
    // Compare exact timestamps in SQL to avoid JavaScript truncating fractional seconds.
    const recorded = await readStaging(`
      SELECT count(*)::int AS count, bool_and(submitted_at=$2::timestamptz AND ready_at>=$3::timestamptz) AS exact
      FROM public.homework_submissions WHERE assignment_id=$1
    `, assignment.id, saved.timely.created_at, due.toISOString());
    assert.deepEqual(recorded, { count: 1, exact: true });
    const cleanupStatus = () => readStaging(`
      SELECT i.id, i.rejection_reason, q.completed_at IS NOT NULL AS completed,
        greatest(ceil(extract(epoch FROM (i.upload_lease_until-clock_timestamp()))*1000),0)::int AS delay
      FROM tnm_private.homework_upload_intents i
      JOIN tnm_private.homework_storage_cleanup q ON q.intent_id=i.id AND q.storage_key=$3
      WHERE i.assignment_id=$1 AND i.operation_id=$2
    `, assignment.id, operations.late, saved.late.key);
    const rejection = await cleanupStatus();
    assert.equal(rejection.rejection_reason, 'deadline');
    assert.ok(rejection.delay <= 120_000);
    console.log(JSON.stringify({status:'cutoff-verified',assignmentId:assignment.id,deadline:due.toISOString(),
      timelySavedAt:saved.timely.created_at,lateSavedAt:saved.late.created_at,recorded,unknownReplayStatus:503,cleanupLeaseMs:rejection.delay}));
    // Honor the real writer lease, then run the application's worker for this one fixture intent.
    await wait(rejection.delay + 150);
    const worker = app.get(LessonMaterialsService);
    await worker.cleanupHomework(rejection.id);
    assert.equal(await storageRow(saved.late.key), undefined, 'Late Storage object was not removed');
    assert.equal((await cleanupStatus()).completed, true);
    assert.ok(await storageRow(saved.timely.key));
    assert.deepEqual(await call('GET', `${submissions}/${accepted.id}/download`, tutorSession), Buffer.from(answer.timely));
    assert.deepEqual(await submit('timely', 201), accepted);
    assert.equal((await submit('late', 409)).code, 'HOMEWORK_SUBMISSION_CLOSED');
    // Clean only proven-late files from interrupted runs of this exact QA fixture.
    const { leftovers } = await readStaging(`
      SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'key',s.name)),'[]'::jsonb) AS leftovers
      FROM tnm_private.homework_upload_intents i JOIN tnm_private.lesson_material_uploads a ON a.id=i.assignment_id
      JOIN storage.objects s ON s.bucket_id=$1 AND s.name=a.lesson_id::text||'/homework-submissions/'||i.id::text
      WHERE a.lesson_id=$2 AND a.uploaded_by=$3 AND i.learner_id=$4 AND i.sha256=$5
        AND a.original_name='exercise-storage-clock.txt' AND i.original_name='late-storage-clock.txt'
        AND s.created_at>=a.submission_deadline_at AND s.created_at>clock_timestamp()-interval '1 hour'
        AND i.result IS NULL AND i.upload_lease_until<=clock_timestamp()
    `, bucket, lessonId, tutor.userId, learner.userId, createHash('sha256').update(answer.late).digest('hex'));
    for (const { id, key } of leftovers) {
      await worker.cleanupHomework(id);
      assert.equal(await storageRow(key), undefined);
    }
    console.log(JSON.stringify({status:'passed', lessonId, assignmentId:assignment.id, submissionId:accepted.id, deadline:due.toISOString(),
      timelySavedAt:saved.timely.created_at, lateSavedAt:saved.late.created_at, submittedAt:accepted.submittedAt,
      readyAt:accepted.readyAt, lateRemoved:true, rejectionRecorded:true, receiptCount:recorded.count, earlierFixtureFilesRemoved:leftovers.length}));
  } finally {
    globalThis.fetch = providerFetch;
    for (const session of sessions.reverse()) {
      await call('POST', '/auth/logout', session, undefined, 204).catch(() => console.error('Staging fixture logout failed'));
    }
    await app.close();
  }
}

await run().catch(error => {
  console.error(error?.message?.replace(/(?:postgres(?:ql)?|https?):\/\/\S+/gu, '[redacted URL]'));
  process.exitCode = 1;
});
