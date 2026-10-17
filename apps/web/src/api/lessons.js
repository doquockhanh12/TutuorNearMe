import { apiClient } from './client.js';
import { tutorPages } from './tutor.js';
export const fetchLessons = () => tutorPages('/api/lessons');
export const completeLessonApi = (id, input) => apiClient(`/api/lessons/${id}/completion-submit`, { method: 'POST', body: input });
