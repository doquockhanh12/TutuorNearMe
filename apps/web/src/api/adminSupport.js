import { apiClient } from './client.js';

const ADMIN_SUPPORT_BASE = '/api/admin/post-settlement-support';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_TZ_RE = /T.*(?:Z|[+-]\d{2}:\d{2})$/;
const POSITIVE_INT_RE = /^[1-9]\d{0,18}$/;
const MAX_INT64 = 9223372036854775807n;
const MAX_EVIDENCE_BYTES = 6 * 1024 * 1024;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,96}$/;

function formatServerError(baseMessage, requestId) {
  return typeof requestId === 'string' && REQUEST_ID_RE.test(requestId)
    ? `${baseMessage} Mã yêu cầu: ${requestId}`
    : baseMessage;
}

export function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function isUuidV4(value) {
  return typeof value === 'string' && UUID_V4_RE.test(value.trim());
}

export function parseEffectiveAtToIso(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(trimmed)) {
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] || '0');
  const local = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    local.getFullYear() !== year
    || local.getMonth() !== month - 1
    || local.getDate() !== day
    || local.getHours() !== hour
    || local.getMinutes() !== minute
    || local.getSeconds() !== second
  ) {
    return null;
  }
  return local.toISOString();
}

export function validPositiveMinorAmount(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) return false;
  try {
    const parsed = BigInt(trimmed);
    return parsed > 0n && parsed <= MAX_INT64;
  } catch {
    return false;
  }
}

export function adminSupportErrorText(result, fallback = 'Không thể xử lý yêu cầu hỗ trợ sau quyết toán. Vui lòng thử lại.') {
  if (!result) return fallback;
  const byCode = {
    AUTH_ACCOUNT_CONTEXT_CHANGED: 'Tài khoản đang mở đã thay đổi. Vui lòng đăng nhập lại hoặc tải lại trang.',
    SUPPORT_SETTLEMENT_REQUIRED: 'Lớp học gắn với hồ sơ này chưa có quyết toán cuối cùng đã ghi sổ nên chưa thể thi hành quyết định pháp lý.',
    SUPPORT_OPERATION_CONFLICT: 'Thao tác trước đó đã dùng mã định danh với nội dung khác. Vui lòng tải lại hồ sơ và gửi lại.',
    SUPPORT_LEGAL_CONFLICT: 'Đề xuất hoặc quyết định này xung đột với trạng thái lớp học, cặp cơ quan và số quyết định đã thi hành, hoặc trạng thái thẩm định hiện tại.',
    SUPPORT_LEGAL_AVAILABLE_BALANCE: 'Ví của bên trả hiện không đủ số dư khả dụng đã ghi sổ. Đề xuất vẫn được giữ ở trạng thái chưa duyệt để xử lý theo quy trình pháp lý.',
    RATE_LIMITED: 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.',
  };
  if (result.code && Object.hasOwn(byCode, result.code)) {
    return byCode[result.code];
  }
  if (result.status === 401) {
    return 'Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.';
  }
  if (result.status === 403) {
    return 'Tài khoản không có quyền thực hiện thao tác này hoặc không đáp ứng yêu cầu quản trị viên khác thẩm định độc lập.';
  }
  if (result.status === 404) {
    return 'Không tìm thấy hồ sơ hỗ trợ, đề xuất pháp lý hoặc ảnh minh chứng tương ứng.';
  }
  if (result.status === 409) {
    return 'Hồ sơ hoặc đề xuất đã thay đổi trên máy chủ. Vui lòng tải lại chi tiết trước khi tiếp tục.';
  }
  if (result.status === 400 || result.status === 422) {
    return 'Thông tin gửi lên chưa đáp ứng điều kiện hợp lệ. Vui lòng kiểm tra lại cơ quan ban hành, số quyết định, thời điểm hiệu lực, chứng cứ và nội dung.';
  }
  if (result.status === 429) {
    return byCode.RATE_LIMITED;
  }
  if (result.status === 0) {
    return 'Chưa xác nhận được kết quả từ máy chủ. Hãy giữ nguyên nội dung để thử lại cùng yêu cầu, tránh tạo bản trùng.';
  }
  if (result.status >= 500) {
    return formatServerError(
      'Chưa xác nhận được kết quả từ máy chủ. Hãy giữ nguyên nội dung để thử lại cùng yêu cầu, tránh tạo bản trùng.',
      result.requestId,
    );
  }
  return fallback;
}

export async function listAdminSupportCases(query = {}, signal) {
  const pageNum = Number.isInteger(query.page) && query.page >= 1 && query.page <= 10000 ? query.page : 1;
  const limitNum = Number.isInteger(query.limit) && query.limit >= 1 && query.limit <= 50 ? query.limit : 20;
  const order = query.order === 'asc' ? 'asc' : 'desc';
  const params = new URLSearchParams({
    page: String(pageNum),
    limit: String(limitNum),
    order,
  });
  if (typeof query.from === 'string' && ISO_TZ_RE.test(query.from)) params.set('from', query.from);
  if (typeof query.to === 'string' && ISO_TZ_RE.test(query.to)) params.set('to', query.to);

  const result = await apiClient(`${ADMIN_SUPPORT_BASE}?${params.toString()}`, {
    cache: 'no-store',
    signal,
  });
  if (!result.ok) return result;
  if (!Array.isArray(result.data?.data) || typeof result.data?.meta !== 'object' || !result.data.meta) {
    return {
      ok: false,
      status: 502,
      code: 'INVALID_RESPONSE',
      error: 'Dữ liệu danh sách hồ sơ từ máy chủ chưa đúng định dạng.',
    };
  }
  return result;
}

export async function getAdminSupportCaseDetail(caseId, signal) {
  if (!isUuid(caseId)) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Mã hồ sơ hỗ trợ không hợp lệ.' };
  }
  const result = await apiClient(`${ADMIN_SUPPORT_BASE}/${encodeURIComponent(caseId.trim())}`, {
    cache: 'no-store',
    signal,
  });
  if (!result.ok) return result;
  if (!result.data || typeof result.data !== 'object' || result.data.id !== caseId.trim()) {
    return {
      ok: false,
      status: 502,
      code: 'INVALID_RESPONSE',
      error: 'Dữ liệu chi tiết hồ sơ từ máy chủ chưa hợp lệ.',
    };
  }
  return result;
}

export async function downloadAdminSupportEvidence(caseId, evidenceId, signal) {
  if (!isUuid(caseId) || !isUuid(evidenceId)) {
    return { ok: false, status: 400, code: 'INVALID_INPUT', error: 'Mã hồ sơ hoặc mã chứng cứ không hợp lệ.' };
  }
  const result = await apiClient(
    `${ADMIN_SUPPORT_BASE}/${encodeURIComponent(caseId.trim())}/evidence/${encodeURIComponent(evidenceId.trim())}`,
    {
      responseType: 'blob',
      headers: { Accept: 'image/png' },
      cache: 'no-store',
      maxResponseBytes: MAX_EVIDENCE_BYTES,
      signal,
    },
  );
  if (!result.ok) return result;
  const blob = result.data;
  const mime = typeof blob?.type === 'string' ? blob.type.toLowerCase() : '';
  if (!(blob instanceof Blob) || blob.size <= 0 || (mime && mime !== 'image/png')) {
    return {
      ok: false,
      status: 502,
      code: 'INVALID_EVIDENCE_IMAGE',
      error: 'Ảnh minh chứng trả về từ máy chủ không đúng định dạng PNG hợp lệ.',
    };
  }
  return result;
}

export function proposeAdminLegalInstruction(caseId, input = {}) {
  if (!isUuid(caseId)) {
    return Promise.resolve({ ok: false, status: 400, code: 'INVALID_INPUT', error: 'Mã hồ sơ hỗ trợ không hợp lệ.' });
  }
  const operationId = typeof input.operationId === 'string' ? input.operationId.trim() : '';
  const authority = typeof input.authority === 'string' ? input.authority.trim() : '';
  const decisionReference = typeof input.decisionReference === 'string' ? input.decisionReference.trim() : '';
  const effectiveAt = parseEffectiveAtToIso(input.effectiveAt);
  const evidenceId = typeof input.evidenceId === 'string' ? input.evidenceId.trim() : '';
  const verificationNote = typeof input.verificationNote === 'string' ? input.verificationNote.trim() : '';
  const kind = input.kind;

  if (
    !isUuidV4(operationId)
    || authority.length < 1 || authority.length > 200
    || decisionReference.length < 1 || decisionReference.length > 200
    || !effectiveAt || !ISO_TZ_RE.test(effectiveAt)
    || !isUuid(evidenceId)
    || verificationNote.length < 10 || verificationNote.length > 2000
    || !['record_only', 'wallet_transfer'].includes(kind)
  ) {
    return Promise.resolve({ ok: false, status: 400, code: 'INVALID_INPUT', error: 'Dữ liệu đề xuất quyết định pháp lý chưa hợp lệ.' });
  }

  const body = {
    operationId,
    authority,
    decisionReference,
    effectiveAt,
    evidenceId,
    verificationNote,
    kind,
  };

  if (kind === 'wallet_transfer') {
    const fromRole = input.fromRole;
    const amountMinor = typeof input.amountMinor === 'string' ? input.amountMinor.trim() : '';
    if (!['learner', 'tutor'].includes(fromRole) || !validPositiveMinorAmount(amountMinor)) {
      return Promise.resolve({ ok: false, status: 400, code: 'INVALID_INPUT', error: 'Thông tin bên trả hoặc số tiền chuyển ví chưa hợp lệ.' });
    }
    body.fromRole = fromRole;
    body.amountMinor = amountMinor;
  }

  return apiClient(`${ADMIN_SUPPORT_BASE}/${encodeURIComponent(caseId.trim())}/legal-instructions`, {
    method: 'POST',
    cache: 'no-store',
    body,
  });
}

export function reviewAdminLegalInstruction(caseId, instructionId, input = {}) {
  if (!isUuid(caseId) || !isUuid(instructionId)) {
    return Promise.resolve({ ok: false, status: 400, code: 'INVALID_INPUT', error: 'Mã hồ sơ hoặc mã đề xuất không hợp lệ.' });
  }
  const operationId = typeof input.operationId === 'string' ? input.operationId.trim() : '';
  const decision = input.decision;
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';

  if (
    !isUuidV4(operationId)
    || !['approve', 'reject'].includes(decision)
    || reason.length < 10 || reason.length > 2000
  ) {
    return Promise.resolve({ ok: false, status: 400, code: 'INVALID_INPUT', error: 'Quyết định hoặc lý do thẩm định chưa hợp lệ.' });
  }

  return apiClient(
    `${ADMIN_SUPPORT_BASE}/${encodeURIComponent(caseId.trim())}/legal-instructions/${encodeURIComponent(instructionId.trim())}/review`,
    {
      method: 'POST',
      cache: 'no-store',
      body: {
        operationId,
        decision,
        reason,
      },
    },
  );
}
