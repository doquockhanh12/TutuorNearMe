import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiClient } from '../../api/client.js';
import useAuth from './DemoAuthContext.jsx';
import AuthFrame from './AuthFrame.jsx';
import AuthLucianStepper from './AuthLucianStepper.jsx';
import EffectivePolicyReview from './EffectivePolicyReview.jsx';
import { authErrorMessage } from './authErrors.js';
import { authPath } from './authUtils.js';

const STEPS = ['Kế thừa định danh', 'Hồ sơ vai trò', 'Điều khoản & Hoàn tất'];
const METHODS = { email_password: 'Email chính và mật khẩu', phone_password: 'Số điện thoại chính và mật khẩu', google: 'Google', facebook: 'Facebook' };
const TUTOR_KINDS = { student: 'Sinh viên', university_lecturer: 'Giảng viên đại học', school_teacher: 'Giáo viên đang công tác', other: 'Khác' };
const SCHOOL_GROUPS = { PRIMARY: 'Tiểu học', LOWER_SECONDARY: 'THCS', UPPER_SECONDARY: 'THPT', UNIVERSITY: 'Đại học', COLLEGE: 'Cao đẳng' };
const TUTOR_GROUPS = { student: ['UNIVERSITY', 'COLLEGE'], university_lecturer: ['UNIVERSITY'], school_teacher: ['PRIMARY', 'LOWER_SECONDARY', 'UPPER_SECONDARY'] };
const LEARNER_GROUPS = { PRIMARY: ['PRIMARY'], MIDDLE: ['LOWER_SECONDARY'], HIGH: ['UPPER_SECONDARY'], UNIVERSITY: ['UNIVERSITY', 'COLLEGE'] };
const POLICY_KINDS = ['terms_and_policy', 'role_commitment'];

function SchoolSelect({ groups, value, onChange }) {
  const [group, setGroup] = useState(groups[0]);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [results, setResults] = useState(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams({ group, page });
    if (query.trim()) params.set('q', query.trim());
    apiClient(`/api/catalog/schools?${params}`, { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted) setResults(result);
    });
    return () => ctrl.abort();
  }, [group, query, page]);
  return <fieldset>
    <legend>Trường đang theo học hoặc công tác</legend>
    {groups.length > 1 && <label className="auth-field">Bậc trường<select value={group} onChange={event => {
      setGroup(event.target.value); setPage(1); setResults(null); onChange('');
    }}>{groups.map(id => <option key={id} value={id}>{SCHOOL_GROUPS[id]}</option>)}</select></label>}
    <label className="auth-field">Tìm trường<input type="search" value={query} maxLength={120} onChange={event => {
      setQuery(event.target.value); setPage(1); setResults(null);
    }} /></label>
    <label className="auth-field">Chọn trường<select required value={value} onChange={event => onChange(event.target.value)}>
      <option value="">Chọn từ danh mục</option>
      {results?.data?.data?.map(school => <option key={school.schoolId} value={school.schoolId}>{school.schoolName} · {school.administrativeArea}</option>)}
    </select></label>
    {results && !results.ok && <p>Chưa tải được danh mục trường. Hãy thử tìm lại.</p>}
    {page > 1 && <button type="button" onClick={() => { setPage(page - 1); setResults(null); }}>Trang trước</button>}
    {results?.data?.meta?.hasMore && <button type="button" onClick={() => { setPage(page + 1); setResults(null); }}>Trang sau</button>}
  </fieldset>;
}

function RoleDeclaration({ role, onSave, busy }) {
  const tutor = role === 'tutor';
  const [prior, setPrior] = useState(null);
  const [levels, setLevels] = useState([]);
  const [error, setError] = useState('');
  const [kind, setKind] = useState('student');
  const [guardian, setGuardian] = useState(false);
  const [minor, setMinor] = useState(false);
  const [enrolled, setEnrolled] = useState(false);
  const [levelId, setLevelId] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const path = tutor ? '/api/tutors/me/profile' : '/api/learners/me/profile';

  useEffect(() => {
    const ctrl = new AbortController();
    apiClient(path, { signal: ctrl.signal }).then(result => {
      if (ctrl.signal.aborted) return;
      if (!result.ok) { setError(authErrorMessage(result, 'signup')); return; }
      const profile = result.data;
      setPrior(profile);
      setKind(profile.occupation?.kind ?? 'student');
      setGuardian(profile.learner_profiles?.account_type === 'parent');
      setMinor(profile.studentProfile?.ageCategory === 'minor');
      setEnrolled(profile.studentProfile?.schoolAttendance === 'enrolled');
      setLevelId(profile.studentProfile?.educationLevelId || '');
      setSchoolId(profile.studentProfile?.schoolId || profile.occupation?.schoolId || '');
    });
    if (!tutor) apiClient('/api/catalog/education-levels', { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted && result.ok) setLevels(result.data);
    });
    return () => ctrl.abort();
  }, [path, tutor]);

  const occupation = prior?.occupation;
  const learner = prior?.studentProfile;
  const selectedLevel = levels.find(level => level.id === levelId);
  const schoolGroup = levels.find(level => level.id === selectedLevel?.parent_id)?.code;
  const submit = event => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const field = name => String(values.get(name) ?? '').trim();
    let body;
    if (tutor) {
      const specialty = field('specialty');
      body = { occupation: { kind, ...(kind === 'other' ? {
        occupationName: field('occupation'), workplaceName: field('workplace'),
      } : { schoolId, ...(kind === 'student' ? { major: specialty } : kind === 'university_lecturer' ? { expertise: specialty } : {
        assignedSubjects: specialty.split(',').map(subject => subject.trim()).filter(Boolean),
      }) }) } };
    } else {
      const isMinor = guardian && minor;
      body = { accountType: guardian ? 'parent' : 'learner', studentProfile: {
        fullName: field('fullName'), ageCategory: isMinor ? 'minor' : 'adult',
        schoolAttendance: enrolled ? 'enrolled' : 'not_enrolled',
        ...(enrolled ? { educationLevelId: levelId, schoolId } : {}),
        authorizedToEnroll: values.has('authorized'), voluntaryParticipation: values.has('voluntary'),
        ...(isMinor ? { guardianConsent: values.has('guardianConsent') } : {}),
      } };
    }
    if ((tutor && kind !== 'other' || !tutor && enrolled) && !schoolId) {
      setError('Vui lòng chọn trường trong danh mục.');
      return;
    }
    setError('');
    onSave(path, body);
  };

  if (!prior) return error ? <p role="status">{error}</p> : <p role="status">Đang tải hồ sơ…</p>;
  return <form className="auth-form" onSubmit={submit}>
    {tutor ? <>
      <label className="auth-field">Nghề nghiệp<select value={kind} onChange={event => { setKind(event.target.value); setSchoolId(''); }}>
        {Object.entries(TUTOR_KINDS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {kind === 'other' ? <>
        <label className="auth-field">Nghề nghiệp hiện tại<input name="occupation" defaultValue={occupation?.occupationName} required maxLength={200} /></label>
        <label className="auth-field">Đơn vị công tác<input name="workplace" defaultValue={occupation?.workplaceName} required maxLength={250} /></label>
      </> : <>
        <SchoolSelect key={kind} groups={TUTOR_GROUPS[kind]} value={schoolId} onChange={setSchoolId} />
        <label className="auth-field" key={`specialty-${kind}`}>
          {kind === 'student' ? 'Chuyên ngành' : kind === 'university_lecturer' ? 'Chuyên môn' : 'Môn được phân công (cách nhau bằng dấu phẩy)'}
          <input name="specialty" defaultValue={occupation?.kind === kind ? occupation.major || occupation.expertise || occupation.assignedSubjects?.join(', ') : ''} required />
        </label>
      </>}
    </> : <>
      <label className="auth-field">Người sử dụng hồ sơ<select value={guardian ? 'guardian' : 'self'} onChange={event => setGuardian(event.target.value === 'guardian')}>
        <option value="self">Tôi tự đăng ký</option><option value="guardian">Tôi là phụ huynh hoặc người đại diện hợp pháp</option>
      </select></label>
      <label className="auth-field">Họ và tên người học<input name="fullName" defaultValue={learner?.fullName} required minLength={2} maxLength={150} /></label>
      {guardian && <label><input type="checkbox" checked={minor} onChange={event => setMinor(event.target.checked)} /> Người học chưa đủ 18 tuổi</label>}
      <label><input type="checkbox" checked={enrolled} onChange={event => setEnrolled(event.target.checked)} /> Người học đang theo học tại trường</label>
      {enrolled && <>
        <label className="auth-field">Lớp hoặc bậc học<select required value={levelId} onChange={event => { setLevelId(event.target.value); setSchoolId(''); }}>
          <option value="">Chọn lớp hoặc bậc học</option>
          {levels.filter(level => level.is_selectable).map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
        </select></label>
        {LEARNER_GROUPS[schoolGroup] && <SchoolSelect key={schoolGroup} groups={LEARNER_GROUPS[schoolGroup]} value={schoolId} onChange={setSchoolId} />}
      </>}
      <label><input type="checkbox" name="authorized" required defaultChecked={learner?.authorizedToEnroll} /> Tôi có quyền đăng ký cho người học này.</label>
      <label><input type="checkbox" name="voluntary" required defaultChecked={learner?.voluntaryParticipation} /> Người học tự nguyện tham gia.</label>
      {guardian && minor && <label><input type="checkbox" name="guardianConsent" required defaultChecked={learner?.guardianConsent} /> Người giám hộ đồng ý cho người học tham gia.</label>}
    </>}
    {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
    <button className="auth-button auth-button--primary" disabled={busy}>Lưu hồ sơ và tiếp tục</button>
  </form>;
}

export default function ApiRoleOnboardingPage() {
  const auth = useAuth();
  const { search } = useLocation();
  const navigate = useNavigate();
  const query = new URLSearchParams(search);
  const flowId = query.get('flow');
  const redirect = query.get('redirect');
  const onboarding = auth.user?.accessScope === 'onboarding';
  const role = onboarding ? auth.user.role : query.get('target');
  const label = role === 'tutor' ? 'Gia sư' : 'Học viên';
  const selection = flowId && auth.pendingFlow?.flowId === flowId ? auth.pendingFlow : null;
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [documents, setDocuments] = useState(null);
  const [identity, setIdentity] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const effectivePolicies = POLICY_KINDS.map(kind => documents?.find(document => document.kind === kind));
  const completePolicies = effectivePolicies.every(Boolean);
  const pendingPolicies = effectivePolicies.filter(document => document && !document.acceptedAt);

  useEffect(() => {
    if (onboarding || !flowId || selection) return;
    let active = true;
    auth.readFlow(flowId).then(result => {
      if (active && (!result.ok || result.data?.state !== 'account_selection_required'))
        setError(authErrorMessage(result.ok ? { code: 'AUTH_FLOW_INVALID' } : result, 'signup'));
    });
    return () => { active = false; };
  }, [onboarding, flowId, selection, auth.readFlow]);

  useEffect(() => {
    if (!onboarding || step !== 2) return;
    const ctrl = new AbortController();
    Promise.all([
      apiClient('/api/auth/role-policies', { signal: ctrl.signal }),
      apiClient('/api/identity/verification/status', { signal: ctrl.signal }),
    ]).then(([policies, status]) => {
      if (ctrl.signal.aborted) return;
      if (policies.ok) setDocuments(policies.data.documents);
      else setError(authErrorMessage(policies, 'signup'));
      if (status.ok) setIdentity(status.data.status);
    });
    return () => ctrl.abort();
  }, [onboarding, step, auth.user?.id]);

  const run = async work => {
    setError('');
    setBusy(true);
    try {
      const result = await work();
      if (result && !result.ok) setError(authErrorMessage(result, 'signup'));
    } finally { setBusy(false); }
  };

  const create = event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const method = String(fields.get('method'));
    const password = fields.get('password');
    const passwordField = event.currentTarget.elements.namedItem('password');
    if (passwordField) passwordField.value = '';
    return run(async () => {
      if (!selection.requiresPassword && !selection.reauthenticated)
        return auth.loginProvider(method, { flowId, redirect }, false, 'role_reauth');
      const result = await auth.createRoleFromSelection({ flowId, role, initialLoginMethod: method,
        ...(password ? { currentPassword: password } : {}) });
      if (result.ok) navigate(authPath(`/auth/create-role?target=${role}&resume=1`, redirect), { replace: true });
      return result;
    });
  };

  const acceptPolicies = reviewed => {
    setReviewing(false);
    return run(async () => {
      for (const document of reviewed) {
        const accepted = await apiClient('/api/auth/role-policies/acceptances', { method: 'POST', body: {
          kind: document.kind, version: document.version, contentHash: document.contentHash, accepted: true, operationId: crypto.randomUUID(),
        } });
        if (!accepted.ok) {
          if (accepted.code === 'ROLE_POLICY_VERSION_CHANGED') {
            const latest = await apiClient('/api/auth/role-policies');
            if (latest.ok) setDocuments(latest.data.documents);
          }
          return accepted;
        }
        setDocuments(current => current.map(item => item.kind === document.kind ? { ...item, acceptedAt: accepted.data.acceptedAt } : item));
      }
    });
  };

  const activateRole = event => {
    event.preventDefault();
    if (!completePolicies || pendingPolicies.length || busy) return;
    return run(async () => {
      const activated = await apiClient('/api/auth/onboarding/activate', { method: 'POST', body: {} });
      if (activated.ok && activated.data?.reloginRequired) {
        await auth.logout();
        navigate(authPath('/login?activated=1', redirect), { replace: true });
      }
      return activated;
    });
  };

  return <AuthFrame kind={role === 'tutor' ? 'tutor' : 'learner'}>
    <section className="auth-card auth-card--register">
      <header className="auth-card__head"><h2>{onboarding ? 'Hoàn tất' : 'Tạo'} hồ sơ {label}</h2></header>
      <AuthLucianStepper ariaLabel="Các bước thiết lập hồ sơ" steps={STEPS} currentStep={onboarding ? step : 0}
        onSelectStep={index => { if (onboarding && index === 1) { setStep(1); setError(''); } }} />
      {!onboarding && selection?.creatableRole && selection.creatableRole === role ? <form className="auth-form" onSubmit={create}>
        <p>Thông tin chính đã xác minh và kết quả eKYC còn hiệu lực sẽ được dùng lại khi kích hoạt.</p>
        <label className="auth-field">Phương thức mở hồ sơ {label}<select name="method" required>
          {selection.availableMethods.map(method => <option key={method} value={method}>{METHODS[method]}</option>)}
        </select></label>
        {selection.requiresPassword && <label className="auth-field">Nhập lại mật khẩu TutorNearMe<input type="password" name="password" autoComplete="current-password" required /></label>}
        <button className="auth-button auth-button--primary" disabled={busy}>
          {selection.requiresPassword || selection.reauthenticated ? 'Xác nhận và tiếp tục' : 'Xác thực lại để tiếp tục'}
        </button>
      </form> : !onboarding && (auth.loading || flowId && !error && !selection) ? <p role="status">Đang khôi phục phiên xác thực…</p> : null}
      {!onboarding && selection?.missingRole === role && !selection?.creatableRole && (
        <p>Hãy mở hồ sơ đang có bằng phương thức đã được cấp và kiểm tra trạng thái hồ sơ trước khi tạo thêm vai trò.</p>
      )}
      {onboarding && step === 1 && <RoleDeclaration key={auth.user.id} role={role} busy={busy} onSave={(path, body) => run(async () => {
        const result = await apiClient(path, { method: 'PATCH', body });
        if (result.ok) setStep(2);
        return result;
      })} />}
      {onboarding && step === 2 && <form className="auth-form" onSubmit={activateRole}>
        <p>{identity === 'verified' ? 'Đã xác minh danh tính.' : 'Hệ thống sẽ kiểm tra lại trạng thái eKYC và kết quả còn hiệu lực từ vai trò trước khi kích hoạt.'}</p>
        <p><Link to="/policies">Trung tâm Pháp lý</Link></p>
        {!documents && <p role="status">Đang tải tài liệu…</p>}
        {documents && !completePolicies && <p>Chưa có đủ tài liệu để kích hoạt hồ sơ.</p>}
        {completePolicies && (pendingPolicies.length ?
          <button className="auth-button auth-button--secondary" type="button" disabled={busy} onClick={() => setReviewing(true)}>
            Đọc và chấp thuận văn bản
          </button> : <p>Đã lưu chấp thuận hai văn bản.</p>)}
        <button className="auth-button auth-button--primary" disabled={busy || !completePolicies || pendingPolicies.length > 0}>Kích hoạt vai trò</button>
        {reviewing && pendingPolicies.length > 0 && <EffectivePolicyReview documents={pendingPolicies}
          onDecline={() => setReviewing(false)} onComplete={acceptPolicies} />}
      </form>}
      {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
      <p className="auth-form__foot"><Link to={flowId && !onboarding ? authPath(`/auth/select-role?flow=${encodeURIComponent(flowId)}`, redirect) : authPath('/login', redirect)}>
        {flowId && !onboarding ? 'Quay lại chọn vai trò' : 'Quay lại đăng nhập'}
      </Link></p>
    </section>
  </AuthFrame>;
}
