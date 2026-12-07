import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AtSign } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import useAuth from './DemoAuthContext.jsx';
import { authErrorMessage } from './authErrors.js';
import { roleLabel } from './authV5.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { RegistrationErrorSummary, RegistrationFieldMessage, RegistrationFieldTick, useRegistrationFeedback } from './RegistrationFeedback.jsx';
import PasswordStrengthInput, { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';
import './auth-flow-pages.css';

export default function ApiRegistrationPage({ role }) {
  const { register, loginProvider } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isTutorFlow =
    role === 'tutor' || new URLSearchParams(location.search).get('role') === 'tutor';
  const selectedRole = isTutorFlow ? 'tutor' : 'learner';
  const [learnerType, setLearnerType] = useState('learner');
  const [method, setMethod] = useState('email_password');
  const [identity, setIdentity] = useState('');
  const [identityTypeMismatch, setIdentityTypeMismatch] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [duplicateIdentity, setDuplicateIdentity] = useState(false);

  const isEmail = method === 'email_password';
  const labels = {
    identity: isEmail ? 'Email chính' : 'Số điện thoại chính',
    password: 'Mật khẩu TutorNearMe',
    confirmation: 'Xác nhận mật khẩu',
  };
  const issues = {};
  if (!identity) issues.identity = isEmail ? 'Vui lòng nhập email chính.' : 'Vui lòng nhập số điện thoại chính.';
  else if (isEmail && identityTypeMismatch) issues.identity = 'Email chưa đúng định dạng.';
  if (password.length < 12 || password.length > 128) issues.password = 'Mật khẩu phải dài từ 12 đến 128 ký tự.';
  if (!confirmation) issues.confirmation = 'Vui lòng nhập lại mật khẩu.';
  else if (password !== confirmation) issues.confirmation = 'Mật khẩu xác nhận không khớp.';

  const feedback = useRegistrationFeedback(labels, issues);
  const message = key => <RegistrationFieldMessage message={feedback.issues[key]} id={feedback.errorId(key)} />;
  const submit = async event => {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!feedback.validate()) return;
    setBusy(true);
    try {
      const result = await register(selectedRole, {
        method,
        ...(method === 'email_password' ? { email: identity } : { phone: identity }),
        password,
      });
      if (!result.ok) {
        if (['AUTH_PRIMARY_EMAIL_EXISTS', 'AUTH_PRIMARY_PHONE_EXISTS'].includes(result.code)) {
          setDuplicateIdentity(true);
        } else {
          setError(authErrorMessage(result, 'signup'));
        }
        return;
      }
      setPassword('');
      setConfirmation('');
      if (result.data?.flowId) navigate(`/auth/onboarding?flow=${encodeURIComponent(result.data.flowId)}`);
      else setError('Máy chủ chưa xác nhận phiên đăng ký. Vui lòng thử lại sau.');
    } catch {
      setError('Email hoặc số điện thoại chính chưa hợp lệ.');
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await loginProvider('google', undefined, undefined, 'signup');
      if (!result.ok) setError(authErrorMessage(result, 'signup'));
    } finally {
      setBusy(false);
    }
  };

  const isTutor = selectedRole === 'tutor';

  return (
    <AuthFrame kind={isTutor ? 'tutor' : 'learner'}>
      <section className="auth-card auth-card--register" aria-labelledby="auth-register-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name={isTutor ? 'create_offering' : 'signup_account'} size={44} animated />
            <span>ĐĂNG KÝ TÀI KHOẢN</span>
          </div>
          <h2 id="auth-register-title">Tạo tài khoản {roleLabel(selectedRole).toLowerCase()}</h2>
          <p>Xác minh email hoặc số điện thoại chính để tiếp tục.</p>
        </header>

        <div className="auth-providers">
          <button type="button" onClick={google} disabled={busy}>
            <AtSign size={18} aria-hidden="true" />
            <span>Tiếp tục với Google</span>
          </button>
        </div>
        <p className="auth-form__foot auth-form__note">
          Facebook chỉ dành cho tài khoản đã chủ động liên kết trong Cài đặt bảo mật.
        </p>

        <div className="auth-divider auth-divider--manual">
          <span>Hoặc đăng ký bằng thông tin chính</span>
        </div>

        <form className="auth-form" onSubmit={submit} noValidate>
          <RegistrationErrorSummary feedback={feedback} />
          {isTutorFlow ? (
            <label className="auth-field" data-testid="api-register-role-locked">
              <span>Vai trò đăng ký</span>
              <input
                type="text"
                value="Gia sư"
                readOnly
                aria-readonly="true"
              />
              <small>
                Vai trò cố định theo luồng Gia sư.{' '}
                <Link to="/" state={{ skipPortalIntro: true }}>Quay lại trang chủ</Link>
              </small>
            </label>
          ) : (
            <label className="auth-field">
              <span>Bạn là</span>
              <select value={learnerType} onChange={event => setLearnerType(event.target.value)}>
                <option value="learner">Người học</option>
                <option value="parent">Phụ huynh</option>
              </select>
              <small>
                Muốn đăng ký làm Gia sư?{' '}
                <Link to="/" state={{ skipPortalIntro: true }}>Quay lại trang chủ</Link>
              </small>
            </label>
          )}
          <label className="auth-field">
            <span>Phương thức đăng ký</span>
            <select value={method} onChange={event => { setMethod(event.target.value); setIdentity(''); setIdentityTypeMismatch(false); setDuplicateIdentity(false); }}>
              <option value="email_password">Email và mật khẩu</option>
              <option value="phone_password">Số điện thoại và mật khẩu</option>
            </select>
          </label>
          <label className="auth-field" data-244-state={duplicateIdentity ? 'bad' : feedback.state('identity')}>
            <span id={`${feedback.id('identity')}-label`}>{labels.identity}</span>
            <span className="register244-box"><input
              {...feedback.inputProps('identity')}
                aria-labelledby={`${feedback.id('identity')}-label`}
              type={method === 'email_password' ? 'email' : 'tel'}
              autoComplete={method === 'email_password' ? 'email' : 'tel'}
              value={identity}
              placeholder={method === 'email_password' ? 'name@example.com' : '09xx xxx xxx hoặc +84…'}
              onChange={event => {
                setIdentity(event.target.value);
                setIdentityTypeMismatch(event.target.validity.typeMismatch);
                if (duplicateIdentity) setDuplicateIdentity(false);
              }}
              required
            /><RegistrationFieldTick /></span>
            {message('identity')}
            {duplicateIdentity && (
              <span className="afp-inline-dup" role="alert" data-testid="api-register-duplicate-identity">
                <span>{isEmail ? 'Email này đã tồn tại. Vui lòng chọn email khác.' : 'Số điện thoại này đã tồn tại. Vui lòng chọn số điện thoại khác.'}</span>
              </span>
            )}
          </label>
          <div className="auth-field" data-244-state={feedback.state('password')}>
            <span id={`${feedback.id('password')}-label`}>{labels.password}</span>
            <PasswordStrengthInput
              id={feedback.inputProps('password').id}
              ariaInvalid={feedback.inputProps('password')['aria-invalid']}
              ariaDescribedBy={feedback.inputProps('password')['aria-describedby']}
              ariaLabelledBy={`${feedback.id('password')}-label`}
              minLength={12}
              maxLength={128}
              value={password}
              onChange={setPassword}
              visible={showPassword}
              onToggleVisible={() => setShowPassword(v => !v)}
              placeholder="Từ 12 đến 128 ký tự"
              boxClassName="register244-box"
              trailingSlot={<RegistrationFieldTick />}
              required
            />
            {message('password')}
          </div>
          <label className="auth-field" data-244-state={feedback.state('confirmation')}>
            <span id={`${feedback.id('confirmation')}-label`}>{labels.confirmation}</span>
            <span className="auth-password register244-box">
              <input
                {...feedback.inputProps('confirmation')}
                aria-labelledby={`${feedback.id('confirmation')}-label`}
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                value={confirmation}
                placeholder="Nhập lại mật khẩu"
                onChange={event => setConfirmation(event.target.value)}
                required
              />
              <PasswordEyeToggle
                visible={showConfirm}
                onToggle={() => setShowConfirm(v => !v)}
              />
              <RegistrationFieldTick />
            </span>
            {message('confirmation')}
          </label>
          <p className="auth-form__foot">
            Username được hệ thống tạo. Họ tên pháp lý được cập nhật qua eKYC; bạn sẽ bổ sung địa điểm trước khi tạo hoặc đăng ký lớp.
          </p>
          {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
          <button className="auth-button auth-button--primary" disabled={busy}>
            {busy ? 'Đang gửi…' : 'Tiếp tục xác minh'}
          </button>
          <p className="auth-form__foot">
            Đã có tài khoản? <Link to="/login">Đăng nhập</Link>
          </p>
        </form>
      </section>
    </AuthFrame>
  );
}
