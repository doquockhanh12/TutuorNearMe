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
    throw new Error('Chọn offering đã công bố và các slot lịch rảnh nguyên vẹn.');
  }
  return { ...payload, availabilitySlotIds: ids };
}
