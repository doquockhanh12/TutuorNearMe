import { apiClient } from './client.js';
import { apiPage } from './page.js';

export function tutorFeeInput(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  const text = String(value);
  return /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= 9223372036854775807n ? text : null;
}

export function tutorMoney(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return 'Chưa có học phí';
  const text = String(value ?? '0');
  return /^-?\d+$/.test(text) ? `${new Intl.NumberFormat('vi-VN').format(BigInt(text))} đ` : 'Chưa có học phí';
}

export function tutorTransactionLabel(type) {
  return ({ deposit: 'Nguồn tiền thử nghiệm', lesson_disbursed: 'Giải ngân buổi dạy',
    cancellation_compensation: 'Bồi thường', refund: 'Hoàn tiền', payout: 'Chi trả',
    payout_hold: 'Tạm giữ cho chi trả' })[type] || `Giao dịch sổ cái (${type || 'chưa có loại'})`;
}

export const tutorPages = apiPage;

export function calendarSlot(row, tutorId) {
  const start = new Date(row.starts_at || row.startsAt);
  const end = new Date(row.ends_at || row.endsAt);
  const startMinutes = start.getHours() * 60 + start.getMinutes();
  const date = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
  return { id: row.id, tutorId, date, start: startMinutes,
    end: startMinutes + (end - start) / 60000, startsAt: start.toISOString(), endsAt: end.toISOString() };
}

export function offeringView(row) {
  return { ...row, subjectId: row.discipline_id, subjectName: row.disciplines?.name || '',
    sessionMinutes: row.session_minutes, feePerSessionMinor: row.feePerSessionMinor,
    teachingFormats: (row.tutor_offering_formats || []).map(item => item.format),
    educationLevelIds: (row.tutor_offering_education_levels || []).map(item => item.education_level_id),
    skillLevelIds: (row.tutor_offering_skill_levels || []).map(item => item.skill_level_id),
    published: row.status === 'active' };
}

export async function tutorMutation(path, body = {}, method = 'POST') {
  return apiClient(`/api/${path}`, { method, body });
}

export function retryOperation() {
  const ids = new Map();
  return async (kind, payload, execute) => {
    const key = `${kind}:${JSON.stringify(payload)}`;
    if (!ids.has(key)) ids.set(key, crypto.randomUUID());
    const result = await execute(ids.get(key));
    if (result.ok) ids.delete(key);
    return result;
  };
}

export const fetchIdentityVerificationStatus = signal =>
  apiClient('/api/identity/verification/status', { cache: 'no-store', signal });

export const startIdentityVerification = (operationId, restart = false) =>
  apiClient('/api/identity/verification/start', {
    method: 'POST',
    body: { operationId, ...(restart ? { restart: true } : {}) },
  });

export function isTutorRestrictionError(input) {
  if (!input) return false;
  if (typeof input === 'string') {
    return input.includes('TUTOR_NEW_CLASSES_RESTRICTED') || /cannot accept new teaching obligations/i.test(input);
  }
  return input.code === 'TUTOR_NEW_CLASSES_RESTRICTED' || /cannot accept new teaching obligations/i.test(input.error || input.message || '');
}

export function tutorRestrictionMessage(input) {
  if (isTutorRestrictionError(input)) {
    return 'Tài khoản gia sư đang bị hạn chế nhận lớp mới theo kết quả vắng mặt đã được xác minh (TUTOR_NEW_CLASSES_RESTRICTED). Bạn có thể gửi kháng cáo tới Admin để xem xét.';
  }
  return typeof input === 'string' ? input : input?.error || '';
}
