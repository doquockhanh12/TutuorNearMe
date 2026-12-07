import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, FileCheck2, KeyRound, ShieldCheck, UserCheck } from 'lucide-react';
import AuthFrame from './AuthFrame.jsx';
import AuthLucianStepper from './AuthLucianStepper.jsx';
import useDemoAuth from './DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { authPath } from './authUtils.js';
import { authSuccessTarget } from './AuthNavigation.jsx';
import ApiRoleOnboardingPage from './ApiRoleOnboardingPage.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import TutorOccupationFieldset from '../../components/TutorOccupationFieldset.jsx';
import LearnerProfileFieldset, {
  resolveLearnerCommitmentFields,
} from '../../components/LearnerProfileFieldset.jsx';
import SequentialConsentModal from '../../components/SequentialConsentModal.jsx';
import { validateTutorOccupationProfile } from '../../data/schoolCatalog.js';
import '../../components/legal-compliance.css';
import './auth-flow-pages.css';

const STEPS = ['Kế thừa định danh', 'Hồ sơ vai trò', 'Điều khoản & Hoàn tất'];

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

export default function CreateSecondRolePage() {
  return isApiMode() ? <ApiRoleOnboardingPage /> : <DemoSecondRolePage />;
}

function DemoSecondRolePage() {
  const auth = useDemoAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const search = new URLSearchParams(location.search);
  const redirect = search.get('redirect');
  const queryTarget = search.get('target');
  const targetRole =
    queryTarget === 'learner' || queryTarget === 'tutor'
      ? queryTarget
      : auth.user?.role === 'tutor'
        ? 'learner'
        : 'tutor';

  const [step, setStep] = useState(0);
  const [occupationDraft, setOccupationDraft] = useState(INITIAL_OCCUPATION);
  const [showOccValidation, setShowOccValidation] = useState(false);
  const [learnerVariant, setLearnerVariant] = useState('self');
  const [learnerProfile, setLearnerProfile] = useState({
    relationship: '',
    customRelationship: '',
    studentFullName: '',
    grade: '',
    schoolId: '',
  });
  const [showLearnerValidation, setShowLearnerValidation] = useState(false);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [consents, setConsents] = useState(null);
  const [error, setError] = useState('');

  const isTutorTarget = targetRole === 'tutor';
  const targetLabel = isTutorTarget ? 'Gia sư' : 'Học viên';

  const occCheck = useMemo(
    () => validateTutorOccupationProfile(occupationDraft, occupationDraft),
    [occupationDraft],
  );
  const learnerCheck = useMemo(
    () => resolveLearnerCommitmentFields(learnerProfile, learnerVariant),
    [learnerProfile, learnerVariant],
  );

  const hasAcceptedConsents = Boolean(
    consents?.termsAcceptance?.version &&
      consents?.termsAcceptance?.contentHash &&
      consents?.commitmentAcceptance?.version &&
      consents?.commitmentAcceptance?.contentHash,
  );

  const handleStepNext = () => {
    setError('');
    if (step === 0) {
      setStep(1);
      return;
    }
    if (step === 1) {
      if (isTutorTarget) {
        setShowOccValidation(true);
        if (!occCheck.ok) {
          setError(occCheck.error);
          return;
        }
      } else {
        setShowLearnerValidation(true);
        if (!learnerCheck.ok) {
          setError(learnerCheck.error);
          return;
        }
      }
      setStep(2);
    }
  };

  const handleFinalizeRole = async () => {
    setError('');
    if (!hasAcceptedConsents) {
      setConsentModalOpen(true);
      return;
    }

    if (auth.user && auth.createSecondaryRole) {
      const created = auth.createSecondaryRole(targetRole, {
        learnerVariant,
        ...(isTutorTarget && occCheck.normalized
          ? {
              occupationProfile: occCheck.normalized,
              university: occCheck.normalized.workplaceDisplay,
            }
          : {}),
        ...(!isTutorTarget
          ? {
              learnerProfile: {
                ...learnerProfile,
                relationshipDisplay: learnerCheck.relationshipDisplay,
                studentFullName: learnerCheck.studentFullName,
                gradeDisplay: learnerCheck.gradeDisplay,
                schoolDisplay: learnerCheck.schoolDisplay,
                schoolId: learnerCheck.schoolId,
              },
              ...(learnerCheck.schoolId ? { schoolId: learnerCheck.schoolId } : {}),
            }
          : {}),
        legalConsents: consents,
      });
      if (created?.error) {
        setError(created.error);
        return;
      }
    }
    navigate(authSuccessTarget(location.search, targetRole), { replace: true });
  };

  return (
    <AuthFrame kind={isTutorTarget ? 'tutor' : 'learner'}>
      <section className="auth-card auth-card--register" aria-labelledby="create-second-role-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name={isTutorTarget ? 'create_offering' : 'signup_account'} size={44} animated />
            <span>TẠO VAI TRÒ MỚI CÙNG ĐỊNH DANH</span>
          </div>
          <h2 id="create-second-role-title">Tạo hồ sơ {targetLabel}</h2>
          <p>
            Kế thừa thông tin đã xác minh từ tài khoản gốc và hoàn tất riêng hồ sơ cùng bản cam kết cho vai trò {targetLabel}.
          </p>
        </header>

        <AuthLucianStepper
          ariaLabel="Các bước tạo vai trò mới"
          steps={STEPS}
          currentStep={step}
          onSelectStep={(nextStep) => {
            if (nextStep <= step) {
              setError('');
              setStep(nextStep);
            }
          }}
        />

        <div className="afp-stack">
          {step === 0 && (
            <div className="afp-panel" data-testid="create-role-step-0">
              <div className="afp-panel__head">
                <span className="afp-panel__icon" aria-hidden="true">
                  <ShieldCheck size={18} strokeWidth={1.5} />
                </span>
                <div>
                  <p className="afp-panel__title">Thông tin được dùng lại từ định danh gốc</p>
                  <p className="afp-panel__desc">
                    Dùng mật khẩu TutorNearMe và giấy tờ định danh còn hiệu lực cho vai trò mới.
                  </p>
                </div>
              </div>

              <ul className="afp-list">
                <li className="afp-list__item">
                  <span className="afp-list__ic" aria-hidden="true">
                    <KeyRound size={18} strokeWidth={1.5} />
                  </span>
                  <div className="afp-list__body">
                    <strong>Mật khẩu và liên hệ chính</strong>
                    <span>
                      {auth.user?.email || auth.user?.phone || 'Dùng lại thông tin đăng nhập chính và mật khẩu hiện tại của bạn.'}
                    </span>
                  </div>
                </li>
                <li className="afp-list__item">
                  <span className="afp-list__ic" aria-hidden="true">
                    <UserCheck size={18} strokeWidth={1.5} />
                  </span>
                  <div className="afp-list__body">
                    <strong>
                      {auth.user?.identityVerificationStatus === 'verified'
                        ? 'Thông tin cá nhân đã xác minh'
                        : 'Thông tin cá nhân (chưa xác minh eKYC)'}
                    </strong>
                    <span>
                      {auth.user?.fullName
                        ? `${auth.user.fullName} · Tiếp tục dùng cho hồ sơ ${targetLabel} mới.`
                        : 'Họ tên và ngày sinh sẽ được đối chiếu sau khi hoàn tất eKYC.'}
                    </span>
                  </div>
                </li>
                <li className="afp-list__item">
                  <span className="afp-list__ic" aria-hidden="true">
                    <CheckCircle2 size={18} strokeWidth={1.5} />
                  </span>
                  <div className="afp-list__body">
                    <strong>Kết quả xác minh danh tính (eKYC)</strong>
                    <span>
                      {auth.user?.identityVerificationStatus === 'verified'
                        ? 'Kết quả còn hiệu lực được áp dụng sang vai trò mới; hồ sơ, ví và đánh giá vẫn tách biệt riêng.'
                        : 'Chưa hoàn tất eKYC — họ tên và ngày sinh sẽ giữ trạng thái Chưa xác minh cho tới khi hoàn tất luồng eKYC của hệ thống.'}
                    </span>
                  </div>
                </li>
              </ul>

              <button
                type="button"
                className="auth-button auth-button--primary"
                data-testid="create-role-next-0"
                onClick={handleStepNext}
              >
                <span>Tiếp tục thiết lập hồ sơ {targetLabel}</span>
                <ArrowRight size={18} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          )}

          {step === 1 && (
            <div className="afp-stack" data-testid="create-role-step-1">
              {isTutorTarget ? (
                <TutorOccupationFieldset
                  value={occupationDraft}
                  onChange={(next) => {
                    setOccupationDraft(next);
                    if (error) setError('');
                  }}
                  legalFullName={auth.user?.fullName || 'Chủ tài khoản đã xác minh'}
                  showValidation={showOccValidation}
                />
              ) : (
                <div className="afp-stack">
                  <div className="afp-panel">
                    <label className="auth-field" htmlFor="create-role-learner-variant">
                      <span>Đối tượng sử dụng hồ sơ Học viên *</span>
                      <select
                        id="create-role-learner-variant"
                        value={learnerVariant}
                        onChange={(event) => {
                          setLearnerVariant(event.target.value);
                          setShowLearnerValidation(false);
                          setConsents(null);
                        }}
                      >
                        <option value="self">Người học tự đăng ký (từ đủ 18 tuổi)</option>
                        <option value="guardian">Phụ huynh / Người đại diện hợp pháp</option>
                      </select>
                    </label>
                  </div>

                  <LearnerProfileFieldset
                    variant={learnerVariant}
                    value={learnerProfile}
                    onChange={(next) => {
                      setLearnerProfile(next);
                      setConsents(null);
                      if (error) setError('');
                    }}
                    showValidation={showLearnerValidation}
                  />
                </div>
              )}

              {error && (
                <p className="auth-message auth-message--error" role="alert">
                  {error}
                </p>
              )}

              <div className="afp-nav-row">
                <button
                  type="button"
                  className="auth-button auth-button--secondary"
                  onClick={() => {
                    setError('');
                    setStep(0);
                  }}
                >
                  <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
                  <span>Quay lại</span>
                </button>
                <button
                  type="button"
                  className="auth-button auth-button--primary"
                  data-testid="create-role-next-1"
                  onClick={handleStepNext}
                >
                  <span>Tiếp tục điều khoản</span>
                  <ArrowRight size={18} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="afp-stack" data-testid="create-role-step-2">
              <div className={`afp-panel${hasAcceptedConsents ? ' afp-panel--ok' : ''}`}>
                <div className="afp-panel__head">
                  <span className="afp-panel__icon" aria-hidden="true">
                    <FileCheck2 size={18} strokeWidth={1.5} />
                  </span>
                  <div>
                    <p className="afp-panel__title">Xác nhận hồ sơ &amp; bản cam kết riêng cho {targetLabel}</p>
                    <p className="afp-panel__desc">
                      Mỗi vai trò yêu cầu chấp thuận Điều khoản sử dụng và Bản cam kết độc lập. Tài liệu đầy đủ xem tại{' '}
                      <Link to="/policies">Trung tâm Pháp lý</Link>.
                    </p>
                  </div>
                </div>

                <dl className="afp-summary-grid">
                  <div className="afp-summary-row">
                    <dt>Vai trò mới</dt>
                    <dd>{targetLabel}</dd>
                  </div>
                  <div className="afp-summary-row">
                    <dt>{isTutorTarget ? 'Nghề nghiệp khai báo' : 'Nhóm hồ sơ'}</dt>
                    <dd>
                      {isTutorTarget
                        ? occCheck.normalized?.occupationLabel || 'Đã khai báo'
                        : learnerVariant === 'guardian'
                          ? 'Phụ huynh / Đại diện hợp pháp'
                          : 'Người học tự đăng ký'}
                    </dd>
                  </div>
                  <div className="afp-summary-row">
                    <dt>Phạm vi dữ liệu</dt>
                    <dd>Ví, lớp học, đánh giá và quyền đăng nhập tách biệt</dd>
                  </div>
                  <div className="afp-summary-row">
                    <dt>Chấp thuận pháp lý</dt>
                    <dd>{hasAcceptedConsents ? 'Đã ký Điều khoản & Bản cam kết' : 'Chờ xác nhận'}</dd>
                  </div>
                </dl>

                {!hasAcceptedConsents && (
                  <button
                    type="button"
                    className="auth-button auth-button--secondary"
                    data-testid="create-role-open-consent"
                    onClick={() => setConsentModalOpen(true)}
                  >
                    <FileCheck2 size={18} strokeWidth={1.5} aria-hidden="true" />
                    <span>Đọc Điều khoản &amp; Ký Bản cam kết {targetLabel}</span>
                  </button>
                )}
              </div>

              {error && (
                <p className="auth-message auth-message--error" role="alert">
                  {error}
                </p>
              )}

              <div className="afp-nav-row">
                <button
                  type="button"
                  className="auth-button auth-button--secondary"
                  onClick={() => {
                    setError('');
                    setStep(1);
                  }}
                >
                  <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
                  <span>Sửa hồ sơ</span>
                </button>
                <button
                  type="button"
                  className="auth-button auth-button--primary"
                  data-testid="create-role-submit"
                  onClick={handleFinalizeRole}
                >
                  <span>
                    {hasAcceptedConsents
                        ? 'Hoàn tất mở vai trò'
                        : 'Ký cam kết & tạo vai trò'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <p className="auth-form__foot">
            <Link to={authPath('/auth/select-role', redirect)}>Quay lại chọn vai trò</Link> ·{' '}
            <Link to="/policies">Điều khoản &amp; Chính sách</Link>
          </p>
        </div>
      </section>

      <SequentialConsentModal
        open={consentModalOpen}
        role={targetRole}
        learnerVariant={learnerVariant}
        occupationType={occCheck.normalized?.occupationType || occupationDraft.occupationType}
        schoolType={occCheck.normalized?.schoolType || occupationDraft.schoolType}
        legalFullName={auth.user?.fullName || 'Chủ tài khoản TutorNearMe'}
        verifiedDob={auth.user?.birthDate || '1998-05-15'}
        accountId={auth.user?.username ? `@${auth.user.username}` : 'Cấp phát khi hoàn tất'}
        occupationDisplay={occCheck.normalized?.occupationLabel || ''}
        workplaceDisplay={occCheck.normalized?.workplaceDisplay || ''}
        specialtyDisplay={occCheck.normalized?.specialty || ''}
        relationshipDisplay={learnerCheck.relationshipDisplay}
        studentFullName={learnerCheck.studentFullName}
        gradeDisplay={learnerCheck.gradeDisplay}
        schoolDisplay={learnerCheck.schoolDisplay}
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
