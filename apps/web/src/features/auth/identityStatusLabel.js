const labels = {
  not_started: 'Chưa bắt đầu',
  unverified: 'Chưa xác minh',
  pending: 'Đang chờ xác minh',
  in_progress: 'Đang thực hiện trên ứng dụng di động',
  processing: 'Đang xử lý đối chiếu',
  pending_review: 'Chờ xét duyệt thủ công',
  verified: 'Đã xác minh danh tính',
  retry_required: 'Cần quét lại theo hướng dẫn',
  rejected: 'Bị từ chối',
  expired: 'Phiên xác minh đã hết hạn',
  unavailable: 'Không tải được trạng thái xác minh',
};

export function identityStatusLabel(status) {
  return Object.hasOwn(labels, status) ? labels[status] : 'Chưa có thông tin';
}

export function identityReviewLabel(status, reviewStatus) {
  if (status === 'verified' || status === 'unavailable' || status === 'rejected') {
    return identityStatusLabel(status);
  }
  return identityStatusLabel(reviewStatus && reviewStatus !== 'not_started' ? reviewStatus : status);
}
