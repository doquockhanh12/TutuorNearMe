import { apiClient } from './client.js';

// The caller retains this attempt after a lost response, including the original coordinates and bytes.
export async function recordAttendance(lessonId, attempt) {
  const { eventType, photo, latitude, longitude, accuracyM, intentOperationId, operationId } = attempt;
  if (!['check_in', 'check_out'].includes(eventType) || !(photo instanceof Blob) || photo.type !== 'image/png' || !photo.size || photo.size > 5242880
    || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    || !Number.isFinite(accuracyM) || accuracyM <= 0 || accuracyM > 9999999.99) {
    return { ok: false, status: 400, code: 'INVALID_ATTENDANCE', error: 'Ảnh hoặc thông tin vị trí chưa hợp lệ.' };
  }
  const base = `/api/lessons/${encodeURIComponent(lessonId)}`;
  if (!attempt.evidenceId) {
    const intent = await apiClient(`${base}/attendance/evidence/upload-intent`, { method: 'POST', body: { operationId: intentOperationId } });
    if (!intent.ok) return intent;
    if (!intent.data?.evidenceId) return { ok: false, status: 502, code: 'INVALID_RESPONSE' };
    attempt.evidenceId = intent.data.evidenceId;
  }
  if (!attempt.uploaded) {
    const body = new FormData(); body.append('file', photo, 'attendance.png');
    const uploaded = await apiClient(`${base}/evidence/${encodeURIComponent(attempt.evidenceId)}/content`, { method: 'POST', body });
    if (!uploaded.ok) return uploaded;
    attempt.uploaded = true;
  }
  return apiClient(`${base}/attendance`, { method: 'POST', body: { operationId, eventType, evidenceId: attempt.evidenceId, latitude, longitude, accuracyM } });
}
