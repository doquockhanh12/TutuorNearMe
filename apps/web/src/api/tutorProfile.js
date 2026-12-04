// API client module for Tutor Profile
// Endpoints: GET /api/tutors/me/profile, PATCH /api/tutors/me/profile

import { apiClient } from './client.js';

export async function fetchTutorProfile() {
  const result = await apiClient('/api/tutors/me/profile', { cache: 'no-store' });
  if (result.ok && result.data) {
    return { ...result, ok: true, data: result.data, source: 'API' };
  }
  return { ...result, ok: false, error: result.error || 'Backend chưa kết nối hoặc chưa đăng nhập' };
}

export async function updateTutorProfile(profileData = {}) {
  const allowed = ['displayName', 'bio', 'university', 'major', 'teachingApproach', 'experienceMonths', 'formats', 'educationLevelIds', 'addressLine', 'dateOfBirth', 'requestedLegalName', 'correctionReason'];
  const body = Object.fromEntries(allowed.filter(key => profileData[key] !== undefined).map(key => [key, profileData[key]]));
  const result = await apiClient('/api/tutors/me/profile', {
    method: 'PATCH',
    body,
  });
  if (result.ok && result.data) {
    return { ...result, ok: true, data: result.data, source: 'API' };
  }
  return { ...result, ok: false, error: result.error || 'Không thể lưu hồ sơ' };
}
