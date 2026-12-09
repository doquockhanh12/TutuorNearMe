import { apiClient } from './client.js';

const lesson = id => `/api/lessons/${encodeURIComponent(id)}`;
const adminLesson = id => `/api/admin/lessons/${encodeURIComponent(id)}`;
const post = (path, body) => apiClient(path, { method: 'POST', body });

export const fetchNoShow = id => apiClient(`${lesson(id)}/no-show`);
export const fetchAttendanceCase = id => apiClient(`${adminLesson(id)}/attendance`);
export const fetchAttendanceReviewQueue = (page = 1, limit = 20) => apiClient(`/api/admin/lessons/attendance/review-queue?${new URLSearchParams({ page, limit })}`);
export const fetchEvaluationLesson = id => apiClient(lesson(id));
export const appealNoShow = (id, { operationId, reason }) => post(`${lesson(id)}/no-show/appeals`, { operationId, reason });
export const appealAttendance = (id, eventId, { operationId, reason }) => post(`${lesson(id)}/attendance/${encodeURIComponent(eventId)}/appeals`, { operationId, reason });
export const decideNoShow = (id, { operationId, reason, decision, evidenceIds, expectedRevision }) => post(`${adminLesson(id)}/no-show/decisions`, { operationId, reason, decision, evidenceIds, expectedRevision });
export const decideAttendance = (id, eventId, { operationId, reason, decision, evidenceId, expectedRevision }) => post(`${adminLesson(id)}/attendance/${encodeURIComponent(eventId)}/decisions`, { operationId, reason, decision, evidenceId, expectedRevision });
export const fetchNoShowEvidence = (id, evidenceId) => apiClient(`${adminLesson(id)}/no-show/evidence/${encodeURIComponent(evidenceId)}`);
export const fetchAttendanceEvidence = (id, eventId, variant) => {
  const query = variant ? `?variant=${encodeURIComponent(variant)}` : '';
  return apiClient(`${adminLesson(id)}/attendance/${encodeURIComponent(eventId)}/evidence${query}`);
};
export const fetchTutorEvaluation = requestId => apiClient(`/api/tutor/classes/${encodeURIComponent(requestId)}/evaluation`);
export const evaluateTutorClass = (requestId, operationId) => post(`/api/admin/tutor-evaluations/classes/${encodeURIComponent(requestId)}/evaluate`, { operationId });

// Retain the same photo and intent after a lost response; the server owns its evidence status.
export async function uploadNoShowEvidence(id, attempt) {
  if (!(attempt.photo instanceof Blob) || attempt.photo.type !== 'image/png' || !attempt.photo.size || attempt.photo.size > 5242880) {
    return { ok: false, status: 400, code: 'INVALID_EVIDENCE_IMAGE', error: 'Chọn ảnh PNG hợp lệ, tối đa 5 MiB.' };
  }
  if (!attempt.evidenceId) {
    const intent = await post(`${lesson(id)}/no-show/evidence/upload-intent`, { operationId: attempt.operationId });
    if (!intent.ok) return intent;
    if (!intent.data?.evidenceId) return { ok: false, status: 502, code: 'INVALID_RESPONSE' };
    attempt.evidenceId = intent.data.evidenceId;
  }
  const body = new FormData();
  body.append('file', attempt.photo, 'no-show-evidence.png');
  return apiClient(`${lesson(id)}/evidence/${encodeURIComponent(attempt.evidenceId)}/content`, { method: 'POST', body });
}
