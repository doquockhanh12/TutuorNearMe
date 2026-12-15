import { apiClient } from './client.js';
import { apiPage } from './page.js';

export const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const MAX_EVIDENCE_EDGE = 1800;
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,96}$/;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const BASE = '/api/post-settlement-support';

function formatServerError(baseMessage, requestId) {
  return typeof requestId === 'string' && REQUEST_ID_PATTERN.test(requestId)
    ? `${baseMessage} Mã yêu cầu: ${requestId}`
    : baseMessage;
}

const dateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

const shortDateFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Asia/Ho_Chi_Minh',
});

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Ho_Chi_Minh',
});

export function isUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function formatSupportDateTime(iso) {
  if (!iso) return 'Chưa rõ thời điểm';
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? dateTimeFormatter.format(date) : 'Chưa rõ thời điểm';
}

export function formatSupportShortDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? shortDateFormatter.format(date) : '';
}

export function formatSupportMoney(amountMinor) {
  const text = String(amountMinor ?? '').trim();
  if (!/^-?\d+$/.test(text)) return 'Chưa xác định';
  try {
    return `${new Intl.NumberFormat('vi-VN').format(BigInt(text))} đ`;
  } catch {
    return 'Chưa xác định';
  }
}

export function formatEvidenceSize(sizeBytes) {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) return 'Chưa rõ dung lượng';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

export function supportErrorMessage(result, fallback = 'Không thể xử lý yêu cầu hỗ trợ. Vui lòng thử lại.') {
  if (!result) return fallback;
  const byCode = {
    SUPPORT_SETTLEMENT_REQUIRED:
      'Lớp học này chưa có quyết toán cuối được ghi nhận trên hệ thống nên chưa thể tạo hồ sơ hỗ trợ sau quyết toán.',
    SUPPORT_OPERATION_CONFLICT:
      'Yêu cầu này đã được gửi trước đó với nội dung khác. Vui lòng kiểm tra lại danh sách hồ sơ hoặc tạo yêu cầu mới.',
    SUPPORT_LEGAL_CONFLICT:
      'Hồ sơ có xung đột trạng thái xử lý. Vui lòng tải lại để cập nhật.',
    SUPPORT_LEGAL_AVAILABLE_BALANCE:
      'Số dư khả dụng hiện chưa đủ để thực hiện điều chỉnh.',
    INVALID_EVIDENCE_IMAGE:
      'Ảnh chứng cứ chưa hợp lệ. Vui lòng chọn ảnh PNG, JPEG hoặc WebP rõ nét (tối đa 5 MB).',
    EVIDENCE_TOO_LARGE:
      'Ảnh chứng cứ vượt quá giới hạn 5 MB. Vui lòng chọn ảnh có dung lượng nhỏ hơn.',
    FILE_TOO_LARGE:
      'Ảnh chứng cứ vượt quá giới hạn xem an toàn (5 MB).',
    AUTH_ACCOUNT_CONTEXT_CHANGED:
      'Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.',
    RATE_LIMITED:
      'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.',
    NETWORK_ERROR:
      'Không kết nối được tới máy chủ. Kết quả thao tác chưa được xác nhận; vui lòng giữ nguyên nội dung và thử lại.',
  };
  if (result.code && Object.hasOwn(byCode, result.code)) return byCode[result.code];
  if (result.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục.';
  if (result.status === 403) return 'Tài khoản hiện không có quyền thực hiện thao tác hỗ trợ này.';
  if (result.status === 404) return 'Không tìm thấy hồ sơ hỗ trợ hoặc lớp học tương ứng trong tài khoản của bạn.';
  if (result.status === 413) return 'Ảnh chứng cứ vượt quá giới hạn 5 MB. Vui lòng chọn ảnh có dung lượng nhỏ hơn.';
  if (result.status === 429) return 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.';
  if (result.status === 400) return 'Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại lớp học, nội dung hoặc tệp ảnh.';
  if (result.status === 0) return byCode.NETWORK_ERROR;
  if (result.status >= 500) {
    return formatServerError(
      'Hệ thống hỗ trợ tạm thời gián đoạn. Vui lòng tải lại hoặc thử lại sau.',
      result.requestId,
    );
  }
  return fallback;
}

export function buildClassOptionsFromLessons(rows) {
  if (!Array.isArray(rows)) return [];
  const grouped = new Map();
  for (const row of rows) {
    const requestId = row?.request_id || row?.requestId;
    if (!isUuid(requestId)) continue;
    const baseTitle = (
      row.learning_title_snapshot
      || row.subjects?.name
      || row.disciplines?.name
      || 'Lớp học'
    ).trim();
    const levelName = row.education_levels?.name?.trim() || '';
    const title = levelName && !baseTitle.toLowerCase().includes(levelName.toLowerCase())
      ? `${baseTitle} (${levelName})`
      : baseTitle;
    const formatLabel = row.format === 'in_person'
      ? 'Tại nhà'
      : row.format === 'online'
        ? 'Trực tuyến'
        : '';
    const startTs = Date.parse(row.starts_at || row.completed_at || '');
    const existing = grouped.get(requestId);
    if (!existing) {
      grouped.set(requestId, {
        requestId,
        title,
        formatLabel,
        minTs: Number.isFinite(startTs) ? startTs : null,
        maxTs: Number.isFinite(startTs) ? startTs : null,
      });
    } else if (Number.isFinite(startTs)) {
      existing.minTs = existing.minTs == null ? startTs : Math.min(existing.minTs, startTs);
      existing.maxTs = existing.maxTs == null ? startTs : Math.max(existing.maxTs, startTs);
    }
  }

  return [...grouped.values()].map((item) => {
    let dateLabel = 'Chưa rõ ngày học';
    if (item.minTs != null && item.maxTs != null) {
      const startDate = new Date(item.minTs);
      const endDate = new Date(item.maxTs);
      const startDay = dayKeyFormatter.format(startDate);
      const endDay = dayKeyFormatter.format(endDate);
      dateLabel = startDay === endDay
        ? shortDateFormatter.format(startDate)
        : `${shortDateFormatter.format(startDate)} – ${shortDateFormatter.format(endDate)}`;
    }
    const label = [item.title, item.formatLabel, dateLabel].filter(Boolean).join(' · ');
    return {
      requestId: item.requestId,
      title: item.title,
      dateLabel,
      label,
    };
  });
}

export async function listSupportLessons(page = 1, limit = 20, signal) {
  const result = await apiPage(
    '/api/lessons',
    { page, limit, order: 'desc' },
    { signal, cache: 'no-store' },
  );
  if (!result.ok) return result;
  return {
    ok: true,
    classes: buildClassOptionsFromLessons(result.data),
    meta: result.meta || { page, limit, hasMore: false },
  };
}

export async function fetchClassLabelByRequestId(requestId, signal) {
  if (!isUuid(requestId)) return { ok: false, status: 400, code: 'INVALID_REQUEST_ID' };
  const result = await apiPage(
    '/api/lessons',
    { requestId, page: 1, limit: 5, order: 'desc' },
    { signal, cache: 'no-store' },
  );
  if (!result.ok) return result;
  const options = buildClassOptionsFromLessons(result.data);
  const matched = options.find((item) => item.requestId === requestId);
  return { ok: true, label: matched?.label || '' };
}

export async function listSupportCases({ page = 1, limit = 10, order = 'desc' } = {}, signal) {
  const result = await apiPage(BASE, { page, limit, order }, { signal, cache: 'no-store' });
  if (!result.ok) return result;
  return {
    ok: true,
    cases: result.data,
    meta: result.meta || { page, limit, hasMore: false },
  };
}

export async function fetchSupportCaseDetail(id, signal) {
  if (!isUuid(id)) {
    return { ok: false, status: 400, code: 'INVALID_CASE_ID' };
  }
  const result = await apiClient(`${BASE}/${encodeURIComponent(id)}`, { signal, cache: 'no-store' });
  if (!result.ok) return result;
  if (!result.data || result.data.id !== id) {
    return { ok: false, status: 502, code: 'INVALID_RESPONSE' };
  }
  return result;
}

export function createSupportCase({ operationId, requestId, content }) {
  return apiClient(BASE, {
    method: 'POST',
    cache: 'no-store',
    body: {
      operationId,
      requestId,
      content,
    },
  });
}

export async function prepareEvidencePng(file) {
  if (!(file instanceof Blob)) {
    return { ok: false, error: 'Vui lòng chọn một tệp ảnh hợp lệ.' };
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return { ok: false, error: 'Chỉ hỗ trợ ảnh định dạng PNG, JPEG hoặc WebP.' };
  }
  if (!file.size || file.size > MAX_EVIDENCE_BYTES) {
    return { ok: false, error: 'Ảnh chứng cứ phải có dung lượng tối đa 5 MB.' };
  }

  if (typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      return { ok: false, error: 'Không đọc được tệp ảnh. Vui lòng chọn ảnh PNG, JPEG hoặc WebP hợp lệ.' };
    }
    const canvas = document.createElement('canvas');
    try {
      const width = bitmap.width || 0;
      const height = bitmap.height || 0;
      if (!width || !height) {
        return { ok: false, error: 'Ảnh không có kích thước hợp lệ.' };
      }
      const scale = Math.min(1, MAX_EVIDENCE_EDGE / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        return { ok: false, error: 'Không thể xử lý ảnh trên trình duyệt hiện tại.' };
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob || !blob.size) {
        return { ok: false, error: 'Không chuyển đổi được ảnh sang định dạng PNG hợp lệ.' };
      }
      if (blob.size > MAX_EVIDENCE_BYTES) {
        return { ok: false, error: 'Ảnh sau khi chuẩn hóa vượt quá 5 MB. Vui lòng chọn ảnh nhỏ hơn.' };
      }
      return { ok: true, blob };
    } finally {
      bitmap.close?.();
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  if (file.type === 'image/png') {
    return { ok: true, blob: file };
  }
  return { ok: false, error: 'Trình duyệt hiện tại chỉ hỗ trợ tải trực tiếp tệp ảnh PNG.' };
}

export async function canonicalPngSha256(blob) {
  if (typeof crypto === 'undefined' || typeof crypto.subtle?.digest !== 'function' || typeof blob?.arrayBuffer !== 'function') {
    return null;
  }
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.length < 20) return null;
    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
      if (bytes[i] !== PNG_SIGNATURE[i]) return null;
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const kept = [bytes.subarray(0, 8)];
    let offset = 8;
    let totalLength = 8;
    let ended = false;
    while (offset < bytes.length) {
      if (offset + 12 > bytes.length) return null;
      const size = view.getUint32(offset, false);
      const end = offset + 12 + size;
      if (end > bytes.length) return null;
      const type = String.fromCharCode(
        bytes[offset + 4],
        bytes[offset + 5],
        bytes[offset + 6],
        bytes[offset + 7],
      );
      if (type === 'IHDR' || type === 'IDAT' || type === 'IEND') {
        const chunk = bytes.subarray(offset, end);
        kept.push(chunk);
        totalLength += chunk.length;
        if (type === 'IEND') ended = true;
      }
      offset = end;
    }
    if (!ended) return null;
    const canonical = new Uint8Array(totalLength);
    let cursor = 0;
    for (const part of kept) {
      canonical.set(part, cursor);
      cursor += part.length;
    }
    const digest = await crypto.subtle.digest('SHA-256', canonical);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export function appendSupportEvidence(caseId, operationId, pngBlob) {
  const form = new FormData();
  form.append('file', pngBlob, 'evidence.png');
  return apiClient(
    `${BASE}/${encodeURIComponent(caseId)}/evidence?operationId=${encodeURIComponent(operationId)}`,
    {
      method: 'POST',
      cache: 'no-store',
      body: form,
    },
  );
}

export async function downloadSupportEvidence(caseId, evidenceId, signal) {
  if (!isUuid(caseId) || !isUuid(evidenceId)) {
    return { ok: false, status: 400, code: 'INVALID_EVIDENCE_REQUEST' };
  }
  const result = await apiClient(
    `${BASE}/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(evidenceId)}`,
    {
      responseType: 'blob',
      headers: { Accept: 'image/png' },
      cache: 'no-store',
      maxResponseBytes: MAX_EVIDENCE_BYTES,
      signal,
    },
  );
  if (!result.ok) return result;
  const mime = String(result.data?.type || '').split(';')[0].trim().toLowerCase();
  if (!(result.data instanceof Blob) || !result.data.size || result.data.size > MAX_EVIDENCE_BYTES || mime !== 'image/png') {
    return { ok: false, status: 502, code: 'INVALID_EVIDENCE_IMAGE' };
  }
  return result;
}
