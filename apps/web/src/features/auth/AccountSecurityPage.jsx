import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiClient, contextSnapshot } from '../../api/client.js';
import { snapshotCurrent } from '../../api/session-context.js';
import { isApiMode } from '../../api/mode.js';
import useAuth from './DemoAuthContext.jsx';
import AuthFrame from './AuthFrame.jsx';
import { authErrorMessage } from './authErrors.js';
import { defaultDestination } from './authUtils.js';
import { roleLabel } from './authV5.js';

const methodLabel = { email_password: 'Email và mật khẩu', phone_password: 'Số điện thoại và mật khẩu', google: 'Google', facebook: 'Facebook' };
export default function AccountSecurityPage() {
  if (!isApiMode()) return <p>Quản lý bảo mật tài khoản dùng phiên API thật. <Link to="/login">Đăng nhập</Link></p>;
  return <LiveAccountSecurity />;
}
function LiveAccountSecurity() {
  const auth = useAuth(), navigate = useNavigate(), [query] = useSearchParams();
  const [model, setModel] = useState(null), [accounts, setAccounts] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [currentPassword, setCurrentPassword] = useState(''), [newPassword, setNewPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [targetPassword, setTargetPassword] = useState(''), [targetAccount, setTargetAccount] = useState('');
  const [newRole, setNewRole] = useState('learner'), [initialMethod, setInitialMethod] = useState('email_password');
  const [contactKind, setContactKind] = useState('email'), [contactValue, setContactValue] = useState('');
  const [primaryKind, setPrimaryKind] = useState('email'), [primaryValue, setPrimaryValue] = useState(''), [primaryFlow, setPrimaryFlow] = useState(null), [otp, setOtp] = useState('');
  const load = async () => {
    const snapshot = contextSnapshot();
    const [methods, choices] = await Promise.all([apiClient('/api/auth/methods'), apiClient('/api/auth/accounts')]);
    if (!snapshotCurrent(snapshot)) return;
    const failed = [methods, choices].find(result => !result.ok);
    if (failed) { setError(authErrorMessage(failed, 'session')); return; }
    setModel(methods.data); setAccounts(choices.data.accounts || []);
  };
  useEffect(() => { let active = true; if (active) load(); return () => { active = false; }; }, [auth.user?.id, auth.user?.context]);
  useEffect(() => {
    const flowId = query.get('consent'); if (!flowId) return;
    let active = true;
    auth.readFlow(flowId).then(result => { if (active) { if (result.ok) setPrimaryFlow(result.data); else setError(authErrorMessage(result, 'session')); } });
    return () => { active = false; };
  }, [query.get('consent')]);
  const run = async (operation, { reload = true, success = '', routeFlow = true } = {}) => {
    if (busy) return; setBusy(true); setError(''); setNotice('');
    try {
      const result = await operation();
      if (!result?.ok) { setError(authErrorMessage(result || { status: 0 }, 'session')); return result; }
      if (result.redirecting) return result;
      if (result.data?.state === 'authenticated' && !result.user) {
        const refreshed = await auth.refreshUser();
        if (!refreshed.ok) { setError(authErrorMessage(refreshed, 'session')); return refreshed; }
      }
      if (result.user) navigate(defaultDestination(result.user.role), { replace: true });
      else if (routeFlow && result.data?.flowId && !/^primary/.test(result.data.kind || '') && result.data.state !== 'waiting_role_consents') {
        navigate(`/auth/onboarding?flow=${encodeURIComponent(result.data.flowId)}`);
      }
      if (reload || result.data?.state === 'authenticated') await load(); if (success) setNotice(success); return result;
    } catch { setError(authErrorMessage({ status: 0, code: 'NETWORK_ERROR' }, 'session')); }
    finally { setBusy(false); }
  };
  const mutate = (path, body, method = 'POST') => apiClient(`/api/auth/${path}`, { method, body: { ...body, operationId: crypto.randomUUID() } });
  const link = method => ['google','facebook'].includes(method)
    ? run(() => auth.loginProvider(method, { currentPassword }, undefined, 'link'), { reload: false })
    : run(() => mutate(`methods/${method}/link`, { ...(currentPassword ? { currentPassword } : {}), ...(newPassword ? { password: newPassword } : {}) }), { reload: false });
  const passwordChange = async event => {
    event.preventDefault(); if (busy) return;
    if (newPassword !== confirmation) { setError('Mật khẩu xác nhận không khớp.'); return; }
    if (newPassword.length < 12 || newPassword.length > 128) { setError('Mật khẩu phải dài từ 12 đến 128 ký tự.'); return; }
    setBusy(true); setError('');
    try {
      const result = await auth.changePassword(currentPassword, newPassword);
      if (!result.ok) setError(authErrorMessage(result, 'reset'));
      else { setCurrentPassword(''); setNewPassword(''); setConfirmation(''); navigate('/login', { replace: true }); }
    } finally { setBusy(false); }
  };
  const changePrimary = async event => {
    event.preventDefault();
    const result = await run(() => mutate('primary/start', { kind: primaryKind, value: primaryValue.trim(), ...(currentPassword ? { currentPassword } : {}) }), { reload: false, routeFlow: false });
    if (result?.ok) setPrimaryFlow(result.data);
  };
  const primaryAction = async verify => {
    const result = await run(() => mutate(`primary/${verify ? 'verify' : 'consent'}`, { flowId: primaryFlow.flowId,
      ...(verify ? { otp } : currentPassword ? { currentPassword } : {}) }), { reload: false, routeFlow: false });
    if (result?.ok) {
      const status = await auth.readFlow(primaryFlow.flowId);
      if (status.ok) setPrimaryFlow({ ...status.data, flowId: primaryFlow.flowId });
      if (verify) {
        setNotice(result.data?.state === 'primary_updated' ? 'Máy chủ đã xác nhận thay đổi thông tin chính. Hãy đăng nhập lại nếu phiên yêu cầu.' : 'Đã xác minh bước hiện tại. Hãy tiếp tục xác minh thông tin chính mới.');
        setOtp('');
      }
    }
  };
  return <AuthFrame kind={auth.user?.role === 'tutor' ? 'tutor' : 'learner'}><section className="auth-card auth-card--register" aria-labelledby="account-security-title">
    <header className="auth-card__head"><span>CÀI ĐẶT TÀI KHOẢN</span><h2 id="account-security-title">Bảo mật — {roleLabel(auth.user?.role)}</h2><p>Mật khẩu, phương thức và phiên đăng nhập chỉ áp dụng cho đúng tài khoản đang mở.</p></header>
    <p><Link to={defaultDestination(auth.user?.role)}>Quay lại tài khoản</Link></p>
    {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}{notice && <p className="auth-message" role="status">{notice}</p>}
    {!model ? <p role="status">Đang tải cài đặt từ máy chủ…</p> : <>
      <section className="auth-form"><h3>Phương thức đăng nhập</h3><p>Email chính: {model.primary?.email || 'Chưa có'} · SĐT chính: {model.primary?.phone || 'Chưa có'}</p>
        <label className="auth-field"><span>Mật khẩu hiện tại để xác nhận thao tác</span><input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} /></label>
        <label className="auth-field"><span>Mật khẩu mới khi liên kết email/SĐT cho tài khoản chưa có mật khẩu</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={event => setNewPassword(event.target.value)} /></label>
        {(model.methods || []).map(method => <div key={method.method}><strong>{methodLabel[method.method] || method.method}</strong> — {method.enabled ? 'Đã liên kết' : 'Chưa liên kết'}{' '}
          {method.enabled ? <button type="button" disabled={busy || method.canRevoke === false} onClick={() => run(() => mutate(`methods/${method.method}`, {}, 'DELETE'))}>Gỡ liên kết</button>
            : <button type="button" disabled={busy || method.canLink === false} onClick={() => link(method.method)}>Liên kết và xác minh</button>}
          {method.method === 'google' && method.enabled && method.canLink !== false && <button type="button" disabled={busy} onClick={() => link('google')}>Liên kết thêm Google</button>}
        </div>)}
      </section>
      <form className="auth-form" onSubmit={passwordChange}><h3>Đổi mật khẩu vai trò hiện tại</h3><p>Thao tác sẽ thu hồi các phiên của tài khoản này; không đổi mật khẩu vai trò còn lại.</p>
        <label className="auth-field"><span>Xác nhận mật khẩu mới</span><input type="password" autoComplete="new-password" value={confirmation} minLength={12} maxLength={128} onChange={event => setConfirmation(event.target.value)} required /></label>
        <button className="auth-button auth-button--primary" disabled={busy || !currentPassword || !newPassword}>Đổi mật khẩu</button>
      </form>
      {['learner','tutor'].includes(auth.user?.role) && <>
        <form className="auth-form" onSubmit={event => { event.preventDefault(); run(() => auth.switchAccount(targetAccount, targetPassword), { reload: false }); }}><h3>Chuyển tài khoản</h3>
          <label className="auth-field"><span>Tài khoản có grant tương ứng</span><select value={targetAccount} onChange={event => setTargetAccount(event.target.value)} required><option value="">Chọn tài khoản</option>{accounts.filter(account => account.id !== auth.user.id).map(account => <option key={account.id} value={account.id}>{roleLabel(account.role)}</option>)}</select></label>
          <label className="auth-field"><span>Mật khẩu của tài khoản đích (nếu đăng nhập bằng mật khẩu)</span><input type="password" autoComplete="current-password" value={targetPassword} onChange={event => setTargetPassword(event.target.value)} /></label>
          <button className="auth-button" disabled={busy || !targetAccount}>Xác thực và chuyển</button>
        </form>
        <form className="auth-form" onSubmit={event => { event.preventDefault(); run(() => auth.createAccount({ role: newRole, initialLoginMethod: initialMethod,
          ...(currentPassword ? { currentPassword } : {}), ...(newPassword ? { password: newPassword } : {}) })); }}><h3>Tạo vai trò thứ hai</h3><p>Cần số điện thoại chính đã xác minh; dữ liệu và phương thức đăng nhập không tự sao chép.</p>
          <label className="auth-field"><span>Vai trò</span><select value={newRole} onChange={event => setNewRole(event.target.value)}><option value="learner">Người học</option><option value="tutor">Gia sư</option></select></label>
          <label className="auth-field"><span>Phương thức đầu tiên</span><select value={initialMethod} onChange={event => setInitialMethod(event.target.value)}>{Object.entries(methodLabel).filter(([method]) => method !== 'facebook').map(([method,label]) => <option key={method} value={method}>{label}</option>)}</select></label>
          <button className="auth-button" disabled={busy || newRole === auth.user.role}>Xác nhận tạo tài khoản riêng</button>
        </form>
      </>}
      <section className="auth-form"><h3>Thông tin liên hệ phụ</h3><p>Thông tin phụ không được dùng đăng nhập hoặc khôi phục mật khẩu.</p>
        {(model.secondary || []).map(contact => <div key={contact.id}>{contact.value} <button type="button" disabled={busy} onClick={() => run(() => mutate('contacts', { id: contact.id }, 'DELETE'))}>Xóa</button></div>)}
        <form onSubmit={event => { event.preventDefault(); run(() => mutate('contacts', { kind: contactKind, value: contactValue.trim() }), { success: 'Đã lưu thông tin phụ.' }); }}>
          <label className="auth-field"><span>Loại liên hệ phụ</span><select value={contactKind} onChange={event => setContactKind(event.target.value)}><option value="email">Email</option><option value="phone">SĐT</option></select></label>
          <label className="auth-field"><span>Giá trị</span><input value={contactValue} onChange={event => setContactValue(event.target.value)} required /></label><button className="auth-button" disabled={busy}>Thêm liên hệ phụ</button>
        </form>
      </section>
      <form className="auth-form" onSubmit={changePrimary}><h3>Thay đổi thông tin đăng nhập chính</h3><p>Thông tin chính thuộc UID chung. Mỗi vai trò đang phụ thuộc cần xác nhận riêng trước khi thay đổi.</p>
        <label className="auth-field"><span>Loại</span><select value={primaryKind} onChange={event => setPrimaryKind(event.target.value)}><option value="email">Email chính</option><option value="phone">Số điện thoại chính</option></select></label>
        <label className="auth-field"><span>Thông tin chính mới</span><input value={primaryValue} onChange={event => setPrimaryValue(event.target.value)} required /></label>
        <button className="auth-button" disabled={busy}>Bắt đầu xác minh thay đổi</button>
      </form>
      {primaryFlow && <section className="auth-form"><h3>Xác nhận thay đổi đang chờ</h3><p>Trạng thái: {primaryFlow.state}</p>
        {(primaryFlow.requiredAccounts || []).map(account => <p key={account.id}>Cần xác nhận tại {roleLabel(account.role)}.</p>)}
        <p>Khi cần đổi vai trò, mở lại trang này với liên kết: <Link to={`/account/security?consent=${encodeURIComponent(primaryFlow.flowId)}`}>Phiên thay đổi đang chờ</Link>.</p>
        {primaryFlow.nextStep === 'role_consents' && <button type="button" disabled={busy} onClick={() => primaryAction(false)}>Tôi xác nhận cho vai trò hiện tại</button>}
        {primaryFlow.nextStep === 'phone_verification' && <><label className="auth-field"><span>{primaryFlow.verificationTarget === 'current_phone' ? 'Mã xác minh SĐT chính hiện tại' : 'Mã xác minh SĐT chính mới'}</span><input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={event => setOtp(event.target.value)} /></label><button type="button" disabled={busy || !otp} onClick={() => primaryAction(true)}>Xác minh mã</button></>}
        {primaryFlow.nextStep === 'email_verification' && <p>Mở liên kết xác minh được gửi đến email chính mới.</p>}
      </section>}
      <section className="auth-form"><h3>Phiên đăng nhập</h3><button className="auth-button" type="button" disabled={busy} onClick={() => run(async () => { const result = await auth.logoutAll(); if (result.ok) navigate('/login', { replace: true }); return result; }, { reload: false })}>Đăng xuất tất cả phiên của vai trò này</button></section>
    </>}
  </section></AuthFrame>;
}
