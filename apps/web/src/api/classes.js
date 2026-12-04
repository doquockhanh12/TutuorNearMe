import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';

export const searchClasses = (filters = {}) => tutorPages('/api/classes', filters);
export const fetchClassDetail = id => apiClient(`/api/classes/${encodeURIComponent(id)}`);
export const createClass = (input = {}) => apiClient('/api/classes', {
  method: 'POST',
  body: { operationId: input.operationId || crypto.randomUUID(), ...input },
});
export const editClass = (id, input) => apiClient(`/api/classes/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
export const cancelClass = id => apiClient(`/api/classes/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const fetchClassApplications = (id, params = {}) => tutorPages(`/api/classes/${encodeURIComponent(id)}/applications`, params);
export const fetchOwnApplications = (params = {}) => tutorPages('/api/tutors/me/applications', params);
export const submitProposal = (id, input = {}) => apiClient(`/api/classes/${encodeURIComponent(id)}/applications`, {
  method: 'POST',
  body: { operationId: input.operationId || crypto.randomUUID(), ...input },
});
export const acceptApplication = (classId, applicationId, { operationId = crypto.randomUUID(), paymentConsent = true } = {}) =>
  apiClient(`/api/classes/${encodeURIComponent(classId)}/applications/${encodeURIComponent(applicationId)}/accept`, {
    method: 'POST',
    body: { operationId, paymentConsent },
  });
export const rejectApplication = (classId, applicationId) =>
  apiClient(`/api/classes/${encodeURIComponent(classId)}/applications/${encodeURIComponent(applicationId)}/reject`, {
    method: 'POST',
    body: {},
  });
export const withdrawApplication = (classId, applicationId) =>
  apiClient(`/api/classes/${encodeURIComponent(classId)}/applications/${encodeURIComponent(applicationId)}/withdraw`, {
    method: 'POST',
    body: {},
  });
