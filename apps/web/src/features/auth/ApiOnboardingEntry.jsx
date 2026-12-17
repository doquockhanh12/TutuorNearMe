import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiClient } from '../../api/client.js';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';
import AuthFrame from './AuthFrame.jsx';
import useAuth from './DemoAuthContext.jsx';
import { authErrorMessage } from './authErrors.js';
import { defaultDestination } from './authUtils.js';

function ProvisionedOnboarding({ auth }) {
  const { role, id, context } = auth.user;
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const tutor = role === 'tutor';

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([
      apiClient(tutor ? '/api/tutors/me/profile' : '/api/learners/me/profile', options),
      apiClient('/api/auth/role-policies', options),
      apiClient('/api/identity/verification/status', options),
    ]).then(([profile, policies, identity]) => {
      if (controller.signal.aborted) return;
      const failure = [profile, policies, identity].find(result => !result.ok);
      if (failure) {
        setState({ error: authErrorMessage(failure, 'signup') });
        return;
      }
      const student = profile.data.studentProfile;
      const declared = tutor ? profile.data.occupation?.kind :
        student?.fullName && student.authorizedToEnroll && student.voluntaryParticipation;
      const accepted = policies.data.role === role && ['terms_and_policy', 'role_commitment'].every(
        kind => policies.data.documents?.some(document => document.kind === kind && document.acceptedAt),
      );
      setState({ declared, accepted, verified: identity.data.status === 'verified' });
    });
    return () => controller.abort();
  }, [id, context, role, tutor, attempt]);

  const activate = async () => {
    if (busy || !state?.verified) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiClient('/api/auth/onboarding/activate', { method: 'POST', body: {} });
      if (!result.ok || !result.data?.reloginRequired) {
        setError(authErrorMessage(result, 'signup'));
        return;
      }
      await auth.logout();
      navigate('/login?activated=1', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  const ready = state?.declared && state?.accepted && state?.verified;

  return <AuthFrame kind={role}>
    <section className="auth-card auth-card--register">
      <div className="afp-stack">
        <header className="auth-card__head"><h2>Hoàn tất hồ sơ {tutor ? 'Gia sư' : 'Học viên'}</h2></header>
        {!state && <p className="auth-message auth-message--info" role="status">Đang kiểm tra điều kiện kích hoạt…</p>}
        {state?.error && <p className="auth-message auth-message--error" role="status">{state.error}</p>}
        {state && !state.error && (
          <p className={state.verified ? 'auth-provider-state auth-provider-state--compact' : 'auth-message auth-message--info'}>
            {state.verified ? 'Đã xác minh danh tính.' : 'Chưa hoàn tất xác minh danh tính.'}
          </p>
        )}
        {state && !state.error && !(state.declared && state.accepted) && (
          <Link className="auth-button auth-button--primary" to={`/auth/create-role?target=${role}&resume=1`}>
            Tiếp tục hoàn tất hồ sơ
          </Link>
        )}
        {ready && <button type="button" className="auth-button auth-button--primary" disabled={busy} onClick={activate}>Kích hoạt vai trò</button>}
        {state && !state.verified && <button type="button" className="auth-button auth-button--secondary" onClick={() => {
          setState(null);
          setAttempt(value => value + 1);
        }}>Kiểm tra lại trạng thái</button>}
        {error && <p role="alert" className="auth-message auth-message--error">{error}</p>}
        <p className="auth-form__foot"><Link to="/policies">Trung tâm Pháp lý</Link></p>
      </div>
    </section>
  </AuthFrame>;
}

export default function ApiOnboardingEntry() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const flowId = new URLSearchParams(location.search).get('flow');
  const [flow, setFlow] = useState(null);
  const [role, setRole] = useState('learner');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const onboarding = auth.user?.accessScope === 'onboarding';

  useEffect(() => {
    if (!flowId || auth.loading || onboarding) return;
    let mounted = true;
    auth.readFlow(flowId).then(result => {
      if (!mounted) return;
      if (result.ok) setFlow(result.data);
      else setLoadError(authErrorMessage(result, 'signup'));
    });
    return () => { mounted = false; };
  }, [flowId, auth.loading, auth.readFlow, onboarding]);

  if (onboarding) return <ProvisionedOnboarding key={auth.user.context} auth={auth} />;

  const step = flow?.nextStep;
  const needsRole = step === 'role_required';
  const activeRole = needsRole ? role : flow?.role || role;
  const sendPhone = step === 'phone_required';
  const verifyPhone = step === 'phone_verification';
  const verified = needsRole || step === 'ready_to_complete';
  const linking = flow?.kind === 'oauth' && flow?.verificationTarget === 'current_phone';
  const run = async operation => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await operation();
      if (!result.ok) {
        setError(authErrorMessage(result, 'signup'));
        return;
      }
      if (result.user?.accessScope === 'onboarding' || result.redirecting) return;
      if (result.user) navigate(defaultDestination(result.user.role), { replace: true });
      else if (result.data) setFlow(result.data);
    } catch {
      setError(sendPhone ? 'Số điện thoại chưa đúng định dạng.' : 'Không thể xác minh tài khoản lúc này. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };
  const submit = event => {
    event.preventDefault();
    if (sendPhone) return run(() => auth.attachPhone(flowId, phone));
    if (verifyPhone) return run(() => auth.verifySignup(flowId, { otp }));
    if (verified) return run(() => auth.completeSignup(flowId, needsRole ? activeRole : undefined));
  };

  return <AuthFrame kind={activeRole}>
    <section className="auth-card auth-card--register">
      <div className="afp-stack">
        <header className="auth-card__head"><h2>Xác minh tài khoản</h2></header>
        {(loadError || !flowId) && <p className="auth-message auth-message--error" role="status">{loadError || 'Hãy quay lại đăng nhập để tiếp tục.'}</p>}
        {!loadError && flowId && !step && <p className="auth-message auth-message--info" role="status">Đang tải trạng thái xác minh…</p>}
        {step === 'email_verification' && <>
          <p className="auth-message auth-message--info">Mở liên kết trong email để xác minh địa chỉ chính.</p>
          <button type="button" className="auth-button auth-button--secondary" disabled={busy}
            onClick={() => run(() => auth.readFlow(flowId))}>Kiểm tra lại trạng thái xác minh</button>
        </>}
        {(sendPhone || verifyPhone || verified) && <form className="auth-form" onSubmit={submit}>
          {sendPhone && <label className="auth-field">Số điện thoại chính
            <input type="tel" autoComplete="tel" required value={phone} onChange={event => setPhone(event.target.value)} />
          </label>}
          {verifyPhone && <OtpCodeInput id="onboarding-otp-input" label="Mã xác minh số điện thoại"
            value={otp} onChange={setOtp} disabled={busy} required />}
          {needsRole && <label className="auth-field">Vai trò tài khoản
            <select value={activeRole} onChange={event => setRole(event.target.value)}>
              <option value="learner">Học viên</option><option value="tutor">Gia sư</option>
            </select>
          </label>}
          <button type="submit" className="auth-button auth-button--primary"
            disabled={busy || (sendPhone && phone.trim().length < 9) || (verifyPhone && otp.trim().length < 4)}>
            {sendPhone ? 'Gửi mã xác minh' : verifyPhone || linking ? 'Xác nhận và tiếp tục' : 'Tiếp tục thiết lập hồ sơ'}
          </button>
        </form>}
        {error && <p role="alert" className="auth-message auth-message--error">{error}</p>}
        <p className="auth-form__foot"><Link to="/login">Quay lại đăng nhập</Link></p>
      </div>
    </section>
  </AuthFrame>;
}
