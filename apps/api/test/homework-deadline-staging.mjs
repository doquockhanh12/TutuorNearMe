import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { launch, loadFixtures, login, readStaging, transport } from './class-lifecycle-journey-staging.mjs';

// Existing Staging-only Direct fixture with the authorized accounts from the shared manifest.
const requestId = '93715ce0-146e-4ffc-9e10-391de562de3b';
const lessonId = '441b3312-8bc6-4238-bced-42b3ef82acda';
const port = 44593;
const materials = `/lessons/${lessonId}/materials`;
const form = (content, originalName, fields) => {
  const data = new FormData();
  for (const [name, value] of Object.entries({ originalName, ...fields })) data.set(name, value);
  data.set('file', new Blob([content], { type: 'text/plain' }), originalName);
  return data;
};

async function run() {
  const fixtures = loadFixtures();
  const fixture = await readStaging(`
    SELECT l.id FROM public.lessons l
    JOIN public.tutoring_requests r ON r.id=l.request_id AND r.status='accepted'
    JOIN public.tutor_profiles t ON t.id=l.tutor_id
    WHERE l.request_id=$1 AND l.id=$2 AND l.learner_id=$3 AND t.user_id=$4 AND l.status='scheduled'
  `, requestId, lessonId, fixtures.learner.userId, fixtures.tutor.userId);
  assert.equal(fixture?.id, lessonId, 'Staging fixture or account ownership mismatch');

  const { app } = await launch('status', port, './dist/');
  const call = transport(port);
  const sessions = [];
  const upload = (session, name, deadline, expected) => call('POST', materials, session,
    form('Describe how the two sources support the conclusion.', name, {
      kind: 'homework', operationId: randomUUID(), ...(deadline ? { submissionDeadlineAt: deadline } : {}),
    }), expected);
  try {
    const learner = await login(call, fixtures.learner); sessions.push(learner);
    const tutor = await login(call, fixtures.tutor); sessions.push(tutor);
    assert.equal((await upload(tutor, 'deadline-missing.txt', null, 400)).code, 'HOMEWORK_DEADLINE_REQUIRED');
    assert.equal((await upload(tutor, 'deadline-past.txt', '2020-01-01T00:00:00+07:00', 400)).code, 'HOMEWORK_DEADLINE_REQUIRED');
    const { due } = await readStaging("SELECT clock_timestamp()+interval '45 seconds' AS due");
    const assignment = await upload(tutor, 'staging-deadline-exercise.txt', due.toISOString(), 201);
    const visible = (await call('GET', materials, learner, undefined, 200)).items.find(item => item.id === assignment.id);
    assert.equal(Date.parse(visible?.submissionDeadlineAt), due.getTime());
    assert.notEqual(visible.deadlineAt, visible.submissionDeadlineAt);
    const submissions = `${materials}/${assignment.id}/submissions`;
    const operationId = randomUUID();
    const answer = 'The first source establishes the date. The second source corroborates the location.';
    const submit = (session, id, expected) => call('POST', submissions, session,
      form(answer, 'staging-answer.txt', { operationId: id }), expected);
    await submit(tutor, randomUUID(), 403);
    const receipt = await submit(learner, operationId, 201);
    assert.ok(Date.parse(receipt.submittedAt) < due.getTime());

    const { actual } = await readStaging('SELECT clock_timestamp() AS actual');
    await wait(Math.max(0, due.getTime() - actual.getTime()) + 200);
    const { elapsed } = await readStaging('SELECT clock_timestamp()>=$1::timestamptz AS elapsed', due.toISOString());
    assert.equal(elapsed, true);
    assert.equal((await submit(learner, randomUUID(), 409)).code, 'HOMEWORK_SUBMISSION_CLOSED');
    assert.deepEqual(await submit(learner, operationId, 201), receipt);
    assert.deepEqual((await call('GET', submissions, tutor)).items, [{ ...receipt, grade: null }]);
    assert.deepEqual(await call('GET', `${submissions}/${receipt.id}/download`, tutor), Buffer.from(answer));
    const gradePath = `${submissions}/${receipt.id}/grade`;
    const grade = { operationId: randomUUID(), expectedRevision: 0, score: 8.25, feedback: 'Cần dẫn thêm trích đoạn minh chứng.' };
    await call('POST', gradePath, learner, grade, 403);
    await call('POST', gradePath, tutor, { ...grade, score: 11 }, 400);
    const firstGrade = await call('POST', gradePath, tutor, grade);
    assert.equal(firstGrade.revision, 1);
    assert.deepEqual((await call('GET', submissions, learner)).items[0].grade, firstGrade);
    const edit = { operationId: randomUUID(), expectedRevision: 1, score: 9.5, feedback: 'Lập luận rõ ràng. Đã đối chiếu đúng hai nguồn.' };
    const updatedGrade = await call('POST', gradePath, tutor, edit);
    assert.equal(updatedGrade.revision, 2);
    assert.equal(updatedGrade.feedback, edit.feedback);
    assert.equal(updatedGrade.score, edit.score);
    assert.deepEqual((await call('GET', submissions, learner)).items[0].grade, updatedGrade);
    assert.deepEqual(await call('POST', gradePath, tutor, grade), firstGrade);
    assert.equal((await call('POST', gradePath, tutor, { ...grade, operationId: randomUUID() }, 409)).code, 'HOMEWORK_GRADE_CONFLICT');
    const { revisions } = await readStaging('SELECT count(*)::int AS revisions FROM tnm_private.homework_submission_grades WHERE submission_id=$1', receipt.id);
    assert.equal(revisions, 2);
    const { recorded } = await readStaging('SELECT count(*)::int AS recorded FROM public.homework_submissions WHERE assignment_id=$1', assignment.id);
    assert.equal(recorded, 1);
    console.log(JSON.stringify({ status: 'passed', requestId, lessonId, assignmentId: assignment.id,
      submissionId: receipt.id, submissionDeadlineAt: due.toISOString(), submittedAt: receipt.submittedAt,
      replayCount: recorded, cutoff: '409 HOMEWORK_SUBMISSION_CLOSED', download: 'exact bytes after cutoff',
      gradeVisible: { score: updatedGrade.score, revision: updatedGrade.revision, gradedAt: updatedGrade.gradedAt }, revisions }));
  } finally {
    for (const session of sessions.reverse()) await call('POST', '/auth/logout', session, undefined, 204).catch(() => {
      console.error('Staging fixture session logout failed');
    });
    await app.close();
  }
}

await run().catch(error => {
  console.error(error?.message?.replace(/(?:postgres(?:ql)?|https?):\/\/\S+/gu, '[redacted URL]'));
  process.exitCode = 1;
});
