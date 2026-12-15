import { apiClient } from './client.js';

const terminationPath = requestId => `/api/requests/${encodeURIComponent(requestId)}/termination`;

export function fetchClassTermination(requestId, signal) {
  return apiClient(terminationPath(requestId), { signal, cache: 'no-store' });
}

export function requestClassTermination(requestId, { operationId, reason, evidenceRefs }) {
  const body = {
    operationId,
    reason,
    ...(Array.isArray(evidenceRefs) && evidenceRefs.length ? { evidenceRefs } : {}),
  };
  return apiClient(terminationPath(requestId), { method: 'POST', body });
}

export function respondClassTermination(requestId, { operationId, expectedRevision, agreed }) {
  return apiClient(`${terminationPath(requestId)}/respond`, {
    method: 'POST',
    body: { operationId, expectedRevision, agreed },
  });
}

export function confirmClassTermination(requestId, { operationId, expectedRevision }) {
  return apiClient(`${terminationPath(requestId)}/confirm`, {
    method: 'POST',
    body: { operationId, expectedRevision },
  });
}

export function classTerminationError(result) {
  if (!result) return 'Chưa xác nhận được trạng thái chấm dứt lớp từ máy chủ. Vui lòng thử lại.';
  if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED') {
    return 'Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang trước khi tiếp tục.';
  }
  if (result.code === 'RATE_LIMITED' || result.status === 429) {
    return 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lúc rồi thử lại.';
  }
  if (result.code === 'NETWORK_ERROR' || result.status === 0) {
    return 'Không kết nối được máy chủ. Vui lòng giữ nguyên thông tin và thử lại.';
  }
  if (result.status === 401) {
    return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  }
  if (result.status === 403) {
    return 'Tài khoản hiện tại không có quyền xem hoặc thực hiện thao tác chấm dứt lớp này.';
  }
  if (result.status === 404) {
    return 'Không tìm thấy lớp học hoặc yêu cầu chấm dứt thuộc tài khoản của bạn.';
  }
  if (result.status === 400) {
    return 'Thông tin yêu cầu chấm dứt lớp chưa hợp lệ. Vui lòng kiểm tra lại lý do và thử lại.';
  }
  if (result.status === 409) {
    const raw = String(result.data?.message || result.error || '');
    if (/window is closed/i.test(raw)) {
      return 'Đã đến mốc khóa hủy ngang tự nguyện hoặc lớp đã hết nghĩa vụ giảng dạy nên không thể thực hiện thao tác này.';
    }
    if (/already pending|state changed/i.test(raw)) {
      return 'Trạng thái chấm dứt lớp đã thay đổi hoặc đang có yêu cầu khác chờ xử lý. Đã tải lại trạng thái mới nhất.';
    }
    return 'Trạng thái chấm dứt lớp đã thay đổi trên máy chủ. Vui lòng kiểm tra lại trạng thái mới nhất.';
  }
  return 'Chưa xác nhận được kết quả từ máy chủ. Vui lòng tải lại trạng thái trước khi thử tiếp.';
}
