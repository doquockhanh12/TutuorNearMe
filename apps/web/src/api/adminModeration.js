import { apiClient } from './client.js';

const QUEUE_BASES = {
  classes: '/api/admin/classes',
  offerings: '/api/admin/offerings',
};

const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REVISION_PATTERN = /^\d{1,20}$/;
export const MODERATION_ACTIONS = ['approve', 'reject', 'flag'];

export function isValidModerationRevision(revision) {
  return typeof revision === 'string' && REVISION_PATTERN.test(revision);
}

function resolveBase(kind) {
  return Object.hasOwn(QUEUE_BASES, kind) ? QUEUE_BASES[kind] : null;
}

function safeInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export function adminModerationError(result, fallback = 'Không thể xử lý yêu cầu kiểm duyệt lúc này. Vui lòng thử lại.') {
  if (!result) return fallback;
  if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED') {
    return 'Tài khoản quản trị đang mở đã thay đổi. Vui lòng tải lại trang trước khi tiếp tục.';
  }
  switch (result.status) {
    case 401:
      return 'Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.';
    case 403:
      return 'Tài khoản hiện tại không có quyền thực hiện kiểm duyệt này.';
    case 404:
      return 'Không tìm thấy bài đăng hoặc gói dạy tương ứng.';
    case 409:
      return 'Nội dung đã thay đổi phiên bản, không còn ở trạng thái chờ xem xét hoặc chủ bài không còn đủ điều kiện. Hệ thống sẽ tải lại dữ liệu mới nhất.';
    case 400:
    case 422:
      return 'Thông tin quyết định hoặc lý do kiểm duyệt chưa hợp lệ (lý do cần từ 10 đến 500 ký tự).';
    case 429:
      return 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.';
    case 0:
      return 'Không kết nối được máy chủ. Kết quả chưa được xác nhận; bạn có thể thử lại cùng thao tác.';
    default:
      return fallback;
  }
}

export async function fetchModerationQueue(kind, { page = 1, limit = 20 } = {}, options = {}) {
  const base = resolveBase(kind);
  if (!base) {
    return { ok: false, status: 400, code: 'INVALID_QUEUE_KIND', error: 'Loại hàng chờ kiểm duyệt không hợp lệ.' };
  }
  const safePage = safeInt(page, 1, 1, 10000);
  const safeLimit = safeInt(limit, 20, 1, 50);
  const params = new URLSearchParams({ page: String(safePage), limit: String(safeLimit) });
  const result = await apiClient(`${base}/moderation-queue?${params.toString()}`, {
    cache: 'no-store',
    signal: options.signal,
  });
  if (!result.ok) return result;
  const rows = result.data?.data;
  const meta = result.data?.meta;
  if (!Array.isArray(rows) || !meta || typeof meta !== 'object' || typeof meta.hasMore !== 'boolean') {
    return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'Dữ liệu hàng chờ kiểm duyệt từ máy chủ chưa hợp lệ.' };
  }
  return {
    ...result,
    data: {
      data: rows,
      meta: {
        page: safeInt(meta.page, safePage, 1, 10000),
        limit: safeInt(meta.limit, safeLimit, 1, 50),
        hasMore: meta.hasMore,
      },
    },
  };
}

export async function fetchModerationDetail(kind, id, options = {}) {
  const base = resolveBase(kind);
  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!base || !cleanId) {
    return { ok: false, status: 400, code: 'INVALID_TARGET', error: 'Thiếu thông tin bản ghi cần kiểm duyệt.' };
  }
  const result = await apiClient(`${base}/${encodeURIComponent(cleanId)}/moderation`, {
    cache: 'no-store',
    signal: options.signal,
  });
  if (!result.ok) return result;
  const record = result.data;
  if (!record || typeof record !== 'object' || record.id !== cleanId || !isValidModerationRevision(record.revision)) {
    return { ok: false, status: 502, code: 'INVALID_RESPONSE', error: 'Dữ liệu chi tiết kiểm duyệt từ máy chủ chưa hợp lệ.' };
  }
  return result;
}

export async function submitModerationDecision(kind, id, input, options = {}) {
  const base = resolveBase(kind);
  const cleanId = typeof id === 'string' ? id.trim() : '';
  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  const action = input?.action;
  const expectedRevision = input?.expectedRevision;
  const operationId = input?.operationId;
  if (
    !base ||
    !cleanId ||
    !MODERATION_ACTIONS.includes(action) ||
    !isValidModerationRevision(expectedRevision) ||
    !UUID_V4_PATTERN.test(operationId || '') ||
    reason.length < 10 ||
    reason.length > 500
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MODERATION_INPUT',
      error: 'Vui lòng chọn quyết định, giữ đúng phiên bản nội dung và nhập lý do từ 10 đến 500 ký tự.',
    };
  }
  return apiClient(`${base}/${encodeURIComponent(cleanId)}/moderation`, {
    method: 'POST',
    cache: 'no-store',
    signal: options.signal,
    body: {
      operationId,
      action,
      expectedRevision,
      reason,
    },
  });
}

export async function fetchModerationDisciplines(options = {}) {
  const result = await apiClient('/api/catalog/disciplines', {
    cache: 'no-store',
    signal: options.signal,
  });
  if (!result.ok || !Array.isArray(result.data)) return { ok: false, data: [] };
  return { ok: true, data: result.data };
}
