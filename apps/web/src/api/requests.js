import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';
export const fetchTutorRequests = () => tutorPages('/api/requests');
export const acceptTutorRequest = id => apiClient(`/api/requests/${id}/accept`, { method: 'POST', body: {} });
export const declineTutorRequest = id => apiClient(`/api/requests/${id}/reject`, { method: 'POST', body: {} });
