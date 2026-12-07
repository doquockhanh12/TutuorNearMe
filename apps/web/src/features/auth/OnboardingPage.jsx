import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BadgeCheck, FileCheck2, ShieldCheck } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import ApiOnboardingEntry from './ApiOnboardingEntry.jsx';
import { isApiMode } from '../../api/mode.js';
import useAuth from './DemoAuthContext.jsx';
import { authErrorMessage } from './authErrors.js';
import { defaultDestination } from './authUtils.js';
import { roleLabel } from './authV5.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';
import TutorOccupationFieldset from '../../components/TutorOccupationFieldset.jsx';
import SequentialConsentModal from '../../components/SequentialConsentModal.jsx';
import { validateTutorOccupationProfile } from '../../data/schoolCatalog.js';
import { startIdentityVerification as startIdentityVerificationApi } from '../../api/tutor.js';
import '../../components/legal-compliance.css';

const ONBOARDING_DRAFT_PREFIX = 'tnm_onboarding_draft_';

function onboardingDraftKey(flowId) {
  return flowId ? `${ONBOARDING_DRAFT_PREFIX}${flowId}` : '';
}

function readOnboardingDraft(flowId) {
  const key = onboardingDraftKey(flowId);
  if (!key) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeOnboardingDraft(flowId, draft) {
  const key = onboardingDraftKey(flowId);
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Storage may be unavailable in restricted contexts
  }
}

function clearOnboardingDraft(flowId) {
  const key = onboardingDraftKey(flowId);
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Storage may be unavailable in restricted contexts
  }
}

const ACTIVATION_STEPS = [
  'role_required',
  'occupation_required',
  'profile_required',
  'identity_verification_required',
  'ekyc_required',
  'consents_required',
  'ready_to_complete',
];

const INITIAL_OCCUPATION = {
  occupationType: 'student',
  schoolId: '',
  schoolIds: [],
  customOccupation: '',
  customWorkplace: '',
  specialty: '',
  schoolType: 'Công lập',
  declaredGeneralSchoolIds: [],
};

function ekycStatusLabel(status) {
  switch (status) {
    case 'verified':
      return 'Đã xác minh danh tính';
    case 'pending':
    case 'in_progress':
    case 'submitted':
      return 'Đang chờ duyệt xác minh danh tính';
    case 'rejected':
    case 'failed':
      return 'Xác minh danh tính chưa đạt — cần thực hiện lại';
    default:
      return 'Chưa hoàn tất xác minh danh tính (eKYC)';
  }
}

export default function OnboardingPage() {
  return isApiMode() ? <ApiOnboardingEntry /> : <DemoOnboardingPage />;
}

function DemoOnboardingPage() {
  const {
    readFlow,
    verifySignup,
    attachPhone,
    completeSignup,
    startIdentityVerification,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const flowId = new URLSearchParams(location.search).get('flow') || '';

  const initialDraft = readOnboardingDraft(flowId);

  const [flow, setFlow] = useState(null);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const [role, setRole] = useState(
    initialDraft?.role === 'learner' || initialDraft?.role === 'tutor' ? initialDraft.role : 'learner',
  );
  const [learnerVariant, setLearnerVariant] = useState(
    initialDraft?.learnerVariant === 'guardian' ? 'guardian' : 'self',
  );
  const [occupationDraft, setOccupationDraft] = useState(() =>
    initialDraft?.occupationDraft && typeof initialDraft.occupationDraft === 'object'
      ? { ...INITIAL_OCCUPATION, ...initialDraft.occupationDraft }
      : INITIAL_OCCUPATION,
  );
  const [showOccValidation, setShowOccValidation] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [consents, setConsents] = useState(initialDraft?.consents ?? null);
  const [ekycStatus, setEkycStatus] = useState('not_started');
  const [ekycNotice, setEkycNotice] = useState('');
  const [ekycBusy, setEkycBusy] = useState(false);
  const [startEkycAfterComplete, setStartEkycAfterComplete] = useState(
    Boolean(initialDraft?.startEkycAfterComplete),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resetTimerRef = useRef(0);
  const draftFlowIdRef = useRef(flowId);

  useEffect(() => () => clearTimeout(resetTimerRef.current), []);

  useEffect(() => {
    if (draftFlowIdRef.current === flowId) return;
    draftFlowIdRef.current = flowId;
    const draft = readOnboardingDraft(flowId);
    if (draft) {
      if (draft.role === 'learner' || draft.role === 'tutor') setRole(draft.role);
      if (draft.learnerVariant === 'self' || draft.learnerVariant === 'guardian') {
        setLearnerVariant(draft.learnerVariant);
      }
      if (draft.occupationDraft && typeof draft.occupationDraft === 'object') {
        setOccupationDraft({ ...INITIAL_OCCUPATION, ...draft.occupationDraft });
      }
      setConsents(draft.consents ?? null);
      setStartEkycAfterComplete(Boolean(draft.startEkycAfterComplete));
    } else {
      setRole('learner');
      setLearnerVariant('self');
      setOccupationDraft(INITIAL_OCCUPATION);
      setConsents(null);
      setStartEkycAfterComplete(false);
    }
  }, [flowId]);

  useEffect(() => {
    if (!flowId || draftFlowIdRef.current !== flowId) return;
    writeOnboardingDraft(flowId, {
      role,
      learnerVariant,
      occupationDraft,
      consents,
      startEkycAfterComplete,
    });
  }, [flowId, role, learnerVariant, occupationDraft, consents, startEkycAfterComplete]);

  const syncFlowState = (nextFlow) => {
    setFlow(nextFlow);
    if (nextFlow?.nextStep !== 'role_required' && (nextFlow?.role === 'learner' || nextFlow?.role === 'tutor')) {
      setRole(nextFlow.role);
    } else if (nextFlow?.role === 'learner' || nextFlow?.role === 'tutor') {
      const draft = readOnboardingDraft(flowId);
      if (!draft?.role) setRole(nextFlow.role);
    }
    const nextEkyc =
      nextFlow?.identityVerificationStatus ||
      nextFlow?.identityStatus ||
      nextFlow?.ekycStatus ||
      'not_started';
    setEkycStatus(nextEkyc);
  };

  useEffect(() => {
    let active = true;
    if (!/^[a-f0-9-]{36}$/i.test(flowId) || !readFlow) {
      setError('Phiên đăng ký chưa hợp lệ. Hãy bắt đầu lại.');
      return;
    }
    readFlow(flowId).then(result => {
      if (!active) return;
      if (result.ok) syncFlowState(result.data);
      else setError(authErrorMessage(result, 'signup'));
    });
    return () => { active = false; };
  }, [flowId]);

  const isMethodLink = flow?.kind === 'oauth' && flow?.verificationTarget === 'current_phone';
  const isActivationStep = Boolean(flow && ACTIVATION_STEPS.includes(flow.nextStep));
  const isIdentityGateStep =
    flow?.nextStep === 'identity_verification_required' || flow?.nextStep === 'ekyc_required';

  const activeRole =
    flow?.nextStep === 'role_required'
      ? role
      : flow?.role === 'learner' || flow?.role === 'tutor'
        ? flow.role
        : role;

  const occCheck = validateTutorOccupationProfile(occupationDraft, occupationDraft);
  const hasAcceptedConsents = Boolean(
    consents?.termsAcceptance?.version &&
      consents?.termsAcceptance?.contentHash &&
      consents?.commitmentAcceptance?.version &&
      consents?.commitmentAcceptance?.contentHash,
  );

  const handleRoleChange = (nextRole) => {
    setRole(nextRole);
    setConsents(null);
    setError('');
  };

  const handleLearnerVariantChange = (nextVariant) => {
    setLearnerVariant(nextVariant);
    setConsents(null);
    setError('');
  };

  const handleOccupationChange = (nextOcc) => {
    if (nextOcc.occupationType !== occupationDraft.occupationType) {
      setConsents(null);
    }
    setOccupationDraft(nextOcc);
    if (error) setError('');
  };

  const handleOpenConsentModal = () => {
    setError('');
    if (activeRole === 'tutor') {
      setShowOccValidation(true);
      if (!occCheck.ok) {
        setError(occCheck.error);
        return;
      }
    }
    setConsentModalOpen(true);
  };

  const handleStartEkyc = async () => {
    if (ekycBusy || busy) return;
    setEkycBusy(true);
    setError('');
    setEkycNotice('');
    try {
      const result = startIdentityVerification
        ? await startIdentityVerification(ekycStatus === 'rejected' || ekycStatus === 'failed')
        : await startIdentityVerificationApi(
            crypto.randomUUID(),
            ekycStatus === 'rejected' || ekycStatus === 'failed',
          );

      if (result?.redirecting) {
        clearOnboardingDraft(flowId);
        return;
      }

      if (result?.ok) {
        const nextStatus = result.data?.status || 'pending';
        setStartEkycAfterComplete(false);
        setEkycStatus(nextStatus);
        setEkycNotice('Đã khởi tạo phiên xác minh danh tính. Hoàn tất bước kiểm tra và cập nhật trạng thái bên dưới.');
        if (readFlow) {
          const latest = await readFlow(flowId);
          if (latest.ok) syncFlowState(latest.data);
        }
        return;
      }

      if (result?.status === 401 || result?.code === 'AUTH_SESSION_INVALID') {
        setStartEkycAfterComplete(true);
        setEkycNotice(
          hasAcceptedConsents
            ? 'Nút Hoàn tất kích hoạt đã sẵn sàng — bấm Hoàn tất kích hoạt để nhận phiên và tiếp tục xác minh danh tính.'
            : 'Vui lòng đọc Điều khoản & ký Bản cam kết ở bước bên dưới để mở khóa nút Hoàn tất kích hoạt; hệ thống sẽ tự động mở xác minh danh tính ngay sau khi kích hoạt.',
        );
        return;
      }

      setError(authErrorMessage(result || { status: 0 }, 'signup'));
    } catch {
      setError('Không thể khởi tạo phiên xác minh danh tính lúc này.');
    } finally {
      setEkycBusy(false);
    }
  };

  const handleRefreshFlow = async () => {
    if (!readFlow || busy) return;
    setBusy(true);
    setError('');
    try {
      const latest = await readFlow(flowId);
      if (latest.ok) syncFlowState(latest.data);
      else setError(authErrorMessage(latest, 'signup'));
    } finally {
      setBusy(false);
    }
  };

  const submit = async event => {
    event.preventDefault();
    if (busy || !flow) return;
    const step = flow.nextStep;
    const isSubmitStep =
      step === 'phone_required' ||
      step === 'phone_verification' ||
      ACTIVATION_STEPS.includes(step);
    if (!isSubmitStep) return;

    if (!isMethodLink && isActivationStep) {
      if (activeRole === 'tutor') {
        setShowOccValidation(true);
        if (!occCheck.ok) {
          setError(occCheck.error);
          return;
        }
      }
      if (!hasAcceptedConsents) {
        setError('Vui lòng đọc Điều khoản sử dụng và ký Bản cam kết theo vai trò trước khi hoàn tất kích hoạt.');
        return;
      }
      if (isIdentityGateStep && ekycStatus !== 'verified' && !startEkycAfterComplete) {
        setError('Vui lòng hoàn tất xác minh danh tính (eKYC) trước khi kích hoạt tài khoản.');
        return;
      }
    }

    clearTimeout(resetTimerRef.current);
    setBusy(true);
    setError('');
    if (step === 'phone_verification') setOtpStatus('checking');
    try {
      let result;
      if (step === 'phone_required') {
        result = await attachPhone(flowId, phone);
      } else if (step === 'phone_verification') {
        result = await verifySignup(flowId, { otp });
      } else {
        const metadata = isMethodLink
          ? undefined
          : {
              role: activeRole,
              ...(activeRole === 'learner' ? { learnerVariant } : {}),
              ...(activeRole === 'tutor' && occCheck.ok ? { occupationProfile: occCheck.normalized } : {}),
              legalConsents: consents,
              startEkycAfterComplete,
            };
        result = await completeSignup(
          flowId,
          step === 'role_required' ? activeRole : undefined,
          metadata,
        );
      }

      if (!result.ok) {
        setError(authErrorMessage(result, 'signup'));
        if (step === 'phone_verification') {
          setOtpStatus('bad');
          resetTimerRef.current = setTimeout(() => {
            setOtpStatus('idle');
            setOtp('');
          }, 900);
        }
        return;
      }

      if (result.redirecting) {
        clearOnboardingDraft(flowId);
        return;
      }
      if (step === 'phone_verification') setOtpStatus('ok');
      setOtp('');
      if (result.user || result.completed) {
        clearOnboardingDraft(flowId);
        const resolvedRole = result.user?.role || result.data?.role || activeRole;
        navigate(
          startEkycAfterComplete
            ? resolvedRole === 'tutor'
              ? '/tutor/profile?ekyc=start'
              : '/learner/profile?ekyc=start'
            : defaultDestination(resolvedRole),
          { replace: true },
        );
      } else if (readFlow) {
        const latest = await readFlow(flowId);
        if (latest.ok) {
          syncFlowState(latest.data);
          setOtpStatus('idle');
        } else {
          setError(authErrorMessage(latest, 'signup'));
        }
      }
    } catch {
      setError(
        step === 'phone_required'
          ? 'Số điện thoại chưa đúng định dạng.'
          : 'Không thể hoàn tất bước xác minh lúc này. Vui lòng thử lại.',
      );
      if (step === 'phone_verification') setOtpStatus('bad');
    } finally {
      setBusy(false);
    }
  };

  const canActivate =
    flow?.nextStep === 'phone_required'
      ? phone.trim().length >= 9
      : flow?.nextStep === 'phone_verification'
        ? otp.trim().length >= 4
        : isActivationStep
          ? isMethodLink ||
            (hasAcceptedConsents &&
              (!isIdentityGateStep || ekycStatus === 'verified' || startEkycAfterComplete))
          : false;

  const activeEkycNotice =
    startEkycAfterComplete && ekycStatus !== 'verified'
      ? hasAcceptedConsents
        ? 'Nút Hoàn tất kích hoạt đã sẵn sàng — bấm Hoàn tất kích hoạt để nhận phiên và tiếp tục xác minh danh tính.'
        : 'Vui lòng đọc Điều khoản & ký Bản cam kết ở bước bên dưới để mở khóa nút Hoàn tất kích hoạt; hệ thống sẽ tự động mở xác minh danh tính ngay sau khi kích hoạt.'
      : ekycNotice;

  const submitLabel = busy
    ? 'Đang xử lý…'
    : flow?.nextStep === 'phone_required'
      ? 'Gửi mã xác minh'
      : flow?.nextStep === 'phone_verification' || isMethodLink
        ? 'Xác nhận và tiếp tục'
        : 'Hoàn tất kích hoạt';

  return (
    <AuthFrame kind={activeRole === 'tutor' ? 'tutor' : 'learner'}>
      <section className="auth-card auth-card--register" aria-labelledby="auth-onboarding-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="otp_verification" size={44} animated />
            <span>{isMethodLink ? 'LIÊN KẾT PHƯƠNG THỨC' : 'HOÀN TẤT ĐĂNG KÝ'}</span>
          </div>
          <h2 id="auth-onboarding-title">
            {isActivationStep && !isMethodLink ? 'Kích hoạt tài khoản TutorNearMe' : 'Xác minh tài khoản'}
          </h2>
          <p>
            {isMethodLink
              ? 'Xác minh SĐT chính trước khi tiếp tục liên kết tài khoản Google/Facebook.'
              : 'Hoàn tất xác minh liên hệ, khai báo thông tin vai trò và xác nhận bản cam kết để sử dụng đầy đủ tính năng.'}
          </p>
        </header>

        {!flow && !error && (
          <p className="auth-message auth-message--info" role="status">
            Đang tải trạng thái xác minh…
          </p>
        )}

        {flow?.nextStep === 'email_verification' ? (
          <div className="auth-form">
            <p className="auth-message auth-message--info" role="status">
              Mở liên kết trong email để xác minh địa chỉ chính. Kiểm tra cả thư rác; đừng gửi lại liên tục.
            </p>
            <button
              type="button"
              className="auth-button auth-button--secondary"
              onClick={handleRefreshFlow}
              disabled={busy}
            >
              Kiểm tra lại trạng thái xác minh
            </button>
            <p className="auth-form__foot">
              <Link to="/login">Quay lại đăng nhập</Link>
            </p>
          </div>
        ) : flow && (
          <form className="auth-form" onSubmit={submit} noValidate>
            {flow.nextStep === 'phone_required' && (
              <label className="auth-field">
                <span>Số điện thoại chính</span>
                <input
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={event => setPhone(event.target.value)}
                  placeholder="+84…"
                  required
                />
              </label>
            )}

            {flow.nextStep === 'phone_verification' && (
              <div className="auth-field">
                <label htmlFor="onboarding-otp-input">
                  <span>
                    {flow.verificationTarget === 'current_phone'
                      ? 'Mã xác minh SĐT chính hiện tại để liên kết phương thức'
                      : 'Mã xác minh số điện thoại'}
                  </span>
                </label>
                <OtpCodeInput
                  id="onboarding-otp-input"
                  label={
                    flow.verificationTarget === 'current_phone'
                      ? 'Mã xác minh SĐT chính hiện tại để liên kết phương thức'
                      : 'Mã xác minh số điện thoại'
                  }
                  value={otp}
                  onChange={(next) => {
                    clearTimeout(resetTimerRef.current);
                    setOtp(next);
                    if (otpStatus !== 'idle') setOtpStatus('idle');
                  }}
                  status={otpStatus}
                  statusMessage={otpStatus === 'checking' ? 'Đang kiểm tra mã…' : ''}
                  disabled={busy}
                  required
                />
              </div>
            )}

            {isActivationStep && !isMethodLink && (
              <>
                <div
                  className="auth-message auth-message--info"
                  role="region"
                  aria-label="Thứ tự các bước kích hoạt tài khoản"
                  style={{ marginBottom: 4, fontSize: '0.84rem', lineHeight: 1.5 }}
                >
                  <strong>Thứ tự kích hoạt:</strong>{' '}
                  <span>1. Khai báo hồ sơ</span> → <span>2. Ký 2 văn bản pháp lý</span> →{' '}
                  <span>3. Xác minh danh tính (eKYC)</span> → <span>4. Hoàn tất kích hoạt</span>
                </div>
                {flow.nextStep === 'role_required' ? (
                  <label className="auth-field">
                    <span>Vai trò tài khoản</span>
                    <select value={role} onChange={event => handleRoleChange(event.target.value)}>
                      <option value="learner">Người học / Phụ huynh</option>
                      <option value="tutor">Gia sư</option>
                    </select>
                  </label>
                ) : (
                  <div className="auth-message auth-message--info" role="status">
                    Vai trò đang kích hoạt: <strong>{roleLabel(activeRole)}</strong>
                  </div>
                )}

                {activeRole === 'learner' ? (
                  <label className="auth-field">
                    <span>Đối tượng đăng ký tài khoản</span>
                    <select
                      value={learnerVariant}
                      onChange={event => handleLearnerVariantChange(event.target.value)}
                    >
                      <option value="self">Chủ tài khoản tự đăng ký học (≥ 18 tuổi)</option>
                      <option value="guardian">Phụ huynh hoặc người đại diện hợp pháp</option>
                    </select>
                  </label>
                ) : (
                  <TutorOccupationFieldset
                    value={occupationDraft}
                    onChange={handleOccupationChange}
                    legalFullName={flow.legalName || flow.fullName || ''}
                    showValidation={showOccValidation}
                  />
                )}

                {(isIdentityGateStep || ekycStatus !== 'verified') && (
                  <div className="auth-account-choices" data-testid="onboarding-ekyc-card">
                    <legend style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <ShieldCheck size={16} aria-hidden="true" />
                      <span>Xác minh danh tính (eKYC)</span>
                    </legend>
                    <p style={{ margin: '6px 0 10px', fontSize: '0.88rem', lineHeight: 1.5 }}>
                      Trạng thái: <strong>{ekycStatusLabel(ekycStatus)}</strong>
                    </p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      <button
                        type="button"
                        className="auth-button auth-button--secondary auth-button--compact"
                        onClick={handleStartEkyc}
                        disabled={ekycBusy || busy}
                        data-testid="onboarding-start-ekyc-btn"
                      >
                        {ekycBusy ? 'Đang khởi tạo…' : 'Bắt đầu xác minh danh tính (eKYC)'}
                      </button>
                      {isIdentityGateStep && (
                        <button
                          type="button"
                          className="auth-button auth-button--secondary auth-button--compact"
                          onClick={handleRefreshFlow}
                          disabled={busy}
                        >
                          Kiểm tra lại trạng thái
                        </button>
                      )}
                    </div>
                    {activeEkycNotice && (
                      <p className="auth-message auth-message--info" role="status" style={{ marginTop: 10 }}>
                        {activeEkycNotice}
                      </p>
                    )}
                    {!isIdentityGateStep && (
                      <p style={{ margin: '8px 0 0', fontSize: '0.82rem', color: 'var(--auth-muted)' }}>
                        Bạn cũng có thể hoàn tất hoặc xem trạng thái eKYC tại{' '}
                        <Link to={activeRole === 'tutor' ? '/tutor/profile' : '/learner/profile'}>
                          Hồ sơ {activeRole === 'tutor' ? 'gia sư' : 'cá nhân'}
                        </Link>{' '}
                        sau khi kích hoạt.
                      </p>
                    )}
                  </div>
                )}

                <div className="auth-account-choices" data-testid="onboarding-consent-card">
                  <legend style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FileCheck2 size={16} aria-hidden="true" />
                    <span>Điều khoản sử dụng &amp; Bản cam kết</span>
                  </legend>
                  <p style={{ margin: '6px 0 10px', fontSize: '0.88rem', lineHeight: 1.5 }}>
                    Đọc và xác nhận 2 văn bản pháp lý tương ứng với vai trò{' '}
                    <strong>{activeRole === 'tutor' ? 'Gia sư' : 'Người học / Phụ huynh'}</strong>.
                  </p>
                  <button
                    type="button"
                    className="auth-button auth-button--secondary"
                    onClick={handleOpenConsentModal}
                    disabled={busy}
                    data-testid="onboarding-open-consent-btn"
                  >
                    <FileCheck2 size={17} aria-hidden="true" />
                    <span>
                      {hasAcceptedConsents
                        ? 'Đã ký 2 văn bản — Xem lại'
                        : 'Đọc Điều khoản & Ký Bản cam kết'}
                    </span>
                  </button>

                  {hasAcceptedConsents ? (
                    <div className="auth-provider-state" role="status" style={{ marginTop: 10, marginBottom: 0 }}>
                      <BadgeCheck size={18} aria-hidden="true" />
                      <span>
                        Đã xác nhận Điều khoản ({consents.termsAcceptance.version}) và Bản cam kết (
                        {consents.commitmentAcceptance.version}).
                      </span>
                    </div>
                  ) : (
                    <p style={{ margin: '8px 0 0', fontSize: '0.82rem', color: 'var(--auth-muted)' }}>
                      Cần hoàn tất xác nhận cả 2 văn bản để mở khóa nút Hoàn tất kích hoạt.
                    </p>
                  )}
                </div>
              </>
            )}

            {['phone_required', 'phone_verification', ...ACTIVATION_STEPS].includes(flow.nextStep) ? (
              <button
                type="submit"
                className="auth-button auth-button--primary"
                disabled={busy || !canActivate}
                data-testid="onboarding-complete-btn"
              >
                {submitLabel}
              </button>
            ) : (
              <p className="auth-message auth-message--info" role="status">
                Phiên chưa sẵn sàng cho thao tác tiếp theo. Hãy kiểm tra hướng dẫn xác minh hoặc quay lại đăng nhập.
              </p>
            )}
          </form>
        )}

        {error && (
          <p className="auth-message auth-message--error" role="alert">
            {error}
          </p>
        )}
        {error && (
          <p className="auth-form__foot">
            <Link to="/login">Quay lại đăng nhập</Link>
          </p>
        )}

        <p className="auth-form__foot">
          <Link to="/policies">Xem Điều khoản &amp; Chính sách</Link>
        </p>
      </section>

      <SequentialConsentModal
        open={consentModalOpen}
        role={activeRole}
        learnerVariant={learnerVariant}
        occupationType={occupationDraft.occupationType}
        schoolType={occupationDraft.schoolType}
        legalFullName={flow?.legalName || flow?.fullName || ''}
        verifiedDob={flow?.verifiedDob || ''}
        accountId={flow?.accountId || flow?.email || flow?.phone || 'Cấp phát khi hoàn tất'}
        occupationDisplay={occCheck.ok ? occCheck.normalized.occupationLabel : ''}
        workplaceDisplay={occCheck.ok ? occCheck.normalized.workplaceDisplay : ''}
        specialtyDisplay={occCheck.ok ? occCheck.normalized.specialty : ''}
        onDecline={() => setConsentModalOpen(false)}
        onComplete={(acceptedConsents) => {
          setConsents(acceptedConsents);
          setConsentModalOpen(false);
          setError('');
        }}
      />
    </AuthFrame>
  );
}
