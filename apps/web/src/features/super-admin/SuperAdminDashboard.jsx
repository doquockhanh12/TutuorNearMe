import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, UserPlus, LockKeyhole, LockKeyholeOpen, LogOut, Search, RefreshCw, Settings, ClipboardList, Users } from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { AdminSettingsContent } from '../admin/AdminSettingsPage.jsx';
import { AdminLogsContent } from '../admin/AdminLogsPage.jsx';
import PasswordStrengthInput, { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';
import './super-admin.css';

const PAGE_SIZE = 10;
const AUDIT_PAGE_SIZE = 20;

const vnAuditDateTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatAuditDateTime(iso) {
  if (!iso) return 'Chưa có';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return String(iso);
  return vnAuditDateTime.format(new Date(ts));
}

const AUDIT_ACTION_LABELS = {
  CREATE_ADMIN: 'Tạo tài khoản Admin',
  LOCK_ADMIN: 'Khóa tài khoản Admin',
  UNLOCK_ADMIN: 'Mở khóa tài khoản Admin',
  UPDATE_SETTINGS: 'Cập nhật cấu hình',
  UPDATE_SYSTEM_SETTINGS: 'Cập nhật cấu hình hệ thống',
  APPROVE_TUTOR: 'Phê duyệt gia sư',
  REJECT_TUTOR: 'Từ chối gia sư',
  RESOLVE_DISPUTE: 'Xử lý tranh chấp',
  SUSPEND_USER: 'Tạm khóa tài khoản',
  UNSUSPEND_USER: 'Mở khóa tài khoản',
};

export function bpsToPercent(bps) {
  return Number(bps) / 100;
}

export function percentToBps(percent) {
  return Math.round(Number(percent) * 100);
}

function SuperAdminApiSettingsPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [unavailableNotice, setUnavailableNotice] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(null);
  const [fee, setFee] = useState('');
  const [threshold, setThreshold] = useState('');
  const [reason, setReason] = useState('');
  const [extraParams, setExtraParams] = useState([]);
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setUnavailableNotice('');
    apiClient('/api/super-admin/settings').then((res) => {
      if (!active) return;
      if (res.ok && res.data) {
        const data = res.data.settings || res.data;
        const rawBps = data.platform_fee_bps ?? data.platformFeeBps;
        const nextFee = rawBps != null
          ? String(bpsToPercent(rawBps))
          : data.platformFeePercent != null
            ? String(data.platformFeePercent)
            : '';
        const rawThreshold = data.auto_suspend_threshold ?? data.autoSuspendThreshold;
        setRevision(data.revision ?? data.version ?? 1);
        setFee(nextFee);
        setThreshold(rawThreshold != null ? String(rawThreshold) : '');
        const known = new Set([
          'platform_fee_bps',
          'platformFeeBps',
          'platformFeePercent',
          'auto_suspend_threshold',
          'autoSuspendThreshold',
          'revision',
          'version',
          'updatedAt',
          'updatedBy',
          'updated_at',
          'updated_by',
        ]);
        setExtraParams(
          Object.entries(data).filter(([k, v]) => !known.has(k) && (v == null || typeof v !== 'object'))
        );
      } else if ([404, 501, 503].includes(res.status)) {
        setUnavailableNotice('Dịch vụ cấu hình hệ thống trên máy chủ hiện chưa được kích hoạt ở môi trường này. Không có thay đổi nào được gửi lên máy chủ.');
      } else {
        setError(res.error || 'Không thể tải cấu hình hệ thống từ máy chủ.');
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [reloadVersion]);

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving || unavailableNotice) return;
    setError('');
    setNotice('');
    const platformFeePercent = Number(fee);
    const platformFeeBps = percentToBps(platformFeePercent);
    const autoSuspendThreshold = Number(threshold);
    const trimmedReason = reason.trim();
    if (
      !fee.trim() ||
      !Number.isFinite(platformFeePercent) ||
      platformFeePercent < 0 ||
      platformFeePercent > 50 ||
      !Number.isInteger(platformFeeBps) ||
      platformFeeBps < 0 ||
      platformFeeBps > 5000
    ) {
      setError('Phí nền tảng phải nằm trong khoảng 0–50% (bước tối thiểu 0,01%).');
      return;
    }
    if (!threshold.trim() || !Number.isInteger(autoSuspendThreshold) || autoSuspendThreshold < 1 || autoSuspendThreshold > 10) {
      setError('Ngưỡng cảnh cáo phải là số nguyên từ 1 đến 10.');
      return;
    }
    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      setError('Lý do thay đổi bắt buộc từ 10 đến 500 ký tự.');
      return;
    }
    setSaving(true);
    const res = await apiClient('/api/super-admin/settings', {
      method: 'PATCH',
      body: {
        platform_fee_bps: platformFeeBps,
        autoSuspendThreshold,
        ...(revision != null ? { expectedRevision: revision } : {}),
        reason: trimmedReason,
      },
    });
    if (res.ok) {
      const updated = res.data?.settings || res.data || {};
      const updatedBps = updated.platform_fee_bps ?? updated.platformFeeBps;
      if (updatedBps != null) {
        setFee(String(bpsToPercent(updatedBps)));
      } else if (updated.platformFeePercent != null) {
        setFee(String(updated.platformFeePercent));
      }
      const updatedThreshold = updated.auto_suspend_threshold ?? updated.autoSuspendThreshold;
      if (updatedThreshold != null) {
        setThreshold(String(updatedThreshold));
      }
      if (updated.revision != null || updated.version != null) {
        setRevision(updated.revision ?? updated.version);
      } else if (revision != null) {
        setRevision(revision + 1);
      }
      setReason('');
      setNotice('Đã lưu cấu hình hệ thống và ghi nhận nhật ký kiểm toán trên máy chủ.');
    } else if (res.status === 409) {
      setError('Cấu hình đã được cập nhật bởi phiên khác (xung đột phiên bản). Vui lòng tải lại trước khi lưu.');
    } else if ([404, 501, 503].includes(res.status)) {
      setUnavailableNotice('Dịch vụ cấu hình hệ thống trên máy chủ hiện chưa được kích hoạt ở môi trường này. Không có thay đổi nào được gửi lên máy chủ.');
    } else {
      setError(res.error || 'Không thể cập nhật cấu hình hệ thống.');
    }
    setSaving(false);
  };

  return (
    <div>
      <div className="sa-panel-heading">
        <div>
          <h2 id="settings-heading"><Settings size={20} /> Cài đặt hệ thống</h2>
          <p>Quản lý tham số vận hành toàn sàn và ghi nhận lý do thay đổi vào nhật ký kiểm toán bất biến.</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {revision != null && (
            <span className="sa-account">Phiên bản: rev {revision}</span>
          )}
          <button
            className="sa-refresh"
            type="button"
            disabled={loading || saving}
            onClick={() => setReloadVersion((v) => v + 1)}
          >
            <RefreshCw size={17} /> Tải lại
          </button>
        </div>
      </div>

      {loading && <p className="sa-empty" role="status">Đang tải cấu hình hệ thống…</p>}
      {unavailableNotice && (
        <p className="sa-alert" role="status">{unavailableNotice}</p>
      )}
      {notice && <p className="sa-alert sa-alert--success" role="status">{notice}</p>}
      {error && <p className="sa-alert sa-alert--error" role="alert">{error}</p>}

      {!loading && !unavailableNotice && (
        <form className="sa-register" onSubmit={handleSave} noValidate>
          <div className="sa-register-grid">
            <label>Phí nền tảng tiêu chuẩn (%) *
              <input
                type="number"
                min="0"
                max="50"
                step="0.01"
                required
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                disabled={saving}
              />
            </label>
            <label>Ngưỡng cảnh cáo tự động khóa (1–10) *
              <input
                type="number"
                min="1"
                max="10"
                step="1"
                required
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                disabled={saving}
              />
            </label>
            {extraParams.map(([key, value]) => (
              <label key={key}>{key}
                <input value={value == null ? '—' : String(value)} readOnly disabled />
              </label>
            ))}
            <div style={{ gridColumn: '1 / -1' }}>
              <label>Lý do cập nhật cấu hình (10–500 ký tự) *
                <textarea
                  rows={3}
                  minLength={10}
                  maxLength={500}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={saving}
                  placeholder="Ghi rõ căn cứ điều chỉnh tham số vận hành..."
                />
              </label>
              <small style={{ color: '#64748b' }}>
                Độ dài hiện tại: {reason.trim().length}/500 ký tự
              </small>
            </div>
          </div>
          <div className="sa-register-footer">
            <p>Mọi thay đổi được kiểm tra phiên bản đồng thời để tránh ghi đè ngoài ý muốn.</p>
            <button
              className="sa-primary"
              type="submit"
              disabled={saving || reason.trim().length < 10 || reason.trim().length > 500}
            >
              {saving ? 'Đang lưu…' : 'Lưu cấu hình hệ thống'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function SuperAdminApiLogsPanel() {
  const [logs, setLogs] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: AUDIT_PAGE_SIZE, hasMore: false, total: 0 });
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unavailableNotice, setUnavailableNotice] = useState('');
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setUnavailableNotice('');
    const params = new URLSearchParams({ page: String(page), limit: String(AUDIT_PAGE_SIZE) });
    if (search) params.set('search', search);
    if (actionFilter) params.set('action', actionFilter);
    apiClient(`/api/super-admin/audit?${params.toString()}`).then((res) => {
      if (!active) return;
      if (res.ok) {
        const rows = Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data) ? res.data : [];
        setLogs(rows);
        setMeta(res.data?.meta || { page, limit: AUDIT_PAGE_SIZE, hasMore: false, total: rows.length });
      } else if ([404, 501, 503].includes(res.status)) {
        setLogs([]);
        setUnavailableNotice('Endpoint nhật ký kiểm toán toàn sàn trên máy chủ hiện chưa được kích hoạt.');
      } else {
        setLogs([]);
        setError(res.error || 'Không thể tải nhật ký kiểm toán từ máy chủ.');
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [page, search, actionFilter, reloadVersion]);

  return (
    <div>
      <div className="sa-panel-heading">
        <div>
          <h2 id="logs-heading"><ClipboardList size={20} /> Nhật ký kiểm toán hệ thống</h2>
          <p>Theo dõi lịch sử thao tác quản trị và thay đổi cấu hình toàn sàn theo múi giờ Việt Nam.</p>
        </div>
        <button
          className="sa-refresh"
          type="button"
          disabled={loading}
          onClick={() => setReloadVersion((v) => v + 1)}
        >
          <RefreshCw size={17} /> Làm mới
        </button>
      </div>

      {unavailableNotice && (
        <p className="sa-alert" role="status">{unavailableNotice}</p>
      )}
      {error && <p className="sa-alert sa-alert--error" role="alert">{error}</p>}

      <form
        className="sa-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setSearch(searchDraft.trim());
        }}
      >
        <label className="sa-search">
          <Search size={17} />
          <input
            aria-label="Tìm kiếm nhật ký kiểm toán"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Tìm theo tác nhân, đối tượng, lý do..."
          />
        </label>
        <select
          aria-label="Lọc theo hành động"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả hành động</option>
          {Object.entries(AUDIT_ACTION_LABELS).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <button type="submit" className="sa-secondary">Tìm kiếm</button>
      </form>

      <div className="sa-table-scroll">
        <table className="sa-table">
          <thead>
            <tr>
              <th>Thời gian (VN)</th>
              <th>Tác nhân</th>
              <th>Hành động</th>
              <th>Đối tượng</th>
              <th>Lý do / Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((row) => {
              const rawTs = row.created_at || row.createdAt;
              return (
                <tr key={row.id}>
                  <td title={rawTs ? String(rawTs) : undefined}>
                    {formatAuditDateTime(rawTs)}
                  </td>
                  <td>
                    <strong>{row.actor_name || row.actorName || row.actor_user_id || 'Hệ thống'}</strong>
                  </td>
                  <td>
                    <span className="sa-status sa-status--active">
                      {AUDIT_ACTION_LABELS[row.action] || row.action}
                    </span>
                  </td>
                  <td>
                    {row.target_type || row.targetType || '—'}
                    {(row.target_id || row.targetId) ? `: ${row.target_id || row.targetId}` : ''}
                  </td>
                  <td>{row.reason || row.details || 'Không có ghi chú'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {loading && <p className="sa-empty" role="status">Đang tải nhật ký kiểm toán…</p>}
        {!loading && !error && !unavailableNotice && logs.length === 0 && (
          <p className="sa-empty">Chưa có bản ghi nhật ký kiểm toán phù hợp.</p>
        )}
      </div>

      <div className="sa-pagination">
        <span>Trang {meta.page} · Tối đa {AUDIT_PAGE_SIZE} bản ghi mỗi trang</span>
        <div>
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Trước</button>
          <button type="button" disabled={!meta.hasMore || loading} onClick={() => setPage((p) => p + 1)}>Sau</button>
        </div>
      </div>
    </div>
  );
}

export default function SuperAdminDashboard({ initialTab = 'admins' }) {
  const navigate = useNavigate();
  const { user, logout } = useDemoAuth();
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const handleTabChange = (tab) => {
    setActiveTab(tab);
    if (tab === 'admins') navigate('/super-admin');
    else if (tab === 'settings') navigate('/super-admin/settings');
    else if (tab === 'logs') navigate('/super-admin/logs');
  };

  const [admins, setAdmins] = useState([]);
  const [meta, setMeta] = useState({ page: 1, limit: PAGE_SIZE, hasMore: false, total: 0 });
  const [page, setPage] = useState(1);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [form, setForm] = useState({ email: '', fullName: '', password: '', confirmPassword: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!isApiMode()) return;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    const result = await apiClient('/api/super-admin/admins?' + params.toString());
    if (result.ok) {
      setAdmins(Array.isArray(result.data?.data) ? result.data.data : []);
      setMeta(result.data?.meta || { page, limit: PAGE_SIZE, hasMore: false, total: 0 });
      setError('');
    } else {
      setAdmins([]);
      setError(result.error || 'Không thể tải danh sách Admin.');
    }
    setLoading(false);
  }, [page, search, status]);

  useEffect(() => { void load(); }, [load]);

  const createAdmin = async (e) => {
    e.preventDefault();
    if (busy) return;
    const trimmedEmail = form.email.trim();
    const trimmedName = form.fullName.trim();
    const password = form.password;
    if (trimmedName.length < 2 || trimmedName.length > 150) {
      setError('Họ và tên phải từ 2 đến 150 ký tự.');
      return;
    }
    if (!trimmedEmail || trimmedEmail.length > 254) {
      setError('Vui lòng nhập email đăng nhập hợp lệ.');
      return;
    }
    if (password.length < 12 || password.length > 128 ||
        !/[A-Z]/.test(password) || !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
      setError('Mật khẩu phải có 12–128 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.');
      return;
    }
    if (password !== form.confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    const result = await apiClient('/api/super-admin/admins', {
      method: 'POST',
      body: { email: trimmedEmail, fullName: trimmedName, password },
    });
    if (result.ok) {
      setForm({ email: '', fullName: '', password: '', confirmPassword: '' });
      setShowPassword(false);
      setNotice('Đã tạo tài khoản Admin (không yêu cầu xác minh số điện thoại). Hãy chuyển mật khẩu ban đầu qua kênh bảo mật và yêu cầu Admin đổi mật khẩu khi đăng nhập.');
      await load();
    } else {
      setForm(v => ({ ...v, password: '', confirmPassword: '' }));
      const errCode = result.code || result.data?.code;
      if (errCode === 'ADMIN_PROVISIONING_RECONCILIATION_REQUIRED' || result.status === 503) {
        setError('Tạo tài khoản Auth hoặc ghi nhận Admin chưa được xác nhận đồng bộ (ADMIN_PROVISIONING_RECONCILIATION_REQUIRED). Không tự động gửi lại — vui lòng kiểm tra danh sách Admin và đối soát tài khoản Auth với kỹ thuật viên trước khi thử lại.');
      } else {
        setError(result.error || 'Không thể tạo tài khoản Admin.');
      }
    }
    setBusy(false);
  };

  const changeStatus = async (e) => {
    e.preventDefault();
    if (!pending || busy) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      setError('Lý do bắt buộc phải từ 10 đến 500 ký tự.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    const operation = pending.status === 'active' ? 'lock' : 'unlock';
    const result = await apiClient('/api/super-admin/admins/' + encodeURIComponent(pending.id) + '/' + operation, {
      method: 'PATCH', body: { reason: trimmedReason },
    });
    if (result.ok) {
      setNotice(operation === 'lock' ? 'Đã khóa tài khoản Admin.' : 'Đã mở khóa tài khoản Admin.');
      setPending(null);
      setReason('');
      await load();
    } else setError(result.error || 'Không thể cập nhật trạng thái Admin.');
    setBusy(false);
  };

  const signOut = async () => {
    setBusy(true);
    const response = await logout();
    if (response?.ok || response?.status === 401 || response?.status === 204) navigate('/login', { replace: true });
    else { setBusy(false); setError(response?.error || 'Đăng xuất chưa thành công.'); }
  };

  return (
    <main className="sa-layout">
      <header className="sa-header">
        <div className="sa-brand">
          <div className="sa-brand-icon">
            <TNMIcon name="login_security" size={28} />
          </div>
          <div>
            <strong>TutorNearMe</strong>
            <span>Super Admin Console</span>
          </div>
        </div>
        <button className="sa-logout" type="button" onClick={signOut} disabled={busy}>
          <LogOut size={17} /> Đăng xuất
        </button>
      </header>

      <div className="sa-main">
        <div className="sa-heading">
          <div>
            <div className="sa-eyebrow">
              {activeTab === 'admins' ? 'Quản lý quyền truy cập' : activeTab === 'settings' ? 'Cấu hình toàn sàn' : 'Kiểm toán & Truy vết'}
            </div>
            <h1>
              {activeTab === 'admins' ? 'Tài khoản Admin' : activeTab === 'settings' ? 'Cài đặt hệ thống' : 'Nhật ký hoạt động'}
            </h1>
            <p>
              {activeTab === 'admins'
                ? 'Chỉ quản lý việc tạo, khóa và mở khóa tài khoản quản trị.'
                : activeTab === 'settings'
                ? 'Thiết lập các tham số vận hành cốt lõi, biểu phí nền tảng và ngưỡng an toàn.'
                : 'Theo dõi nhật ký bất biến của các quyết định quản trị trên toàn hệ thống.'}
            </p>
          </div>
          <div className="sa-account">
            <ShieldCheck size={16} /> Super Admin <span>{user?.email || ''}</span>
          </div>
        </div>

        <nav className="sa-tabs" aria-label="Các phân hệ Super Admin">
          <button
            type="button"
            className={`sa-tab ${activeTab === 'admins' ? 'is-active' : ''}`}
            onClick={() => handleTabChange('admins')}
          >
            <Users size={18} /> Quản lý Admin
          </button>
          <button
            type="button"
            className={`sa-tab ${activeTab === 'settings' ? 'is-active' : ''}`}
            onClick={() => handleTabChange('settings')}
          >
            <Settings size={18} /> Cài đặt hệ thống
          </button>
          <button
            type="button"
            className={`sa-tab ${activeTab === 'logs' ? 'is-active' : ''}`}
            onClick={() => handleTabChange('logs')}
          >
            <ClipboardList size={18} /> Nhật ký hoạt động
          </button>
        </nav>

        {activeTab === 'admins' && (
          <>
            {notice && <p className="sa-alert sa-alert--success" role="status">{notice}</p>}
            {error && <p className="sa-alert sa-alert--error" role="alert">{error}</p>}
            {!isApiMode() && <p className="sa-alert sa-alert--error">Trang này chỉ hoạt động khi kết nối API thực.</p>}
            <section className="sa-panel" aria-labelledby="register-heading">
              <div className="sa-panel-heading">
                <div>
                  <h2 id="register-heading"><UserPlus size={20} /> Đăng ký tài khoản Admin</h2>
                  <p>Super Admin tạo trực tiếp tài khoản bằng email, họ tên và mật khẩu ban đầu — không yêu cầu xác minh số điện thoại.</p>
                </div>
              </div>
              <form className="sa-register" onSubmit={createAdmin} autoComplete="off">
                <div className="sa-register-grid">
                  <label>Họ và tên *
                    <input
                      required
                      maxLength={150}
                      minLength={2}
                      autoComplete="off"
                      value={form.fullName}
                      onChange={e => setForm(v => ({ ...v, fullName: e.target.value }))}
                      placeholder="Nguyễn Văn A"
                    />
                  </label>
                  <label>Email đăng nhập *
                    <input
                      required
                      type="email"
                      maxLength={254}
                      autoComplete="off"
                      value={form.email}
                      onChange={e => setForm(v => ({ ...v, email: e.target.value }))}
                      placeholder="admin@example.com"
                    />
                  </label>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="sa-admin-password">Mật khẩu ban đầu *</label>
                    <PasswordStrengthInput
                      id="sa-admin-password"
                      minLength={12}
                      maxLength={128}
                      value={form.password}
                      onChange={next => setForm(v => ({ ...v, password: next }))}
                      visible={showPassword}
                      onToggleVisible={() => setShowPassword(v => !v)}
                      placeholder="Nhập mật khẩu mạnh"
                      required
                    />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <label htmlFor="sa-admin-confirm">Xác nhận mật khẩu *</label>
                    <div className="sa-password-field">
                      <input
                        id="sa-admin-confirm"
                        required
                        type={showPassword ? 'text' : 'password'}
                        minLength={12}
                        maxLength={128}
                        autoComplete="new-password"
                        value={form.confirmPassword}
                        onChange={e => setForm(v => ({ ...v, confirmPassword: e.target.value }))}
                        placeholder="Nhập lại mật khẩu"
                      />
                      <PasswordEyeToggle
                        visible={showPassword}
                        onToggle={() => setShowPassword(v => !v)}
                      />
                    </div>
                  </div>
                </div>
                <div className="sa-register-footer">
                  <p>Mật khẩu từ 12 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt. Người quản trị nên đổi mật khẩu khi nhận tài khoản.</p>
                  <button className="sa-primary" type="submit" disabled={busy || !isApiMode()}>
                    <UserPlus size={17} /> {busy ? 'Đang tạo tài khoản…' : 'Tạo tài khoản Admin'}
                  </button>
                </div>
              </form>
            </section>

            <section className="sa-panel" aria-labelledby="directory-heading">
              <div className="sa-panel-heading">
                <div>
                  <h2 id="directory-heading">Danh sách Admin</h2>
                  <p>{meta.total} tài khoản phù hợp điều kiện tìm kiếm</p>
                </div>
                <button className="sa-refresh" onClick={() => void load()} disabled={loading} type="button">
                  <RefreshCw size={17} /> Làm mới
                </button>
              </div>
              <form className="sa-filters" onSubmit={e => { e.preventDefault(); setPage(1); setSearch(searchDraft.trim()); }}>
                <label className="sa-search">
                  <Search size={17} />
                  <input
                    aria-label="Tìm kiếm Admin"
                    value={searchDraft}
                    onChange={e => setSearchDraft(e.target.value)}
                    placeholder="Tìm theo tên hoặc email"
                  />
                </label>
                <select
                  aria-label="Trạng thái"
                  value={status}
                  onChange={e => { setStatus(e.target.value); setPage(1); }}
                >
                  <option value="">Mọi trạng thái</option>
                  <option value="active">Đang hoạt động</option>
                  <option value="suspended">Đã khóa</option>
                </select>
                <button type="submit" className="sa-secondary">Tìm kiếm</button>
              </form>
              <div className="sa-table-scroll">
                <table className="sa-table">
                  <thead>
                    <tr>
                      <th>Người quản trị</th>
                      <th>Trạng thái</th>
                      <th>Ngày tạo</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {admins.map(admin => (
                      <tr key={admin.id}>
                        <td>
                          <strong>{admin.full_name || admin.display_name || 'Admin'}</strong>
                          <span>{admin.email || admin.username || '—'}</span>
                        </td>
                        <td>
                          <span className={'sa-status ' + (admin.status === 'active' ? 'sa-status--active' : 'sa-status--inactive')}>
                            {admin.status === 'active' ? 'Đang hoạt động' : admin.status === 'suspended' ? 'Đã khóa' : admin.status}
                          </span>
                        </td>
                        <td>{admin.created_at ? new Date(admin.created_at).toLocaleDateString('vi-VN') : '—'}</td>
                        <td>
                          {['active', 'suspended'].includes(admin.status) && (
                            <button
                              type="button"
                              className="sa-action"
                              onClick={() => { setPending(admin); setReason(''); setError(''); }}
                              disabled={busy}
                            >
                              {admin.status === 'active' ? <><LockKeyhole size={16} /> Khóa</> : <><LockKeyholeOpen size={16} /> Mở khóa</>}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!loading && admins.length === 0 && <p className="sa-empty">Không tìm thấy tài khoản Admin phù hợp.</p>}
                {loading && <p className="sa-empty" role="status">Đang tải danh sách…</p>}
              </div>
              <div className="sa-pagination">
                <span>Trang {meta.page} · Tối đa {PAGE_SIZE} tài khoản mỗi trang</span>
                <div>
                  <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(p => p - 1)}>Trước</button>
                  <button type="button" disabled={!meta.hasMore || loading} onClick={() => setPage(p => p + 1)}>Sau</button>
                </div>
              </div>
            </section>
          </>
        )}

        {activeTab === 'settings' && (
          <section className="sa-panel" aria-labelledby="settings-heading">
            {isApiMode() ? (
              <SuperAdminApiSettingsPanel />
            ) : (
              <AdminSettingsContent />
            )}
          </section>
        )}

        {activeTab === 'logs' && (
          <section className="sa-panel" aria-labelledby="logs-heading">
            {isApiMode() ? (
              <SuperAdminApiLogsPanel />
            ) : (
              <AdminLogsContent scope="system" />
            )}
          </section>
        )}
      </div>

      {pending && (
        <div className="sa-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setPending(null); }}>
          <section className="sa-modal" role="dialog" aria-modal="true" aria-labelledby="sa-confirm-heading">
            <h2 id="sa-confirm-heading">{pending.status === 'active' ? 'Xác nhận khóa Admin' : 'Xác nhận mở khóa Admin'}</h2>
            <p>Tài khoản: <strong>{pending.full_name}</strong> ({pending.email || pending.username})</p>
            <form onSubmit={changeStatus}>
              <label>Lý do bắt buộc (10–500 ký tự)
                <textarea
                  autoFocus
                  required
                  minLength={10}
                  maxLength={500}
                  rows={4}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                />
              </label>
              <div className="sa-modal-actions">
                <button type="button" className="sa-secondary" onClick={() => setPending(null)} disabled={busy}>Hủy</button>
                <button className="sa-primary" disabled={busy || reason.trim().length < 10 || reason.trim().length > 500} type="submit">{busy ? 'Đang xử lý…' : 'Xác nhận'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
