import { apiClient } from './client.js';

const RETIRED_MESSAGE = 'Lịch rảnh chung đã ngừng sử dụng; hãy cấu hình lịch tuần riêng cho từng gói môn dạy.';

function normalizeAvailabilityResponse(result) {
  if (!result.ok && (result.status === 410 || result.code === 'GLOBAL_AVAILABILITY_REMOVED')) {
    return { ...result, error: RETIRED_MESSAGE };
  }
  return result;
}

export const fetchTutorAvailability = async ({ from, to } = {}) =>
  normalizeAvailabilityResponse(await apiClient(`/api/tutors/me/availability?${new URLSearchParams({ from, to })}`));

export const saveTutorAvailability = async input =>
  normalizeAvailabilityResponse(await apiClient('/api/tutors/me/availability', { method: 'PUT', body: input }));
