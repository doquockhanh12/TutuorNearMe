import { apiClient } from './client.js';

const MAX_PHOTO_BYTES = 5242880;
const MAX_GPS_ACCURACY_M = 9999999.99;
const VALID_EVENT_TYPES = ['check_in', 'check_out'];
const VALID_GPS_OUTCOMES = ['measured', 'timeout', 'unavailable', 'permission_denied'];

const nonEmptyString = value => typeof value === 'string' && value.trim().length > 0;

export function isValidAttendancePhoto(photo) {
  return photo instanceof Blob && photo.type === 'image/png' && photo.size > 0 && photo.size <= MAX_PHOTO_BYTES;
}

export function isValidMeasuredGps({ latitude, longitude, accuracyM }) {
  return (
    Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
    && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180
    && Number.isFinite(accuracyM) && accuracyM > 0 && accuracyM <= MAX_GPS_ACCURACY_M
  );
}

export function normalizeAttendanceCapture(data) {
  if (!data || typeof data !== 'object') return data;
  const gpsAttempts = Array.isArray(data.gpsAttempts) ? data.gpsAttempts : [];
  const gpsAttemptsUsed = Number.isInteger(data.gpsAttemptsUsed)
    ? data.gpsAttemptsUsed
    : Number.isInteger(data.attemptCount)
      ? data.attemptCount
      : gpsAttempts.length;
  const maxGpsAttempts = Number.isInteger(data.maxGpsAttempts) ? data.maxGpsAttempts : 3;
  return {
    ...data,
    attemptCount: gpsAttemptsUsed,
    gpsAttemptsUsed,
    maxGpsAttempts,
    gpsAttempts,
    gpsReady: Boolean(data.gpsReady),
    geofencePassed: Boolean(data.geofencePassed),
  };
}

function lessonBase(lessonId) {
  return `/api/lessons/${encodeURIComponent(lessonId)}`;
}

// Step A: Create or idempotently replay a 5-minute capture session bound to Tutor, lesson, and eventType.
export async function createAttendanceCaptureIntent(lessonId, { operationId, eventType, groupRevision }) {
  if (!nonEmptyString(lessonId) || !nonEmptyString(operationId) || !VALID_EVENT_TYPES.includes(eventType)) {
    return { ok: false, status: 400, code: 'INVALID_ATTENDANCE_INPUT', error: 'Thiếu mã buổi học, mã thao tác hoặc loại điểm danh hợp lệ.' };
  }
  const res = await apiClient(`${lessonBase(lessonId)}/attendance/evidence/upload-intent`, {
    method: 'POST',
    body: { operationId, eventType, ...(groupRevision ? { groupRevision } : {}) },
  });
  if (!res.ok) return res;
  if (!nonEmptyString(res.data?.captureId) || !nonEmptyString(res.data?.evidenceId) || !nonEmptyString(res.data?.captureNonce)) {
    return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'Máy chủ chưa trả đủ thông tin phiên chụp điểm danh.' };
  }
  return { ...res, data: normalizeAttendanceCapture(res.data) };
}

// Step B: Upload original PNG evidence with X-Capture-Nonce; upload alone keeps status pending.
export async function uploadAttendancePhoto(lessonId, evidenceId, photo, captureNonce) {
  if (!nonEmptyString(lessonId) || !nonEmptyString(evidenceId) || !nonEmptyString(captureNonce) || !isValidAttendancePhoto(photo)) {
    return { ok: false, status: 400, code: 'INVALID_ATTENDANCE', error: 'Ảnh PNG hoặc phiên chụp điểm danh chưa hợp lệ.' };
  }
  const body = new FormData();
  body.append('file', photo, 'attendance.png');
  return apiClient(`${lessonBase(lessonId)}/evidence/${encodeURIComponent(evidenceId)}/content`, {
    method: 'POST',
    body,
    headers: { 'X-Capture-Nonce': captureNonce },
  });
}

// Step C: Submit up to 3 GPS attempts (measured, timeout, unavailable; permission_denied does not consume an attempt).
export async function submitAttendanceGpsAttempt(lessonId, input) {
  const { operationId, captureId, captureNonce, outcome = 'measured', latitude, longitude, accuracyM } = input || {};
  if (!nonEmptyString(lessonId) || !nonEmptyString(operationId) || !nonEmptyString(captureId) || !nonEmptyString(captureNonce)
    || !VALID_GPS_OUTCOMES.includes(outcome)) {
    return { ok: false, status: 400, code: 'INVALID_ATTENDANCE_INPUT', error: 'Thông tin phiên chụp hoặc kết quả GPS chưa hợp lệ.' };
  }
  const body = { operationId, captureId, captureNonce, outcome };
  if (outcome === 'measured') {
    if (!isValidMeasuredGps({ latitude, longitude, accuracyM })) {
      return { ok: false, status: 400, code: 'INVALID_ATTENDANCE', error: 'Tọa độ hoặc sai số GPS chưa hợp lệ.' };
    }
    body.latitude = latitude;
    body.longitude = longitude;
    body.accuracyM = accuracyM;
  }
  const res = await apiClient(`${lessonBase(lessonId)}/attendance/gps-attempts`, {
    method: 'POST',
    body,
  });
  return res.ok ? { ...res, data: normalizeAttendanceCapture(res.data) } : res;
}

// Step C recovery: Inspect current server capture status & GPS attempt history using X-Capture-Nonce.
export async function fetchAttendanceCaptureStatus(lessonId, captureId, captureNonce) {
  if (!nonEmptyString(lessonId) || !nonEmptyString(captureId) || !nonEmptyString(captureNonce)) {
    return { ok: false, status: 400, code: 'ATTENDANCE_CAPTURE_REQUIRED', error: 'Cần mã phiên chụp và capture nonce hợp lệ.' };
  }
  const res = await apiClient(`${lessonBase(lessonId)}/attendance/captures/${encodeURIComponent(captureId)}`, {
    headers: { 'X-Capture-Nonce': captureNonce },
  });
  return res.ok ? { ...res, data: normalizeAttendanceCapture(res.data) } : res;
}

// Step D: Finalize watermarked PNG and create immutable attendance event.
export async function finalizeAttendanceCapture(lessonId, { operationId, captureId, captureNonce }) {
  if (!nonEmptyString(lessonId) || !nonEmptyString(operationId) || !nonEmptyString(captureId) || !nonEmptyString(captureNonce)) {
    return { ok: false, status: 400, code: 'ATTENDANCE_CAPTURE_REQUIRED', error: 'Thiếu thông tin phiên chụp để hoàn tất điểm danh.' };
  }
  return apiClient(`${lessonBase(lessonId)}/attendance`, {
    method: 'POST',
    body: { operationId, captureId, captureNonce },
  });
}

function syncAttemptFromCapture(attempt, capture) {
  const normalized = normalizeAttendanceCapture(capture);
  if (normalized.captureId) attempt.captureId = normalized.captureId;
  if (normalized.evidenceId) attempt.evidenceId = normalized.evidenceId;
  if (normalized.captureNonce) attempt.captureNonce = normalized.captureNonce;
  if (normalized.expiresAt) attempt.expiresAt = normalized.expiresAt;
  attempt.gpsAttemptsUsed = normalized.gpsAttemptsUsed;
  attempt.maxGpsAttempts = normalized.maxGpsAttempts;
  attempt.gpsAttempts = normalized.gpsAttempts;
  attempt.gpsReady = normalized.gpsReady;
  attempt.geofencePassed = normalized.geofencePassed;
  return normalized;
}

// The caller retains this attempt after a lost response, including the original coordinates and bytes.
export async function recordAttendance(lessonId, attempt, { requireCaptureV2 = false } = {}) {
  const {
    eventType,
    photo,
    outcome = 'measured',
    latitude,
    longitude,
    accuracyM,
    intentOperationId,
    operationId,
  } = attempt || {};

  if (!nonEmptyString(lessonId) || !VALID_EVENT_TYPES.includes(eventType) || !VALID_GPS_OUTCOMES.includes(outcome)
    || (!attempt?.uploaded && !isValidAttendancePhoto(photo))
    || (outcome === 'measured' && !attempt?.gpsReady && !isValidMeasuredGps({ latitude, longitude, accuracyM }))) {
    return { ok: false, status: 400, code: 'INVALID_ATTENDANCE', error: 'Ảnh hoặc thông tin vị trí chưa hợp lệ.' };
  }

  const base = lessonBase(lessonId);
  if (!attempt.evidenceId) {
    const intent = await apiClient(`${base}/attendance/evidence/upload-intent`, {
      method: 'POST',
      body: { operationId: intentOperationId, eventType },
    });
    if (!intent.ok) return intent;
    const hasCaptureId = nonEmptyString(intent.data?.captureId);
    const hasNonce = nonEmptyString(intent.data?.captureNonce);
    if (hasCaptureId !== hasNonce || ((requireCaptureV2 || attempt.requireCaptureV2 || outcome !== 'measured') && (!hasCaptureId || !hasNonce))) {
      return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'Máy chủ chưa trả đủ thông tin phiên chụp điểm danh.' };
    }
    if (!nonEmptyString(intent.data?.evidenceId)) {
      return { ok: false, status: 502, code: 'INVALID_RESPONSE' };
    }
    if (hasCaptureId && hasNonce) {
      syncAttemptFromCapture(attempt, intent.data);
    } else {
      attempt.evidenceId = intent.data.evidenceId;
    }
  }

  const isCaptureV2 = nonEmptyString(attempt.captureId) && nonEmptyString(attempt.captureNonce);

  if (!attempt.uploaded) {
    const uploaded = isCaptureV2
      ? await uploadAttendancePhoto(lessonId, attempt.evidenceId, photo, attempt.captureNonce)
      : await (() => {
        const body = new FormData();
        body.append('file', photo, 'attendance.png');
        return apiClient(`${base}/evidence/${encodeURIComponent(attempt.evidenceId)}/content`, { method: 'POST', body });
      })();
    if (!uploaded.ok) return uploaded;
    attempt.uploaded = true;
  }

  if (isCaptureV2) {
    if (!attempt.gpsReady) {
      if (!nonEmptyString(attempt.gpsOperationId)) {
        attempt.gpsOperationId = crypto.randomUUID();
      }
      const gpsRes = await submitAttendanceGpsAttempt(lessonId, {
        operationId: attempt.gpsOperationId,
        captureId: attempt.captureId,
        captureNonce: attempt.captureNonce,
        outcome,
        latitude,
        longitude,
        accuracyM,
      });
      if (!gpsRes.ok) return gpsRes;
      const capture = syncAttemptFromCapture(attempt, gpsRes.data);
      if (capture.state === 'completed' && capture.result) {
        return { ...gpsRes, data: capture.result };
      }
      if (!capture.gpsReady) {
        return {
          ok: false,
          status: 409,
          code: 'ATTENDANCE_GPS_RETRY_REQUIRED',
          data: capture,
          error: 'Vị trí GPS chưa đạt chuẩn geofence. Hãy kiểm tra tín hiệu và thử lại.',
        };
      }
    }
    return finalizeAttendanceCapture(lessonId, {
      operationId,
      captureId: attempt.captureId,
      captureNonce: attempt.captureNonce,
    });
  }

  return apiClient(`${base}/attendance`, {
    method: 'POST',
    body: { operationId, eventType, evidenceId: attempt.evidenceId, latitude, longitude, accuracyM },
  });
}

export async function recordAttendanceCapture(lessonId, attempt) {
  return recordAttendance(lessonId, attempt, { requireCaptureV2: true });
}
