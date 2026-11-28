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
              <div className="sa-panel-heading">
                <div>
                  <h2 id="settings-heading">Cài đặt hệ thống (API)</h2>
                  <p>
                    Tham số vận hành và biểu phí được quản lý qua cấu hình máy chủ được duyệt. Chế độ Super Admin chỉ thực hiện tạo, khóa và mở khóa tài khoản Admin; không áp dụng dữ liệu cài đặt demo.
                  </p>
                </div>
              </div>
            ) : (
              <AdminSettingsContent />
            )}
          </section>
        )}

        {activeTab === 'logs' && (
          <section className="sa-panel" aria-labelledby="logs-heading">
            {isApiMode() ? (
              <div className="sa-panel-heading">
                <div>
                  <h2 id="logs-heading">Nhật ký hoạt động (API)</h2>
                  <p>
                    Truy vấn nhật ký quản trị (/api/admin/audit) thuộc quyền Admin. Vai trò Super Admin giới hạn phạm vi quản lý danh bạ Admin qua /api/super-admin/admins nhằm tách biệt quyền hạn kiểm toán.
                  </p>
                </div>
              </div>
            ) : (
              <AdminLogsContent />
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
