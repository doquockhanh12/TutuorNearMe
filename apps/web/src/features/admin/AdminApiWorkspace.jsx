import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import FinanceDisputesPanel from './FinanceDisputesPanel.jsx';
import SettledClassEvaluation from './SettledClassEvaluation.jsx';
import AttendanceReviewQueue from './AttendanceReviewQueue.jsx';
import AdminIdentityReviewPage from './AdminIdentityReviewPage.jsx';
import AdminSupportPanel from './AdminSupportPanel.jsx';
import AdminCaseActions from './AdminCaseActions.jsx';
import AdminShell from './AdminShell.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { apiClient } from '../../api/client.js';
import { contextSnapshot } from '../../api/session-context.js';

const AdminRewardsPanel = lazy(() => import('./AdminRewardsPanel.jsx'));

const screens = {
  dashboard: { title: 'Tổng quan', path: 'dashboard', icon: 'chart_analytics' },
  users: { title: 'Người dùng', path: 'users', icon: 'learner_profile', columns: ['full_name', 'role', 'status', 'identity_verification_status'], statuses: ['active', 'suspended', 'disabled', 'deactivated'], search: true },
  tutors: { title: 'Gia sư', path: 'tutors', icon: 'tutor_profile', columns: ['name', 'university', 'moderation_status', 'identity_verification_status'], statuses: ['pending', 'approved', 'rejected'], search: true },
  reports: { title: 'Báo cáo & sự cố', path: 'reports', icon: 'report_issue', columns: ['code', 'category', 'priority', 'status', 'created_at'], statuses: ['new', 'in_progress', 'resolved', 'dismissed'], search: true },
  finance: { title: 'Tài chính', path: 'finance', icon: 'earnings_wallet' },
  classes: { title: 'Lớp học', path: 'classes', icon: 'my_classes', columns: ['title', 'status', 'moderation_status', 'created_at'] },
  reviews: { title: 'Đánh giá', path: 'reviews', icon: 'completion_review', columns: ['rating', 'comment', 'moderation_status', 'created_at'] },
  appeals: { title: 'Kháng cáo', path: 'appeals', icon: 'user_appeal', columns: ['reason', 'status', 'created_at'] },
  logs: { title: 'Lịch sử hồ sơ nghiệp vụ', path: 'logs', icon: 'checklist', columns: ['record_label', 'action', 'reason', 'created_at'] },
  subjects: { title: 'Môn học', icon: 'graduation_books', blocked: 'Danh mục môn học được cung cấp trực tiếp từ máy chủ. Chỉnh sửa danh mục quản trị hiện chưa mở trên màn hình này.' },
  settings: { title: 'Cài đặt', icon: 'profile_settings', blocked: 'Thay đổi chính sách vận hành thuộc thẩm quyền quản trị cấp cao và hiện chưa mở trên màn hình này.' },
};

const labels = {
  id: 'Mã hồ sơ', name: 'Họ tên', full_name: 'Họ và tên', display_name: 'Tên hiển thị', username: 'Tên đăng nhập',
  role: 'Vai trò', status: 'Trạng thái', account_status: 'Trạng thái tài khoản', identity_verification_status: 'Danh tính',
  university: 'Trường', major: 'Chuyên ngành', bio: 'Giới thiệu', experience_months: 'Kinh nghiệm (tháng)',
  moderation_status: 'Xét duyệt', submitted_at: 'Ngày gửi duyệt', approved_at: 'Ngày phê duyệt', rejected_at: 'Ngày từ chối', rejection_reason: 'Lý do từ chối',
  document_type: 'Loại giấy tờ', verification_status: 'Xác minh', uploaded_at: 'Ngày gửi',
  code: 'Mã vụ việc', category: 'Loại', priority: 'Ưu tiên', description: 'Mô tả chi tiết',
  resolution_action: 'Hướng xử lý', resolution_note: 'Ghi chú giải quyết', resolved_at: 'Ngày giải quyết',
  created_at: 'Ngày tạo', transaction_type: 'Loại giao dịch', currency: 'Tiền tệ', reference_type: 'Nguồn tham chiếu',
  posted_at: 'Ngày ghi sổ', total_amount_minor: 'Giá trị', amount_minor: 'Số tiền', requested_at: 'Ngày yêu cầu',
  funded_at: 'Ngày giữ ký quỹ', settled_at: 'Ngày quyết toán', processed_at: 'Ngày xử lý',
  title: 'Tiêu đề', learning_goal: 'Mục tiêu học tập', format: 'Hình thức',
  queued_at: 'Vào hàng chờ lúc', review_due_at: 'Hạn xem xét', overdue: 'Quá hạn xử lý',
  moderated_at: 'Thời điểm kiểm duyệt', moderation_note: 'Ghi chú kiểm duyệt', moderation_reason: 'Lý do kiểm duyệt', risk_summary: 'Tín hiệu rà soát',
  rating: 'Điểm đánh giá', comment: 'Nội dung', reason: 'Lý do',
  action: 'Hành động', record_label: 'Hồ sơ liên quan',
  reviewed_at: 'Ngày xem xét', updated_at: 'Cập nhật lúc',
  request_id: 'Mã yêu cầu lớp', failure_count: 'Số lần lỗi', platform_fee_bps_snapshot: 'Phí nền tảng áp dụng',
  learners: 'Học viên', tutors: 'Gia sư', active: 'Đang hoạt động', suspended: 'Tạm khóa', pending_tutors: 'Gia sư chờ duyệt', pending_identity: 'Giấy tờ chờ xử lý',
  open_reports: 'Báo cáo đang mở', requests: 'Yêu cầu học', classes: 'Lớp học', lessons: 'Buổi học',
};

const values = {
  learner: 'Học viên/Phụ huynh', tutor: 'Gia sư', active: 'Hoạt động', suspended: 'Tạm khóa', disabled: 'Vô hiệu hóa', deactivated: 'Ngừng hoạt động',
  pending: 'Chờ xử lý', approved: 'Đã duyệt', rejected: 'Từ chối', verified: 'Đã xác minh', unverified: 'Chưa xác minh', superseded: 'Đã thay thế',
  new: 'Mới', in_progress: 'Đang xử lý', resolved: 'Đã giải quyết', dismissed: 'Đã đóng', posted: 'Đã ghi sổ', voided: 'Đã hủy',
  low: 'Thấp', normal: 'Bình thường', high: 'Cao', urgent: 'Khẩn cấp',
  online: 'Trực tuyến', offline: 'Trực tiếp', in_person: 'Trực tiếp', hybrid: 'Kết hợp',
  safety: 'An toàn', payment: 'Thanh toán', attendance: 'Điểm danh', behavior: 'Hành vi', content: 'Nội dung', other: 'Khác', scam: 'Gian lận', harassment: 'Quấy rối', quality: 'Chất lượng',
  open: 'Đang mở', matched: 'Đã chốt', closed: 'Đã đóng', awaiting_deposit: 'Chờ giữ học phí', hidden: 'Đã ẩn', public: 'Công khai',
  draft: 'Bản nháp', paused: 'Đang tạm dừng', archived: 'Đã lưu trữ', expired: 'Đã hết hạn',
  flagged: 'Cần kiểm tra', held_for_review: 'Đang giữ kiểm tra', none: 'Không áp dụng', warning: 'Cảnh cáo',
  held: 'Đang giữ ký quỹ', pending_funding: 'Chờ thanh toán', partially_settled: 'Quyết toán một phần', settled: 'Đã quyết toán', refunded: 'Đã hoàn tiền', cancelled: 'Đã hủy',
  processing: 'Đang xử lý', paid: 'Đã chi trả', failed: 'Thất bại',
  deposit: 'Nạp tiền', escrow_hold: 'Giữ ký quỹ', lesson_settlement: 'Quyết toán buổi học', class_settlement: 'Quyết toán lớp học', refund: 'Hoàn tiền',
  cancellation_compensation: 'Đền bù hủy lịch', platform_fee: 'Phí nền tảng', payout_hold: 'Giữ chi trả',
  payout: 'Chi trả', payout_reversal: 'Hoàn trả chi trả', manual_adjustment: 'Điều chỉnh thủ công',
  class_financial_closeout: 'Quyết toán lớp học', lesson: 'Buổi học', escrow: 'Ký quỹ', payout_request: 'Yêu cầu chi trả', payment_intent: 'Giao dịch thanh toán',
  accepted: 'Đã chấp nhận', in_review: 'Đang xem xét', upheld: 'Giữ nguyên quyết định', overturned: 'Chấp nhận kháng cáo',
  APPROVE_TUTOR: 'Phê duyệt gia sư', REJECT_TUTOR: 'Từ chối gia sư', UPDATE_SETTINGS: 'Cập nhật cấu hình', RESOLVE_DISPUTE: 'Xử lý tranh chấp',
  APPROVE_REVIEW: 'Duyệt đánh giá', HIDE_REVIEW: 'Ẩn đánh giá', UPDATE_SYSTEM_SETTINGS: 'Cập nhật cấu hình hệ thống',
  SUSPEND_USER: 'Tạm khóa tài khoản', ACTIVATE_USER: 'Mở khóa tài khoản', UPDATE_USER_STATUS: 'Cập nhật trạng thái tài khoản',
  START_REPORT: 'Nhận xử lý báo cáo', RESOLVE_REPORT: 'Giải quyết báo cáo', DISMISS_REPORT: 'Đóng báo cáo', UPDATE_REPORT: 'Cập nhật báo cáo',
  'admin.user.status': 'Cập nhật trạng thái tài khoản',
  'admin.tutor.review': 'Xét duyệt hồ sơ gia sư',
  'admin.report.resolve': 'Cập nhật xử lý báo cáo',
  'admin.class_post.moderation': 'Kiểm duyệt bài đăng lớp',
  'admin.offering.moderation': 'Kiểm duyệt gói dạy gia sư',
  user_available: 'Số dư khả dụng', escrow_liability: 'Nghĩa vụ ký quỹ', payout_pending: 'Chờ chi trả', platform_revenue: 'Doanh thu nền tảng', payment_clearing: 'Đối ứng thanh toán',
};

const DATE_COLUMNS = new Set([
  'created_at', 'posted_at', 'requested_at', 'uploaded_at', 'reviewed_at', 'updated_at',
  'resolved_at', 'submitted_at', 'approved_at', 'rejected_at', 'queued_at', 'review_due_at', 'moderated_at',
  'funded_at', 'settled_at', 'processed_at',
]);

const DETAIL_HIDDEN_FIELDS = new Set([
  'user_id', 'learner_id', 'tutor_id', 'owner_user_id', 'reporter_id', 'target_user_id', 'assigned_admin_id',
  'request_id', 'lesson_id', 'review_id', 'reviewer_id', 'reviewee_id', 'issue_id', 'appellant_id',
  'discipline_id', 'moderated_by', 'actor_user_id', 'transaction_id', 'financial_account_id',
  'revision', 'rules_version', 'risk_codes', 'reference_id', 'users_tutor_profiles_user_idTousers',
  '_inlineOnly', 'record_scope', 'record_id',
]);

const vnDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

export function formatDateTime(iso) {
  if (!iso) return 'Chưa có';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return String(iso);
  return vnDateTimeFormatter.format(new Date(ts));
}

const text = value => {
  if (value == null || value === '') return 'Chưa có';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (typeof value === 'object') return 'Chưa có';
  return Object.hasOwn(values, value) ? values[value] : String(value);
};

const shortId = value => {
  if (typeof value !== 'string' || !value) return '';
  return value.length > 13 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
};

const contextKeyFromSnapshot = snap => {
  if (!snap || snap.stale || !snap.context) return 'anonymous';
  return `${snap.generation}:${snap.context.accountId}:${snap.context.context}`;
};
const feePercent = bps => Number.isInteger(bps) && bps >= 0 && bps <= 10000 ? `${(bps / 100).toLocaleString('vi-VN')}%` : 'Chưa xác định';

const money = value => {
  try {
    return `${BigInt(value).toLocaleString('vi-VN')} VND`;
  } catch {
    return 'Chưa xác định';
  }
};

const isSystemAuditRow = (row) => {
  const act = String(row?.action || '').toUpperCase();
  const tgt = String(row?.target_type || '').toLowerCase();
  const actorRole = String(row?.actor_role || '').toLowerCase();
  return act.includes('UPDATE_SETTINGS') || act.includes('UPDATE_SYSTEM_SETTINGS') || tgt === 'system_settings' || actorRole === 'super_admin';
};

const CLASS_MODERATION_ACTIONS = { approved: 'approve', rejected: 'reject', hidden: 'flag' };

const DECISION_ACTION_TITLES = {
  classes: {
    approved: 'Phê duyệt lớp',
    rejected: 'Từ chối / Giữ ẩn lớp',
    hidden: 'Đưa tin vào hàng chờ duyệt',
  },
  tutors: {
    approved: 'Phê duyệt gia sư',
    rejected: 'Từ chối gia sư',
  },
  users: {
    suspended: 'Tạm khóa tài khoản',
    active: 'Mở khóa tài khoản',
  },
  reports: {
    in_progress: 'Nhận xử lý báo cáo',
    resolved: 'Giải quyết báo cáo',
    dismissed: 'Đóng báo cáo',
  },
};

function getDecisionActionTitle(scope, status, fallbackLabel = '') {
  if (fallbackLabel) return fallbackLabel;
  return DECISION_ACTION_TITLES[scope]?.[status] || `Xác nhận thao tác: ${text(status)}`;
}

function getRowSummary(row) {
  if (!row) return '';
  const account = row.users_tutor_profiles_user_idTousers;
  const raw = row.title || row.comment || row.reason || row.full_name || account?.display_name || account?.full_name || row.university || row.code || '';
  const trimmed = String(raw).trim();
  return trimmed.length > 120 ? `${trimmed.slice(0, 117)}…` : trimmed;
}

const LOG_SCOPES = [
  { key: 'all', label: 'Tất cả hồ sơ gần đây' },
  { key: 'reports', label: 'Báo cáo & sự cố' },
  { key: 'users', label: 'Người dùng' },
  { key: 'tutors', label: 'Gia sư' },
];

function buildLogRecordOption(scope, row) {
  if (!row?.id) return null;
  if (scope === 'reports') {
    return {
      key: `reports:${row.id}`,
      scope: 'reports',
      id: row.id,
      label: `Báo cáo ${row.code || shortId(row.id)}`,
    };
  }
  if (scope === 'users') {
    return {
      key: `users:${row.id}`,
      scope: 'users',
      id: row.id,
      label: `Tài khoản ${row.full_name || row.username || shortId(row.id)}`,
    };
  }
  if (scope === 'tutors') {
    const account = row.users_tutor_profiles_user_idTousers;
    const displayName = account?.display_name || account?.full_name || row.university || shortId(row.id);
    return {
      key: `tutors:${row.id}`,
      scope: 'tutors',
      id: row.id,
      label: `Hồ sơ gia sư ${displayName}`,
    };
  }
  return null;
}

function formatDetailFieldValue(key, value, detail) {
  if (key === 'overdue' && typeof value === 'boolean') {
    return value ? 'Quá hạn xem xét' : 'Trong hạn';
  }
  if (key === 'rating' && value != null && Number.isFinite(Number(value))) {
    return `${value}/5`;
  }
  if (key.endsWith('_minor') && detail?.currency === 'VND' && value != null) {
    return money(value);
  }
  if (key === 'platform_fee_bps_snapshot') {
    return feePercent(value);
  }
  if (DATE_COLUMNS.has(key) && value) {
    return formatDateTime(value);
  }
  return text(value);
}

function buildDetailEntries(kind, detail) {
  if (!detail || typeof detail !== 'object') return [];
  const view = { ...detail };
  if (kind === 'tutors' && detail.users_tutor_profiles_user_idTousers) {
    const account = detail.users_tutor_profiles_user_idTousers;
    view.full_name = account.display_name || account.full_name || null;
    view.account_status = account.status || null;
    view.identity_verification_status = account.identity_verification_status || null;
  }
  if (kind === 'classes' && Array.isArray(detail.risk_codes)) {
    const count = detail.risk_codes.filter(Boolean).length;
    view.risk_summary = count > 0 ? `${count} tín hiệu cần rà soát` : 'Không có tín hiệu tự động';
  }
  const hidden = new Set(DETAIL_HIDDEN_FIELDS);
  if (kind === 'reviews' || kind === 'appeals' || kind === 'logs') {
    hidden.add('id');
  }
  return Object.entries(view)
    .filter(([key, value]) => !hidden.has(key) && Object.hasOwn(labels, key) && (value == null || typeof value !== 'object'))
    .map(([key, value]) => ({
      key,
      label: labels[key],
      isDate: DATE_COLUMNS.has(key) && Boolean(value),
      raw: value,
      formatted: formatDetailFieldValue(key, value, view),
    }));
}

const managedUser = row => row?.role === 'learner' || row?.role === 'tutor';

const errorText = r => {
  if (!r) return 'Dịch vụ quản trị chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ hỗ trợ.';
  const message = r.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED'
    ? 'Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.'
    : r.status === 403
      ? 'Tài khoản không có quyền thực hiện thao tác này.'
      : r.status === 404
        ? 'Không tìm thấy hồ sơ yêu cầu. Vui lòng tải lại danh sách.'
        : r.status === 409
          ? 'Hồ sơ đã thay đổi. Hãy tải lại trước khi tiếp tục.'
          : r.status === 400 || r.status === 422
            ? 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.'
            : r.status === 401
              ? 'Phiên đăng nhập không còn hiệu lực.'
              : r.status === 429
                ? 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.'
                : r.status === 0
                  ? 'Không kết nối được tới máy chủ. Vui lòng thử lại.'
                  : r.code === 'KYC_PROVIDER_EVIDENCE_REQUIRED'
                    ? 'Chưa đủ cơ sở xác minh danh tính từ nhà cung cấp.'
                    : 'Dịch vụ quản trị chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ hỗ trợ.';
  return `${message}${r.requestId ? ` Mã yêu cầu: ${r.requestId}` : ''}`;
};

const ADMIN_LIST_BASES = {
  dashboard: '/api/admin/dashboard',
  users: '/api/admin/users',
  tutors: '/api/admin/tutors',
  reports: '/api/admin/reports',
  classes: '/api/admin/classes',
  reviews: '/api/admin/reviews',
  appeals: '/api/admin/appeals',
};

const FINANCE_LIST_BASES = {
  summary: '/api/admin/finance',
  transactions: '/api/admin/finance/transactions',
  escrows: '/api/admin/finance/escrows',
  payouts: '/api/admin/finance/payouts',
  'class-reconciliation': '/api/admin/finance/class-reconciliation',
};

function adminListUrl(kind, finance, tab, params) {
  const base = finance ? (FINANCE_LIST_BASES[tab] || '/api/admin/finance') : ADMIN_LIST_BASES[kind];
  return `${base}${params}`;
}

function adminDetailUrl(kind, finance, tab, id) {
  const encoded = encodeURIComponent(id);
  if (finance && tab === 'transactions') return `/api/admin/finance/transactions/${encoded}`;
  switch (kind) {
    case 'users': return `/api/admin/users/${encoded}`;
    case 'tutors': return `/api/admin/tutors/${encoded}`;
    case 'reports': return `/api/admin/reports/${encoded}`;
    case 'classes': return `/api/admin/classes/${encoded}/moderation`;
    default: return null;
  }
}

function adminHistoryUrl(kind, finance, tab, id, nextPage) {
  const encoded = encodeURIComponent(id);
  const query = `?page=${nextPage}&limit=20`;
  if (finance && tab === 'transactions') return `/api/admin/finance/transactions/${encoded}/entries${query}`;
  switch (kind) {
    case 'users': return `/api/admin/users/${encoded}/history${query}`;
    case 'tutors': return `/api/admin/tutors/${encoded}/history${query}`;
    case 'reports': return `/api/admin/reports/${encoded}/history${query}`;
    default: return null;
  }
}

const ADMIN_DECISION_ACTIONS = {
  users: 'status',
  tutors: 'moderation',
  classes: 'moderation',
  reports: 'status',
};

function adminDecisionUrl(scope, id) {
  const encoded = encodeURIComponent(id);
  switch (scope) {
    case 'users': return `/api/admin/users/${encoded}/${ADMIN_DECISION_ACTIONS.users}`;
    case 'tutors': return `/api/admin/tutors/${encoded}/${ADMIN_DECISION_ACTIONS.tutors}`;
    case 'classes': return `/api/admin/classes/${encoded}/${ADMIN_DECISION_ACTIONS.classes}`;
    case 'reports': return `/api/admin/reports/${encoded}/${ADMIN_DECISION_ACTIONS.reports}`;
    default: return null;
  }
}

export default function AdminApiWorkspace({ kind, embedded = false, hidePendingTutorActions = false }) {
  return kind === 'identity'
    ? <AdminIdentityReviewPage />
    : <AdminApiWorkspaceContent kind={kind} embedded={embedded} hidePendingTutorActions={hidePendingTutorActions} />;
}

function AdminApiWorkspaceContent({ kind, embedded = false, hidePendingTutorActions = false }) {
  const screen = screens[kind];
  const [accountKey, setAccountKey] = useState(() => contextKeyFromSnapshot(contextSnapshot()));
  const [authBlocked, setAuthBlocked] = useState(false);
  const [tab, setTab] = useState('summary');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [logScope, setLogScope] = useState('all');
  const [logRecordKey, setLogRecordKey] = useState('');
  const [logRecords, setLogRecords] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const [detail, setDetail] = useState(null);
  const [history, setHistory] = useState(null);
  const [decision, setDecision] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const accountKeyRef = useRef(accountKey);
  const logRecordsRef = useRef([]);
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const historyRequest = useRef(0);
  const listAbort = useRef(null);
  const detailAbort = useRef(null);
  const historyAbort = useRef(null);
  const detailHeadingRef = useRef(null);
  const decisionReasonRef = useRef(null);

  accountKeyRef.current = accountKey;
  logRecordsRef.current = logRecords;

  const finance = kind === 'finance';
  const isClassReconciliation = finance && tab === 'class-reconciliation';
  const path = finance && tab !== 'summary' ? `finance/${tab}` : screen.path;
  const statuses = finance
    ? (tab === 'transactions'
        ? ['pending', 'posted', 'voided']
        : tab === 'escrows'
          ? ['pending_funding', 'held', 'partially_settled', 'settled', 'refunded', 'cancelled']
          : tab === 'payouts'
            ? ['pending', 'approved', 'processing', 'paid', 'rejected', 'failed']
            : null)
    : screen.statuses;
  const columns = finance
    ? (tab === 'transactions'
        ? ['transaction_type', 'currency', 'status', 'posted_at']
        : tab === 'escrows'
          ? ['status', 'currency', 'total_amount_minor', 'created_at']
          : tab === 'class-reconciliation'
            ? ['failure_count', 'platform_fee_bps_snapshot', 'updated_at']
            : ['status', 'currency', 'amount_minor', 'requested_at'])
    : screen.columns;

  const hasServerDetail = ['users', 'tutors', 'reports', 'classes'].includes(kind) || (finance && tab === 'transactions');
  const hasInlineDetail = ['reviews', 'appeals', 'logs'].includes(kind) || (finance && (tab === 'escrows' || tab === 'payouts'));
  const canOpenDetail = hasServerDetail || hasInlineDetail;
  const canShowHistory = ['users', 'tutors', 'reports'].includes(kind) || (finance && tab === 'transactions');

  const clearSelection = useCallback(() => {
    detailAbort.current?.abort();
    historyAbort.current?.abort();
    detailRequest.current += 1;
    historyRequest.current += 1;
    setDetail(null);
    setHistory(null);
    setDetailLoading(false);
    setHistoryLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      listAbort.current?.abort();
      detailAbort.current?.abort();
      historyAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const resetOnSessionEvent = (message = '') => {
      listAbort.current?.abort();
      detailAbort.current?.abort();
      historyAbort.current?.abort();
      listRequest.current += 1;
      detailRequest.current += 1;
      historyRequest.current += 1;
      operation.current = null;
      setResult(null);
      setDetail(null);
      setHistory(null);
      setDecision(null);
      setReason('');
      setLogRecords([]);
      setStatusNotice('');
      setActionNotice('');
      setDetailLoading(false);
      setHistoryLoading(false);
      setAccountKey(contextKeyFromSnapshot(contextSnapshot()));
      if (message) {
        setAuthBlocked(true);
        setLoading(false);
        setError(message);
      } else {
        setAuthBlocked(false);
        setError('');
        setPage(1);
      }
    };
    const onContext = () => {
      const snap = contextSnapshot();
      if (snap.stale) {
        resetOnSessionEvent('Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.');
      } else if (!snap.context) {
        resetOnSessionEvent('Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.');
      } else {
        resetOnSessionEvent('');
      }
    };
    const onStale = () => resetOnSessionEvent('Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.');
    const onUnauthorized = () => resetOnSessionEvent('Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.');
    window.addEventListener('tnm:account-context', onContext);
    window.addEventListener('tnm:context-stale', onStale);
    window.addEventListener('tnm:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('tnm:account-context', onContext);
      window.removeEventListener('tnm:context-stale', onStale);
      window.removeEventListener('tnm:unauthorized', onUnauthorized);
    };
  }, []);

  useEffect(() => {
    clearSelection();
    operation.current = null;
    setTab('summary');
    setPage(1);
    setSearch('');
    setFilter('');
    setQuery('');
    setRole('');
    setLogScope('all');
    setLogRecordKey('');
    setLogRecords([]);
    setDecision(null);
    setReason('');
    setActionNotice('');
  }, [kind, clearSelection]);

  useEffect(() => {
    if (detail) {
      detailHeadingRef.current?.focus();
    }
  }, [detail]);

  useEffect(() => {
    if (decision) {
      decisionReasonRef.current?.focus();
    }
  }, [decision]);

  useEffect(() => {
    if (authBlocked || screen.blocked || (finance && (tab === 'attendance' || tab === 'rewards'))) return undefined;
    listAbort.current?.abort();
    detailAbort.current?.abort();
    historyAbort.current?.abort();
    const controller = new AbortController();
    listAbort.current = controller;
    const reqId = ++listRequest.current;
    detailRequest.current += 1;
    historyRequest.current += 1;

    setLoading(true);
    setError('');
    setStatusNotice('');
    setResult(null);
    setDetail(null);
    setHistory(null);
    setDecision(null);
    setDetailLoading(false);
    setHistoryLoading(false);

    if (kind === 'logs') {
      (async () => {
        if (logRecordKey) {
          const sep = logRecordKey.indexOf(':');
          const recScope = sep > 0 ? logRecordKey.slice(0, sep) : '';
          const recId = sep > 0 ? logRecordKey.slice(sep + 1) : '';
          const historyUrl = adminHistoryUrl(recScope, false, '', recId, page);
          if (!historyUrl) {
            if (!controller.signal.aborted && reqId === listRequest.current) {
              setError('Không xác định được hồ sơ để tra cứu lịch sử.');
              setLoading(false);
            }
            return;
          }
          const res = await apiClient(historyUrl, { signal: controller.signal });
          if (controller.signal.aborted || reqId !== listRequest.current) return;
          if (!res.ok) {
            setError(errorText(res));
            setLoading(false);
            return;
          }
          const selectedOpt = logRecordsRef.current.find(item => item.key === logRecordKey);
          const recordLabel = selectedOpt?.label || shortId(recId);
          const mapped = (Array.isArray(res.data?.data) ? res.data.data : [])
            .filter(item => !isSystemAuditRow(item))
            .map(item => ({
              ...item,
              record_label: recordLabel,
              record_scope: recScope,
              record_id: recId,
            }));
          setResult({
            data: mapped,
            meta: res.data?.meta || { page, limit: 20, hasMore: false },
          });
          setLoading(false);
          return;
        }

        const scopesToFetch = logScope === 'all' ? ['reports', 'users', 'tutors'] : [logScope];
        const listLimit = logScope === 'all' ? 5 : 10;
        const listResponses = await Promise.all(
          scopesToFetch.map(scope => apiClient(`${ADMIN_LIST_BASES[scope]}?page=1&limit=${listLimit}`, { signal: controller.signal })
            .then(res => ({ scope, res })))
        );
        if (controller.signal.aborted || reqId !== listRequest.current) return;

        const failedLists = listResponses.filter(entry => !entry.res.ok);
        if (failedLists.length === listResponses.length) {
          setError(errorText(failedLists[0].res));
          setLoading(false);
          return;
        }

        const options = [];
        for (const { scope, res } of listResponses) {
          if (!res.ok || !Array.isArray(res.data?.data)) continue;
          for (const row of res.data.data) {
            if (scope === 'users' && !managedUser(row)) continue;
            const option = buildLogRecordOption(scope, row);
            if (option) options.push(option);
          }
        }
        setLogRecords(options);

        if (!options.length) {
          setResult({ data: [], meta: { page: 1, limit: 20, hasMore: false } });
          if (failedLists.length > 0) {
            setStatusNotice('Một số nhóm hồ sơ tạm thời chưa tải được dữ liệu.');
          }
          setLoading(false);
          return;
        }

        const historyResponses = await Promise.all(
          options.map(opt => {
            const url = `/api/admin/${opt.scope}/${encodeURIComponent(opt.id)}/history?page=1&limit=10`;
            return apiClient(url, { signal: controller.signal }).then(res => ({ opt, res }));
          })
        );
        if (controller.signal.aborted || reqId !== listRequest.current) return;

        const failedHistories = historyResponses.filter(entry => !entry.res.ok);
        if (failedHistories.length === historyResponses.length) {
          setError(errorText(failedHistories[0].res));
          setLoading(false);
          return;
        }

        const byId = new Map();
        for (const { opt, res } of historyResponses) {
          if (!res.ok || !Array.isArray(res.data?.data)) continue;
          for (const item of res.data.data) {
            if (!item || isSystemAuditRow(item)) continue;
            const entryKey = item.id || `${opt.key}:${item.created_at}:${item.action}`;
            if (!byId.has(entryKey)) {
              byId.set(entryKey, {
                ...item,
                record_label: opt.label,
                record_scope: opt.scope,
                record_id: opt.id,
              });
            }
          }
        }

        const sorted = Array.from(byId.values()).sort(
          (a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)
        );
        const offset = (page - 1) * 20;
        const pageData = sorted.slice(offset, offset + 20);
        setResult({
          data: pageData,
          meta: { page, limit: 20, hasMore: sorted.length > offset + 20 },
        });
        if (failedLists.length > 0 || failedHistories.length > 0) {
          setStatusNotice('Một số hồ sơ tạm thời chưa tải được lịch sử chi tiết. Các bản ghi khả dụng đã được hiển thị bên dưới.');
        }
        setLoading(false);
      })();
      return () => { controller.abort(); };
    }

    const params = kind === 'dashboard' || (finance && tab === 'summary')
      ? ''
      : isClassReconciliation
        ? `?${new URLSearchParams({ page, limit: 20 })}`
        : `?${new URLSearchParams({
            page,
            limit: 20,
            ...(screen.search && query ? { search: query } : {}),
            ...(statuses && filter ? { status: filter } : {}),
            ...(kind === 'users' && role ? { role } : {}),
          })}`;
    const url = adminListUrl(kind, finance, tab, params);
    apiClient(url, { signal: controller.signal }).then(r => {
      if (controller.signal.aborted || reqId !== listRequest.current) return;
      if (r.ok && (kind !== 'users' || (Array.isArray(r.data?.data) && r.data.data.every(managedUser)))) {
        setResult(r.data);
      } else {
        setError(errorText(r));
      }
      setLoading(false);
    });
    return () => { controller.abort(); };
  }, [path, page, query, filter, role, logScope, logRecordKey, version, kind, finance, tab, accountKey, authBlocked]);

  const open = async (row) => {
    if (!canOpenDetail || !row) return;
    detailAbort.current?.abort();
    historyAbort.current?.abort();
    const request = ++detailRequest.current;
    historyRequest.current += 1;
    setError('');
    setDetail(null);
    setHistory(null);
    setHistoryLoading(false);

    if (hasInlineDetail) {
      setDetailLoading(false);
      setDetail({ ...row, _inlineOnly: true });
      return;
    }

    const url = adminDetailUrl(kind, finance, tab, row.id);
    if (!url) return;
    const controller = new AbortController();
    detailAbort.current = controller;
    setDetailLoading(true);
    const r = await apiClient(url, { signal: controller.signal });
    if (controller.signal.aborted || request !== detailRequest.current) return;
    setDetailLoading(false);
    if (r.ok && (kind !== 'users' || managedUser(r.data))) setDetail(r.data);
    else setError(errorText(r));
  };

  const showHistory = async (nextPage = 1) => {
    if (!canShowHistory || !detail?.id || detail._inlineOnly) return;
    historyAbort.current?.abort();
    const controller = new AbortController();
    historyAbort.current = controller;
    const request = detailRequest.current;
    const histReq = ++historyRequest.current;
    const url = adminHistoryUrl(kind, finance, tab, detail.id, nextPage);
    if (!url) return;
    setHistoryLoading(true);
    setError('');
    const r = await apiClient(url, { signal: controller.signal });
    if (controller.signal.aborted || request !== detailRequest.current || histReq !== historyRequest.current) return;
    setHistoryLoading(false);
    if (r.ok) setHistory(r.data);
    else setError(errorText(r));
  };

  const choose = async (row, status, scope = kind, actionLabel = '') => {
    if (!adminDecisionUrl(scope, row?.id)) return;
    detailAbort.current?.abort();
    const controller = new AbortController();
    detailAbort.current = controller;
    const request = ++detailRequest.current;
    setDetailLoading(false);
    setError('');
    setActionNotice('');
    if (scope === 'classes') {
      const current = await apiClient(`/api/admin/classes/${encodeURIComponent(row.id)}/moderation`, { signal: controller.signal });
      if (controller.signal.aborted || request !== detailRequest.current) return;
      if (!current.ok) {
        setError(errorText(current));
        return;
      }
      if (current.data?.id !== row.id || typeof current.data.revision !== 'string' || !/^\d{1,20}$/.test(current.data.revision)) {
        setError('Chưa có phiên bản kiểm duyệt hợp lệ. Hãy tải lại lớp học.');
        return;
      }
      row = { ...row, ...current.data };
    }
    setDecision({
      row,
      status,
      scope,
      actionLabel: getDecisionActionTitle(scope, status, actionLabel),
      summary: getRowSummary(row),
    });
    setReason('');
    operation.current = null;
  };

  const submit = async (e) => {
    e.preventDefault();
    const trimmedReason = reason.trim();
    if (inFlight.current || busy || !decision || trimmedReason.length < 10 || trimmedReason.length > 500) return;
    const scope = decision.scope;
    const url = adminDecisionUrl(scope, decision.row.id);
    if (!url) return;

    const payload = {
      reason: trimmedReason,
      ...(scope === 'classes'
        ? { action: CLASS_MODERATION_ACTIONS[decision.status], expectedRevision: decision.row.revision }
        : ['users', 'tutors'].includes(scope)
          ? { status: decision.status }
          : scope === 'reports'
            ? { status: decision.status, expectedStatus: decision.row.status }
            : {}),
    };
    const key = JSON.stringify([scope, decision.row.id, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };

    const submitAccountKey = accountKeyRef.current;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setActionNotice('');
    try {
      const r = await apiClient(url, {
        method: scope === 'classes' ? 'POST' : 'PATCH',
        body: { ...payload, operationId: operation.current.id },
      });
      if (!mounted.current || accountKeyRef.current !== submitAccountKey) return;
      if (r.ok) {
        const completedLabel = decision.actionLabel || getDecisionActionTitle(scope, decision.status);
        setDecision(null);
        setReason('');
        operation.current = null;
        setActionNotice(`Đã xác nhận “${completedLabel}” và tải lại dữ liệu mới nhất từ máy chủ.`);
        setVersion(v => v + 1);
      } else {
        if (r.status > 0 && r.status < 500 && r.status !== 429) {
          operation.current = null;
        }
        setError(errorText(r));
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const filteredTotal = (kind === 'users' || kind === 'tutors')
    && Number.isSafeInteger(result?.meta?.total)
    && result.meta.total >= 0
    ? result.meta.total
    : null;
  const rawRows = result?.data || [];
  const displayedRows = kind === 'users'
    ? rawRows.filter((row) => !['admin', 'super_admin', 'superadmin'].includes(String(row.role || '').toLowerCase()))
    : kind === 'logs' && !embedded
      ? rawRows.filter((row) => !isSystemAuditRow(row))
      : rawRows;

  const detailEntries = detail ? buildDetailEntries(kind, detail) : [];
  const trimmedReasonLength = reason.trim().length;

  const content = (
    <div className={finance ? 'admin-finance-api' : undefined}>
      {!embedded && (
        <div className="admin-page-head">
          <div className="admin-page-head__title-group">
            {screen.icon && (
              <div className="admin-header-icon-box">
                <TNMIcon name={screen.icon} size={30} />
              </div>
            )}
            <div>
              <h1>{screen.title}</h1>
              <p>
                {kind === 'logs'
                  ? 'Lịch sử thay đổi theo từng hồ sơ báo cáo, người dùng và gia sư. Cấu hình hệ thống & nhật ký kiểm toán toàn sàn thuộc phân hệ SuperAdmin.'
                  : 'Dữ liệu được cung cấp bởi máy chủ. Thao tác chỉ hoàn tất sau khi máy chủ xác nhận.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {finance && (
        <div className="admin-card admin-controls-card" style={{ marginBottom: 16 }}>
          <div className="admin-tabs" role="tablist" aria-label="Phân mục tài chính">
            {[
              ['summary', 'Tổng quan'],
              ['transactions', 'Giao dịch'],
              ['escrows', 'Escrow'],
              ['payouts', 'Chi trả'],
              ['class-reconciliation', 'Đối soát lớp'],
              ['rewards', 'Xét thưởng & Quỹ'],
              ['attendance', 'Điểm danh chờ xem xét'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`admin-tab ${tab === key ? 'is-active' : ''}`}
                onClick={() => { setTab(key); setPage(1); setFilter(''); setActionNotice(''); }}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="admin-api-muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            Nạp tiền PayOS (khi bật), ký quỹ escrow và phân xử tranh chấp đã hoạt động qua máy chủ; chi trả ngân hàng tự động bên ngoài chưa mở.
          </p>
        </div>
      )}

      {finance && tab === 'summary' && <FinanceDisputesPanel onResolved={() => setVersion(v => v + 1)} />}

      {finance && tab === 'attendance' ? <AttendanceReviewQueue /> : finance && tab === 'rewards' ? <Suspense fallback={<p role="status">Đang tải thông tin xét thưởng…</p>}><AdminRewardsPanel /></Suspense> : screen.blocked ? (
        <p role="status">{screen.blocked}</p>
      ) : (
        <>

          {kind === 'logs' && (
            <div className="admin-section__filter" style={{ flexWrap: 'wrap', gap: '12px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                Nhóm hồ sơ
                <select
                  className="admin-select"
                  aria-label="Nhóm hồ sơ"
                  style={{ width: 'auto' }}
                  value={logScope}
                  disabled={loading}
                  onChange={e => {
                    setLogScope(e.target.value);
                    setLogRecordKey('');
                    setPage(1);
                  }}
                >
                  {LOG_SCOPES.map(opt => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                Hồ sơ cụ thể
                <select
                  className="admin-select"
                  aria-label="Hồ sơ cụ thể"
                  style={{ width: 'auto', maxWidth: '320px' }}
                  value={logRecordKey}
                  disabled={loading || !logRecords.length}
                  onChange={e => {
                    setLogRecordKey(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Tất cả hồ sơ vừa tải ({logRecords.length})</option>
                  {logRecords.map(opt => <option key={opt.key} value={opt.key}>{opt.label}</option>)}
                </select>
              </label>
            </div>
          )}

          {(screen.search || statuses) && (
            <form className="admin-section__filter" style={{ flexWrap: 'wrap', gap: '12px' }} onSubmit={e => { e.preventDefault(); setQuery(search.trim()); setPage(1); }}>
              {screen.search && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  Tìm kiếm <input className="admin-input" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} />
                </label>
              )}
              {kind === 'users' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  Vai trò
                  <select className="admin-select" aria-label="Vai trò" style={{ width: 'auto' }} value={role} onChange={event => { setRole(event.target.value); setPage(1); }}>
                    <option value="">Tất cả</option>
                    <option value="learner">Học viên</option>
                    <option value="tutor">Gia sư</option>
                  </select>
                </label>
              )}
              {statuses && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  Trạng thái
                  <select className="admin-select" style={{ width: 'auto' }} value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>
                    <option value="">Tất cả</option>
                    {statuses.map(s => <option key={s} value={s}>{text(s)}</option>)}
                  </select>
                </label>
              )}
              {screen.search && <Button type="submit" size="sm">Tìm kiếm</Button>}
            </form>
          )}

          {actionNotice && (
            <div className="admin-feedback-banner admin-feedback-banner--success" role="status" style={{ marginBlock: '12px' }}>
              <span>{actionNotice}</span>
              <button type="button" onClick={() => setActionNotice('')} aria-label="Đóng thông báo">✕</button>
            </div>
          )}
          {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
          {statusNotice && (
            <div className="admin-info-callout" role="status" style={{ marginBlock: '12px' }}>
              <div>
                <strong>Thông tin tải dữ liệu</strong>
                <p>{statusNotice}</p>
              </div>
            </div>
          )}
          <div style={{ marginBlock: '8px' }}>
            <Button disabled={loading} size="sm" variant="secondary" onClick={() => { setAuthBlocked(false); setVersion(v => v + 1); }}>Tải lại</Button>
          </div>
          {loading && <p role="status">Đang tải dữ liệu…</p>}

          {result && kind === 'dashboard' && (
            <>
              <div className="admin-summary" style={{ marginBlock: '16px' }}>
                {Object.entries(result.counts || {}).map(([key, value]) => (
                  <div key={key} className="stat-item">
                    <div className="stat-item__top">
                      <span className="stat-item__label">{labels[key] || key}</span>
                    </div>
                    <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{value}</strong>
                  </div>
                ))}
              </div>
              <h2>Đăng ký theo tháng</h2>
              <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Đăng ký theo tháng">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Tháng</th>
                      <th>Học viên</th>
                      <th>Gia sư</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(result.months) ? result.months : []).map(m => (
                      <tr key={m.month}>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{m.month}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{m.learners}</td>
                        <td style={{ fontVariantNumeric: 'tabular-nums' }}>{m.tutors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {result && finance && tab === 'summary' && (
            <div className="admin-card" style={{ marginBlock: '16px' }}>
              <p>Phí nền tảng tiêu chuẩn hiện tại <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{feePercent(result.platformFeeBps)}</strong></p>
              <h2 style={{ fontSize: '1.1rem', marginBottom: '12px' }}>Số dư theo sổ cái đã ghi nhận</h2>
              {(Array.isArray(result.balances) ? result.balances : []).map(b => (
                <p key={`${b.account_type}:${b.currency}`} style={{ margin: '8px 0', fontSize: '0.9rem', fontVariantNumeric: 'tabular-nums' }}>
                  <strong>{text(b.account_type)} ({b.currency}):</strong> {b.currency === 'VND' ? money(b.balance_minor) : b.balance_minor}
                </p>
              ))}
              {(!Array.isArray(result.balances) || result.balances.length === 0) && <p className="admin-api-muted">Chưa có tài khoản tài chính.</p>}
              {result.reconciliation && (
                <p className="admin-api-muted" style={{ marginTop: '12px', fontSize: '0.85rem', fontVariantNumeric: 'tabular-nums' }}>
                  Giao dịch ghi sổ mất cân bằng: {result.reconciliation.unbalanced_posted}. Giao dịch thiếu bút toán đối ứng: {result.reconciliation.empty_posted}.
                </p>
              )}
            </div>
          )}

          {result?.data && (
            <>
              <div className="admin-table-scroll" tabIndex={0} role="region" aria-label={finance ? 'Bảng dữ liệu API' : `Bảng ${screen.title.toLowerCase()}`}>
                <table className="admin-table admin-table--api">
                  <thead>
                    <tr>
                      <th>{isClassReconciliation ? labels.request_id : 'Mã hồ sơ'}</th>
                      {columns.map(c => <th key={c}>{labels[c] || c}</th>)}
                      {!isClassReconciliation && <th>Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRows.map((row, idx) => {
                      const rowId = isClassReconciliation ? row.request_id : row.id;
                      const account = row.users_tutor_profiles_user_idTousers;
                      const view = { ...row, name: account?.display_name || account?.full_name, identity_verification_status: row.identity_verification_status || account?.identity_verification_status };
                      const isSelected = Boolean(detail && rowId && detail.id === rowId);
                      const tutorApproveDisabled = account?.status !== 'active' || account?.identity_verification_status !== 'verified';
                      return (
                        <tr key={rowId ?? idx}>
                          <td><strong style={{ fontVariantNumeric: 'tabular-nums' }}>{rowId}</strong></td>
                          {columns.map(c => {
                            const raw = view[c];
                            if (c.endsWith('_minor') && row.currency === 'VND') {
                              return <td key={c} style={{ fontVariantNumeric: 'tabular-nums' }}>{money(raw)}</td>;
                            }
                            if (c === 'platform_fee_bps_snapshot') {
                              return <td key={c} style={{ fontVariantNumeric: 'tabular-nums' }}>{feePercent(raw)}</td>;
                            }
                            if (c === 'rating' && raw != null && Number.isFinite(Number(raw))) {
                              return <td key={c} style={{ fontVariantNumeric: 'tabular-nums' }}>{`${raw}/5`}</td>;
                            }
                            if (DATE_COLUMNS.has(c) && raw) {
                              return (
                                <td key={c} style={{ fontVariantNumeric: 'tabular-nums' }}>
                                  <span title={String(raw)}>{formatDateTime(raw)}</span>
                                </td>
                              );
                            }
                            return <td key={c}>{text(raw)}</td>;
                          })}
                          {!isClassReconciliation && (
                          <td className="admin-table__actions-cell">
                            <div className="admin-row-actions admin-row-actions--text">
                              {canOpenDetail && (
                                <Button type="button" size="sm" variant={isSelected ? 'primary' : 'secondary'} aria-pressed={isSelected} onClick={() => open(row)}>
                                  {isSelected ? 'Đang xem' : 'Xem'}
                                </Button>
                              )}
                              {kind === 'users' && ['active', 'suspended'].includes(row.status) && (
                                <Button type="button" size="sm" variant={row.status === 'active' ? 'danger' : 'primary'} onClick={() => choose(row, row.status === 'active' ? 'suspended' : 'active', 'users', row.status === 'active' ? 'Tạm khóa tài khoản' : 'Mở khóa tài khoản')}>
                                  {row.status === 'active' ? 'Tạm khóa' : 'Mở khóa'}
                                </Button>
                              )}
                              {kind === 'tutors' && !hidePendingTutorActions && row.moderation_status === 'pending' && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="primary"
                                    disabled={tutorApproveDisabled}
                                    title={tutorApproveDisabled ? 'Cần tài khoản đang hoạt động và danh tính đã xác minh trước khi phê duyệt' : undefined}
                                    onClick={() => choose(row, 'approved', 'tutors', 'Phê duyệt gia sư')}
                                  >
                                    Phê duyệt
                                  </Button>
                                  <Button type="button" size="sm" variant="danger" onClick={() => choose(row, 'rejected', 'tutors', 'Từ chối gia sư')}>Từ chối</Button>
                                </>
                              )}
                              {kind === 'tutors' && ['active', 'suspended'].includes(account?.status) && (
                                <Button type="button" size="sm" variant="secondary" onClick={() => choose({ id: row.user_id, full_name: account?.display_name || account?.full_name }, account.status === 'active' ? 'suspended' : 'active', 'users', account.status === 'active' ? 'Tạm khóa tài khoản' : 'Mở khóa tài khoản')}>
                                  {account.status === 'active' ? 'Tạm khóa tài khoản' : 'Mở khóa tài khoản'}
                                </Button>
                              )}
                              {kind === 'reports' && ['new', 'in_progress'].includes(row.status) && (
                                <>
                                  {row.status === 'new' && <Button type="button" size="sm" onClick={() => choose(row, 'in_progress', 'reports', 'Nhận xử lý báo cáo')}>Nhận xử lý</Button>}
                                  <Button type="button" size="sm" variant="primary" onClick={() => choose(row, 'resolved', 'reports', 'Giải quyết báo cáo')}>Giải quyết</Button>
                                  <Button type="button" size="sm" variant="secondary" onClick={() => choose(row, 'dismissed', 'reports', 'Đóng báo cáo')}>Đóng báo cáo</Button>
                                </>
                              )}
                              {kind === 'classes' && (
                                <>
                                  {row.moderation_status !== 'approved' && (
                                    <Button type="button" size="sm" variant="primary" onClick={() => choose(row, 'approved', 'classes', 'Phê duyệt lớp')}>Phê duyệt</Button>
                                  )}
                                  {row.moderation_status !== 'rejected' && (
                                    <Button type="button" size="sm" variant="danger" onClick={() => choose(row, 'rejected', 'classes', 'Từ chối / Giữ ẩn lớp')}>Từ chối / Giữ ẩn</Button>
                                  )}
                                  {row.moderation_status !== 'pending' && (
                                    <Button type="button" size="sm" variant="secondary" onClick={() => choose(row, 'hidden', 'classes', 'Đưa tin vào hàng chờ duyệt')}>Đưa vào hàng chờ</Button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!displayedRows.length && (
                <div className="admin-empty-wrap admin-table__empty">
                  <TNMIcon name="empty_search" size={48} />
                  <p className="admin-empty-text">Không có hồ sơ phù hợp.</p>
                </div>
              )}
              <nav aria-label={`Phân trang ${screen.title.toLowerCase()}`} className="admin-section__filter" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
                <Button type="button" size="sm" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage(p => Math.max(1, p - 1))}>Trang trước</Button>
                {filteredTotal !== null && (
                  <span className="admin-api-muted" style={{ fontSize: '0.875rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                    Tổng số hồ sơ phù hợp: {filteredTotal.toLocaleString('vi-VN')}
                  </span>
                )}
                <span className="admin-api-muted" style={{ fontSize: '0.875rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>Trang {result.meta?.page ?? page}</span>
                <Button type="button" size="sm" variant="secondary" disabled={!result.meta?.hasMore || loading} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
              </nav>
            </>
          )}

          {detailLoading && <p role="status">Đang tải chi tiết hồ sơ…</p>}

          {detail && (
            <section className="admin-section" aria-labelledby="admin-detail-title" style={{ marginBlock: '16px', padding: '20px' }}>
              <h2 id="admin-detail-title" ref={detailHeadingRef} tabIndex={-1} style={{ fontSize: '1.1rem', marginBottom: '16px' }}>Chi tiết hồ sơ</h2>
              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px', alignItems: 'start' }}>
                {detailEntries.map(entry => (
                  <div key={entry.key} className="admin-api-detail-card">
                    <dt className="admin-api-detail-label">{entry.label}</dt>
                    <dd className="admin-api-detail-value" title={entry.isDate ? String(entry.raw) : undefined}>
                      {entry.formatted}
                    </dd>
                  </div>
                ))}
              </dl>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {canShowHistory && !detail._inlineOnly && (
                  <Button type="button" size="sm" variant="secondary" disabled={historyLoading} onClick={() => showHistory()}>
                    {historyLoading ? 'Đang tải…' : finance ? 'Xem bút toán' : 'Xem lịch sử thay đổi'}
                  </Button>
                )}
                <Button type="button" size="sm" variant="secondary" onClick={clearSelection}>Đóng chi tiết</Button>
              </div>
              {finance && tab === 'transactions' && detail.transaction_type === 'class_settlement'
                && detail.status === 'posted' && detail.reference_type === 'class_financial_closeout' && detail.reference_id && (
                <SettledClassEvaluation key={detail.id} requestId={detail.reference_id} />
              )}
              {history && (
                <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--color-border, #E2E8F0)' }}>
                  <h3>{finance ? 'Bút toán' : 'Lịch sử thay đổi'}</h3>
                  {(Array.isArray(history.data) ? history.data : []).map(h => {
                    if (finance) {
                      const accountType = h.financial_accounts?.account_type;
                      const currency = h.financial_accounts?.currency || 'VND';
                      const accountId = h.financial_account_id != null && h.financial_account_id !== '' ? String(h.financial_account_id) : 'Chưa có';
                      const amountMinor = h.amount_minor != null && h.amount_minor !== '' ? String(h.amount_minor) : 'Chưa có';
                      return (
                        <div key={h.id} title={h.created_at ? String(h.created_at) : undefined}>
                          <strong style={{ display: 'block' }}>{text(accountType || 'Tài khoản sổ cái')}</strong>
                          <p className="admin-api-history-item">
                            {`${accountId} (${currency}): ${amountMinor}`}
                          </p>
                        </div>
                      );
                    }
                    return (
                      <p key={h.id} className="admin-api-history-item" title={h.created_at ? String(h.created_at) : undefined}>
                        {`${formatDateTime(h.created_at)}: ${text(h.action)} — ${h.reason || 'Không có lý do'}`}
                      </p>
                    );
                  })}
                  {(!Array.isArray(history.data) || !history.data.length) && <p className="admin-api-muted">Chưa có bản ghi.</p>}
                  <nav aria-label={finance ? 'Phân trang bút toán' : 'Phân trang lịch sử thay đổi'} style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px' }}>
                    <Button type="button" size="sm" variant="secondary" disabled={(history.meta?.page ?? 1) <= 1 || historyLoading} onClick={() => showHistory((history.meta?.page ?? 1) - 1)}>Trang trước</Button>
                    <span className="admin-api-muted" style={{ fontSize: '0.85rem', fontVariantNumeric: 'tabular-nums' }}>Trang {history.meta?.page ?? 1}</span>
                    <Button type="button" size="sm" variant="secondary" disabled={!history.meta?.hasMore || historyLoading} onClick={() => showHistory((history.meta?.page ?? 1) + 1)}>Trang sau</Button>
                  </nav>
                </div>
              )}
            </section>
          )}

          {decision && (
            <section className="admin-section" aria-labelledby="admin-decision-title" style={{ marginBlock: '16px', padding: '20px' }}>
              <h2 id="admin-decision-title">
                {decision.actionLabel || getDecisionActionTitle(decision.scope, decision.status)}
              </h2>
              <p className="admin-api-muted" style={{ margin: '4px 0 12px' }}>
                Hồ sơ mục tiêu: <strong>{decision.row.id}</strong>
                {decision.summary ? ` — ${decision.summary}` : ''}
              </p>
              <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '600px' }}>
                <label className="admin-form-field">
                  Lý do (10–500 ký tự)
                  <textarea
                    ref={decisionReasonRef}
                    className="admin-textarea"
                    rows={4}
                    required
                    minLength={10}
                    maxLength={500}
                    disabled={busy}
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                  />
                </label>
                <div className="admin-api-muted" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums' }}>
                  <span>
                    {trimmedReasonLength > 0 && trimmedReasonLength < 10
                      ? 'Cần tối thiểu 10 ký tự hợp lệ để gửi quyết định.'
                      : 'Lý do sẽ được lưu cùng lịch sử xử lý hồ sơ trên máy chủ.'}
                  </span>
                  <span>{trimmedReasonLength}/500</span>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button type="submit" disabled={busy || trimmedReasonLength < 10 || trimmedReasonLength > 500}>{busy ? 'Đang xử lý…' : 'Xác nhận'}</Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => { setDecision(null); setReason(''); operation.current = null; }}>Hủy</Button>
                </div>
              </form>
            </section>
          )}
        </>
      )}

      {kind === 'appeals' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '20px' }}>
          <AdminCaseActions />
          <AdminSupportPanel />
        </div>
      )}
    </div>
  );

  return embedded ? content : <AdminShell title={screen.title}>{content}</AdminShell>;
}
