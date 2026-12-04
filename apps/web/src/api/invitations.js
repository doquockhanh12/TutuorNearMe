import { apiClient } from './client.js';
import { offeringView, tutorPages } from './tutor.js';

export async function loadInvitationOfferings({ page = 1, offeringId } = {}) {
  const result = await tutorPages('/api/tutors/me/offerings', { status: 'active', page, limit: 20 });
  if (!result.ok) return result;
  const selected = offeringId ? result.data.find(row => row.id === offeringId)
    : result.data.find(row => row.tutor_offering_formats?.some(item => item.format === 'online'));
  if (offeringId && !selected) return { ok: false, error: 'Gói môn dạy không thuộc trang đang xem. Hãy chọn lại.' };
  const detail = selected ? await apiClient(`/api/tutors/me/offerings/${selected.id}`) : null;
  if (detail && !detail.ok) return detail;
  return { ok: true, meta: result.meta, selectedOfferingId: selected?.id || '',
    data: result.data.map(row => offeringView(detail?.data?.id === row.id ? detail.data : row)) };
}

// Class invitations keep the creator-owned schedule and fee on the server.
export function invitationPayload(operationId, input, { thread, classPosts = [] } = {}) {
  if (!thread?.id) throw new Error('Không tìm thấy hội thoại.');
  const payload = { operationId, format: 'online', ...(input.offeringId ? { offeringId: input.offeringId } : {}) };
  if (thread.classPostId) {
    const post = classPosts.find(row => row.id === thread.classPostId);
    if (!post) throw new Error('Không tải được lớp học của hội thoại.');
    if (!['online', 'Online'].includes(post.format)) throw new Error('Lời mời lớp trực tiếp cần địa chỉ hợp lệ; giao diện chưa hỗ trợ.');
    if (post.status !== 'open' || post.moderationStatus !== 'approved') throw new Error('Lớp học không còn mở hoặc chưa được duyệt.');
    return payload;
  }
  const ids = (input.proposals || []).map(row => row.id);
  if (!input.offeringId || !ids.length || ids.some(id => !id) || new Set(ids).size !== ids.length) {
    throw new Error('Chọn offering đã công bố và các khung lịch đề xuất riêng của lớp.');
  }
  return { ...payload, scheduleSlotIds: ids };
}

export const createCommercialOffer = (input = {}) => apiClient('/api/commercial-offers', {
  method: 'POST',
  body: { operationId: input.operationId || crypto.randomUUID(), ...input },
});

export const acceptCommercialOffer = (offerId, { operationId = crypto.randomUUID(), paymentConsent = true } = {}) =>
  apiClient(`/api/commercial-offers/${encodeURIComponent(offerId)}/accept`, {
    method: 'POST',
    body: { operationId, paymentConsent },
  });

export const rejectCommercialOffer = offerId =>
  apiClient(`/api/commercial-offers/${encodeURIComponent(offerId)}/reject`, { method: 'POST', body: {} });

export const cancelCommercialOffer = offerId =>
  apiClient(`/api/commercial-offers/${encodeURIComponent(offerId)}/cancel`, { method: 'POST', body: {} });
