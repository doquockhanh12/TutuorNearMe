import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';
export const searchClasses = (filters = {}) => tutorPages(`/api/classes?${new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([,value]) => value !== undefined && value !== '')))}`);
export const fetchClassDetail = id => apiClient(`/api/classes/${id}`);
export const submitProposal = (id, input) => apiClient(`/api/classes/${id}/applications`, { method: 'POST', body: input });
