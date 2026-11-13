import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthFrame from './AuthFrame.jsx';
import useAuth from './DemoAuthContext.jsx';
import { authErrorMessage } from './authErrors.js';
import { roleLabel } from './authV5.js';

export default function ApiRegistrationPage({ role }) {
  const { register, loginProvider } = useAuth(), navigate = useNavigate(), location = useLocation();
  const [selectedRole, setRole] = useState(role === 'tutor' || new URLSearchParams(location.search).get('role') === 'tutor' ? 'tutor' : 'learner');
  const [method, setMethod] = useState('email_password'), [identity, setIdentity] = useState('');
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async event => {
    event.preventDefault(); if (busy) return; setError('');
    if (password !== confirmation) { setError('Mật khẩu xác nhận không khớp.'); return; }
    if (password.length < 12 || password.length > 128) { setError('Mật khẩu phải dài từ 12 đến 128 ký tự.'); return; }
    setBusy(true);
    try {
      const result = await register(selectedRole, { method, ...(method === 'email_password' ? { email: identity } : { phone: identity }), password });
      if (!result.ok) { setError(authErrorMessage(result, 'signup')); return; }
      setPassword(''); setConfirmation('');
      if (result.data?.flowId) navigate(`/auth/onboarding?flow=${encodeURIComponent(result.data.flowId)}`);
      else setError('Máy chủ chưa xác nhận phiên đăng ký. Vui lòng thử lại sau.');
    } catch { setError('Email hoặc số điện thoại chính chưa hợp lệ.'); }
    finally { setBusy(false); }
  };
  const google = async () => {
    if (busy) return; setBusy(true); setError('');
    try { const result = await loginProvider('google', undefined, undefined, 'signup'); if (!result.ok) setError(authErrorMessage(result, 'signup')); }
    finally { setBusy(false); }
  };
  return <AuthFrame kind={selectedRole === 'tutor' ? 'tutor' : 'learner'}><section className="auth-card auth-card--register" aria-labelledby="auth-register-title">
    <header className="auth-card__head"><span>ĐĂNG KÝ TÀI KHOẢN</span><h2 id="auth-register-title">Tạo tài khoản {roleLabel(selectedRole).toLowerCase()}</h2><p>Xác minh email hoặc số điện thoại chính để tiếp tục.</p></header>
    <div className="auth-providers"><button type="button" onClick={google} disabled={busy}>Tiếp tục với Google</button></div>
    <p className="auth-form__foot">Facebook chỉ dành cho tài khoản đã chủ động liên kết trong Cài đặt bảo mật.</p>
    <form className="auth-form" onSubmit={submit}>
      <label className="auth-field"><span>Bạn là</span><select value={selectedRole} onChange={event => setRole(event.target.value)}><option value="learner">Người học</option><option value="tutor">Gia sư</option></select></label>
      <label className="auth-field"><span>Phương thức đăng ký</span><select value={method} onChange={event => { setMethod(event.target.value); setIdentity(''); }}><option value="email_password">Email và mật khẩu</option><option value="phone_password">Số điện thoại và mật khẩu</option></select></label>
      <label className="auth-field"><span>{method === 'email_password' ? 'Email chính' : 'Số điện thoại chính'}</span><input type={method === 'email_password' ? 'email' : 'tel'} autoComplete={method === 'email_password' ? 'email' : 'tel'} value={identity} onChange={event => setIdentity(event.target.value)} required /></label>
      <label className="auth-field"><span>Mật khẩu của vai trò này</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} required /></label>
      <label className="auth-field"><span>Xác nhận mật khẩu</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmation} onChange={event => setConfirmation(event.target.value)} required /></label>
      <p className="auth-form__foot">Username được hệ thống tạo. Họ tên pháp lý được cập nhật qua eKYC; bạn sẽ bổ sung địa điểm trước khi tạo hoặc đăng ký lớp.</p>
      {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
      <button className="auth-button auth-button--primary" disabled={busy}>{busy ? 'Đang gửi…' : 'Tiếp tục xác minh'}</button>
      <p className="auth-form__foot">Đã có tài khoản? <Link to="/login">Đăng nhập</Link></p>
    </form>
  </section></AuthFrame>;
}
