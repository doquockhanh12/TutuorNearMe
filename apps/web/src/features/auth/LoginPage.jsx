import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthFrame from './AuthFrame.jsx';
import { isApiMode } from '../../api/mode.js';
import AuthProviderButtons from './AuthProviderButtons.jsx';
import PhoneAuthModal from './PhoneAuthModal.jsx';
import useDemoAuth, { INVALID_CREDENTIALS_ERROR } from './DemoAuthContext.jsx';
import { authPath, registrationPathFor } from './authUtils.js';
import { authSuccessTarget } from './AuthNavigation.jsx';
import { authErrorMessage } from './authErrors.js';
import { identityPayload, loginIdentityPayload, roleLabel } from './authV5.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';

import './login-motion.css';

function LoginFieldTick() {
  return <span className="login-field-tick" aria-hidden="true"><svg viewBox="0 0 28 28" fill="none"><path pathLength="1" d="m6 14 5.5 5.5L22 8.5"/></svg></span>;
}

export default function LoginPage() {
  const { user, login, loginProvider, forgotPassword } = useDemoAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [motionPhase, setMotionPhase] = useState('idle');
  const [retryPassword, setRetryPassword] = useState(false);
  const cardRef = useRef(null);
  const shakeRef = useRef(null);
  const [destination, setDestination] = useState(null);
  useEffect(() => () => shakeRef.current?.cancel(), []);
  useEffect(() => {
    if (!destination) return;
    if (!user) {
      setDestination(null);
      setMotionPhase('idle');
      return;
    }
    const timer = setTimeout(() => navigate(destination, { replace: true }), 1010);
    return () => clearTimeout(timer);
  }, [destination, navigate, user]);
  const rejectMotion = () => {
    setMotionPhase('rejected');
    setPassword('');
    setShowPassword(false);
    setRetryPassword(true);
    setError('Tài khoản hoặc mật khẩu đã sai.');
    const card = cardRef.current;
    shakeRef.current?.cancel();
    if (card?.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shakeRef.current = card.animate([
        { transform: 'none', offset: 0 }, { transform: 'translateX(-9px) rotate(-.6deg)', offset: .15 },
        { transform: 'translateX(8px) rotate(.5deg)', offset: .30 }, { transform: 'translateX(-6px)', offset: .45 },
        { transform: 'translateX(4px)', offset: .60 }, { transform: 'translateX(-2px)', offset: .75 },
        { transform: 'none', offset: 1 },
      ], { duration: 500, easing: 'cubic-bezier(.36,.07,.19,.97)' });
    }
  };
  const [selectedRole, setSelectedRole] = useState('');
  const [availableAccounts, setAvailableAccounts] = useState([]);

  const recoverPassword = async () => {
    if (recovering || signingIn || destination) return;
    setError('');
    setRecoveryMessage('');
    if (!isApiMode()) {
      const id = identity.trim();
      navigate(id ? `/reset-password?identity=${encodeURIComponent(id)}` : '/reset-password');
      return;
    }
    let credential;
    try {
      credential = identityPayload(identity);
    } catch {
      setError('Nhập email hoặc số điện thoại chính trước khi khôi phục.');
      return;
    }
    if (!selectedRole) {
      setError('Chọn vai trò cần khôi phục mật khẩu.');
      return;
    }
    setRecovering(true);
    try {
      const result = await forgotPassword(identity.trim(), selectedRole);
      if (result.ok) {
        if (credential.phone && result.data?.flowId) {
          navigate(`/reset-password?flow=${encodeURIComponent(result.data.flowId)}`);
        } else {
          setRecoveryMessage('Nếu tài khoản đủ điều kiện, hướng dẫn khôi phục sẽ được gửi đến thông tin liên hệ chính. Vui lòng kiểm tra cả thư rác và đợi trước khi yêu cầu lại.');
        }
      } else {
        setError(authErrorMessage(result, 'forgot'));
      }
    } finally {
      setRecovering(false);
    }
  };

  const redirect = new URLSearchParams(location.search).get('redirect');
  const fromRegister = new URLSearchParams(location.search).get('from') === 'register' || location.state?.fromEntry === 'register';
  const postLoginTarget = (role) => {
    if (role === 'super_admin' || role === 'admin') return authSuccessTarget(location.search, role);
    return authPath(fromRegister ? '/auth/select-role?from=register' : '/auth/select-role', redirect);
  };

  const submit = async (e, role = selectedRole) => {
    e.preventDefault();
    if (signingIn || destination) return;
    setError('');
    setRecoveryMessage('');
    setMotionPhase('idle');
    setRetryPassword(false);
    if (!identity.trim() || !password) {
      setError('Nhập tên đăng nhập, email hoặc số điện thoại chính và mật khẩu.');
      return;
    }
    if (isApiMode()) {
      try { loginIdentityPayload(identity); }
      catch { setError('Vui lòng kiểm tra tên đăng nhập, email hoặc số điện thoại chính.'); return; }
    }
    setSigningIn(true);
    try {
      const result = await login(identity, password, remember, role || undefined);
      if (result.error || result.ok === false) {
        const invalidCredentials = isApiMode()
          ? result.code === 'AUTH_INVALID_CREDENTIALS'
          : result.error === INVALID_CREDENTIALS_ERROR;
        if (invalidCredentials) rejectMotion();
        else setError(isApiMode() ? authErrorMessage(result, 'login') : result.error);
        return;
      }
      if (result.data?.state === 'account_selection_required') {
        setPassword('');
        const query = new URLSearchParams({ flow: result.data.flowId });
        if (fromRegister) query.set('from', 'register');
        navigate(authPath(`/auth/select-role?${query}`, redirect), { replace: true });
        return;
      }
      setPassword('');
      if (result.user) {
        const target = postLoginTarget(result.user.role);
        // The isolated Super Admin router deliberately does not mount LoginPage.
        if (result.user.role === 'super_admin' || matchMedia('(prefers-reduced-motion: reduce)').matches) {
          navigate(target, { replace: true });
        } else {
          setMotionPhase('accepted');
          setDestination(target);
        }
      } else if (result.data?.flowId) {
        navigate(`/auth/onboarding?flow=${encodeURIComponent(result.data.flowId)}`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const provider = async (name) => {
    if (signingIn || destination) return;
    setSigningIn(true);
    setError('');
    try {
      const result = await loginProvider(name, { redirect, fromRegister }, remember);
      if (result.error || result.ok === false) {
        setError(isApiMode() ? authErrorMessage(result, 'login') : result.error);
        return;
      }
      if (isApiMode()) return;
      if (result.user) navigate(postLoginTarget(result.user.role), { replace: true });
      else if (redirect?.startsWith('/admin/')) setError('Admin không có đăng ký công khai. Hãy dùng tài khoản demo admin.');
      else navigate(authPath(registrationPathFor(redirect), redirect), { state: { provider: name, prefill: result.payload } });
    } finally {
      setSigningIn(false);
    }
  };

  const phoneVerified = ({ phone, phoneVerified }) => {
    setPhoneOpen(false);
    const result = loginProvider('phone', phone, remember);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.user) navigate(postLoginTarget(result.user.role), { replace: true });
    else if (redirect?.startsWith('/admin/')) setError('Admin không có đăng ký công khai. Hãy dùng tài khoản demo admin.');
    else navigate(authPath(registrationPathFor(redirect), redirect), { state: { provider: 'phone', prefill: { phone, phoneVerified } } });
  };

  return (
    <AuthFrame kind="login">
      <section ref={cardRef} data-login-motion={motionPhase} className="auth-card" aria-labelledby="auth-login-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="login_security" size={44} animated />
            <span>ĐĂNG NHẬP TUTORNEARME</span>
          </div>
          <h2 id="auth-login-title">Đăng nhập tài khoản</h2>
          <p>Dùng tài khoản đã đăng ký để tiếp tục.</p>
        </header>

        <form className="auth-form" onSubmit={submit} noValidate>
          <label className="auth-field login-confirm-field login-confirm-field--identity">
            <span>{isApiMode() ? 'Tên đăng nhập, email hoặc số điện thoại chính *' : 'Username / Email / Số điện thoại *'}</span>
            <input
              id="auth-login-identity"
              readOnly={Boolean(destination)}
              autoComplete="username"
              value={identity}
              onChange={(e) => { setIdentity(e.target.value); setAvailableAccounts([]); }}
              placeholder="Nhập thông tin tài khoản"
            />
            {motionPhase === 'accepted' && <LoginFieldTick />}
          </label>

          <label className="auth-field login-confirm-field login-confirm-field--password">
            <span>Mật khẩu *</span>
            <div className="auth-password">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                readOnly={Boolean(destination)}
                value={password}
                aria-invalid={retryPassword || undefined}
                aria-describedby={retryPassword && error ? 'login-login-error' : undefined}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (retryPassword) {
                    setRetryPassword(false);
                    setMotionPhase('idle');
                    setError('');
                  }
                }}
                placeholder="Nhập mật khẩu"
              />
              <PasswordEyeToggle
                visible={showPassword}
                disabled={Boolean(destination)}
                onToggle={() => setShowPassword((v) => !v)}
              />
            </div>
            {motionPhase === 'accepted' && <LoginFieldTick />}
          </label>

          {isApiMode() && (
            <label className="auth-field">
              <span>Vai trò (bắt buộc khi khôi phục)</span>
              <select value={selectedRole} onChange={(event) => setSelectedRole(event.target.value)}>
                <option value="">Tự xác định khi đăng nhập</option>
                {['learner', 'tutor', 'admin', 'super_admin'].map((role) => (
                  <option key={role} value={role}>{roleLabel(role)}</option>
                ))}
              </select>
            </label>
          )}

          <div className="auth-form__meta">
            <label className="auth-check">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              Ghi nhớ đăng nhập trên thiết bị này
            </label>
            <button
              type="button"
              className="auth-text-button"
              onClick={recoverPassword}
              disabled={recovering || signingIn || Boolean(destination)}
            >
              {recovering ? 'Đang gửi...' : 'Quên mật khẩu?'}
            </button>
          </div>

          {availableAccounts.length > 0 && (
            <fieldset className="auth-account-choices">
              <legend>Chọn tài khoản đã xác thực</legend>
              <div className="auth-account-choices__grid">
                {availableAccounts.map((account) => (
                  <button
                    className="auth-button auth-button--secondary"
                    type="button"
                    key={account.id}
                    disabled={signingIn || Boolean(destination)}
                    onClick={(event) => submit(event, account.role)}
                  >
                    {roleLabel(account.role)}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {recoveryMessage && <p className="auth-message auth-message--info" role="status">{recoveryMessage}</p>}
          {error && <p id="login-login-error" className="auth-message auth-message--error" role="alert">{error}</p>}

          <button className="auth-button auth-button--primary" type="submit" disabled={signingIn || Boolean(destination)}>
            {motionPhase === 'accepted' ? <>
              <svg className="login-check" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                <path className="login-lock-path" pathLength="1" d="M10 12V8a4 4 0 0 1 8 0v4m-9 0h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z"/>
                <path className="login-tick-path" pathLength="1" d="m6 14 5.5 5.5L22 8.5"/>
              </svg><span className="login-sr">Đăng nhập thành công</span>
            </> : signingIn ? <><span className="login-wheel" aria-hidden="true"/>Đang đăng nhập...</> : 'Đăng nhập'}
          </button>

          <p className="auth-form__foot">
            Tài khoản bị khóa hoặc cần giải trình? <Link to="/appeals">Gửi kháng cáo</Link>
          </p>

          <div className="auth-divider">
            <span>Hoặc tiếp tục với</span>
          </div>

          <AuthProviderButtons
            onProvider={provider}
            disabled={signingIn || recovering || Boolean(destination)}
            onPhone={() => isApiMode()
              ? (setRecoveryMessage('Dùng số điện thoại chính và mật khẩu TutorNearMe của bạn.'), document.getElementById('auth-login-identity')?.focus())
              : setPhoneOpen(true)}
            compact
          />

          <p className="auth-form__foot">
            Chưa có tài khoản? <Link to={authPath('/register/start', redirect)}>Đăng ký người học</Link> · <Link to={authPath('/register/start?role=tutor', redirect)}>Đăng ký gia sư</Link>
          </p>

          {!isApiMode() && (
            <p className="auth-demo-account">
              Demo: <b>minhanh</b>, <b>giabao</b>, <b>admin</b> hoặc <b>superadmin</b> / <b>demo1234</b>
            </p>
          )}
        </form>
      </section>

      <PhoneAuthModal open={phoneOpen} onClose={() => setPhoneOpen(false)} onVerified={phoneVerified} />
    </AuthFrame>
  );
}
