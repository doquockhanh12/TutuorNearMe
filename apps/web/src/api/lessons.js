import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';

const lessonPath = id => `/api/lessons/${encodeURIComponent(id)}`;

export const fetchLessons = (params = {}) => tutorPages('/api/lessons', params);
export const fetchLessonDetail = (id, signal) => apiClient(lessonPath(id), { signal });
export const fetchLessonCompletion = (id, signal) => apiClient(`${lessonPath(id)}/completion`, { signal });
export const fetchLessonDisputes = (id, signal) => apiClient(`${lessonPath(id)}/disputes`, { signal, cache: 'no-store' });
export const createLessonEvidenceUploadIntent = (id, input) =>
  apiClient(`${lessonPath(id)}/evidence/upload-intent`, { method: 'POST', body: input });
export const uploadLessonEvidenceContent = (id, evidenceId, formData, appealCaseId) => {
  const query = appealCaseId ? `?${new URLSearchParams({ appealCaseId })}` : '';
  return apiClient(`${lessonPath(id)}/evidence/${encodeURIComponent(evidenceId)}/content${query}`, { method: 'POST', body: formData });
};
export const completeLessonApi = (id, input) => apiClient(`${lessonPath(id)}/completion-submit`, { method: 'POST', body: input });
export const reviewLessonCompletion = (id, input) => apiClient(`${lessonPath(id)}/completion-review`, { method: 'POST', body: input });
export const createLessonDispute = (id, input) => apiClient(`${lessonPath(id)}/disputes`, { method: 'POST', body: input });
export const attachLessonDisputeEvidence = (id, input) => apiClient(`${lessonPath(id)}/disputes/evidence`, { method: 'POST', body: input });

export const fetchLessonEvidence = (id, evidenceId, variant, signal) => {
  const query = variant ? `?variant=${encodeURIComponent(variant)}` : '';
  return apiClient(`${lessonPath(id)}/evidence/${encodeURIComponent(evidenceId)}${query}`, signal ? { signal } : undefined);
};

export const fetchAdminDispute = (disputeId, signal) =>
  apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}`, signal ? { signal } : undefined);
export const fetchAdminDisputeEvidence = (disputeId, evidenceId, signal) =>
  apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}/evidence/${encodeURIComponent(evidenceId)}`, signal ? { signal } : undefined);

const materialsPath = lessonId => `/api/lessons/${encodeURIComponent(lessonId)}/materials`;
const assignmentPath = (lessonId, assignmentId) => `${materialsPath(lessonId)}/${encodeURIComponent(assignmentId)}`;
const submissionsPath = (lessonId, assignmentId) => `${assignmentPath(lessonId, assignmentId)}/submissions`;
const submissionPath = (lessonId, assignmentId, submissionId) => `${submissionsPath(lessonId, assignmentId)}/${encodeURIComponent(submissionId)}`;

function uploadBody(file, fields) {
  const body = new FormData();
  body.set('originalName', file.name);
  for (const [field, value] of Object.entries(fields)) body.set(field, String(value));
  body.set('file', file);
  return body;
}

const downloadOptions = { responseType: 'blob', cache: 'no-store', maxResponseBytes: 6 * 1024 * 1024, refresh: false, attachmentDisposition: true };

async function downloadAttachment(path) {
  const result = await apiClient(path, downloadOptions);
  if (!result.ok) return result;
  const header = result.attachmentDisposition || '';
  const encodedName = /(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  let name = /(?:^|;)\s*filename="([^"]+)"/i.exec(header)?.[1];
  if (encodedName) {
    try { name = decodeURIComponent(encodedName); } catch { /* keep the ASCII filename */ }
  }
  return { ...result, filename: name?.replace(/[\u0000-\u001f\u007f/\\]/g, '_') };
}

export const fetchLessonMaterials = (lessonId, signal) => apiClient(materialsPath(lessonId), { signal, cache: 'no-store' });
export const uploadLessonMaterial = (lessonId, file, kind, operationId) =>
  apiClient(materialsPath(lessonId), { method: 'POST', body: uploadBody(file, { kind, operationId }) });
export const downloadLessonMaterial = (lessonId, materialId) =>
  downloadAttachment(`${assignmentPath(lessonId, materialId)}/download`);
export const assignLessonHomework = (lessonId, file, submissionDeadlineAt, operationId) =>
  apiClient(materialsPath(lessonId), { method: 'POST', body: uploadBody(file, { kind: 'homework', submissionDeadlineAt, operationId }) });
export const downloadHomeworkAssignment = (lessonId, assignmentId) =>
  downloadAttachment(`${assignmentPath(lessonId, assignmentId)}/download`);

export const fetchHomeworkSubmissions = (lessonId, assignmentId, page, signal) =>
  apiClient(`${submissionsPath(lessonId, assignmentId)}?page=${page}&limit=20`, { signal, cache: 'no-store' });
export const submitHomework = (lessonId, assignmentId, file, operationId) =>
  apiClient(submissionsPath(lessonId, assignmentId), { method: 'POST', body: uploadBody(file, { operationId }) });
export const replaceHomeworkSubmission = (lessonId, assignmentId, submissionId, file, expectedRevision, operationId) =>
  apiClient(submissionPath(lessonId, assignmentId, submissionId), { method: 'PATCH', body: uploadBody(file, { expectedRevision, operationId }) });
export const deleteHomeworkSubmission = (lessonId, assignmentId, submissionId, expectedRevision, operationId) =>
  apiClient(submissionPath(lessonId, assignmentId, submissionId), { method: 'DELETE', body: { expectedRevision, operationId } });
export const gradeHomeworkSubmission = (lessonId, assignmentId, submissionId, score, feedback, expectedRevision, operationId) =>
  apiClient(`${submissionPath(lessonId, assignmentId, submissionId)}/grade`, { method: 'POST', body: { score, feedback, expectedRevision, operationId } });
export const downloadHomeworkSubmission = (lessonId, assignmentId, submissionId) =>
  downloadAttachment(`${submissionPath(lessonId, assignmentId, submissionId)}/download`);
