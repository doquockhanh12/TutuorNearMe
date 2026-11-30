import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  return readStaging(`SELECT created_at::text AS created_at FROM storage.objects
    WHERE bucket_id=$1 AND name=$2 AND archived_at IS NULL`, bucket, key);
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
  const call = transport(port);
  const providerFetch = globalThis.fetch;
  const sessions = [];
  try {
    const learnerSession = await login(call, learner); sessions.push(learnerSession);
    const tutorSession = await login(call, tutor); sessions.push(tutorSession);
    const { due } = await readStaging("SELECT date_trunc('milliseconds',clock_timestamp()+interval '16 seconds') AS due");
    const assignment = await call('POST', materials, tutorSession, form('Explain how the sources differ.', 'exercise-storage-clock.txt', {
      kind: 'homework', operationId: randomUUID(), submissionDeadlineAt: due.toISOString(),
    }), 201);
    const submissions = `${materials}/${assignment.id}/submissions`;
    const answer = { timely: 'Source A gives a date.', late: 'Source B gives a location.' };
    const operations = { timely: randomUUID(), late: randomUUID() };
    const saved = {};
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
      if (kind === 'late') await waitForCutoff();
      const response = await providerFetch(input, init);
      assert.ok(response.ok, `Storage fixture upload failed for ${kind}`);
      const { created_at } = await storageRow(key);
      saved[kind] = { key, created_at };
      if (kind === 'timely') {
        // Simulate a lost ACK after the provider has stored the bytes. The API recovers after the cutoff.
        await waitForCutoff();
        const { verifiedAfterCutoff } = await readStaging('SELECT clock_timestamp()>=$1::timestamptz AS "verifiedAfterCutoff"', due.toISOString());
        assert.equal(verifiedAfterCutoff, true);
        await response.body?.cancel();
        throw new TypeError('Fixture discards the Storage upload response');
      }
      return response;
    };
    const submit = (kind, status) => call('POST', submissions, learnerSession,
      form(answer[kind], `${kind}-storage-clock.txt`, { operationId: operations[kind] }), status);
    const [accepted, rejected] = await Promise.all([submit('timely', 201), submit('late', 409)]);
    globalThis.fetch = providerFetch;
    assert.equal(rejected.code, 'HOMEWORK_SUBMISSION_CLOSED');
    assert.ok(Date.parse(saved.timely.created_at) < due.getTime());
    assert.ok(Date.parse(saved.late.created_at) >= due.getTime());
    // Compare exact timestamps in SQL to avoid JavaScript truncating fractional seconds.
    const recorded = await readStaging(`
      SELECT count(*)::int AS count, bool_and(submitted_at=$2::timestamptz AND ready_at>=$3::timestamptz) AS exact
      FROM public.homework_submissions WHERE assignment_id=$1
    `, assignment.id, saved.timely.created_at, due.toISOString());
    assert.deepEqual(recorded, { count: 1, exact: true });
    for (let i=0; i<10 && await storageRow(saved.late.key); i++) await wait(500);
    assert.equal(await storageRow(saved.late.key), undefined, 'Late Storage object was not removed');
    const rejection = await readStaging(`
      SELECT rejected_at IS NOT NULL AND late_object_id IS NOT NULL AS recorded FROM tnm_private.homework_upload_intents
      WHERE assignment_id=$1 AND operation_id=$2
    `, assignment.id, operations.late);
    assert.equal(rejection.recorded, true);
    assert.ok(await storageRow(saved.timely.key));
    assert.deepEqual(await call('GET', `${submissions}/${accepted.id}/download`, tutorSession), Buffer.from(answer.timely));
    assert.deepEqual(await submit('timely', 201), accepted);
    assert.equal((await submit('late', 409)).code, 'HOMEWORK_SUBMISSION_CLOSED');
    console.log(JSON.stringify({status:'passed', lessonId, assignmentId:assignment.id, submissionId:accepted.id, deadline:due.toISOString(),
      timelySavedAt:saved.timely.created_at, lateSavedAt:saved.late.created_at, submittedAt:accepted.submittedAt,
      readyAt:accepted.readyAt, lateRemoved:true, rejectionRecorded:true, receiptCount:recorded.count}));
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
