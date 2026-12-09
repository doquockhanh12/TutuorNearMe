import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';

export const fetchTutorRequests = (params = {}) => tutorPages('/api/requests', params);
export const fetchRequestDetail = id => apiClient(`/api/requests/${encodeURIComponent(id)}`);
export const fetchRequestScheduling = (id, signal) => apiClient(`/api/requests/${encodeURIComponent(id)}/scheduling`, { signal });
export const createDirectRequest = (input = {}) => apiClient('/api/requests', {
  method: 'POST',
  body: { operationId: input.operationId || crypto.randomUUID(), ...input },
});
export const fundTutorRequest = (id, operationId = crypto.randomUUID()) =>
  apiClient(`/api/requests/${encodeURIComponent(id)}/fund`, { method: 'POST', body: { operationId } });
export const acceptTutorRequest = (id, operationId = crypto.randomUUID()) =>
  apiClient(`/api/requests/${encodeURIComponent(id)}/accept`, { method: 'POST', body: { operationId } });
export const declineTutorRequest = id => apiClient(`/api/requests/${encodeURIComponent(id)}/reject`, { method: 'POST', body: {} });
export const cancelTutorRequest = id => apiClient(`/api/requests/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
