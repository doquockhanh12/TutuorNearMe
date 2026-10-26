import test from 'node:test';
import assert from 'node:assert/strict';
import { recordAttendance } from '../src/api/attendance.js';
import { setSessionCsrf } from '../src/api/client.js';

function attempt() {
  return { eventType: 'check_in', photo: new Blob(['png'], { type: 'image/png' }), latitude: 10.7, longitude: 106.6, accuracyM: 5,
    intentOperationId: '448be37a-0a72-4cba-8a70-886c9579b940', operationId: '74045a09-1790-48d4-9105-e2bd8a7d1ae0' };
}
test('attendance sends private PNG and coordinates only through CSRF-authenticated lesson API', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('test-csrf');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    return new Response(JSON.stringify(path.endsWith('upload-intent') ? { evidenceId: 'evidence' } : { recordedAt: '2030-01-01T10:00:00Z', verificationResult: 'review_required' }), { status: 200 });
  };
  try {
    const input = attempt(); const result = await recordAttendance('lesson', input);
    assert.equal(result.ok, true); assert.equal(calls.length, 3);
    assert.ok(calls[1].options.body instanceof FormData);
    assert.equal(calls[1].options.body.get('file').type, 'image/png');
    const body = JSON.parse(calls[2].options.body);
    assert.deepEqual(body, { operationId: input.operationId, eventType: 'check_in', evidenceId: 'evidence', latitude: 10.7, longitude: 106.6, accuracyM: 5 });
    for (const call of calls) { assert.equal(call.options.credentials, 'include'); assert.equal(call.options.headers['X-CSRF-Token'], 'test-csrf'); }
    assert.equal(input.uploaded, true);
  } finally { globalThis.fetch = original; }
});
test('lost attendance response retries the same operation without creating or uploading new evidence', async () => {
  const original = globalThis.fetch, calls = []; setSessionCsrf('test-csrf'); let lost = true;
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path.endsWith('/attendance') && lost) { lost = false; throw new Error('lost response'); }
    return new Response(JSON.stringify({ evidenceId: 'same-evidence', recordedAt: '2030-01-01T10:00:00Z' }), { status: 200 });
  };
  try {
    const input = attempt(); assert.equal((await recordAttendance('lesson', input)).code, 'NETWORK_ERROR');
    assert.equal((await recordAttendance('lesson', input)).ok, true);
    assert.equal(calls.length, 4); assert.equal(calls[2].options.body, calls[3].options.body);
    assert.equal(calls.filter(c => c.path.endsWith('upload-intent')).length, 1);
  } finally { globalThis.fetch = original; }
});
test('invalid photo or coordinates are rejected before an upload intent or mutation', async () => {
  const original = globalThis.fetch; let calls = 0; globalThis.fetch = async () => { calls++; throw new Error('unexpected request'); };
  try {
    for (const patch of [{ latitude: 91 }, { longitude: Infinity }, { accuracyM: 0 }, { photo: new Blob(['x'], { type: 'image/jpeg' }) }, { eventType: 'verified' }]) {
      assert.equal((await recordAttendance('lesson', { ...attempt(), ...patch })).status, 400);
    }
    assert.equal(calls, 0);
  } finally { globalThis.fetch = original; }
});
