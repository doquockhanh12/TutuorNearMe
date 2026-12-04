import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BadgeCheck, FileCheck2 } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import { isApiMode } from '../../api/mode.js';
import AuthProviderButtons from './AuthProviderButtons.jsx';
import PhoneAuthModal from './PhoneAuthModal.jsx';
import useDemoAuth, { MOCK_PROVIDER_PAYLOADS } from './DemoAuthContext.jsx';
import { authPath, normalizePhone } from './authUtils.js';
import { authSuccessTarget } from './AuthNavigation.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import ApiRegistrationPage from './ApiRegistrationPage.jsx';
import TutorOccupationFieldset from '../../components/TutorOccupationFieldset.jsx';
import SequentialConsentModal from '../../components/SequentialConsentModal.jsx';
import {
  isAdultAtVietnamDate,
  validateTutorOccupationProfile,
} from '../../data/schoolCatalog.js';
import '../../components/legal-compliance.css';
import { RegistrationErrorSummary, RegistrationFieldMessage, RegistrationFieldTick, useRegistrationFeedback } from './RegistrationFeedback.jsx';
import PasswordStrengthInput, { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';

const fieldLabels244 = {
  fullName: 'Họ và tên đầy đủ', birthDate: 'Ngày sinh', accountType: 'Vai trò', username: 'Username',
  phone: 'Số điện thoại', email: 'Email', address: 'Địa chỉ đang sinh sống', password: 'Mật khẩu', confirmPassword: 'Xác nhận mật khẩu',
};

function registrationIssues244(values) {
  const errors = {};
  for (const key of Object.keys(fieldLabels244)) {
    if (!String(values[key]).trim()) errors[key] = key === 'accountType' ? 'Vui lòng chọn vai trò.' : `Vui lòng nhập ${fieldLabels244[key].toLocaleLowerCase('vi')}.`;
  }
  const add = (key, when, text) => { if (when && !errors[key]) errors[key] = text; };
  add('birthDate', !isAdultAtVietnamDate(values.birthDate), 'Chủ tài khoản giao kết bắt buộc từ đủ 18 tuổi theo ngày sinh xác minh (Điều 1 Điều khoản sử dụng & Điều 20 Bộ luật Dân sự 91/2015/QH13).');
  add('accountType', !['learner','parent','tutor'].includes(values.accountType), 'Vui lòng chọn vai trò: Người học, Phụ huynh hoặc Gia sư.');
  add('username', !/^[A-Za-z0-9._-]{4,30}$/.test(values.username), 'Username cần 4–30 ký tự; dùng chữ, số, dấu chấm, gạch dưới hoặc gạch ngang, không có khoảng trắng.');
  const phone = normalizePhone(values.phone);
  add('phone', phone.length < 10 || phone.length > 11, 'Số điện thoại chưa hợp lệ.');
  add('email', !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email), 'Email chưa đúng định dạng.');
  add('password', values.password.length < 8, 'Mật khẩu cần có ít nhất 8 ký tự.');
  add('confirmPassword', values.password !== values.confirmPassword, 'Mật khẩu xác nhận chưa khớp.');
  return errors;
}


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
    birthDate: '1998-05-15',
    accountType: initialRole,
    username: '',
    phone: '',
    email: '',
    address: '',
    password: '',
    confirmPassword: '',
  });

  const [occupationDraft, setOccupationDraft] = useState({
    occupationType: 'student',
    schoolId: '',
    schoolIds: [],
    customOccupation: '',
    customWorkplace: '',
    specialty: '',
    schoolType: 'Công lập',
    declaredGeneralSchoolIds: [],
  });
  const [showOccValidation, setShowOccValidation] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [pendingPayload, setPendingPayload] = useState(null);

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

  const feedback = useRegistrationFeedback(fieldLabels244, registrationIssues244(values), 'auth');
  const submit = (event) => {
    event.preventDefault();
    setError('');
    if (!feedback.validate()) return;
    const phone = normalizePhone(values.phone);

    const registeredRole = values.accountType === 'tutor' ? 'tutor' : 'learner';
    let normalizedOccupation = null;
    if (registeredRole === 'tutor') {
      setShowOccValidation(true);
      const occCheck = validateTutorOccupationProfile(occupationDraft, occupationDraft);
      if (!occCheck.ok) {
        setError(occCheck.error);
        return;
      }
      normalizedOccupation = occCheck.normalized;
    }

    const { confirmPassword, ...accountFields } = values;
    setPendingPayload({
      registeredRole,
      accountData: {
        ...accountFields,
        role: registeredRole,
        accountType: values.accountType,
        phone,
        emailVerified: verified.email,
        phoneVerified: verified.phone,
        ...(normalizedOccupation
          ? {
              occupationProfile: normalizedOccupation,
              university: normalizedOccupation.workplaceDisplay,
            }
          : {}),
      },
      normalizedOccupation,
    });
    setConsentModalOpen(true);
  };

  const handleConsentComplete = async (consents) => {
    setConsentModalOpen(false);
    if (!pendingPayload) return;

    const result = await register(
      pendingPayload.registeredRole,
      {
        ...pendingPayload.accountData,
        legalConsents: consents,
      },
      provider,
    );

    if (result.error) {
      setError(result.error);
      return;
    }

    navigate(authSuccessTarget(location.search, pendingPayload.registeredRole), { replace: true });
  };

  const field = (key, label, options = {}) => (
    <div
      className={`auth-field ${options.className || ''}`}
      data-244-state={feedback.state(key)}
      key={key}
      style={options.className?.includes('auth-field--full') ? { gridColumn: '1 / -1' } : undefined}
    >
      <label htmlFor={feedback.id(key)}>
        <span>{label} *</span>
      </label>
      <div className="register244-box">{options.select ? (
        <select
          {...feedback.inputProps(key)}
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
          {...feedback.inputProps(key)}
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
      <RegistrationFieldTick /></div>
      <RegistrationFieldMessage message={feedback.issues[key]} id={feedback.errorId(key)} />
      {key === 'email' && <VerificationState active={verified.email} changed={needsVerification.email} />}
      {key === 'phone' && <VerificationState active={verified.phone} changed={needsVerification.phone} />}
      {options.hint && <small>{options.hint}</small>}
    </div>
  );

  const passwordField = (key, label, visible, setVisible) => (
    <div className="auth-field auth-field--full" data-244-state={feedback.state(key)} key={key} style={{ gridColumn: '1 / -1' }}>
      <label htmlFor={feedback.id(key)}>
        <span>{label} *</span>
      </label>
      {key === 'password' ? (
        <PasswordStrengthInput
          id={feedback.inputProps('password').id}
          ariaInvalid={feedback.inputProps('password')['aria-invalid']}
          ariaDescribedBy={feedback.inputProps('password')['aria-describedby']}
          minLength={8}
          maxLength={128}
          value={values.password}
          onChange={(next) => setField('password', next)}
          visible={visible}
          onToggleVisible={() => setVisible(!visible)}
          placeholder="Tối thiểu 8 ký tự"
          boxClassName="register244-box"
          trailingSlot={<RegistrationFieldTick />}
          required
        />
      ) : (
        <div className="auth-password register244-box">
          <input
            {...feedback.inputProps(key)}
            required
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            value={values[key]}
            onChange={(e) => setField(key, e.target.value)}
            placeholder="Nhập lại mật khẩu"
          />
          <PasswordEyeToggle
            visible={visible}
            onToggle={() => setVisible(!visible)}
          />
          <RegistrationFieldTick />
        </div>
      )}
      <RegistrationFieldMessage message={feedback.issues[key]} id={feedback.errorId(key)} />
    </div>
  );

  const isTutor = values.accountType === 'tutor';

  return (
    <AuthFrame kind={isTutor ? 'tutor' : 'learner'}>
      <section className="auth-card auth-card--register" aria-labelledby="auth-register-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name={isTutor ? 'create_offering' : 'signup_account'} size={44} animated />
            <span>ĐĂNG KÝ TÀI KHOẢN</span>
          </div>
          <h2 id="auth-register-title">
            Tạo tài khoản {isTutor ? 'gia sư' : 'người học'}
          </h2>
          <p>
            {isTutor
              ? 'Chủ tài khoản từ đủ 18 tuổi, khai báo thông tin nghề nghiệp và xác nhận Điều khoản & Bản cam kết Gia sư.'
              : 'Chủ tài khoản từ đủ 18 tuổi, xác nhận Điều khoản sử dụng và Bản cam kết Người học / Phụ huynh.'}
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
                allowFacebook={false}
              />
              <p className="auth-form__foot auth-form__note" style={{ marginTop: 8 }}>
                Facebook chỉ dùng để đăng nhập cho tài khoản đã chủ động liên kết trong Cài đặt bảo mật.
              </p>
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
          <RegistrationErrorSummary feedback={feedback} />
          <div className="auth-form__grid">
            {field('fullName', 'Họ và tên đầy đủ', { autoComplete: 'name', placeholder: 'Họ và tên trên CCCD' })}
            {field('birthDate', 'Ngày sinh (bắt buộc ≥ 18 tuổi)', { type: 'date' })}
            {field('accountType', 'Bạn là', {
              select: [
                ['', 'Chọn vai trò'],
                ['learner', 'Người học (≥ 18 tuổi)'],
                ['parent', 'Phụ huynh / Người đại diện hợp pháp'],
                ['tutor', 'Gia sư'],
              ],
            })}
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
              className: 'auth-field--full',
            })}
            {passwordField('password', 'Mật khẩu', showPassword, setShowPassword)}
            {passwordField('confirmPassword', 'Xác nhận mật khẩu', showConfirm, setShowConfirm)}
          </div>

          {isTutor && (
            <div style={{ marginTop: 14 }}>
              <TutorOccupationFieldset
                value={occupationDraft}
                onChange={(next) => {
                  setOccupationDraft(next);
                  if (error) setError('');
                }}
                legalFullName={values.fullName.trim() || '[Họ tên bạn nhập ở trên]'}
                showValidation={showOccValidation}
              />
            </div>
          )}

          {error && (
            <p className="auth-message auth-message--error" role="alert">
              {error}
            </p>
          )}

          <button className="auth-button auth-button--primary" type="submit" data-testid="register-continue-consent-btn">
            <FileCheck2 size={17} aria-hidden="true" style={{ marginRight: 6 }} />
            Tiếp tục: Đọc Điều khoản &amp; Ký Bản cam kết
          </button>

          <p className="auth-form__foot">
            Đã có tài khoản? <Link to={authPath('/login', redirect)}>Đăng nhập</Link> ·{' '}
            <Link to="/policies">Điều khoản &amp; Chính sách</Link>
          </p>
        </form>
      </section>

      <SequentialConsentModal
        open={consentModalOpen}
        role={pendingPayload?.registeredRole || (isTutor ? 'tutor' : 'learner')}
        learnerVariant={values.accountType === 'parent' ? 'guardian' : 'self'}
        occupationType={pendingPayload?.normalizedOccupation?.occupationType || occupationDraft.occupationType}
        schoolType={pendingPayload?.normalizedOccupation?.schoolType || occupationDraft.schoolType}
        legalFullName={values.fullName.trim()}
        verifiedDob={values.birthDate}
        accountId={values.username ? `@${values.username}` : 'Cấp phát khi hoàn tất'}
        occupationDisplay={pendingPayload?.normalizedOccupation?.occupationLabel || ''}
        workplaceDisplay={pendingPayload?.normalizedOccupation?.workplaceDisplay || ''}
        specialtyDisplay={pendingPayload?.normalizedOccupation?.specialty || ''}
        onDecline={() => setConsentModalOpen(false)}
        onComplete={handleConsentComplete}
      />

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
