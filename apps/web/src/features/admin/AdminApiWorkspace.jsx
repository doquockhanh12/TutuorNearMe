import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import FinanceDisputesPanel from './FinanceDisputesPanel.jsx';
import SettledClassEvaluation from './SettledClassEvaluation.jsx';
import AttendanceReviewQueue from './AttendanceReviewQueue.jsx';
import AdminIdentityReviewPage from './AdminIdentityReviewPage.jsx';
import AdminShell from './AdminShell.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { apiClient } from '../../api/client.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';

const screens = {
  dashboard: { title: 'Tổng quan', path: 'dashboard', icon: 'chart_analytics' },
  users: { title: 'Người dùng', path: 'users', icon: 'learner_profile', columns: ['full_name', 'role', 'status', 'identity_verification_status'], statuses: ['active', 'suspended', 'disabled', 'deactivated'], search: true },
  tutors: { title: 'Gia sư', path: 'tutors', icon: 'tutor_profile', columns: ['name', 'university', 'moderation_status', 'identity_verification_status'], statuses: ['pending', 'approved', 'rejected'], search: true },
  reports: { title: 'Báo cáo & sự cố', path: 'reports', icon: 'report_issue', columns: ['code', 'category', 'priority', 'status', 'created_at'], statuses: ['new', 'in_progress', 'resolved', 'dismissed'], search: true },
  finance: { title: 'Tài chính', path: 'finance', icon: 'earnings_wallet' },
  classes: { title: 'Lớp học', path: 'classes', icon: 'my_classes', columns: ['title', 'status', 'moderation_status', 'created_at'], statuses: ['open', 'matched', 'closed', 'hidden', 'pending'], search: true },
  reviews: { title: 'Đánh giá', path: 'reviews', icon: 'completion_review', columns: ['rating', 'comment', 'moderation_status', 'created_at'], statuses: ['pending', 'approved', 'hidden'], search: true },
  appeals: { title: 'Kháng cáo', path: 'appeals', icon: 'user_appeal', columns: ['reason', 'status', 'created_at'], statuses: ['pending', 'in_review', 'accepted', 'rejected', 'upheld', 'overturned'], search: true },
  logs: { title: 'Lịch sử hồ sơ nghiệp vụ', path: 'history', icon: 'checklist', columns: ['action', 'reason', 'created_at'] },
  subjects: { title: 'Môn học', icon: 'graduation_books', blocked: 'Danh mục dùng API Catalog hiện hữu. Thay đổi danh mục quản trị chưa có contract được duyệt.' },
  settings: { title: 'Cài đặt', icon: 'profile_settings', blocked: 'Thay đổi chính sách vận hành cần contract quản trị được duyệt. Không có thay đổi nào được gửi lên máy chủ.' },
};

const labels = {
  name: 'Họ tên', full_name: 'Họ tên', role: 'Vai trò', status: 'Trạng thái', identity_verification_status: 'Danh tính',
  university: 'Trường', moderation_status: 'Xét duyệt', document_type: 'Loại giấy tờ', verification_status: 'Xác minh', uploaded_at: 'Ngày gửi',
  code: 'Mã hồ sơ', category: 'Loại', priority: 'Ưu tiên', created_at: 'Ngày tạo', transaction_type: 'Loại giao dịch', currency: 'Tiền tệ',
  posted_at: 'Ngày ghi sổ', total_amount_minor: 'Giá trị', amount_minor: 'Số tiền', requested_at: 'Ngày yêu cầu', title: 'Tiêu đề', rating: 'Điểm', comment: 'Nội dung', reason: 'Lý do',
  action: 'Hành động', actor_user_id: 'Mã tác nhân', target_type: 'Loại đối tượng', target_id: 'Mã đối tượng',
  learner_id: 'Mã học viên', lesson_id: 'Mã buổi học', reviewer_id: 'Người đánh giá', reviewee_id: 'Người được đánh giá',
  issue_id: 'Mã sự cố', appellant_id: 'Người kháng cáo', reviewed_at: 'Ngày xem xét', updated_at: 'Cập nhật lúc',
  request_id: 'Mã yêu cầu lớp', failure_count: 'Số lần lỗi', platform_fee_bps_snapshot: 'Phí nền tảng áp dụng',
  moderation_reason: 'Lý do kiểm duyệt',
  learners: 'Học viên', tutors: 'Gia sư', active: 'Đang hoạt động', suspended: 'Tạm khóa', pending_tutors: 'Gia sư chờ duyệt', pending_identity: 'Giấy tờ chờ xử lý',
  open_reports: 'Báo cáo đang mở', requests: 'Yêu cầu học', classes: 'Lớp học', lessons: 'Buổi học',
};

const values = {
  learner: 'Học viên/Phụ huynh', tutor: 'Gia sư', active: 'Hoạt động', suspended: 'Tạm khóa', disabled: 'Vô hiệu hóa', deactivated: 'Ngừng hoạt động',
  pending: 'Chờ xử lý', approved: 'Đã duyệt', rejected: 'Từ chối', verified: 'Đã xác minh', unverified: 'Chưa xác minh', superseded: 'Đã thay thế',
  new: 'Mới', in_progress: 'Đang xử lý', resolved: 'Đã giải quyết', dismissed: 'Đã đóng', posted: 'Đã ghi sổ', voided: 'Đã hủy',
  open: 'Đang mở', matched: 'Đã chốt', closed: 'Đã đóng', awaiting_deposit: 'Chờ giữ học phí', hidden: 'Đã ẩn', public: 'Công khai',
  flagged: 'Cần kiểm tra', held_for_review: 'Đang giữ kiểm tra',
  held: 'Đang giữ ký quỹ', pending_funding: 'Chờ thanh toán', partially_settled: 'Quyết toán một phần', settled: 'Đã quyết toán', refunded: 'Đã hoàn tiền', cancelled: 'Đã hủy',
  processing: 'Đang xử lý', paid: 'Đã chi trả', failed: 'Thất bại',
  accepted: 'Đã chấp nhận', in_review: 'Đang xem xét', upheld: 'Giữ nguyên quyết định', overturned: 'Chấp nhận kháng cáo',
  APPROVE_TUTOR: 'Phê duyệt gia sư', REJECT_TUTOR: 'Từ chối gia sư', UPDATE_SETTINGS: 'Cập nhật cấu hình', RESOLVE_DISPUTE: 'Xử lý tranh chấp',
  APPROVE_REVIEW: 'Duyệt đánh giá', HIDE_REVIEW: 'Ẩn đánh giá', UPDATE_SYSTEM_SETTINGS: 'Cập nhật cấu hình hệ thống',
  user_available: 'Số dư khả dụng', escrow_liability: 'Nghĩa vụ escrow', payout_pending: 'Chờ chi trả', platform_revenue: 'Doanh thu nền tảng', payment_clearing: 'Đối ứng thanh toán',
};

const DATE_COLUMNS = new Set(['created_at', 'posted_at', 'requested_at', 'uploaded_at', 'reviewed_at', 'updated_at']);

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

const text = value => value == null ? 'Chưa có' : Object.hasOwn(values, value) ? values[value] : String(value);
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
  reviews: {
    approved: 'Phê duyệt hiển thị đánh giá',
    hidden: 'Ẩn đánh giá',
  },
  appeals: {
    in_review: 'Nhận xử lý kháng cáo',
    accepted: 'Chấp nhận kháng cáo',
    rejected: 'Từ chối kháng cáo',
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

function synthesizeOperationalHistory(reportsRes, tutorsRes) {
  const rows = [];
  const reportRows = reportsRes?.ok && Array.isArray(reportsRes.data?.data) ? reportsRes.data.data : [];
  const tutorRows = tutorsRes?.ok && Array.isArray(tutorsRes.data?.data) ? tutorsRes.data.data : [];

  for (const r of reportRows) {
    if (!r || !r.id) continue;
    const ts = r.updated_at || r.reviewed_at || r.created_at || null;
    if (!ts) continue;
    rows.push({
      id: `report-${r.id}`,
      action: r.status === 'resolved'
        ? 'RESOLVE_DISPUTE'
        : r.status === 'in_progress'
          ? 'Tiếp nhận xử lý sự cố'
          : r.status === 'dismissed'
            ? 'Đóng hồ sơ báo cáo'
            : 'Ghi nhận báo cáo sự cố',
      reason: r.reason || r.resolution_note || r.title || `Hồ sơ ${r.code || r.id} (${text(r.category || 'other')})`,
      created_at: ts,
      target_type: 'report',
      target_id: r.id,
    });
  }

  for (const t of tutorRows) {
    if (!t || !t.id) continue;
    const ts = t.reviewed_at || t.updated_at || t.created_at || null;
    if (!ts) continue;
    const account = t.users_tutor_profiles_user_idTousers;
    const displayName = account?.display_name || account?.full_name || t.university || t.id;
    rows.push({
      id: `tutor-${t.id}`,
      action: t.moderation_status === 'approved'
        ? 'APPROVE_TUTOR'
        : t.moderation_status === 'rejected'
          ? 'REJECT_TUTOR'
          : 'Hồ sơ gia sư chờ đối chiếu',
      reason: t.moderation_reason || `Hồ sơ gia sư ${displayName} (${text(t.moderation_status || 'pending')})`,
      created_at: ts,
      target_type: 'tutor_profile',
      target_id: t.id,
    });
  }

  return rows
    .filter((item) => !isSystemAuditRow(item))
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
}

const managedUser = row => row?.role === 'learner' || row?.role === 'tutor';

const errorText = r => `${r.status === 403 ? 'Tài khoản không có quyền thực hiện thao tác này.' : r.status === 409 ? 'Hồ sơ đã thay đổi. Hãy tải lại trước khi tiếp tục.' : r.status === 400 || r.status === 422 ? 'Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.' : r.status === 401 ? 'Phiên đăng nhập không còn hiệu lực.' : r.code === 'KYC_PROVIDER_EVIDENCE_REQUIRED' ? 'Chưa đủ cơ sở xác minh danh tính từ nhà cung cấp.' : 'Dịch vụ quản trị chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ hỗ trợ.'}${r.requestId ? ` Mã yêu cầu: ${r.requestId}` : ''}`;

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
  rewards: '/api/admin/finance/rewards',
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
    case 'reviews': return `/api/admin/reviews/${encoded}`;
    case 'appeals': return `/api/admin/appeals/${encoded}`;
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
    case 'classes': return `/api/admin/classes/${encoded}/history${query}`;
    case 'reviews': return `/api/admin/reviews/${encoded}/history${query}`;
    case 'appeals': return `/api/admin/appeals/${encoded}/history${query}`;
    default: return null;
  }
}

const ADMIN_DECISION_ACTIONS = {
  users: 'status',
  tutors: 'moderation',
  classes: 'moderation',
  reviews: 'moderation',
  appeals: 'decision',
  reports: 'status',
};

function adminDecisionUrl(scope, id) {
  const encoded = encodeURIComponent(id);
  switch (scope) {
    case 'users': return `/api/admin/users/${encoded}/${ADMIN_DECISION_ACTIONS.users}`;
    case 'tutors': return `/api/admin/tutors/${encoded}/${ADMIN_DECISION_ACTIONS.tutors}`;
    case 'classes': return `/api/admin/classes/${encoded}/${ADMIN_DECISION_ACTIONS.classes}`;
    case 'reviews': return `/api/admin/reviews/${encoded}/${ADMIN_DECISION_ACTIONS.reviews}`;
    case 'appeals': return `/api/admin/appeals/${encoded}/${ADMIN_DECISION_ACTIONS.appeals}`;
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
  let authUser = null;
  try {
    authUser = useDemoAuth()?.user || null;
  } catch {
    authUser = null;
  }
  const canReconcileRewards = !authUser?.role || ['admin', 'super_admin'].includes(String(authUser.role).toLowerCase());
  const screen = screens[kind];
  const [tab, setTab] = useState('summary');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const [detail, setDetail] = useState(null);
  const [history, setHistory] = useState(null);
  const [decision, setDecision] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const detailRequest = useRef(0);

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

  useEffect(() => {
    if (screen.blocked || (finance && tab === 'attendance')) return;
    let active = true;
    detailRequest.current++;
    setLoading(true);
    setError('');
    setStatusNotice('');
    setResult(null);
    setDetail(null);
    setHistory(null);
    setDecision(null);

    if (kind === 'logs') {
      (async () => {
        const historyRes = await apiClient(`/api/admin/history?page=${page}&limit=20`);
        if (!active) return;
        if (historyRes.ok) {
          setResult(historyRes.data);
          setLoading(false);
          return;
        }
        if ([403, 404, 501].includes(historyRes.status)) {
          const [reportsRes, tutorsRes] = await Promise.all([
            apiClient('/api/admin/reports?page=1&limit=10'),
            apiClient('/api/admin/tutors?page=1&limit=10'),
          ]);
          if (!active) return;
          const synthesized = synthesizeOperationalHistory(reportsRes, tutorsRes);
          setResult({ data: synthesized, meta: { page: 1, limit: 20, hasMore: false } });
          setStatusNotice(
            'Chế độ xem này hiển thị lịch sử xử lý hồ sơ nghiệp vụ theo từng vụ việc của Admin; nhật ký kiểm toán toàn hệ thống thuộc phân hệ SuperAdmin.'
          );
          setLoading(false);
          return;
        }
        setError(errorText(historyRes));
        setLoading(false);
      })();
      return () => { active = false; };
    }

    const params = kind === 'dashboard' || (finance && (tab === 'summary' || tab === 'rewards'))
      ? ''
      : isClassReconciliation
        ? `?${new URLSearchParams({ page, limit: 20 })}`
        : `?${new URLSearchParams({ page, limit: 20, ...(query ? { search: query } : {}), ...(filter ? { status: filter } : {}), ...(kind === 'users' && role ? { role } : {}) })}`;
    const url = adminListUrl(kind, finance, tab, params);
    apiClient(url).then(r => {
      if (!active) return;
      if (r.ok && (kind !== 'users' || (Array.isArray(r.data?.data) && r.data.data.every(managedUser)))) {
        setResult(r.data);
      } else if (finance && tab === 'rewards' && [404, 501, 503].includes(r.status)) {
        setStatusNotice('Endpoint đối soát xét thưởng & Quỹ Trẻ Em trên máy chủ hiện chưa mở. Vui lòng xem thể lệ và đối soát công khai tại Trung tâm Pháp lý.');
      } else {
        setError(errorText(r));
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [path, page, query, filter, role, version, kind, finance, tab]);

  const open = async (row) => {
    const request = ++detailRequest.current;
    setError('');
    setDetail(null);
    setHistory(null);
    const url = adminDetailUrl(kind, finance, tab, row.id);
    if (!url) return;
    const r = await apiClient(url);
    if (request !== detailRequest.current) return;
    if (r.ok && (kind !== 'users' || managedUser(r.data))) setDetail(r.data);
    else setError(errorText(r));
  };

  const showHistory = async (nextPage = 1) => {
    const request = detailRequest.current;
    const url = adminHistoryUrl(kind, finance, tab, detail.id, nextPage);
    if (!url) return;
    const r = await apiClient(url);
    if (request !== detailRequest.current) return;
    if (r.ok) setHistory(r.data);
    else setError(errorText(r));
  };

  const choose = async (row, status, scope = kind, actionLabel = '') => {
    const request = ++detailRequest.current;
    setError('');
    if (scope === 'classes') {
      const current = await apiClient(`/api/admin/classes/${encodeURIComponent(row.id)}/moderation`);
      if (request !== detailRequest.current) return;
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

  const handleReconcileRewardPool = async (pool, nextStatus) => {
    if (!canReconcileRewards || busy) return;
    const F = Number(pool.eligiblePlatformFeeMinor ?? pool.eligible_platform_fee_minor ?? 0);
    const T = pool.rewardAmountMinor ?? pool.reward_amount_minor;
    const D = pool.charityContributionMinor ?? pool.charity_contribution_minor;
    const P = pool.platformRetainedMinor ?? pool.platform_retained_minor;
    if (T == null || D == null || P == null || Number(T) + Number(D) + Number(P) !== F) {
      setError('Không thể chốt đối soát vì tổng T + D + P chưa cân đối với phí đủ điều kiện F.');
      return;
    }
    setBusy(true);
    setError('');
    setStatusNotice('');
    const targetId = pool.id || pool.cycleId || pool.cycle_id;
    const r = await apiClient(`/api/admin/finance/rewards/${encodeURIComponent(targetId)}/reconcile`, {
      method: 'PATCH',
      body: { status: nextStatus, operationId: crypto.randomUUID() },
    });
    if (r.ok) {
      setResult((prev) => {
        if (!prev || !Array.isArray(prev.pools)) return prev;
        return {
          ...prev,
          pools: prev.pools.map((item) =>
            (item.id || item.cycleId || item.cycle_id) === targetId
              ? { ...item, status: r.data?.status || nextStatus, paidAt: r.data?.paidAt || item.paidAt }
              : item
          ),
        };
      });
      setStatusNotice(nextStatus === 'paid' ? `Đã xác nhận chi trả chu kỳ ${targetId}.` : `Đã chốt đối soát chu kỳ ${targetId}.`);
    } else if ([403, 404, 501].includes(r.status)) {
      setStatusNotice(r.status === 403 ? 'Tài khoản không có quyền chốt đối soát xét thưởng.' : 'Endpoint đối soát xét thưởng trên máy chủ chưa kích hoạt.');
    } else {
      setError(errorText(r));
    }
    setBusy(false);
  };

  const handleConfirmCharityTransfer = async (entry) => {
    if (!canReconcileRewards || busy) return;
    setBusy(true);
    setError('');
    setStatusNotice('');
    const r = await apiClient(`/api/admin/finance/rewards/${encodeURIComponent(entry.id)}/reconcile`, {
      method: 'PATCH',
      body: { entryId: entry.id, action: 'transfer_charity', status: 'transferred', operationId: crypto.randomUUID() },
    });
    if (r.ok) {
      const transferredAt = r.data?.transferredAt || new Date().toISOString();
      setResult((prev) => {
        if (!prev) return prev;
        const patchList = (list) =>
          Array.isArray(list)
            ? list.map((item) => (item.id === entry.id ? { ...item, status: 'transferred', transferredAt } : item))
            : list;
        return {
          ...prev,
          charityEntries: patchList(prev.charityEntries),
          charityFundPool: prev.charityFundPool
            ? { ...prev.charityFundPool, entries: patchList(prev.charityFundPool.entries) }
            : prev.charityFundPool,
        };
      });
      setStatusNotice(`Đã xác nhận chuyển giao khoản ${entry.id} cho đối tác tiếp nhận.`);
    } else if ([403, 404, 501].includes(r.status)) {
      setStatusNotice(r.status === 403 ? 'Tài khoản không có quyền xác nhận chuyển giao quỹ.' : 'Endpoint chuyển giao quỹ trên máy chủ chưa kích hoạt.');
    } else {
      setError(errorText(r));
    }
    setBusy(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (busy || reason.trim().length < 10) return;
    setBusy(true);
    setError('');
    const scope = decision.scope;
    const payload = {
      reason: reason.trim(),
      ...(scope === 'classes'
        ? { action: CLASS_MODERATION_ACTIONS[decision.status], expectedRevision: decision.row.revision }
        : ['users', 'tutors', 'reviews'].includes(scope)
          ? { status: decision.status }
          : scope === 'appeals'
            ? { decision: decision.status }
            : scope === 'reports'
              ? { status: decision.status, expectedStatus: decision.row.status }
              : {}),
    };
    const key = JSON.stringify([scope, decision.row.id, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    const url = adminDecisionUrl(scope, decision.row.id);
    const r = await apiClient(url, {
      method: scope === 'classes' ? 'POST' : 'PATCH',
      body: { ...payload, operationId: operation.current.id },
    });
    if (r.ok) {
      setDecision(null);
      operation.current = null;
      setVersion(v => v + 1);
    } else {
      setError(errorText(r));
    }
    setBusy(false);
  };

  const rawRows = result?.data || [];
  const displayedRows = kind === 'users'
    ? rawRows.filter((row) => !['admin', 'super_admin', 'superadmin'].includes(String(row.role || '').toLowerCase()))
    : kind === 'logs' && !embedded
      ? rawRows.filter((row) => !isSystemAuditRow(row))
      : rawRows;

  const canOpenDetail = ['users', 'tutors', 'reports', 'classes', 'reviews', 'appeals'].includes(kind) || (finance && tab === 'transactions');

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
                  ? 'Lịch sử xử lý hồ sơ nghiệp vụ. Cấu hình hệ thống & nhật ký kiểm toán toàn sàn thuộc phân hệ SuperAdmin.'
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
                onClick={() => { setTab(key); setPage(1); setFilter(''); }}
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

      {finance && tab === 'attendance' ? <AttendanceReviewQueue /> : screen.blocked ? (
        <p role="status">{screen.blocked}</p>
      ) : (
        <>

          {(screen.search || statuses) && (
            <form className="admin-section__filter" onSubmit={e => { e.preventDefault(); setQuery(search.trim()); setPage(1); }}>
              {screen.search && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  Tìm kiếm <input className="admin-input" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} />
                </label>
              )}
              {kind === 'users' && (
              <label>Vai trò <select aria-label="Vai trò" value={role} onChange={event => { setRole(event.target.value); setPage(1); }}><option value="">Tất cả</option><option value="learner">Học viên</option><option value="tutor">Gia sư</option></select></label>
            )}
            {statuses && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  Trạng thái
                  <select className="admin-select" value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }}>
                    <option value="">Tất cả</option>
                    {statuses.map(s => <option key={s} value={s}>{text(s)}</option>)}
                  </select>
                </label>
              )}
              {screen.search && <Button type="submit" size="sm">Tìm kiếm</Button>}
            </form>
          )}

          {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
          {statusNotice && (
            <div className="admin-info-callout" role="status" style={{ marginBlock: '12px' }}>
              <div>
                <strong>Thông báo khả năng dịch vụ</strong>
                <p>
                  {statusNotice}{' '}
                  {finance && tab === 'rewards' && (
                    <Link to="/policies?tab=rewards" className="admin-link-more">
                      Xem thể lệ &amp; Quỹ công khai
                    </Link>
                  )}
                </p>
              </div>
            </div>
          )}
          <div style={{ marginBlock: '8px' }}>
            <Button disabled={loading} size="sm" variant="secondary" onClick={() => setVersion(v => v + 1)}>Tải lại</Button>
          </div>
          {loading && <p role="status">Đang tải dữ liệu…</p>}

          {result && kind === 'dashboard' && (
            <>
              <div className="admin-summary" style={{ marginBlock: '16px' }}>
                {Object.entries(result.counts).map(([key, value]) => (
                  <div key={key} className="stat-item">
                    <div className="stat-item__top">
                      <span className="stat-item__label">{labels[key] || key}</span>
                    </div>
                    <strong>{value}</strong>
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
                    {result.months.map(m => (
                      <tr key={m.month}>
                        <td>{m.month}</td>
                        <td>{m.learners}</td>
                        <td>{m.tutors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {result && finance && tab === 'summary' && (
            <div className="admin-card" style={{ marginBlock: '16px' }}>
              <p>Phí nền tảng tiêu chuẩn hiện tại <strong>{feePercent(result.platformFeeBps)}</strong></p>
              <h2 style={{ fontSize: '1.1rem', marginBottom: '12px' }}>Số dư theo sổ cái đã ghi nhận</h2>
              {result.balances.map(b => (
                <p key={`${b.account_type}:${b.currency}`} style={{ margin: '6px 0', fontSize: '0.9rem' }}>
                  <strong>{text(b.account_type)} ({b.currency}):</strong> {b.currency === 'VND' ? money(b.balance_minor) : b.balance_minor}
                </p>
              ))}
              {result.balances.length === 0 && <p className="admin-api-muted">Chưa có tài khoản tài chính.</p>}
              <p className="admin-api-muted" style={{ marginTop: '12px', fontSize: '0.85rem' }}>
                Giao dịch ghi sổ mất cân bằng: {result.reconciliation.unbalanced_posted}. Giao dịch thiếu bút toán đối ứng: {result.reconciliation.empty_posted}.
              </p>
            </div>
          )}

          {result && finance && tab === 'rewards' && (() => {
            const charityEntries = Array.isArray(result.charityEntries)
              ? result.charityEntries
              : Array.isArray(result.charityFundPool?.entries)
                ? result.charityFundPool.entries
                : [];
            const totalAllocated = charityEntries.reduce((s, e) => s + Math.max(0, Number(e.amountMinor ?? e.amount_minor) || 0), 0);
            const totalTransferred = charityEntries
              .filter((e) => e.status === 'transferred')
              .reduce((s, e) => s + Math.max(0, Number(e.amountMinor ?? e.amount_minor) || 0), 0);
            const pendingTransfer = charityEntries
              .filter((e) => e.status !== 'transferred')
              .reduce((s, e) => s + Math.max(0, Number(e.amountMinor ?? e.amount_minor) || 0), 0);

            return (
              <div className="admin-card" style={{ marginBlock: '16px' }}>
                <h2 style={{ fontSize: '1.1rem', marginBottom: '12px' }}>Đối soát Xét thưởng &amp; Quỹ Trẻ Em</h2>
                {!canReconcileRewards && (
                  <p className="admin-api-muted" role="status" style={{ marginBottom: 12 }}>
                    Tài khoản hiện tại chỉ có quyền tra cứu; thao tác chốt đối soát và xác nhận chi trả dành cho Quản trị viên được phân quyền.
                  </p>
                )}
                {Array.isArray(result.pools) && result.pools.length > 0 ? (
                  <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng chu kỳ xét thưởng API">
                    <table className="admin-table admin-table--api">
                      <thead>
                        <tr>
                          <th>Gia sư</th>
                          <th>Chu kỳ</th>
                          <th>Phí đủ điều kiện (F)</th>
                          <th>Thưởng (T)</th>
                          <th>Quỹ Trẻ Em (D)</th>
                          <th>Nền tảng giữ (P)</th>
                          <th>Trạng thái &amp; Cân đối</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.pools.map((p) => {
                          const F = Number(p.eligiblePlatformFeeMinor ?? p.eligible_platform_fee_minor ?? 0);
                          const T = p.rewardAmountMinor ?? p.reward_amount_minor;
                          const D = p.charityContributionMinor ?? p.charity_contribution_minor;
                          const P = p.platformRetainedMinor ?? p.platform_retained_minor;
                          const balanced = T != null && D != null && P != null ? Number(T) + Number(D) + Number(P) === F : null;
                          return (
                            <tr key={p.id || p.cycleId || p.cycle_id}>
                              <td>{p.tutorName || p.tutor_id}</td>
                              <td><code>{p.cycleId || p.cycle_id}</code></td>
                              <td>{money(F)}</td>
                              <td>{T != null ? money(T) : '—'}</td>
                              <td>{D != null ? money(D) : '—'}</td>
                              <td>{P != null ? money(P) : '—'}</td>
                              <td>
                                {text(p.status)}
                                {balanced !== null && (
                                  <span className="admin-api-muted" style={{ display: 'block', fontSize: '0.78rem' }}>
                                    {balanced ? 'Cân đối T + D + P = F' : 'Lệch đối soát'}
                                  </span>
                                )}
                              </td>
                              <td className="admin-table__actions-cell">
                                <div className="admin-row-actions admin-row-actions--text">
                                  {['eligible', 'pending_reconciliation'].includes(p.status) && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="secondary"
                                      disabled={busy || !canReconcileRewards || balanced !== true}
                                      onClick={() => handleReconcileRewardPool(p, 'claimed')}
                                    >
                                      Chốt đối soát
                                    </Button>
                                  )}
                                  {['eligible', 'claimed', 'pending_reconciliation'].includes(p.status) && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="primary"
                                      disabled={busy || !canReconcileRewards || balanced !== true}
                                      onClick={() => handleReconcileRewardPool(p, 'paid')}
                                    >
                                      Xác nhận chi trả
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="admin-empty-text">Chưa có chu kỳ xét thưởng đã quyết toán trên máy chủ.</p>
                )}

                {charityEntries.length > 0 && (
                  <div style={{ marginTop: 20 }}>
                    <div className="admin-kpi-row" style={{ marginBottom: 14 }}>
                      <div className="admin-api-detail-card">
                        <span className="admin-api-detail-label">Tổng quỹ đã phân bổ</span>
                        <strong className="admin-api-detail-value">{money(totalAllocated)}</strong>
                      </div>
                      <div className="admin-api-detail-card">
                        <span className="admin-api-detail-label">Đã chuyển giao đối tác</span>
                        <strong className="admin-api-detail-value">{money(totalTransferred)}</strong>
                      </div>
                      <div className="admin-api-detail-card">
                        <span className="admin-api-detail-label">Chờ chuyển giao định kỳ</span>
                        <strong className="admin-api-detail-value">{money(pendingTransfer)}</strong>
                      </div>
                    </div>
                    <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Sổ phân bổ Quỹ Trẻ Em">
                      <table className="admin-table admin-table--api">
                        <thead>
                          <tr>
                            <th>Mã phân bổ</th>
                            <th>Chu kỳ</th>
                            <th>Số tiền (D)</th>
                            <th>Trạng thái</th>
                            <th>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {charityEntries.map((entry) => (
                            <tr key={entry.id}>
                              <td><code>{entry.id}</code></td>
                              <td>{entry.cycleId || entry.cycle_id}</td>
                              <td>{money(entry.amountMinor ?? entry.amount_minor ?? 0)}</td>
                              <td>{entry.status === 'transferred' ? 'Đã chuyển giao' : 'Chờ chuyển giao'}</td>
                              <td className="admin-table__actions-cell">
                                <div className="admin-row-actions admin-row-actions--text">
                                  {entry.status !== 'transferred' ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="primary"
                                      disabled={busy || !canReconcileRewards}
                                      onClick={() => handleConfirmCharityTransfer(entry)}
                                    >
                                      Xác nhận chuyển giao đối tác
                                    </Button>
                                  ) : (
                                    <span className="admin-api-muted">Đã hoàn tất</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {result?.data && (
            <>
              <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu API">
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
                      return (
                        <tr key={rowId ?? idx}>
                          <td><strong>{rowId}</strong></td>
                          {columns.map(c => {
                            const raw = view[c];
                            if (c.endsWith('_minor') && row.currency === 'VND') {
                              return <td key={c}>{money(raw)}</td>;
                            }
                            if (c === 'platform_fee_bps_snapshot') {
                              return <td key={c}>{feePercent(raw)}</td>;
                            }
                            if (DATE_COLUMNS.has(c) && raw) {
                              return (
                                <td key={c}>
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
                                <Button type="button" size="sm" variant="secondary" onClick={() => open(row)}>Xem</Button>
                              )}
                              {kind === 'users' && ['active', 'suspended'].includes(row.status) && (
                                <Button type="button" size="sm" variant={row.status === 'active' ? 'danger' : 'primary'} onClick={() => choose(row, row.status === 'active' ? 'suspended' : 'active', 'users', row.status === 'active' ? 'Tạm khóa tài khoản' : 'Mở khóa tài khoản')}>
                                  {row.status === 'active' ? 'Tạm khóa' : 'Mở khóa'}
                                </Button>
                              )}
                              {kind === 'tutors' && !hidePendingTutorActions && row.moderation_status === 'pending' && (
                                <>
                                  <Button type="button" size="sm" variant="primary" disabled={account?.status !== 'active' || account?.identity_verification_status !== 'verified'} onClick={() => choose(row, 'approved', 'tutors', 'Phê duyệt gia sư')}>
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
                                  {row.status !== 'hidden' && row.moderation_status !== 'hidden' && (
                                    <Button type="button" size="sm" variant="secondary" onClick={() => choose(row, 'hidden', 'classes', 'Đưa tin vào hàng chờ duyệt')}>Đưa vào hàng chờ</Button>
                                  )}
                                </>
                              )}
                              {kind === 'reviews' && (
                                <>
                                  {row.moderation_status !== 'approved' && (
                                    <Button type="button" size="sm" variant="primary" onClick={() => choose(row, 'approved', 'reviews', 'Phê duyệt hiển thị đánh giá')}>Phê duyệt hiển thị</Button>
                                  )}
                                  {row.moderation_status !== 'hidden' && (
                                    <Button type="button" size="sm" variant="secondary" onClick={() => choose(row, 'hidden', 'reviews', 'Ẩn đánh giá')}>Ẩn đánh giá</Button>
                                  )}
                                </>
                              )}
                              {kind === 'appeals' && ['pending', 'in_review'].includes(row.status) && (
                                <>
                                  {row.status === 'pending' && (
                                    <Button type="button" size="sm" variant="secondary" onClick={() => choose(row, 'in_review', 'appeals', 'Nhận xử lý kháng cáo')}>Nhận xử lý</Button>
                                  )}
                                  <Button type="button" size="sm" variant="primary" onClick={() => choose(row, 'accepted', 'appeals', 'Chấp nhận kháng cáo')}>Chấp nhận kháng cáo</Button>
                                  <Button type="button" size="sm" variant="danger" onClick={() => choose(row, 'rejected', 'appeals', 'Từ chối kháng cáo')}>Từ chối kháng cáo</Button>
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
              <div className="admin-section__filter" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px' }}>
                <Button size="sm" variant="secondary" disabled={page === 1 || loading} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
                <span className="admin-api-muted" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Trang {result.meta?.page ?? page}</span>
                <Button size="sm" variant="secondary" disabled={!result.meta?.hasMore || loading} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
              </div>
            </>
          )}

          {detail && (
            <section className="admin-section" style={{ marginBlock: '18px', padding: '18px' }}>
              <h2 style={{ fontSize: '1.1rem', marginBottom: '14px' }}>Chi tiết hồ sơ</h2>
              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                {Object.entries(detail).filter(([, v]) => v == null || typeof v !== 'object').map(([key, value]) => {
                  const isDate = DATE_COLUMNS.has(key) && value;
                  return (
                    <div key={key} className="admin-api-detail-card">
                      <dt className="admin-api-detail-label">{labels[key] || key}</dt>
                      <dd className="admin-api-detail-value" title={isDate ? String(value) : undefined}>
                        {isDate ? formatDateTime(value) : text(value)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {canOpenDetail && (
                  <Button size="sm" variant="secondary" onClick={() => showHistory()}>{finance ? 'Xem bút toán' : 'Xem lịch sử thay đổi'}</Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => { detailRequest.current++; setDetail(null); setHistory(null); }}>Đóng chi tiết</Button>
              </div>
              {finance && tab === 'transactions' && detail.transaction_type === 'class_settlement'
                && detail.status === 'posted' && detail.reference_type === 'class_financial_closeout' && detail.reference_id && (
                <SettledClassEvaluation key={detail.id} requestId={detail.reference_id} />
              )}
              {history && (
                <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--color-border, #E2E8F0)' }}>
                  <h3>{finance ? 'Bút toán' : 'Lịch sử thay đổi'}</h3>
                  {history.data.map(h => (
                    <p key={h.id} className="admin-api-history-item" title={h.created_at ? String(h.created_at) : undefined}>
                      {finance
                        ? `${h.financial_account_id} (${h.financial_accounts.currency}): ${h.amount_minor}`
                        : `${formatDateTime(h.created_at)}: ${text(h.action)} — ${h.reason || 'Không có lý do'}`}
                    </p>
                  ))}
                  {!history.data.length && <p className="admin-api-muted">Chưa có bản ghi.</p>}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '10px' }}>
                    <Button size="sm" variant="secondary" disabled={history.meta.page === 1} onClick={() => showHistory(history.meta.page - 1)}>Trang trước</Button>
                    <span className="admin-api-muted" style={{ fontSize: '0.85rem' }}>Trang {history.meta.page}</span>
                    <Button size="sm" variant="secondary" disabled={!history.meta.hasMore} onClick={() => showHistory(history.meta.page + 1)}>Trang sau</Button>
                  </div>
                </div>
              )}
            </section>
          )}

          {decision && (
            <section className="admin-section" aria-labelledby="admin-decision-title" style={{ marginBlock: '18px', padding: '18px' }}>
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
                    className="admin-textarea"
                    rows={4}
                    required
                    minLength={10}
                    maxLength={500}
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                  />
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <Button type="submit" disabled={busy || reason.trim().length < 10}>{busy ? 'Đang xử lý…' : 'Xác nhận'}</Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => setDecision(null)}>Hủy</Button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  );

  return embedded ? content : <AdminShell title={screen.title}>{content}</AdminShell>;
}
