import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAttendanceCaptureIntent,
  fetchAttendanceCaptureStatus,
  finalizeAttendanceCapture,
  normalizeAttendanceCapture,
  recordAttendanceCapture,
  submitAttendanceGpsAttempt,
  uploadAttendancePhoto,
} from '../src/api/attendance.js';
import { adoptAccountContext, clearApiSession, setSessionCsrf } from '../src/api/client.js';
import { fetchLessonEvidence } from '../src/api/lessons.js';
import { financialError, isValidPayosCheckoutUrl } from '../src/api/payments.js';
import { appealAttendance, fetchAttendanceEvidence } from '../src/api/tutorEvaluation.js';

const LESSON_ID = '11111111-1111-4111-8111-111111111111';
const CAPTURE_ID = '22222222-2222-4222-8222-222222222222';
const EVIDENCE_ID = '33333333-3333-4333-8333-333333333333';
const CAPTURE_NONCE = '44444444-4444-4444-8444-444444444444';
const EVENT_ID = '55555555-5555-4555-8555-555555555555';
const ACCOUNT_ID = '66666666-6666-4666-8666-666666666666';
const CONTEXT_ID = '77777777-7777-4777-8777-777777777777';

function createAttempt(overrides = {}) {
  return {
    eventType: 'check_in',
    photo: new Blob(['png-bytes'], { type: 'image/png' }),
    outcome: 'measured',
    latitude: 10.7725,
    longitude: 106.698,
    accuracyM: 8,
    intentOperationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    gpsOperationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    operationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    ...overrides,
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

test('4-step attendance capture sends intent -> X-Capture-Nonce PNG -> gps-attempts -> capture finalize', async () => {
  const original = globalThis.fetch;
  const calls = [];
  clearApiSession();
  adoptAccountContext({ accountId: ACCOUNT_ID, context: CONTEXT_ID });
  setSessionCsrf('csrf-v2');

  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path.endsWith('/attendance/evidence/upload-intent')) {
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_in',
        captureNonce: CAPTURE_NONCE,
        expiresAt: '2030-01-01T10:05:00.000Z',
        state: 'open',
        attemptCount: 0,
        maxGpsAttempts: 3,
        gpsReady: false,
        geofencePassed: false,
        gpsAttempts: [],
      }, 201);
    }
    if (path.endsWith(`/evidence/${EVIDENCE_ID}/content`)) {
      return jsonResponse({
        lessonId: LESSON_ID,
        captureId: CAPTURE_ID,
        evidenceId: EVIDENCE_ID,
        evidenceStatus: 'pending',
        processingStatus: 'original_uploaded',
      }, 201);
    }
    if (path.endsWith('/attendance/gps-attempts')) {
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_in',
        expiresAt: '2030-01-01T10:05:00.000Z',
        state: 'open',
        attemptCount: 1,
        gpsReady: true,
        geofencePassed: true,
        gpsAttempts: [
          { attemptNumber: 1, outcome: 'measured', latitude: 10.7725, longitude: 106.698, accuracyM: 8, distanceM: 12.4, passed: true, receivedAt: '2030-01-01T10:00:30.000Z' },
        ],
      }, 200);
    }
    if (path.endsWith('/attendance')) {
      return jsonResponse({
        lessonId: LESSON_ID,
        captureId: CAPTURE_ID,
        evidenceId: EVIDENCE_ID,
        attendanceId: EVENT_ID,
        eventType: 'check_in',
        recordedAt: '2030-01-01T10:00:31.000Z',
        verificationResult: 'verified',
        status: 'verified',
        distanceM: 12.4,
        accuracyM: 8,
        anomalyFlags: [],
        watermarkVersion: 1,
        evidenceStatus: 'ready',
      }, 200);
    }
    throw new Error(`Unexpected path: ${path}`);
  };

  try {
    const attempt = createAttempt();
    const res = await recordAttendanceCapture(LESSON_ID, attempt);
    assert.equal(res.ok, true);
    assert.equal(res.data.verificationResult, 'verified');
    assert.equal(res.data.status, 'verified');
    assert.equal(calls.length, 4);

    // Step A: upload-intent
    assert.equal(calls[0].path, `/api/lessons/${LESSON_ID}/attendance/evidence/upload-intent`);
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      operationId: attempt.intentOperationId,
      eventType: 'check_in',
    });

    // Step B: multipart PNG with X-Capture-Nonce and pinned Auth V5 headers
    assert.equal(calls[1].path, `/api/lessons/${LESSON_ID}/evidence/${EVIDENCE_ID}/content`);
    assert.ok(calls[1].options.body instanceof FormData);
    assert.equal(calls[1].options.body.get('file').type, 'image/png');
    assert.equal(calls[1].options.headers['X-Capture-Nonce'], CAPTURE_NONCE);
    assert.equal(calls[1].options.headers['Content-Type'], undefined);

    // Step C: gps-attempts
    assert.equal(calls[2].path, `/api/lessons/${LESSON_ID}/attendance/gps-attempts`);
    assert.deepEqual(JSON.parse(calls[2].options.body), {
      operationId: attempt.gpsOperationId,
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
      outcome: 'measured',
      latitude: 10.7725,
      longitude: 106.698,
      accuracyM: 8,
    });

    // Step D: finalize attendance (strictly no legacy coordinates/evidenceId)
    assert.equal(calls[3].path, `/api/lessons/${LESSON_ID}/attendance`);
    assert.deepEqual(JSON.parse(calls[3].options.body), {
      operationId: attempt.operationId,
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
    });

    for (const call of calls) {
      assert.equal(call.options.credentials, 'include');
      assert.equal(call.options.headers['X-CSRF-Token'], 'csrf-v2');
      assert.equal(call.options.headers['X-Account-Id'], ACCOUNT_ID);
      assert.equal(call.options.headers['X-Account-Context'], CONTEXT_ID);
    }
  } finally {
    globalThis.fetch = original;
    clearApiSession();
  }
});

test('3-GPS-attempt workflow supports permission_denied without consumption, timeout/unavailable without coords, and review_required finalization', async () => {
  const original = globalThis.fetch;
  const calls = [];
  clearApiSession();
  setSessionCsrf('csrf-3gps');

  let attemptsUsed = 0;
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : null;
    if (path.endsWith('/attendance/evidence/upload-intent')) {
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_out',
        captureNonce: CAPTURE_NONCE,
        expiresAt: '2030-01-01T11:05:00.000Z',
        state: 'open',
        gpsAttemptsUsed: 0,
        maxGpsAttempts: 3,
        gpsReady: false,
        geofencePassed: false,
        gpsAttempts: [],
      }, 201);
    }
    if (path.endsWith(`/evidence/${EVIDENCE_ID}/content`)) {
      return jsonResponse({ lessonId: LESSON_ID, captureId: CAPTURE_ID, evidenceId: EVIDENCE_ID, evidenceStatus: 'pending', processingStatus: 'original_uploaded' }, 201);
    }
    if (path.endsWith('/attendance/gps-attempts')) {
      if (body.outcome === 'permission_denied') {
        assert.equal('latitude' in body, false);
        assert.equal('longitude' in body, false);
        assert.equal('accuracyM' in body, false);
        return jsonResponse({ code: 'LOCATION_PERMISSION_REQUIRED', message: 'Enable location permission' }, 403);
      }
      if (body.outcome === 'timeout' || body.outcome === 'unavailable') {
        assert.equal('latitude' in body, false);
        assert.equal('longitude' in body, false);
        assert.equal('accuracyM' in body, false);
      }
      attemptsUsed += 1;
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_out',
        expiresAt: '2030-01-01T11:05:00.000Z',
        state: 'open',
        attemptCount: attemptsUsed,
        gpsReady: attemptsUsed >= 3,
        geofencePassed: false,
        gpsAttempts: Array.from({ length: attemptsUsed }, (_, idx) => ({
          attemptNumber: idx + 1,
          outcome: idx === 1 ? 'timeout' : 'measured',
          passed: false,
        })),
      }, 200);
    }
    if (path.endsWith('/attendance')) {
      return jsonResponse({
        lessonId: LESSON_ID,
        captureId: CAPTURE_ID,
        evidenceId: EVIDENCE_ID,
        attendanceId: EVENT_ID,
        eventType: 'check_out',
        recordedAt: '2030-01-01T11:02:00.000Z',
        verificationResult: 'review_required',
        status: 'pending',
        distanceM: 72.1,
        accuracyM: 25,
        anomalyFlags: ['geofence_review_required'],
        watermarkVersion: 1,
        evidenceStatus: 'ready',
      }, 200);
    }
    throw new Error(`Unexpected path: ${path}`);
  };

  try {
    const intent = await createAttendanceCaptureIntent(LESSON_ID, {
      operationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      eventType: 'check_out',
    });
    assert.equal(intent.ok, true);
    assert.equal(intent.data.gpsAttemptsUsed, 0);
    assert.equal(intent.data.maxGpsAttempts, 3);

    const upload = await uploadAttendancePhoto(
      LESSON_ID,
      intent.data.evidenceId,
      new Blob(['png'], { type: 'image/png' }),
      intent.data.captureNonce
    );
    assert.equal(upload.ok, true);

    // permission_denied returns 403 and consumes 0 attempts
    const denied = await submitAttendanceGpsAttempt(LESSON_ID, {
      operationId: '11111111-0000-4000-8000-000000000001',
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
      outcome: 'permission_denied',
      latitude: 10.7,
      longitude: 106.6,
      accuracyM: 10,
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);
    assert.equal(attemptsUsed, 0);

    // Attempt 1/3: measured outside geofence
    const g1 = await submitAttendanceGpsAttempt(LESSON_ID, {
      operationId: '11111111-0000-4000-8000-000000000002',
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
      outcome: 'measured',
      latitude: 10.77,
      longitude: 106.69,
      accuracyM: 25,
    });
    assert.equal(g1.ok, true);
    assert.equal(g1.data.attemptCount, 1);
    assert.equal(g1.data.gpsReady, false);

    // Attempt 2/3: timeout (no coords sent)
    const g2 = await submitAttendanceGpsAttempt(LESSON_ID, {
      operationId: '11111111-0000-4000-8000-000000000003',
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
      outcome: 'timeout',
    });
    assert.equal(g2.ok, true);
    assert.equal(g2.data.attemptCount, 2);
    assert.equal(g2.data.gpsReady, false);

    // Attempt 3/3: unavailable -> gpsReady becomes true for review_required finalization
    const g3 = await submitAttendanceGpsAttempt(LESSON_ID, {
      operationId: '11111111-0000-4000-8000-000000000004',
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
      outcome: 'unavailable',
    });
    assert.equal(g3.ok, true);
    assert.equal(g3.data.attemptCount, 3);
    assert.equal(g3.data.gpsReady, true);
    assert.equal(g3.data.geofencePassed, false);

    const finalized = await finalizeAttendanceCapture(LESSON_ID, {
      operationId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      captureId: CAPTURE_ID,
      captureNonce: CAPTURE_NONCE,
    });
    assert.equal(finalized.ok, true);
    assert.equal(finalized.data.verificationResult, 'review_required');
    assert.equal(finalized.data.status, 'pending');
  } finally {
    globalThis.fetch = original;
    clearApiSession();
  }
});

test('capture recovery GET uses X-Capture-Nonce and idempotent retry preserves operationId on lost Step C/D response', async () => {
  const original = globalThis.fetch;
  const calls = [];
  clearApiSession();
  setSessionCsrf('csrf-retry');

  let failGpsOnce = true;
  let failFinalizeOnce = true;

  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    if (path.endsWith('/attendance/evidence/upload-intent')) {
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_in',
        captureNonce: CAPTURE_NONCE,
        expiresAt: '2030-01-01T10:05:00.000Z',
        state: 'open',
        attemptCount: 0,
        gpsReady: false,
        geofencePassed: false,
        gpsAttempts: [],
      }, 201);
    }
    if (path.endsWith(`/evidence/${EVIDENCE_ID}/content`)) {
      return jsonResponse({ lessonId: LESSON_ID, captureId: CAPTURE_ID, evidenceId: EVIDENCE_ID, evidenceStatus: 'pending', processingStatus: 'original_uploaded' }, 201);
    }
    if (path.endsWith('/attendance/gps-attempts')) {
      if (failGpsOnce) {
        failGpsOnce = false;
        throw new Error('dropped gps response');
      }
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_in',
        expiresAt: '2030-01-01T10:05:00.000Z',
        state: 'open',
        attemptCount: 1,
        gpsReady: true,
        geofencePassed: true,
        gpsAttempts: [{ attemptNumber: 1, outcome: 'measured', passed: true }],
      }, 200);
    }
    if (path.endsWith(`/attendance/captures/${CAPTURE_ID}`)) {
      return jsonResponse({
        captureId: CAPTURE_ID,
        lessonId: LESSON_ID,
        evidenceId: EVIDENCE_ID,
        eventType: 'check_in',
        expiresAt: '2030-01-01T10:05:00.000Z',
        state: 'open',
        attemptCount: 1,
        gpsReady: true,
        geofencePassed: true,
        gpsAttempts: [{ attemptNumber: 1, outcome: 'measured', passed: true }],
      }, 200);
    }
    if (path.endsWith('/attendance')) {
      if (failFinalizeOnce) {
        failFinalizeOnce = false;
        throw new Error('dropped finalize response');
      }
      return jsonResponse({
        lessonId: LESSON_ID,
        captureId: CAPTURE_ID,
        evidenceId: EVIDENCE_ID,
        attendanceId: EVENT_ID,
        eventType: 'check_in',
        recordedAt: '2030-01-01T10:01:00.000Z',
        verificationResult: 'verified',
        status: 'verified',
        distanceM: 5.2,
        accuracyM: 6,
        anomalyFlags: [],
        watermarkVersion: 1,
        evidenceStatus: 'ready',
      }, 200);
    }
    throw new Error(`Unexpected path: ${path}`);
  };

  try {
    // Missing nonce fails locally without fetch
    const missingNonce = await fetchAttendanceCaptureStatus(LESSON_ID, CAPTURE_ID, '');
    assert.equal(missingNonce.status, 400);
    assert.equal(calls.length, 0);

    const attempt = createAttempt();
    const first = await recordAttendanceCapture(LESSON_ID, attempt);
    assert.equal(first.code, 'NETWORK_ERROR');

    // Retry reuses exact gpsOperationId without repeating intent or photo upload
    const second = await recordAttendanceCapture(LESSON_ID, attempt);
    assert.equal(second.code, 'NETWORK_ERROR'); // dropped on Step D finalize

    // Third attempt retries only Step D finalize with exact operationId/captureId/captureNonce
    const third = await recordAttendanceCapture(LESSON_ID, attempt);
    assert.equal(third.ok, true);
    assert.equal(third.data.verificationResult, 'verified');

    assert.equal(calls.filter(c => c.path.endsWith('upload-intent')).length, 1);
    assert.equal(calls.filter(c => c.path.endsWith('/content')).length, 1);
    const gpsCalls = calls.filter(c => c.path.endsWith('/gps-attempts'));
    assert.equal(gpsCalls.length, 2);
    assert.equal(gpsCalls[0].options.body, gpsCalls[1].options.body);

    const finalizeCalls = calls.filter(c => c.path.endsWith('/attendance'));
    assert.equal(finalizeCalls.length, 2);
    assert.equal(finalizeCalls[0].options.body, finalizeCalls[1].options.body);

    // Status recovery sends X-Capture-Nonce
    const recovered = await fetchAttendanceCaptureStatus(LESSON_ID, CAPTURE_ID, CAPTURE_NONCE);
    assert.equal(recovered.ok, true);
    assert.equal(recovered.data.gpsReady, true);
    const getCall = calls.at(-1);
    assert.equal(getCall.path, `/api/lessons/${LESSON_ID}/attendance/captures/${CAPTURE_ID}`);
    assert.equal(getCall.options.headers['X-Capture-Nonce'], CAPTURE_NONCE);
  } finally {
    globalThis.fetch = original;
    clearApiSession();
  }
});

test('strict V2 rejects upload-intent responses lacking captureId or captureNonce without legacy fallback', async () => {
  const original = globalThis.fetch;
  const calls = [];
  clearApiSession();
  setSessionCsrf('csrf-strict');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    return jsonResponse({ evidenceId: EVIDENCE_ID }, 201);
  };
  try {
    const res = await recordAttendanceCapture(LESSON_ID, createAttempt());
    assert.equal(res.ok, false);
    assert.equal(res.status, 502);
    assert.equal(res.code, 'INVALID_RESPONSE');
    assert.equal(calls.length, 1);

    const intentRes = await createAttendanceCaptureIntent(LESSON_ID, {
      operationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      eventType: 'check_in',
    });
    assert.equal(intentRes.ok, false);
    assert.equal(intentRes.status, 502);
  } finally {
    globalThis.fetch = original;
    clearApiSession();
  }
});

test('evidence variant selectors, attendance appeals, error mapping, and PayOS helpers match rebuildallsrouce contracts', async () => {
  const original = globalThis.fetch;
  const calls = [];
  clearApiSession();
  setSessionCsrf('csrf-variants');
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options });
    return jsonResponse({ url: 'https://private.example/signed', revision: 1 });
  };

  try {
    await fetchLessonEvidence(LESSON_ID, EVIDENCE_ID, 'watermark');
    await fetchLessonEvidence(LESSON_ID, EVIDENCE_ID, 'original');
    await fetchAttendanceEvidence(LESSON_ID, EVENT_ID, 'watermark');
    await fetchAttendanceEvidence(LESSON_ID, EVENT_ID, 'original');
    await appealAttendance(LESSON_ID, EVENT_ID, {
      operationId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      reason: 'GPS tại tầng cao bị nhiễu tín hiệu, đề nghị quản trị viên kiểm tra ảnh đóng dấu.',
    });

    assert.deepEqual(calls.map(c => c.path), [
      `/api/lessons/${LESSON_ID}/evidence/${EVIDENCE_ID}?variant=watermark`,
      `/api/lessons/${LESSON_ID}/evidence/${EVIDENCE_ID}?variant=original`,
      `/api/admin/lessons/${LESSON_ID}/attendance/${EVENT_ID}/evidence?variant=watermark`,
      `/api/admin/lessons/${LESSON_ID}/attendance/${EVENT_ID}/evidence?variant=original`,
      `/api/lessons/${LESSON_ID}/attendance/${EVENT_ID}/appeals`,
    ]);

    assert.match(financialError({ code: 'ATTENDANCE_CAPTURE_EXPIRED', status: 409 }), /5 phút/);
    assert.match(financialError({ code: 'ATTENDANCE_CHECKOUT_TOO_EARLY', status: 409 }), /kết thúc/);
    assert.match(financialError({ code: 'LOCATION_PERMISSION_REQUIRED', status: 403 }), /quyền/);
    assert.match(financialError({ code: 'DISPUTE_WINDOW_CLOSED', status: 409 }), /24 giờ/);
    assert.match(financialError({ code: 'PAYOS_RECONCILIATION_REQUIRED', status: 409 }), /đối soát/);

    assert.equal(isValidPayosCheckoutUrl('https://pay.payos.vn/web/0123456789abcdef0123456789abcdef'), true);
    assert.equal(isValidPayosCheckoutUrl('https://evil.example/web/123'), false);

    assert.deepEqual(
      normalizeAttendanceCapture({ attemptCount: 2, gpsReady: false, geofencePassed: false, gpsAttempts: [{ attemptNumber: 1 }, { attemptNumber: 2 }] }).gpsAttemptsUsed,
      2
    );
  } finally {
    globalThis.fetch = original;
    clearApiSession();
  }
});
