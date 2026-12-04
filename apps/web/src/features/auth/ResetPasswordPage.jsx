import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';
import useDemoAuth from './DemoAuthContext.jsx';
import { authErrorMessage } from './authErrors.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';
import PasswordStrengthInput, { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';
import {
  RegistrationErrorSummary,
  RegistrationFieldMessage,
  RegistrationFieldTick,
  useRegistrationFeedback,
} from './RegistrationFeedback.jsx';

const TOKEN_HASH_PATTERN = /^[A-Za-z0-9_-]{20,256}$/;
const JWT_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function ResetPasswordPage() {
  return isApiMode() ? <ApiResetPasswordPage /> : <DemoResetPasswordPage />;
}

function DemoResetPasswordPage() {
  const { resetPassword } = useDemoAuth();
  const location = useLocation();
  const initialIdentity = new URLSearchParams(location.search).get('identity') || '';
  const fieldPrefix = useId();
  const [step, setStep] = useState('identify');
  const [identity, setIdentity] = useState(initialIdentity);
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const otpInputRef = useRef(null);
  const timersRef = useRef([]);
  const verifiedRef = useRef(false);

  const clearTimers = () => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  };

  const schedule = (fn, ms) => {
    const id = setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  };

  useEffect(() => clearTimers, []);

  const labels = {
    password: 'Mật khẩu mới',
    confirmation: 'Xác nhận mật khẩu mới',
  };
  const issues = {};
  if (!password) issues.password = 'Vui lòng nhập mật khẩu mới.';
  else if (password.length < 8) issues.password = 'Mật khẩu cần có ít nhất 8 ký tự.';
  if (!confirmation) issues.confirmation = 'Vui lòng nhập lại mật khẩu mới.';
  else if (password !== confirmation) issues.confirmation = 'Mật khẩu xác nhận không khớp.';

  const feedback = useRegistrationFeedback(labels, issues, fieldPrefix);

  const handleIdentifySubmit = (event) => {
    event.preventDefault();
    setError('');
    if (!identity.trim()) {
      setError('Vui lòng nhập username, email hoặc số điện thoại cần khôi phục.');
      return;
    }
    verifiedRef.current = false;
    setOtp('');
    setOtpStatus('idle');
    setStep('otp');
  };

  const handleOtpChange = (next) => {
    clearTimers();
    setOtp(next);
    if (otpStatus !== 'idle') setOtpStatus('idle');
    if (error) setError('');
  };

  const runOtpCheck = (code) => {
    clearTimers();
    setError('');
    setOtpStatus('checking');
    const rm = prefersReducedMotion();
    schedule(() => {
      if (code === '123456') {
        setOtpStatus('ok');
        schedule(() => {
          if (verifiedRef.current) return;
          verifiedRef.current = true;
          setStep('reset');
        }, rm ? 60 : 480);
      } else {
        setOtpStatus('bad');
        setError('Mã OTP chưa đúng. Vui lòng thử lại.');
        schedule(() => {
          setOtpStatus('idle');
          setOtp('');
          otpInputRef.current?.focus();
        }, rm ? 600 : 900);
      }
    }, rm ? 60 : 640);
  };

  const verifyOtpManual = () => {
    clearTimers();
    if (otp !== '123456') {
      const rm = prefersReducedMotion();
      setOtpStatus('bad');
      setError('Mã OTP chưa đúng. Vui lòng thử lại.');
      schedule(() => {
        setOtpStatus('idle');
        setOtp('');
        otpInputRef.current?.focus();
      }, rm ? 600 : 900);
      return;
    }
    setError('');
    setOtpStatus('ok');
    if (!verifiedRef.current) {
      verifiedRef.current = true;
      setStep('reset');
    }
  };

  const submitReset = (event) => {
    event.preventDefault();
    setError('');
    if (!feedback.validate()) return;
    const result = resetPassword(identity.trim(), password);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setPassword('');
    setConfirmation('');
    setComplete(true);
  };

  const otpStatusLabel =
    otpStatus === 'checking'
      ? 'Đang kiểm tra mã…'
      : otpStatus === 'ok'
        ? 'Xác minh thành công'
        : otpStatus === 'bad'
          ? 'Mã chưa khớp'
          : 'Nhập mã 6 chữ số';

  return (
    <AuthFrame kind="login">
      <section className="auth-card" aria-labelledby="reset-password-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="forgot_password" size={44} animated />
            <span>KHÔI PHỤC TÀI KHOẢN</span>
          </div>
          <h2 id="reset-password-title">Đặt lại mật khẩu</h2>
          <p>
            {step === 'identify'
              ? 'Nhập thông tin tài khoản để nhận mã OTP 6 chữ số xác minh khôi phục.'
              : step === 'otp'
                ? 'Xác minh mã OTP trước khi thiết lập mật khẩu mới.'
                : 'Chọn mật khẩu mới an toàn cho tài khoản TutorNearMe của bạn.'}
          </p>
        </header>

        {complete ? (
          <div className="auth-form">
            <p className="auth-message auth-message--info" role="status">
              Mật khẩu đã được cập nhật. Hãy đăng nhập bằng mật khẩu mới.
            </p>
            <Link className="auth-button auth-button--primary" to="/login">
              Đến trang đăng nhập
            </Link>
          </div>
        ) : step === 'identify' ? (
          <form className="auth-form" onSubmit={handleIdentifySubmit} noValidate>
            <label className="auth-field">
              <span>Username / Email / Số điện thoại *</span>
              <input
                autoComplete="username"
                value={identity}
                onChange={(event) => {
                  setIdentity(event.target.value);
                  if (error) setError('');
                }}
                placeholder="Nhập tài khoản cần khôi phục"
                required
              />
            </label>
            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            <button className="auth-button auth-button--primary" type="submit">
              Gửi mã xác minh
            </button>
            <p className="auth-form__foot">
              Nhớ mật khẩu rồi? <Link to="/login">Quay lại đăng nhập</Link>
            </p>
          </form>
        ) : step === 'otp' ? (
          <div className="auth-form">
            <OtpCodeInput
              showHeader
              id="reset-demo-otp-input"
              label="Mã OTP 6 chữ số"
              title="Xác minh mã khôi phục"
              subtitle={<>Mã 6 chữ số đã gửi tới <b>{identity}</b></>}
              value={otp}
              onChange={handleOtpChange}
              onComplete={runOtpCheck}
              status={otpStatus}
              statusMessage={otpStatusLabel}
              inputRef={otpInputRef}
            />
            <small className="auth-demo-note">Dùng mã 123456 để hoàn tất xác minh.</small>
            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            <button
              className="auth-button auth-button--primary"
              type="button"
              onClick={verifyOtpManual}
              disabled={otpStatus === 'ok'}
            >
              Xác minh mã
            </button>
            <div className="auth-modal__actions">
              <button type="button" onClick={() => { clearTimers(); setStep('identify'); setError(''); }}>
                <ArrowLeft size={16} /> Đổi tài khoản
              </button>
              <Link to="/login" className="auth-text-button">Quay lại đăng nhập</Link>
            </div>
          </div>
        ) : (
          <form className="auth-form" onSubmit={submitReset} noValidate>
            <RegistrationErrorSummary feedback={feedback} />
            <div className="auth-field" data-244-state={feedback.state('password')}>
              <label htmlFor={feedback.id('password')}>
                <span>Mật khẩu mới *</span>
              </label>
              <PasswordStrengthInput
                id={feedback.inputProps('password').id}
                ariaInvalid={feedback.inputProps('password')['aria-invalid']}
                ariaDescribedBy={feedback.inputProps('password')['aria-describedby']}
                minLength={8}
                maxLength={128}
                value={password}
                onChange={setPassword}
                placeholder="Tối thiểu 8 ký tự"
                boxClassName="register244-box"
                trailingSlot={<RegistrationFieldTick />}
                required
              />
              <RegistrationFieldMessage message={feedback.issues.password} id={feedback.errorId('password')} />
            </div>

            <div className="auth-field" data-244-state={feedback.state('confirmation')}>
              <label htmlFor={feedback.id('confirmation')}>
                <span>Xác nhận mật khẩu mới *</span>
              </label>
              <div className="auth-password register244-box">
                <input
                  {...feedback.inputProps('confirmation')}
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  required
                />
                <PasswordEyeToggle visible={showConfirm} onToggle={() => setShowConfirm((v) => !v)} />
                <RegistrationFieldTick />
              </div>
              <RegistrationFieldMessage message={feedback.issues.confirmation} id={feedback.errorId('confirmation')} />
            </div>

            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            <button className="auth-button auth-button--primary" type="submit">
              Cập nhật mật khẩu
            </button>
          </form>
        )}
      </section>
    </AuthFrame>
  );
}

function ApiResetPasswordPage() {
  const [tokenHash] = useState(() => new URLSearchParams(window.location.search).get('token_hash') || '');
  const [flowId] = useState(() => new URLSearchParams(window.location.search).get('flow') || '');
  const [code] = useState(() => new URLSearchParams(window.location.search).get('code') || '');
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const otpTimerRef = useRef(0);
  const operationId = useRef(crypto.randomUUID());
  const fieldPrefix = useId();
  const [recoveryAccessToken] = useState(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const token = fragment.get('access_token') || '';
    return fragment.get('type') === 'recovery' && token.length <= 8192 && JWT_PATTERN.test(token) ? token : '';
  });
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => () => clearTimeout(otpTimerRef.current), []);

  useEffect(() => {
    // Recovery credentials must not remain in the address bar or browser history.
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  const validFlow = /^[a-f0-9-]{36}$/i.test(flowId);
  const phoneRecovery = validFlow && !tokenHash && !recoveryAccessToken && !code;
  const validToken = validFlow && (TOKEN_HASH_PATTERN.test(tokenHash) || Boolean(recoveryAccessToken) || Boolean(code) || phoneRecovery);

  const labels = {
    ...(phoneRecovery ? { otp: 'Mã khôi phục 6 chữ số' } : {}),
    password: 'Mật khẩu mới',
    confirmation: 'Xác nhận mật khẩu mới',
  };
  const issues = {};
  if (phoneRecovery && otp.length < 4) issues.otp = 'Vui lòng nhập mã khôi phục đã gửi tới SĐT chính.';
  if (password.length < 12 || password.length > 128) issues.password = 'Mật khẩu phải dài từ 12 đến 128 ký tự.';
  if (!confirmation) issues.confirmation = 'Vui lòng nhập lại mật khẩu mới.';
  else if (password !== confirmation) issues.confirmation = 'Mật khẩu xác nhận không khớp.';

  const feedback = useRegistrationFeedback(labels, issues, fieldPrefix);

  const submit = async (event) => {
    event.preventDefault();
    if (busy || submitted || !validToken) return;
    clearTimeout(otpTimerRef.current);
    setError('');
    if (!feedback.validate()) return;
    setBusy(true);
    setSubmitted(true);
    if (phoneRecovery) setOtpStatus('checking');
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
        if (phoneRecovery) {
          setOtpStatus('bad');
          otpTimerRef.current = setTimeout(() => setOtpStatus('idle'), 900);
        }
        // A definitive rejection did not consume a successful reset; uncertain delivery/commit outcomes stay locked.
        if ([400, 401, 403, 422, 429].includes(result.status)) setSubmitted(false);
        return;
      }
      if (phoneRecovery) setOtpStatus('ok');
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
          <form className="auth-form" onSubmit={submit} noValidate>
            <RegistrationErrorSummary feedback={feedback} />
            {phoneRecovery && (
              <div className="auth-field" data-244-state={feedback.state('otp')}>
                <label htmlFor={feedback.id('otp')}>
                  <span>Mã khôi phục gửi tới số điện thoại chính *</span>
                </label>
                <OtpCodeInput
                  id={feedback.inputProps('otp').id}
                  ariaDescribedBy={feedback.inputProps('otp')['aria-describedby']}
                  label="Mã khôi phục gửi tới số điện thoại chính"
                  value={otp}
                  onChange={(next) => {
                    clearTimeout(otpTimerRef.current);
                    setOtp(next);
                    if (otpStatus !== 'idle') setOtpStatus('idle');
                  }}
                  status={otpStatus}
                  statusMessage={otpStatus === 'checking' ? 'Đang kiểm tra mã…' : ''}
                  disabled={busy || submitted}
                  required
                />
                <RegistrationFieldMessage message={feedback.issues.otp} id={feedback.errorId('otp')} />
              </div>
            )}
            <div className="auth-field" data-244-state={feedback.state('password')}>
              <label htmlFor={feedback.id('password')}>
                <span>Mật khẩu mới *</span>
              </label>
              <PasswordStrengthInput
                id={feedback.inputProps('password').id}
                ariaInvalid={feedback.inputProps('password')['aria-invalid']}
                ariaDescribedBy={feedback.inputProps('password')['aria-describedby']}
                minLength={12}
                maxLength={128}
                value={password}
                onChange={setPassword}
                placeholder="Từ 12 đến 128 ký tự"
                disabled={busy || submitted}
                boxClassName="register244-box"
                trailingSlot={<RegistrationFieldTick />}
                required
              />
              <RegistrationFieldMessage message={feedback.issues.password} id={feedback.errorId('password')} />
            </div>
            <div className="auth-field" data-244-state={feedback.state('confirmation')}>
              <label htmlFor={feedback.id('confirmation')}>
                <span>Xác nhận mật khẩu mới *</span>
              </label>
              <div className="auth-password register244-box">
                <input
                  {...feedback.inputProps('confirmation')}
                  type={showConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  value={confirmation}
                  onChange={event => setConfirmation(event.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  disabled={busy || submitted}
                  required
                />
                <PasswordEyeToggle visible={showConfirm} onToggle={() => setShowConfirm((v) => !v)} disabled={busy || submitted} />
                <RegistrationFieldTick />
              </div>
              <RegistrationFieldMessage message={feedback.issues.confirmation} id={feedback.errorId('confirmation')} />
            </div>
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
