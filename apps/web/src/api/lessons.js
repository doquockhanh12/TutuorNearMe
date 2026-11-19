import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';

const lessonPath = id => `/api/lessons/${encodeURIComponent(id)}`;

export const fetchLessons = (params = {}) => tutorPages('/api/lessons', params);
export const fetchLessonCompletion = id => apiClient(`${lessonPath(id)}/completion`);
export const completeLessonApi = (id, input) => apiClient(`${lessonPath(id)}/completion-submit`, { method: 'POST', body: input });
export const reviewLessonCompletion = (id, input) => apiClient(`${lessonPath(id)}/completion-review`, { method: 'POST', body: input });
export const createLessonDispute = (id, input) => apiClient(`${lessonPath(id)}/disputes`, { method: 'POST', body: input });
export const attachLessonDisputeEvidence = (id, input) => apiClient(`${lessonPath(id)}/disputes/evidence`, { method: 'POST', body: input });

export const fetchLessonEvidence = (id, evidenceId, variant) => {
  const query = variant ? `?variant=${encodeURIComponent(variant)}` : '';
  return apiClient(`${lessonPath(id)}/evidence/${encodeURIComponent(evidenceId)}${query}`);
};

export const fetchAdminDispute = disputeId => apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}`);
export const fetchAdminDisputeEvidence = (disputeId, evidenceId) =>
  apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}/evidence/${encodeURIComponent(evidenceId)}`);
