import { apiClient } from './client.js';
export const fetchTutorAvailability = ({ from, to } = {}) => apiClient(`/api/tutors/me/availability?${new URLSearchParams({ from, to })}`);
export const saveTutorAvailability = input => apiClient('/api/tutors/me/availability', { method: 'PUT', body: input });
