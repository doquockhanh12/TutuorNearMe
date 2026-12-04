import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  DollarSign,
  Save,
  ShieldAlert,
  ShieldCheck,
  UserRoundCheck,
  BookOpen,
  ScrollText,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ThemeSettingsCard } from '../theme/ThemeContext.jsx';
import AdminShell from './AdminShell.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { apiClient } from '../../api/client.js';
import {
  ADMINISTRATIVE_DOCUMENTS,
  POLICY_VERSIONS,
  TERMS_OF_SERVICE_ARTICLES,
} from '../../data/legalPolicyDocuments.js';

const hintStyle = { color: 'var(--color-text-secondary, #64748B)', fontSize: '0.875rem', lineHeight: 1.6 };

export default function AdminSettingsPage() {
  return <AdminSettingsPageDemo />;
}

export function AdminSettingsContent({ allowSystemConfig = true } = {}) {
  let domain = {};
  try {
    domain = useDemoDomain();
  } catch (err) {
    console.warn('AdminSettingsContent: domain context not found', err);
  }
  const { systemSettings = {}, updateSystemSettings = () => ({}), logAudit = () => {} } = domain || {};
  const [fee, setFee] = useState(String(systemSettings.platformFeePercent ?? 10));
  const [threshold, setThreshold] = useState(String(systemSettings.autoSuspendThreshold ?? 3));
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (systemSettings.platformFeePercent != null) {
      setFee(String(systemSettings.platformFeePercent));
    }
    if (systemSettings.autoSuspendThreshold != null) {
      setThreshold(String(systemSettings.autoSuspendThreshold));
    }
  }, [systemSettings.platformFeePercent, systemSettings.autoSuspendThreshold]);

  const handleSubmit = (event) => {
    event.preventDefault();
    setError('');
    setFeedback('');
    const platformFeePercent = Number(fee);
    const autoSuspendThreshold = Number(threshold);
    if (!fee.trim() || !Number.isFinite(platformFeePercent) || platformFeePercent < 0 || platformFeePercent > 50 ||
      !threshold.trim() || !Number.isInteger(autoSuspendThreshold) || autoSuspendThreshold < 1 || autoSuspendThreshold > 10) {
      setError('Phí nền tảng phải nằm trong khoảng 0–50%, số cảnh cáo phải là số nguyên từ 1 đến 10.');
      return;
    }
    const result = updateSystemSettings({ platformFeePercent, autoSuspendThreshold });
    if (result?.error) {
      setError(result.error);
      return;
    }
    logAudit({
      actorId: 'super-admin',
      actorName: 'Super Admin',
      role: 'super_admin',
      action: 'UPDATE_SYSTEM_SETTINGS',
      targetType: 'system_settings',
      details: `Cập nhật phí nền tảng tiêu chuẩn: ${platformFeePercent}%; ngưỡng cảnh cáo: ${autoSuspendThreshold}.`,
    });
    setFeedback('Đã lưu cấu hình và ghi nhận nhật ký thao tác.');
  };

  return (
    <div className="admin-page-container" style={{ maxWidth: 940, margin: '0 auto' }}>
      <div className="admin-page-header">
        <div className="admin-page-head__title-group">
          <div className="admin-header-icon-box">
            <TNMIcon name="profile_settings" size={30} />
          </div>
          <div>
            <span className="eyebrow">
              {allowSystemConfig ? 'CẤU HÌNH NỀN TẢNG' : 'TÙY CHỈNH QUẢN TRỊ'}
            </span>
            <h1 className="admin-page-title">
              {allowSystemConfig ? 'Cài đặt hệ thống' : 'Cài đặt giao diện & Vận hành'}
            </h1>
            <p className="admin-page-subtitle">
              {allowSystemConfig
                ? 'Quản lý các tham số vận hành cốt lõi cho TutorNearMe và tùy chỉnh giao diện làm việc của quản trị viên.'
                : 'Tùy chỉnh chế độ hiển thị và xem quy tắc vận hành nền tảng. Cấu hình phí nền tảng và ngưỡng cảnh cáo thuộc thẩm quyền Super Admin.'}
            </p>
          </div>
        </div>
      </div>

      {allowSystemConfig && feedback && (
        <div className="admin-feedback-banner is-success admin-feedback-banner--success" role="status">
          <CheckCircle2 size={18} />
          {feedback}
        </div>
      )}
      {allowSystemConfig && error && <p className="admin-form-error" role="alert">{error}</p>}

      <div style={{ display: 'grid', gap: '1.5rem' }}>
        <ThemeSettingsCard role="admin" />

        {allowSystemConfig && (
          <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '1.5rem' }}>
          <section className="admin-card" aria-labelledby="platform-fee-heading">
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 18 }}>
              <div className="admin-settings-icon">
                <DollarSign size={20} aria-hidden="true" />
              </div>
              <div>
                <h2 id="platform-fee-heading" style={{ margin: 0, fontSize: '1.1rem' }}>Phí nền tảng tiêu chuẩn</h2>
                <p style={{ ...hintStyle, margin: '6px 0 0' }}>Một mức phí nền tảng áp dụng chung; không có ưu đãi hay phân hạng phí cho gia sư.</p>
              </div>
            </div>
            <label htmlFor="admin-platform-fee" style={{ display: 'block', fontWeight: 600, marginBottom: 8 }}>Phí nền tảng (%)</label>
            <input
              id="admin-platform-fee"
              className="admin-input"
              type="number"
              min="0"
              max="50"
              step="0.1"
              required
              value={fee}
              onChange={(event) => setFee(event.target.value)}
              style={{ width: '100%', maxWidth: 280 }}
            />
            <p style={{ ...hintStyle, marginBottom: 0, marginTop: 8 }}>Mức phí tiêu chuẩn hiện tại: {systemSettings.platformFeePercent ?? 10}%. Thay đổi biểu phí áp dụng trong cấu hình vận hành hệ thống.</p>
          </section>

          <section className="admin-card" aria-labelledby="account-safety-heading">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
              <div className="admin-settings-icon admin-settings-icon--amber">
                <ShieldAlert size={20} aria-hidden="true" />
              </div>
              <div>
                <h2 id="account-safety-heading" style={{ margin: 0, fontSize: '1.1rem' }}>Cảnh cáo và an toàn tài khoản</h2>
                <p style={{ ...hintStyle, margin: '6px 0 0' }}>Theo dõi vi phạm và xử lý sau đăng ký, không phải bước xét duyệt tài khoản mới.</p>
              </div>
            </div>
            <label htmlFor="admin-warning-threshold" style={{ display: 'block', fontWeight: 600, marginBottom: 8 }}>Ngưỡng cảnh cáo dẫn đến khóa tự động</label>
            <input
              id="admin-warning-threshold"
              className="admin-input"
              type="number"
              min="1"
              max="10"
              step="1"
              required
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              style={{ width: '100%', maxWidth: 280 }}
            />
            <p style={{ ...hintStyle, marginBottom: 0, marginTop: 8 }}>Thông số này xác định số lần cảnh cáo tối đa trước khi tài khoản bị tạm khóa tự động; không áp dụng cho đăng ký hoặc đăng lớp mới.</p>
          </section>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="submit" variant="primary" icon={Save}>Lưu cấu hình hệ thống</Button>
            </div>
          </form>
        )}

        <section className="admin-card" aria-labelledby="product-rules-heading">
          <h2 id="product-rules-heading" style={{ fontSize: '1.1rem', margin: '0 0 16px' }}>Quy tắc vận hành đã thống nhất</h2>
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', gap: 12 }}>
              <BookOpen className="admin-rule-icon" size={21} aria-hidden="true" />
              <div>
                <strong>Đăng lớp trực tiếp</strong>
                <p style={{ ...hintStyle, margin: '4px 0 0' }}>Học viên và gia sư tạo lớp/gói dạy trực tiếp, không cần Admin duyệt trước. Admin có thể ẩn hoặc khóa nội dung khi có báo cáo, vi phạm hay rủi ro an toàn.</p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <UserRoundCheck className="admin-rule-icon" size={21} aria-hidden="true" />
              <div>
                <strong>Đăng ký và sử dụng tài khoản ngay</strong>
                <p style={{ ...hintStyle, margin: '4px 0 0' }}>Admin chỉ tiếp nhận sự cố đăng ký, xác minh CCCD, thay đổi họ tên cần đối chiếu và các trường hợp vi phạm. Xác minh danh tính là quy trình riêng, không phải phê duyệt đăng ký.</p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <ShieldCheck className="admin-rule-icon" size={21} aria-hidden="true" />
              <div>
                <strong>Địa chỉ cụ thể và lịch linh hoạt</strong>
                <p style={{ ...hintStyle, margin: '4px 0 0' }}>Không có danh mục khu vực hoặc địa bàn do Admin quản lý, không đặt thời lượng buổi học hay giờ vận hành toàn sàn. Thời gian do các bên chọn theo lớp và lịch trống thực tế.</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

const POLICIES_STORAGE_KEY = 'tnm_admin_policies_v1';

const policyStatusLabel = (status) => {
  if (status === 'active' || status === 'published') return 'Đang áp dụng';
  if (status === 'active_review') return 'Hiệu lực rà soát';
  if (status === 'draft') return 'Bản nháp';
  if (status === 'superseded') return 'Đã thay thế';
  return status || 'Đang áp dụng';
};

const policyStatusTone = (status) => {
  if (status === 'superseded') return 'neutral';
  if (status === 'draft') return 'warning';
  return 'success';
};

const supportStatusLabel = (status) => {
  if (status === 'in_progress' || status === 'in_review') return 'Đang xử lý';
  if (status === 'resolved' || status === 'accepted') return 'Hoàn tất xử lý';
  return 'Chờ tiếp nhận';
};

function loadDemoPoliciesState() {
  const defaults = {
    versions: Object.values(POLICY_VERSIONS).map((p) => ({ ...p, id: p.id || p.type })),
    supportStatuses: {},
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(POLICIES_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      versions: Array.isArray(parsed?.versions) && parsed.versions.length > 0 ? parsed.versions : defaults.versions,
      supportStatuses: parsed?.supportStatuses && typeof parsed.supportStatuses === 'object' ? parsed.supportStatuses : {},
    };
  } catch {
    return defaults;
  }
}

function persistDemoPoliciesState(next) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(POLICIES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota */
  }
}

export function AdminPoliciesView() {
  const apiMode = isApiMode();
  let authUser = null;
  try {
    authUser = useDemoAuth()?.user || null;
  } catch {
    authUser = null;
  }
  const role = String(authUser?.role || '').toLowerCase();
  const canManageVersions = role === 'super_admin';
  const canHandleSupport = role === 'admin' || role === 'super_admin';

  let domain = {};
  try {
    domain = useDemoDomain();
  } catch {
    domain = {};
  }
  const { issues = [], appeals = [], updateIssueStatus, logAudit } = domain || {};

  const [apiState, setApiState] = useState({ loading: false, notice: '', data: null, version: 0 });
  const [demoPolicies, setDemoPolicies] = useState(() => loadDemoPoliciesState());
  const [actionFeedback, setActionFeedback] = useState(null);
  const [actionError, setActionError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftForm, setDraftForm] = useState({
    title: '',
    type: 'terms_of_service',
    version: '',
    contentHash: '',
  });

  useEffect(() => {
    if (!apiMode) return;
    let active = true;
    setApiState((prev) => ({ ...prev, loading: true, notice: '' }));
    apiClient('/api/admin/policies').then((res) => {
      if (!active) return;
      if (res.ok) {
        setApiState((prev) => ({ ...prev, loading: false, data: res.data, notice: '' }));
      } else if ([404, 501, 503].includes(res.status)) {
        setApiState((prev) => ({
          ...prev,
          loading: false,
          data: null,
          notice: 'Endpoint đồng bộ chính sách quản trị trên máy chủ chưa kích hoạt; đang hiển thị danh mục phiên bản chuẩn đã phát hành.',
        }));
      } else {
        setApiState((prev) => ({
          ...prev,
          loading: false,
          data: null,
          notice: res.error || 'Chưa tải được hàng đợi hỗ trợ pháp lý từ máy chủ.',
        }));
      }
    });
    return () => {
      active = false;
    };
  }, [apiMode, apiState.version]);

  const updateDemoState = (updater) => {
    setDemoPolicies((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      persistDemoPoliciesState(next);
      return next;
    });
  };

  const policyRegistry = useMemo(() => {
    if (apiMode && Array.isArray(apiState.data?.policies) && apiState.data.policies.length > 0) {
      return apiState.data.policies;
    }
    return demoPolicies.versions;
  }, [apiMode, apiState.data, demoPolicies.versions]);

  const legalSupportQueue = useMemo(() => {
    if (apiMode && Array.isArray(apiState.data?.supportQueue)) {
      return apiState.data.supportQueue;
    }
    const overrides = demoPolicies.supportStatuses || {};
    const legalIssues = issues
      .filter((i) => !['dismissed', 'rejected'].includes(i.status) && (i.status !== 'resolved' || overrides[i.id]))
      .map((i) => ({
        id: i.id,
        source: 'issue',
        kind: 'Sự cố / Tuân thủ',
        summary: i.title || i.description || i.category,
        status: overrides[i.id] || i.status,
        createdAt: i.createdAt,
        to: `/admin/issues?issue=${encodeURIComponent(i.id)}`,
      }));
    const openAppeals = appeals
      .filter((a) => ['pending', 'in_review'].includes(a.status) || overrides[a.id])
      .map((a) => ({
        id: a.id,
        source: 'appeal',
        kind: 'Kháng cáo / Quyền lợi',
        summary: a.issueTitle || a.content || a.reason,
        status: overrides[a.id] || a.status,
        createdAt: a.createdAt,
        to: '/admin/appeals',
      }));
    return [...legalIssues, ...openAppeals];
  }, [apiMode, apiState.data, issues, appeals, demoPolicies.supportStatuses]);

  const handleCreateDraftPolicy = async (e) => {
    e.preventDefault();
    if (!canManageVersions || busyId) return;
    setActionError('');
    setActionFeedback(null);
    const title = draftForm.title.trim();
    const version = draftForm.version.trim();
    const type = draftForm.type.trim() || 'terms_of_service';
    const contentHash = draftForm.contentHash.trim() || `sha256:tnm-${type}-${Date.now().toString(36)}`;
    if (!title || !version) {
      setActionError('Vui lòng nhập tiêu đề văn bản và số phiên bản.');
      return;
    }

    const newItem = {
      id: `${type}-${version}-${Date.now().toString(36)}`,
      type,
      title,
      version,
      contentHash,
      effectiveStatus: 'draft',
    };

    if (apiMode) {
      setBusyId('create-policy');
      const res = await apiClient('/api/admin/policies', {
        method: 'POST',
        body: { title, type, version, contentHash, effectiveStatus: 'draft' },
      });
      setBusyId('');
      if (res.ok) {
        const created = res.data?.policy || res.data || newItem;
        setApiState((prev) => ({
          ...prev,
          data: {
            ...(prev.data || {}),
            policies: [created, ...(prev.data?.policies || policyRegistry)],
          },
        }));
        setDraftOpen(false);
        setDraftForm({ title: '', type: 'terms_of_service', version: '', contentHash: '' });
        setActionFeedback({ type: 'success', message: `Đã tạo bản nháp chính sách "${title}" (${version}).` });
      } else {
        setActionError(res.error || 'Không thể tạo phiên bản chính sách trên máy chủ.');
      }
      return;
    }

    updateDemoState((prev) => ({
      ...prev,
      versions: [newItem, ...prev.versions],
    }));
    logAudit?.({
      actorId: authUser?.id || 'super-admin',
      actorName: authUser?.fullName || 'Super Admin',
      role: 'super_admin',
      action: 'CREATE_POLICY_DRAFT',
      targetType: 'policy',
      targetId: newItem.id,
      details: `Tạo bản nháp chính sách "${title}" (${version}).`,
    });
    setDraftOpen(false);
    setDraftForm({ title: '', type: 'terms_of_service', version: '', contentHash: '' });
    setActionFeedback({ type: 'success', message: `Đã tạo bản nháp chính sách "${title}" (${version}).` });
  };

  const handleUpdatePolicyStatus = async (item, nextStatus) => {
    if (!canManageVersions || busyId) return;
    setActionError('');
    setActionFeedback(null);
    const targetKey = item.id || item.type;

    if (apiMode) {
      setBusyId(targetKey);
      const res = await apiClient(`/api/admin/policies/${encodeURIComponent(targetKey)}`, {
        method: 'PATCH',
        body: { effectiveStatus: nextStatus },
      });
      setBusyId('');
      if (res.ok) {
        setApiState((prev) => {
          const currentList = prev.data?.policies || policyRegistry;
          return {
            ...prev,
            data: {
              ...(prev.data || {}),
              policies: currentList.map((p) =>
                (p.id || p.type) === targetKey ? { ...p, effectiveStatus: nextStatus } : p
              ),
            },
          };
        });
        setActionFeedback({
          type: 'success',
          message: nextStatus === 'published'
            ? `Đã phát hành phiên bản "${item.version}" cho "${item.title}".`
            : `Đã đánh dấu thay thế cho phiên bản "${item.version}".`,
        });
      } else {
        setActionError(res.error || 'Không thể cập nhật trạng thái phiên bản chính sách.');
      }
      return;
    }

    updateDemoState((prev) => ({
      ...prev,
      versions: prev.versions.map((p) =>
        (p.id || p.type) === targetKey ? { ...p, effectiveStatus: nextStatus } : p
      ),
    }));
    logAudit?.({
      actorId: authUser?.id || 'super-admin',
      actorName: authUser?.fullName || 'Super Admin',
      role: 'super_admin',
      action: nextStatus === 'published' ? 'PUBLISH_POLICY_VERSION' : 'RETIRE_POLICY_VERSION',
      targetType: 'policy',
      targetId: targetKey,
      details: `${nextStatus === 'published' ? 'Phát hành' : 'Đánh dấu thay thế'} chính sách ${item.title} (${item.version}).`,
    });
    setActionFeedback({
      type: 'success',
      message: nextStatus === 'published'
        ? `Đã phát hành phiên bản "${item.version}" cho "${item.title}".`
        : `Đã đánh dấu thay thế cho phiên bản "${item.version}".`,
    });
  };

  const handleUpdateSupportStatus = async (item, nextStatus) => {
    if (!canHandleSupport || busyId) return;
    setActionError('');
    setActionFeedback(null);

    if (apiMode) {
      setBusyId(`support-${item.id}`);
      const res = await apiClient(`/api/admin/policies/support/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setBusyId('');
      if (res.ok) {
        setApiState((prev) => ({
          ...prev,
          data: {
            ...(prev.data || {}),
            supportQueue: (prev.data?.supportQueue || []).map((row) =>
              row.id === item.id ? { ...row, status: nextStatus } : row
            ),
          },
        }));
        setActionFeedback({
          type: 'success',
          message: nextStatus === 'in_progress'
            ? `Đã tiếp nhận xử lý hồ sơ ${item.id}.`
            : `Đã hoàn tất xử lý hồ sơ ${item.id}.`,
        });
      } else {
        setActionError(res.error || 'Không thể cập nhật hàng đợi hỗ trợ pháp lý trên máy chủ.');
      }
      return;
    }

    if (item.source === 'issue' && typeof updateIssueStatus === 'function') {
      updateIssueStatus(
        item.id,
        nextStatus,
        nextStatus === 'resolved'
          ? 'Đã hoàn tất xử lý yêu cầu hỗ trợ pháp lý.'
          : 'Đã tiếp nhận yêu cầu hỗ trợ pháp lý.'
      );
    }
    updateDemoState((prev) => ({
      ...prev,
      supportStatuses: { ...prev.supportStatuses, [item.id]: nextStatus },
    }));
    logAudit?.({
      actorId: authUser?.id || 'admin',
      actorName: authUser?.fullName || 'Quản trị viên',
      role: role || 'admin',
      action: nextStatus === 'resolved' ? 'RESOLVE_LEGAL_SUPPORT' : 'CLAIM_LEGAL_SUPPORT',
      targetType: item.source || 'support',
      targetId: item.id,
      details: `${nextStatus === 'resolved' ? 'Hoàn tất xử lý' : 'Tiếp nhận'} yêu cầu hỗ trợ pháp lý ${item.id}.`,
    });
    setActionFeedback({
      type: 'success',
      message: nextStatus === 'in_progress'
        ? `Đã tiếp nhận xử lý hồ sơ ${item.id}.`
        : `Đã hoàn tất xử lý hồ sơ ${item.id}.`,
    });
  };

  return (
    <div className="admin-page-container" style={{ maxWidth: 1020, margin: '0 auto' }}>
      <div className="admin-page-header">
        <div className="admin-page-head__title-group">
          <div className="admin-header-icon-box">
            <TNMIcon name="id_verified" size={30} />
          </div>
          <div>
            <span className="eyebrow">PHÁP LÝ &amp; TUÂN THỦ</span>
            <h1 className="admin-page-title">Sổ đăng ký Chính sách &amp; Hỗ trợ Pháp lý</h1>
            <p className="admin-page-subtitle">
              Theo dõi phiên bản điều khoản, bản cam kết, mã kiểm chứng tài liệu và hàng đợi tiếp nhận yêu cầu pháp lý.
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link to="/policies" className="admin-link-more">
            <ExternalLink size={15} /> Mở Trung tâm Pháp lý công khai
          </Link>
          {apiMode && (
            <Button
              variant="secondary"
              size="sm"
              disabled={apiState.loading}
              onClick={() => setApiState((prev) => ({ ...prev, version: prev.version + 1 }))}
            >
              <RefreshCw size={15} /> Tải lại
            </Button>
          )}
        </div>
      </div>

      {apiState.notice && (
        <div className="admin-info-callout" role="status" style={{ marginBottom: 16 }}>
          <ScrollText size={20} aria-hidden="true" />
          <div>
            <strong>Trạng thái kết nối máy chủ</strong>
            <p>{apiState.notice}</p>
          </div>
        </div>
      )}

      {actionFeedback && (
        <div className="admin-feedback-banner admin-feedback-banner--success" role="status">
          <CheckCircle2 size={18} />
          <span>{actionFeedback.message}</span>
        </div>
      )}
      {actionError && (
        <p className="auth-message auth-message--error" role="alert" style={{ marginBottom: 16 }}>
          {actionError}
        </p>
      )}

      <div style={{ display: 'grid', gap: 20 }}>
        <section className="admin-card" aria-labelledby="policy-versions-heading">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <h2 id="policy-versions-heading" style={{ margin: 0, fontSize: '1.05rem' }}>
              Quản lý Phiên bản Văn bản Pháp lý &amp; Cam kết ({policyRegistry.length})
            </h2>
            {canManageVersions && (
              <Button type="button" size="sm" variant="primary" onClick={() => setDraftOpen((v) => !v)}>
                {draftOpen ? 'Đóng biểu mẫu' : '+ Tạo phiên bản nháp'}
              </Button>
            )}
          </div>

          {!canManageVersions && (
            <div className="admin-info-callout" role="status" style={{ marginBottom: 12 }}>
              <ShieldCheck size={18} aria-hidden="true" />
              <div>
                <strong>Phân quyền quản lý phiên bản chính sách</strong>
                <p>
                  Việc tạo, phát hành hoặc đánh dấu thay thế phiên bản văn bản pháp lý thuộc thẩm quyền SuperAdmin. Quản trị viên xử lý các yêu cầu tại Hàng đợi Hỗ trợ Pháp lý bên dưới.
                </p>
              </div>
            </div>
          )}

          {canManageVersions && draftOpen && (
            <form onSubmit={handleCreateDraftPolicy} className="admin-api-detail-card" style={{ marginBottom: 14, gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 600 }}>
                  Tên văn bản *
                  <input
                    className="admin-input"
                    value={draftForm.title}
                    onChange={(e) => setDraftForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="Điều khoản sử dụng cập nhật"
                    required
                  />
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 600 }}>
                  Phân loại
                  <select
                    className="admin-select"
                    value={draftForm.type}
                    onChange={(e) => setDraftForm((f) => ({ ...f, type: e.target.value }))}
                  >
                    <option value="terms_of_service">Điều khoản sử dụng</option>
                    <option value="role_commitment_tutor">Cam kết Gia sư</option>
                    <option value="role_commitment_learner">Cam kết Người học</option>
                    <option value="tutor_rewards_rules">Thể lệ Tutor Rewards</option>
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 600 }}>
                  Số phiên bản *
                  <input
                    className="admin-input"
                    value={draftForm.version}
                    onChange={(e) => setDraftForm((f) => ({ ...f, version: e.target.value }))}
                    placeholder="2.1-2026-12-10"
                    required
                  />
                </label>
                <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 600 }}>
                  Mã kiểm chứng (tùy chọn)
                  <input
                    className="admin-input"
                    value={draftForm.contentHash}
                    onChange={(e) => setDraftForm((f) => ({ ...f, contentHash: e.target.value }))}
                    placeholder="sha256:..."
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <Button type="button" size="sm" variant="secondary" onClick={() => setDraftOpen(false)}>Hủy</Button>
                <Button type="submit" size="sm" variant="primary" disabled={busyId === 'create-policy'}>Lưu bản nháp</Button>
              </div>
            </form>
          )}

          <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng phiên bản chính sách">
            <table className="admin-table admin-table--api" style={{ width: '100%', minWidth: 740 }}>
              <thead>
                <tr>
                  <th>Văn bản</th>
                  <th>Phiên bản</th>
                  <th>Mã kiểm chứng (Hash)</th>
                  <th>Trạng thái hiệu lực</th>
                  {canManageVersions && <th>Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {policyRegistry.map((item) => {
                  const rowKey = item.id || item.type;
                  const status = item.effectiveStatus || 'active';
                  return (
                    <tr key={rowKey}>
                      <td>
                        <strong>{item.title}</strong>
                        <div className="admin-api-muted" style={{ fontSize: '0.78rem' }}>{item.type}</div>
                      </td>
                      <td><code>{item.version}</code></td>
                      <td><code>{item.contentHash || item.hash || '—'}</code></td>
                      <td>
                        <Badge tone={policyStatusTone(status)} dot>{policyStatusLabel(status)}</Badge>
                      </td>
                      {canManageVersions && (
                        <td className="admin-table__actions-cell">
                          <div className="admin-row-actions admin-row-actions--text">
                            {status === 'draft' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                disabled={busyId === rowKey}
                                onClick={() => handleUpdatePolicyStatus(item, 'published')}
                              >
                                Phát hành
                              </Button>
                            )}
                            {['active', 'published', 'active_review'].includes(status) && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={busyId === rowKey}
                                onClick={() => handleUpdatePolicyStatus(item, 'superseded')}
                              >
                                Đánh dấu thay thế
                              </Button>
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
        </section>

        <section className="admin-card" aria-labelledby="tos-index-heading">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <h2 id="tos-index-heading" style={{ margin: 0, fontSize: '1.05rem' }}>
              Mục lục Điều khoản sử dụng ({TERMS_OF_SERVICE_ARTICLES.length} Điều)
            </h2>
            <Link to="/policies?tab=terms" className="admin-link-more">
              Đọc toàn văn tại /policies
            </Link>
          </div>
          <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Mục lục điều khoản sử dụng">
            <table className="admin-table" style={{ width: '100%', minWidth: 540 }}>
              <thead>
                <tr>
                  <th>Điều khoản</th>
                  <th>Tiêu đề</th>
                  <th>Thẩm quyền áp dụng</th>
                </tr>
              </thead>
              <tbody>
                {TERMS_OF_SERVICE_ARTICLES.map((art) => (
                  <tr key={art.number}>
                    <td><strong>{art.number}</strong></td>
                    <td>{art.title}</td>
                    <td><span className="admin-api-muted">Toàn nền tảng</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="admin-card" aria-labelledby="admin-docs-heading">
          <h2 id="admin-docs-heading" style={{ marginTop: 0, fontSize: '1.05rem' }}>
            Bộ Biểu mẫu &amp; Cam kết chính thức ({ADMINISTRATIVE_DOCUMENTS.length} tệp .docx)
          </h2>
          <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Danh sách biểu mẫu chính thức">
            <table className="admin-table" style={{ width: '100%', minWidth: 640 }}>
              <thead>
                <tr>
                  <th>Tên biểu mẫu / cam kết</th>
                  <th>Đối tượng</th>
                  <th>Tải xuống</th>
                </tr>
              </thead>
              <tbody>
                {ADMINISTRATIVE_DOCUMENTS.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <strong>{doc.title}</strong>
                      {doc.subtitle && <div className="admin-api-muted" style={{ fontSize: '0.78rem' }}>{doc.subtitle}</div>}
                    </td>
                    <td><span className="admin-category-tag">{doc.audience || doc.role || 'Chung'}</span></td>
                    <td>
                      <a href={doc.fileUrl} download={doc.downloadName} className="admin-link-more">
                        <Download size={14} aria-hidden="true" /> Tải .docx
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="admin-card" aria-labelledby="legal-queue-heading">
          <h2 id="legal-queue-heading" style={{ marginTop: 0, fontSize: '1.05rem' }}>
            Hàng đợi Hỗ trợ Pháp lý &amp; Quyền lợi ({legalSupportQueue.length})
          </h2>
          {apiMode && apiState.loading ? (
            <p role="status">Đang tải hàng đợi hỗ trợ pháp lý…</p>
          ) : legalSupportQueue.length === 0 ? (
            <p className="admin-empty-text">Hiện không có hồ sơ hỗ trợ pháp lý đang mở.</p>
          ) : (
            <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng hàng đợi hỗ trợ pháp lý">
              <table className="admin-table admin-table--api" style={{ width: '100%', minWidth: 740 }}>
                <thead>
                  <tr>
                    <th>Mã hồ sơ</th>
                    <th>Phân loại</th>
                    <th>Nội dung</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {legalSupportQueue.map((item) => (
                    <tr key={`${item.kind}-${item.id}`}>
                      <td><strong>{item.id}</strong></td>
                      <td><Badge tone="warning">{item.kind}</Badge></td>
                      <td>{item.summary}</td>
                      <td>
                        <Badge tone={item.status === 'resolved' ? 'success' : item.status === 'in_progress' || item.status === 'in_review' ? 'info' : 'warning'}>
                          {supportStatusLabel(item.status)}
                        </Badge>
                      </td>
                      <td className="admin-table__actions-cell">
                        <div className="admin-row-actions admin-row-actions--text">
                          {canHandleSupport && item.status !== 'in_progress' && item.status !== 'resolved' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={busyId === `support-${item.id}`}
                              onClick={() => handleUpdateSupportStatus(item, 'in_progress')}
                            >
                              Tiếp nhận
                            </Button>
                          )}
                          {canHandleSupport && item.status !== 'resolved' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={busyId === `support-${item.id}`}
                              onClick={() => handleUpdateSupportStatus(item, 'resolved')}
                            >
                              Hoàn tất xử lý
                            </Button>
                          )}
                          {item.to && (
                            <Link className="admin-link-more" to={item.to}>Mở hồ sơ</Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function AdminPoliciesPage() {
  return (
    <AdminShell title="Pháp lý & Chính sách">
      <AdminPoliciesView />
    </AdminShell>
  );
}

export function AdminSettingsPageDemo() {
  const [tab, setTab] = useState('settings');

  return (
    <AdminShell title={tab === 'policies' ? 'Pháp lý & Chính sách' : 'Cài đặt'}>
      <div className="admin-page-container" style={{ maxWidth: 1020, margin: '0 auto', paddingBottom: 0 }}>
        <div className="admin-tabs" role="tablist" aria-label="Phân mục cài đặt quản trị" style={{ marginBottom: 16 }}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            className={`admin-tab ${tab === 'settings' ? 'is-active' : ''}`}
            onClick={() => setTab('settings')}
          >
            Tùy chỉnh vận hành
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'policies'}
            className={`admin-tab ${tab === 'policies' ? 'is-active' : ''}`}
            onClick={() => setTab('policies')}
          >
            Pháp lý &amp; Chính sách
          </button>
        </div>
      </div>
      {tab === 'policies' ? (
        <AdminPoliciesView />
      ) : (
        <AdminSettingsContent allowSystemConfig={false} />
      )}
    </AdminShell>
  );
}

const endpoint = '/api/super-admin/settings';

function settingsFrom(response) {
  const settings = response.data;
  if (!response.ok || !Number.isInteger(settings?.platformFeeBps) ||
      settings.platformFeeBps < 0 || settings.platformFeeBps > 10000 ||
      typeof settings.revision !== 'string' || !settings.revision) return null;
  return settings;
}

export function SuperAdminSettingsContent() {
  const [settings, setSettings] = useState(null);
  const [fee, setFee] = useState('');
  const [reason, setReason] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [loading, setLoading] = useState(isApiMode);
  const [saving, setSaving] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!isApiMode()) return;
    const request = new AbortController();
    apiClient(endpoint, { signal: request.signal }).then(response => {
      if (request.signal.aborted) return;
      const value = settingsFrom(response);
      setSettings(value);
      setLoading(false);
      if (!value) {
        setError('Không thể tải cấu hình hệ thống. Hãy thử lại.');
        return;
      }
      setFee(String(value.platformFeeBps / 100));
      setStale(false);
    });
    return () => request.abort();
  }, [loadVersion]);

  function reload() {
    setLoading(true);
    setError('');
    setNotice('');
    setLoadVersion(value => value + 1);
  }

  async function submit(event) {
    event.preventDefault();
    if (!settings || loading || saving || stale) return;
    const decimal = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(fee.trim());
    const platformFeeBps = decimal ? Number(decimal[1]) * 100 + Number((decimal[2] ?? '').padEnd(2, '0')) : NaN;
    const explanation = reason.trim();
    setNotice('');
    if (!Number.isInteger(platformFeeBps) || platformFeeBps > 10000 || explanation.length < 10 || explanation.length > 500) {
      setError('Nhập phí từ 0 đến 100% với tối đa hai chữ số thập phân và lý do từ 10 đến 500 ký tự.');
      return;
    }

    setSaving(true);
    setError('');
    const response = await apiClient(endpoint, {
      method: 'PATCH',
      body: { platformFeeBps, revision: settings.revision, reason: explanation },
    });
    setSaving(false);
    const value = settingsFrom(response);
    if (!value) {
      if (response.status === 409) {
        setStale(true);
        setError('Cấu hình đã thay đổi. Hãy tải lại cấu hình trước khi lưu.');
      } else {
        setError('Chưa xác nhận được thay đổi. Hãy tải lại cấu hình để kiểm tra giá trị hiện tại.');
      }
      return;
    }
    setSettings(value);
    setFee(String(value.platformFeeBps / 100));
    setReason('');
    setNotice('Đã lưu cấu hình');
  }

  return <>
    <div className="sa-panel-heading">
      <div>
        <h2 id="settings-heading"><DollarSign size={20} aria-hidden="true" /> Phí nền tảng tiêu chuẩn</h2>
        <p>Biểu phí mới áp dụng khi chốt điều kiện thương mại mới. Lớp đã chốt giữ mức phí trong hợp đồng.</p>
      </div>
      {isApiMode() && <button type="button" className="sa-refresh" onClick={reload} disabled={loading || saving}>
        <RefreshCw size={17} aria-hidden="true" /> Tải lại cấu hình
      </button>}
    </div>
    {!isApiMode() && <p role="status">Cần kết nối API để đọc hoặc cập nhật cấu hình.</p>}
    {loading && <p role="status">Đang tải cấu hình…</p>}
    {error && <p className="sa-alert sa-alert--error" role="alert">{error}</p>}
    {notice && <p className="sa-alert sa-alert--success" role="status">{notice}</p>}
    {settings && <form className="sa-register" onSubmit={submit}>
      <p className="sa-setting-current">Mức phí hiện tại <strong>{(settings.platformFeeBps / 100).toLocaleString('vi-VN')}%</strong></p>
      <div className="sa-register-grid">
        <label>Phí nền tảng (%)
          <input type="number" min="0" max="100" step="0.01" required disabled={loading || saving}
            value={fee} onChange={event => setFee(event.target.value)} />
        </label>
        <label>Lý do thay đổi
          <textarea rows={2} minLength={10} maxLength={500} required disabled={loading || saving}
            value={reason} onChange={event => setReason(event.target.value)} />
        </label>
      </div>
      <div className="sa-register-footer">
        <button className="sa-primary" type="submit" disabled={loading || saving || stale}>
          <Save size={17} aria-hidden="true" /> {saving ? 'Đang lưu…' : 'Lưu cấu hình'}
        </button>
      </div>
    </form>}
    <section className="sa-policy" aria-labelledby="account-safety-heading">
      <div className="sa-panel-heading"><div>
        <h2 id="account-safety-heading"><ShieldAlert size={20} aria-hidden="true" /> Cảnh cáo và an toàn tài khoản</h2>
        <p>Chính sách hiện hành chỉ cho xem tại đây. Thay đổi ngưỡng cần được phê duyệt.</p>
      </div></div>
      <ul>
        <li>Đi trễ của Tutor. Cảnh cáo khi có ít nhất 3 buổi vi phạm trong 5 ngày cùng lớp. Thêm cảnh cáo cuối lớp nếu số buổi trễ vượt 30% số buổi đủ điều kiện đánh giá.</li>
        <li>Vi phạm vắng mặt. Cảnh cáo ở lần 3. Quyết định khóa xét khi có từ 5 buổi báo muộn không được đồng ý hoặc vắng không báo trước đã xác minh trong cùng lớp.</li>
        <li>Hủy ngang. Cảnh cáo ở lần 5 và quyết định khóa ở lần 6 trong cửa sổ một tháng, sau khi xét miễn trừ.</li>
      </ul>
    </section>
  </>;
}
