import test from 'node:test';
import assert from 'node:assert/strict';
import { setSessionCsrf } from '../src/api/client.js';
import { appealAttendance, appealNoShow, decideAttendance, decideNoShow, evaluateTutorClass, fetchAttendanceCase, fetchAttendanceEvidence, fetchNoShow, fetchNoShowEvidence, fetchTutorEvaluation, uploadNoShowEvidence } from '../src/api/tutorEvaluation.js';

const operationId = '74045a09-1790-48d4-9105-e2bd8a7d1ae0';
const ok = data => new Response(JSON.stringify(data), { status: 200 });

test('evaluation reads use scoped server routes and retain private evidence URLs only in returned API data', async () => {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async path => { calls.push(path); return ok({ url: 'https://private.example/signed', decisions: [] }); };
  try {
    await fetchNoShow('lesson/id'); await fetchAttendanceCase('lesson/id');
    await fetchNoShowEvidence('lesson/id', 'evidence/id'); await fetchAttendanceEvidence('lesson/id', 'event/id'); await fetchTutorEvaluation('request/id');
    assert.deepEqual(calls, ['/api/lessons/lesson%2Fid/no-show', '/api/admin/lessons/lesson%2Fid/attendance',
      '/api/admin/lessons/lesson%2Fid/no-show/evidence/evidence%2Fid', '/api/admin/lessons/lesson%2Fid/attendance/event%2Fid/evidence',
      '/api/tutor/classes/request%2Fid/evaluation']);
  } finally { globalThis.fetch = original; }
});

test('evaluation reads preserve the server reward and unresolved-policy contract', async () => {
  const original = globalThis.fetch;
  const payload = { annualRewardPolicy: { incomePeriod: 'qualified_48_teaching_weeks', qualifyingWeeks: 48,
    wholeCoursesOnly: true, rateBps: 2000, reviewMonthDays: ['01-01', '03-01', '06-01', '09-01'] },
  evaluationComplete: false, rankEligible: null, unresolvedPolicies: ['reward_funding_and_cycle_receipt'] };
  globalThis.fetch = async () => ok(payload);
  try { assert.deepEqual((await fetchTutorEvaluation('request/id')).data, payload); }
  finally { globalThis.fetch = original; }
});

test('decision and appeal payloads preserve operation and revision but never caller-supplied owners or GPS', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => { calls.push({ path, options }); return ok({ revision: 3 }); };
  try {
    const input = { operationId, reason: 'Lý do đủ dài để xem xét', decision: 'verified', evidenceIds: ['evidence'], evidenceId: 'original', expectedRevision: 2, userId: 'foreign', latitude: 10 };
    await appealNoShow('lesson', input); await appealAttendance('lesson', 'event', input);
    await decideNoShow('lesson', input); await decideAttendance('lesson', 'event', input); await evaluateTutorClass('request', operationId);
    assert.deepEqual(calls.map(call => JSON.parse(call.options.body)), [
      { operationId, reason: input.reason }, { operationId, reason: input.reason },
      { operationId, reason: input.reason, decision: 'verified', evidenceIds: ['evidence'], expectedRevision: 2 },
      { operationId, reason: input.reason, decision: 'verified', evidenceId: 'original', expectedRevision: 2 }, { operationId },
    ]);
    for (const call of calls) { assert.equal(call.options.credentials, 'include'); assert.equal(call.options.headers['X-CSRF-Token'], 'test-csrf'); }
  } finally { globalThis.fetch = original; }
});

test('no-show uploads use a distinct private evidence purpose and retry the original intent after lost content response', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('test-csrf'); let lost = true;
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path.endsWith('/content') && lost) { lost = false; throw new Error('lost response'); }
    return ok(path.endsWith('upload-intent') ? { evidenceId: 'same-evidence' } : { evidenceStatus: 'ready' });
  };
  try {
    const attempt = { photo: new Blob(['png'], { type: 'image/png' }), operationId };
    assert.equal((await uploadNoShowEvidence('lesson', attempt)).code, 'NETWORK_ERROR');
    assert.equal((await uploadNoShowEvidence('lesson', attempt)).ok, true);
    assert.equal(calls.length, 3); assert.equal(calls[0].path, '/api/lessons/lesson/no-show/evidence/upload-intent');
    assert.deepEqual(JSON.parse(calls[0].options.body), { operationId });
    assert.equal(calls[1].path, calls[2].path);
    assert.equal(await calls[1].options.body.get('file').text(), await calls[2].options.body.get('file').text());
    assert.equal(calls[2].options.body.get('file').type, 'image/png');
    assert.equal(attempt.evidenceId, 'same-evidence');
  } finally { globalThis.fetch = original; }
});

test('invalid evidence is rejected before intent creation and failed APIs remain failures without a demo result', async () => {
  const original = globalThis.fetch; let count = 0; setSessionCsrf('test-csrf');
  globalThis.fetch = async () => { count++; return new Response(JSON.stringify({ code: 'PAYMENT_DATABASE_CAPABILITY_UNAVAILABLE' }), { status: 503 }); };
  try {
    for (const photo of [null, new Blob([], { type: 'image/png' }), new Blob(['x'], { type: 'image/jpeg' }), new Blob([new Uint8Array(5242881)], { type: 'image/png' })]) {
      assert.equal((await uploadNoShowEvidence('lesson', { photo, operationId })).status, 400);
    }
    assert.equal(count, 0);
    const result = await fetchNoShow('lesson'); assert.equal(result.ok, false); assert.equal(result.status, 503);
    assert.equal(result.data.decisions, undefined);
  } finally { globalThis.fetch = original; }
});
