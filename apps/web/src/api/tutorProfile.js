// API client module for Tutor Profile
// Endpoints: GET /api/tutors/me/profile, PATCH /api/tutors/me/profile

import { apiClient } from './client.js';

export async function fetchTutorProfile() {
  const result = await apiClient('/api/tutors/me/profile');
  if (result.ok && result.data) {
    return { ok: true, data: result.data, source: 'API' };
  }
  return { ...result, ok: false, error: result.error || 'Backend chưa kết nối hoặc chưa đăng nhập' };
}

export async function updateTutorProfile(profileData) {
  const result = await apiClient('/api/tutors/me/profile', {
    method: 'PATCH',
    body: profileData,
  });
  if (result.ok && result.data) {
    return { ok: true, data: result.data, source: 'API' };
  }
  return { ...result, ok: false, error: result.error || 'Không thể lưu hồ sơ' };
}
