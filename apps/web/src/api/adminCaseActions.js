import { apiClient } from './client.js';
import { apiPage } from './page.js';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_ANY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidV4(value) {
  return typeof value === 'string' && UUID_V4_RE.test(value.trim());
}

export function isUuid(value) {
  return typeof value === 'string' && UUID_ANY_RE.test(value.trim());
}

export function parseEvidenceUuidInput(rawText) {
  const tokens = String(rawText || '')
    .split(/[\s,;]+/)
    .map(token => token.trim())
    .filter(Boolean);
  const ids = [];
  const invalid = [];
  const seen = new Set();
  for (const token of tokens) {
    const normalized = token.toLowerCase();
    if (!isUuidV4(normalized)) {
      invalid.push(token);
      continue;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      ids.push(normalized);
    }
  }
  return { ids, invalid };
}

export function extractAbsenceRevision(lessonCase, subjectRole) {
  if (!lessonCase || typeof lessonCase !== 'object' || !['learner', 'tutor'].includes(subjectRole)) {
    return null;
  }
  const byRole = lessonCase.absenceDecisionsByRole?.[subjectRole];
  if (Number.isInteger(byRole?.revision) && byRole.revision >= 0) {
    return byRole.revision;
  }
  if (Array.isArray(lessonCase.absenceDecisions)) {
    const matching = lessonCase.absenceDecisions.filter(row => {
      const role = row?.subjectRole || row?.subject_role;
      return role ? role === subjectRole : lessonCase.subjectRole === subjectRole;
    });
    const revisions = matching
      .map(row => row?.revision)
      .filter(rev => Number.isInteger(rev) && rev >= 0);
    if (revisions.length > 0) return Math.max(...revisions);
    if (matching.length === 0) return 0;
  }
  if (Number.isInteger(lessonCase.absenceRevision) && lessonCase.absenceRevision >= 0) {
    return lessonCase.absenceRevision;
  }
  return null;
}

export function extractVerifiedEvidenceItems(lessonCase, disputeDetail) {
  const items = new Map();
  const addItem = (id, label, previewSource = null) => {
    if (!isUuidV4(id)) return;
    const normalized = id.toLowerCase();
    if (items.has(normalized)) return;
    items.set(normalized, {
      id: normalized,
      label,
      previewSource,
    });
  };

  for (const row of disputeDetail?.evidence || []) {
    if (row?.status === 'ready') {
      const kind = row.purpose === 'no_show'
        ? 'Minh chứng vắng mặt'
        : row.purpose === 'attendance'
          ? 'Minh chứng điểm danh'
          : 'Minh chứng buổi học';
      addItem(row.id, kind, disputeDetail?.canonicalAppeal?.id || disputeDetail?.dispute?.id ? 'dispute' : null);
    }
  }

  for (const row of lessonCase?.noShowEvidence || []) {
    if (row?.status === 'ready') {
      addItem(row.id, 'Minh chứng phản ánh vắng mặt', 'no_show');
    }
  }

  for (const row of lessonCase?.absenceEvidence || []) {
    if (row?.status === 'ready') {
      addItem(row.id, 'Minh chứng báo vắng', row.source === 'no_show' ? 'no_show' : null);
    }
  }

  for (const ev of lessonCase?.events || []) {
    if (ev?.evidenceId) {
      const kind = ev.eventType === 'check_out' ? 'Ảnh điểm danh kết thúc' : 'Ảnh điểm danh lúc đến';
      addItem(ev.evidenceId, kind, ev.id ? `attendance:${ev.id}` : null);
    }
  }

  return Array.from(items.values());
}

export function adminCaseActionError(result) {
  if (!result) return 'Chưa nhận được phản hồi từ máy chủ.';
  const rawMessage = typeof result.data?.message === 'string'
    ? result.data.message
    : Array.isArray(result.data?.message)
      ? result.data.message.join(' ')
      : '';
  let message;
  if (result.status === 401) {
    message = 'Phiên đăng nhập đã hết hạn hoặc không còn hiệu lực. Vui lòng đăng nhập lại.';
  } else if (result.status === 403) {
    message = 'Tài khoản không có quyền quản trị viên để thực hiện thao tác này.';
  } else if (result.status === 404) {
    message = 'Không tìm thấy hồ sơ buổi học hoặc yêu cầu lớp tương ứng trên máy chủ.';
  } else if (result.status === 409) {
    message = /operation id/i.test(rawMessage)
      ? 'Mã giao dịch đã được sử dụng cho một nội dung khác. Hãy kiểm tra lại thông tin trước khi gửi.'
      : 'Hồ sơ đã thay đổi trạng thái, hết cửa sổ xử lý hoặc chưa khớp phiên bản hiện tại. Hãy tải lại hồ sơ trước khi thử tiếp.';
  } else if (result.status === 400 || result.status === 422) {
    message = 'Thông tin quyết định hoặc mã minh chứng chưa hợp lệ. Vui lòng kiểm tra lại các trường đã nhập.';
  } else if (result.status === 429) {
    message = 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi ít phút rồi thử lại.';
  } else if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED') {
    message = 'Ngữ cảnh tài khoản đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.';
  } else {
    message = 'Chưa xác nhận được kết quả từ máy chủ. Nếu thử lại với cùng nội dung, mã chống trùng lặp sẽ được giữ nguyên.';
  }
  return result.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message;
}

export const fetchAdminAppealsList = (page = 1, limit = 20, signal) =>
  apiPage('/api/admin/appeals', { page, limit }, { signal });

export const fetchAdminFinanceDisputesList = (page = 1, limit = 20, signal) =>
  apiPage('/api/admin/finance/disputes', { page, limit }, { signal });

export const fetchAdminAttendanceQueueList = (page = 1, limit = 20, signal) =>
  apiPage('/api/admin/lessons/attendance/review-queue', { page, limit }, { signal });

export const fetchAdminClassReconciliationList = (page = 1, limit = 20, signal) =>
  apiPage('/api/admin/finance/class-reconciliation', { page, limit }, { signal });

export const fetchAdminReportsList = (page = 1, limit = 20, signal) =>
  apiPage('/api/admin/reports', { page, limit }, { signal });

export const fetchAdminReportDetail = (reportId, signal) =>
  apiClient(`/api/admin/reports/${encodeURIComponent(reportId)}`, { signal });

export const fetchAdminLessonAttendanceCase = (lessonId, signal) =>
  apiClient(`/api/admin/lessons/${encodeURIComponent(lessonId)}/attendance`, { signal });

export const fetchAdminDisputeDetail = (disputeId, signal) =>
  apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}`, { signal });

export const fetchAdminNoShowEvidenceUrl = (lessonId, evidenceId, signal) =>
  apiClient(`/api/admin/lessons/${encodeURIComponent(lessonId)}/no-show/evidence/${encodeURIComponent(evidenceId)}`, { signal });

export const fetchAdminDisputeEvidenceUrl = (disputeId, evidenceId, signal) =>
  apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}/evidence/${encodeURIComponent(evidenceId)}`, { signal });

export const fetchAdminAttendanceEvidenceUrl = (lessonId, eventId, signal) =>
  apiClient(`/api/admin/lessons/${encodeURIComponent(lessonId)}/attendance/${encodeURIComponent(eventId)}/evidence?variant=watermark`, { signal });

export const submitAdminAbsenceDecision = (lessonId, input) =>
  apiClient(`/api/admin/lessons/${encodeURIComponent(lessonId)}/absence-decisions`, {
    method: 'POST',
    body: {
      operationId: input.operationId,
      subjectRole: input.subjectRole,
      decision: input.decision,
      expectedRevision: input.expectedRevision,
      reason: input.reason,
      evidenceIds: input.evidenceIds,
    },
  });

export const submitAdminTerminationAudit = (requestId, input) =>
  apiClient(`/api/admin/requests/${encodeURIComponent(requestId)}/termination/audit`, {
    method: 'POST',
    body: {
      operationId: input.operationId,
      exempt: input.exempt,
      reason: input.reason,
      ...(Array.isArray(input.evidenceIds) && input.evidenceIds.length > 0 ? { evidenceIds: input.evidenceIds } : {}),
    },
  });

export const submitAdminTerminationLegalDecision = (requestId, input) =>
  apiClient(`/api/admin/requests/${encodeURIComponent(requestId)}/termination/legal-decision`, {
    method: 'POST',
    body: {
      operationId: input.operationId,
      decisionReference: input.decisionReference,
      issuingAuthority: input.issuingAuthority,
      legalBasis: input.legalBasis,
      evidenceIds: input.evidenceIds,
    },
  });
