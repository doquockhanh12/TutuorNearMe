import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthFrame from './AuthFrame.jsx';
import { apiClient } from '../../api/client.js';
import { authErrorMessage } from './authErrors.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const TOKEN_HASH_PATTERN = /^[A-Za-z0-9_-]{20,256}$/;
const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export default function ResetPasswordPage() {
  const [tokenHash] = useState(() => new URLSearchParams(window.location.search).get('token_hash') || '');
  const [flowId] = useState(() => new URLSearchParams(window.location.search).get('flow') || '');
  const [code] = useState(() => new URLSearchParams(window.location.search).get('code') || '');
  const [otp, setOtp] = useState('');
  const operationId = useRef(crypto.randomUUID());
  const [recoveryAccessToken] = useState(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const token = fragment.get('access_token') || '';
    return fragment.get('type') === 'recovery' && token.length <= 8192 && JWT_PATTERN.test(token) ? token : '';
  });
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    // Recovery credentials must not remain in the address bar or browser history.
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  const validFlow = /^[a-f0-9-]{36}$/i.test(flowId);
  const phoneRecovery = validFlow && !tokenHash && !recoveryAccessToken && !code;
  const validToken = validFlow && (TOKEN_HASH_PATTERN.test(tokenHash) || Boolean(recoveryAccessToken) || Boolean(code) || phoneRecovery);

  const submit = async (event) => {
    event.preventDefault();
    if (busy || submitted || !validToken) return;
    setError('');
    if (password.length < 12 || password.length > 128) {
      setError('Mật khẩu phải dài từ 12 đến 128 ký tự.');
      return;
    }
    if (password !== confirmation) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true);
    setSubmitted(true);
    try {
      const result = await apiClient('/api/auth/password/reset', {
        method: 'POST',
        body: {
          flowId,
          operationId: operationId.current,
          ...(TOKEN_HASH_PATTERN.test(tokenHash)
            ? { tokenHash }
            : recoveryAccessToken
              ? { recoveryAccessToken }
              : code
                ? { code }
                : { otp }),
          newPassword: password,
        },
      });
      if (!result.ok) {
        setError(authErrorMessage(result, 'reset'));
        // A definitive rejection did not consume a successful reset; uncertain delivery/commit outcomes stay locked.
        if ([400, 401, 403, 422, 429].includes(result.status)) setSubmitted(false);
        return;
      }
      setPassword('');
      setConfirmation('');
      setComplete(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame kind="login">
      <section className="auth-card" aria-labelledby="reset-password-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="forgot_password" size={44} animated />
            <span>KHÔI PHỤC TÀI KHOẢN</span>
          </div>
          <h2 id="reset-password-title">Đặt lại mật khẩu</h2>
          <p>Chọn mật khẩu mới cho tài khoản TutorNearMe của bạn.</p>
        </header>

        {complete ? (
          <div className="auth-form">
            <p className="auth-message auth-message--info" role="status">Mật khẩu đã được cập nhật. Hãy đăng nhập bằng mật khẩu mới.</p>
            <Link className="auth-button auth-button--primary" to="/login">Đến trang đăng nhập</Link>
          </div>
        ) : !validToken ? (
          <div className="auth-form">
            <p className="auth-message auth-message--error" role="alert">
              Liên kết khôi phục không hợp lệ hoặc đã hết hạn. Hãy yêu cầu email khôi phục mới.
            </p>
            <p className="auth-form__foot"><Link to="/login">Quay lại đăng nhập để yêu cầu liên kết mới</Link></p>
          </div>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            {phoneRecovery && (
              <label className="auth-field">
                <span>Mã khôi phục gửi tới số điện thoại chính *</span>
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{4,10}"
                  value={otp}
                  onChange={event => setOtp(event.target.value)}
                  placeholder="Nhập mã khôi phục"
                  required
                />
              </label>
            )}
            <label className="auth-field">
              <span>Mật khẩu mới *</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                value={password}
                onChange={event => setPassword(event.target.value)}
                required
              />
            </label>
            <label className="auth-field">
              <span>Xác nhận mật khẩu mới *</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                value={confirmation}
                onChange={event => setConfirmation(event.target.value)}
                required
              />
            </label>
            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            {submitted && !busy && error && (
              <p className="auth-form__foot"><Link to="/login">Đăng nhập hoặc yêu cầu liên kết khôi phục mới</Link></p>
            )}
            <button className="auth-button auth-button--primary" type="submit" disabled={busy || submitted}>
              {busy ? 'Đang cập nhật...' : 'Đặt lại mật khẩu'}
            </button>
          </form>
        )}
      </section>
    </AuthFrame>
  );
}
