import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, BadgeCheck, Info } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import { isApiMode } from '../../api/mode.js';
import AuthProviderButtons from './AuthProviderButtons.jsx';
import PhoneAuthModal from './PhoneAuthModal.jsx';
import useDemoAuth, { MOCK_PROVIDER_PAYLOADS } from './DemoAuthContext.jsx';
import { authPath, normalizePhone } from './authUtils.js';
import { authSuccessTarget } from './AuthNavigation.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import ApiRegistrationPage from './ApiRegistrationPage.jsx';

export default function RegistrationPage({ role }) {
  return isApiMode() ? <ApiRegistrationPage role={role} /> : <PrototypeRegistrationPage role={role} />;
}

function PrototypeRegistrationPage({ role }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { register, loginProvider } = useDemoAuth();

  const queryRole = new URLSearchParams(location.search).get('role');
  const initialRole = queryRole === 'tutor' || role === 'tutor' ? 'tutor' : '';

  const [values, setValues] = useState({
    fullName: '',
    accountType: initialRole,
    username: '',
    phone: '',
    email: '',
    address: '',
    password: '',
    confirmPassword: '',
  });

  const [provider, setProvider] = useState('');
  const [verified, setVerified] = useState({ email: false, phone: false });
  const [needsVerification, setNeedsVerification] = useState({ email: false, phone: false });
  const [quickVisible, setQuickVisible] = useState(true);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const redirect = new URLSearchParams(location.search).get('redirect');
  const setField = (key, value) => setValues((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    if (queryRole === 'tutor' && !values.accountType) {
      setField('accountType', 'tutor');
    }
  }, [queryRole]);

  useEffect(() => {
    const incoming = location.state?.prefill;
    const incomingProvider = location.state?.provider;
    if (!incoming || isApiMode()) return;
    setProvider(incomingProvider || '');
    setQuickVisible(false);
    setValues((v) => ({
      ...v,
      ...(incoming.fullName ? { fullName: incoming.fullName } : {}),
      ...(incoming.email ? { email: incoming.email } : {}),
      ...(incoming.phone ? { phone: incoming.phone } : {}),
    }));
    setVerified({
      email: Boolean(incoming.email && incoming.emailVerified),
      phone: Boolean(incoming.phone && incoming.phoneVerified),
    });
    setNeedsVerification({ email: false, phone: false });
    setNotice(
      `Đã xác minh ${
        incomingProvider === 'phone' ? 'số điện thoại' : incomingProvider || 'provider'
      }. Chỉ thông tin provider thực sự cung cấp được điền; mật khẩu TutorNearMe vẫn bắt buộc.`
    );
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, []);

  const markChanged = (key, value) => {
    setField(key, value);
    if (
      (key === 'email' && verified.email && value.trim() !== values.email) ||
      (key === 'phone' && verified.phone && normalizePhone(value) !== normalizePhone(values.phone))
    ) {
      setVerified((v) => ({ ...v, [key]: false }));
      setNeedsVerification((v) => ({ ...v, [key]: true }));
      setNotice('Giá trị đã thay đổi và cần xác minh lại.');
    }
  };

  const providerContinue = (name) => {
    if (isApiMode()) { setError(loginProvider(name).error); return; }
    const linked = loginProvider(name);
    if (linked.user) {
      navigate(authSuccessTarget(location.search, linked.user.role), { replace: true });
      return;
    }
    const payload = MOCK_PROVIDER_PAYLOADS[name];
    setProvider(name);
    setQuickVisible(false);
    setValues((v) => ({
      ...v,
      ...(payload.fullName ? { fullName: payload.fullName } : {}),
      ...(payload.email ? { email: payload.email } : {}),
      ...(payload.phone ? { phone: payload.phone } : {}),
    }));
    setVerified({
      email: Boolean(payload.email && payload.emailVerified),
      phone: Boolean(payload.phone && payload.phoneVerified),
    });
    setNeedsVerification({ email: false, phone: false });
    setNotice(
      `Đã xác minh ${name === 'google' ? 'Google' : 'Facebook'}. Chỉ các trường có trong payload mới được điền; mật khẩu TutorNearMe vẫn bắt buộc.`
    );
  };

  const phoneVerified = (payload) => {
    if (isApiMode()) { setPhoneOpen(false); setError(loginProvider('phone').error); return; }
    setPhoneOpen(false);
    const linked = loginProvider('phone', payload.phone);
    if (linked.user) {
      navigate(authSuccessTarget(location.search, linked.user.role), { replace: true });
      return;
    }
    setProvider('phone');
    setField('phone', payload.phone);
    setVerified((v) => ({ ...v, phone: true }));
    setNeedsVerification((v) => ({ ...v, phone: false }));
    setQuickVisible(false);
    setNotice('Số điện thoại đã xác minh bằng OTP. Bạn vẫn cần tạo mật khẩu TutorNearMe.');
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');

    const required = [
      'fullName',
      'accountType',
      'username',
      'phone',
      'email',
      'address',
      'password',
      'confirmPassword',
    ];
    const missing = required.find((key) => !String(values[key]).trim());
    if (missing) {
      setError('Vui lòng điền đầy đủ các thông tin bắt buộc.');
      document.getElementById(`auth-${missing}`)?.focus();
      return;
    }

    if (!/^[A-Za-z0-9._-]{4,30}$/.test(values.username)) {
      setError('Username cần 4–30 ký tự, không có khoảng trắng; chỉ dùng chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
      setError('Email chưa đúng định dạng.');
      return;
    }
    const phone = normalizePhone(values.phone);
    if (phone.length < 10 || phone.length > 11) {
      setError('Số điện thoại chưa hợp lệ.');
      return;
    }
    if (values.password.length < 8) {
      setError('Mật khẩu cần có ít nhất 8 ký tự.');
      return;
    }
    if (values.password !== values.confirmPassword) {
      setError('Mật khẩu xác nhận chưa khớp.');
      return;
    }
    if (!['learner', 'parent', 'tutor'].includes(values.accountType)) {
      setError('Vui lòng chọn vai trò: Người học, Phụ huynh hoặc Gia sư.');
      return;
    }

    const registeredRole = values.accountType === 'tutor' ? 'tutor' : 'learner';
    const { confirmPassword, ...accountFields } = values;

    const result = await register(
      registeredRole,
      {
        ...accountFields,
        role: registeredRole,
        accountType: values.accountType,
        phone,
        emailVerified: verified.email,
        phoneVerified: verified.phone,
      },
      provider
    );

    if (result.error) {
      setError(result.error);
      return;
    }

    navigate(authSuccessTarget(location.search, registeredRole), { replace: true });
  };

  const field = (key, label, options = {}) => (
    <div className={`auth-field ${options.className || ''}`} key={key}>
      <label htmlFor={`auth-${key}`}>
        <span>{label} *</span>
      </label>
      {options.select ? (
        <select
          id={`auth-${key}`}
          required
          value={values[key]}
          onChange={(e) => setField(key, e.target.value)}
        >
          {options.select.map(([v, t]) => (
            <option value={v} key={v}>
              {t}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={`auth-${key}`}
          required
          type={options.type || 'text'}
          inputMode={options.inputMode}
          autoComplete={options.autoComplete}
          value={values[key]}
          placeholder={options.placeholder || ''}
          onChange={(e) =>
            key === 'email' || key === 'phone'
              ? markChanged(key, e.target.value)
              : setField(key, e.target.value)
          }
        />
      )}
      {key === 'email' && <VerificationState active={verified.email} changed={needsVerification.email} />}
      {key === 'phone' && <VerificationState active={verified.phone} changed={needsVerification.phone} />}
      {options.hint && <small>{options.hint}</small>}
    </div>
  );

  const passwordField = (key, label, visible, setVisible) => (
    <div className="auth-field" key={key}>
      <label htmlFor={`auth-${key}`}>
        <span>{label} *</span>
      </label>
      <div className="auth-password">
        <input
          id={`auth-${key}`}
          required
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          value={values[key]}
          onChange={(e) => setField(key, e.target.value)}
          placeholder={key === 'password' ? 'Tối thiểu 8 ký tự' : 'Nhập lại mật khẩu'}
        />
        <button
          type="button"
          aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );

  const isTutor = values.accountType === 'tutor';

  return (
    <AuthFrame kind={isTutor ? 'tutor' : 'learner'}>
      <section className="auth-card auth-card--register" aria-labelledby="auth-register-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name={isTutor ? "create_offering" : "signup_account"} size={44} animated />
            <span>ĐĂNG KÝ TÀI KHOẢN</span>
          </div>
          <h2 id="auth-register-title">
            Tạo tài khoản {isTutor ? 'gia sư' : 'người học'}
          </h2>
          <p>
            {isTutor
              ? 'Tạo tài khoản gia sư để bắt đầu nhận lớp và kết nối học viên.'
              : 'Thông tin tài khoản để bắt đầu tìm kiếm gia sư phù hợp.'}
          </p>
        </header>

        {quickVisible && (
          <>
            <div className="auth-quick">
              <p>ĐĂNG KÝ NHANH</p>
              <AuthProviderButtons
                onProvider={providerContinue}
                onPhone={() => isApiMode() ? setError('Đăng nhập số điện thoại chưa được hỗ trợ trong môi trường API local.') : setPhoneOpen(true)}
                compact
              />
            </div>
            <div className="auth-divider auth-divider--manual">
              <span>Hoặc điền thủ công</span>
            </div>
          </>
        )}

        {!quickVisible && (
          <div className="auth-provider-state" role="status">
            <BadgeCheck size={18} />
            <span>{notice}</span>
          </div>
        )}

        <form className="auth-form" onSubmit={submit} noValidate>
          <div className="auth-form__grid">
            {field('fullName', 'Họ và tên', { autoComplete: 'name', placeholder: 'Họ và tên của bạn' })}
            {field('accountType', 'Bạn là', {
              select: [
                ['', 'Chọn'],
                ['learner', 'Người học'],
                ['parent', 'Phụ huynh'],
                ['tutor', 'Gia sư'],
              ],
            })}
            {isTutor && (
              <div
                className="auth-tutor-register-hint"
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  color: '#166534',
                  fontSize: '0.85rem',
                  lineHeight: '1.4',
                }}
              >
                <Info size={16} style={{ flexShrink: 0 }} />
                <span>
                  Thông tin chuyên môn, môn dạy, học phí và lịch rảnh bạn có thể hoàn thiện sau trong bảng điều khiển gia sư.
                </span>
              </div>
            )}
            {field('username', 'Username', {
              autoComplete: 'username',
              placeholder: '4–30 ký tự',
              hint: 'Không khoảng trắng; chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.',
            })}
            {field('phone', 'Số điện thoại', { autoComplete: 'tel', inputMode: 'tel', placeholder: '09xx xxx xxx' })}
            {field('email', 'Email', { type: 'email', autoComplete: 'email', placeholder: 'Email của bạn' })}
            {field('address', 'Địa chỉ đang sinh sống', {
              autoComplete: 'street-address',
              placeholder: 'Nhập địa chỉ của bạn',
            })}
            {passwordField('password', 'Mật khẩu', showPassword, setShowPassword)}
            {passwordField('confirmPassword', 'Xác nhận mật khẩu', showConfirm, setShowConfirm)}
          </div>

          {error && (
            <p className="auth-message auth-message--error" role="alert">
              {error}
            </p>
          )}

          <button className="auth-button auth-button--primary" type="submit">
            Tạo tài khoản {isTutor ? 'gia sư' : 'người học'}
          </button>

          <p className="auth-form__foot">
            Đã có tài khoản? <Link to={authPath('/login', redirect)}>Đăng nhập</Link>
          </p>
        </form>
      </section>

      <PhoneAuthModal open={phoneOpen} onClose={() => setPhoneOpen(false)} onVerified={phoneVerified} />
    </AuthFrame>
  );
}

function VerificationState({ active, changed }) {
  if (!active && !changed) return null;
  return (
    <small className={`auth-verification${active ? ' is-verified' : ''}`}>
      {active ? 'Đã xác minh' : 'Giá trị đã thay đổi — cần xác minh lại'}
    </small>
  );
}
