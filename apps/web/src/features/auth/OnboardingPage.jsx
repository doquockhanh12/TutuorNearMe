import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthFrame from './AuthFrame.jsx';
import useAuth from './DemoAuthContext.jsx';
import { authErrorMessage } from './authErrors.js';
import { defaultDestination } from './authUtils.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';

export default function OnboardingPage() {
  const { readFlow, verifySignup, attachPhone, completeSignup } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const flowId = new URLSearchParams(location.search).get('flow') || '';
  const [flow, setFlow] = useState(null);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const [role, setRole] = useState('learner');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resetTimerRef = useRef(0);

  useEffect(() => () => clearTimeout(resetTimerRef.current), []);

  useEffect(() => {
    let active = true;
    if (!/^[a-f0-9-]{36}$/i.test(flowId) || !readFlow) {
      setError('Phiên đăng ký chưa hợp lệ. Hãy bắt đầu lại.');
      return;
    }
    readFlow(flowId).then(result => {
      if (!active) return;
      if (result.ok) setFlow(result.data);
      else setError(authErrorMessage(result, 'signup'));
    });
    return () => { active = false; };
  }, [flowId]);

  const submit = async event => {
    event.preventDefault();
    if (busy || !flow || !['phone_required', 'phone_verification', 'role_required', 'ready_to_complete'].includes(flow.nextStep)) return;
    clearTimeout(resetTimerRef.current);
    setBusy(true);
    setError('');
    if (flow.nextStep === 'phone_verification') setOtpStatus('checking');
    try {
      const result = flow.nextStep === 'phone_required'
        ? await attachPhone(flowId, phone)
        : flow.nextStep === 'phone_verification'
          ? await verifySignup(flowId, { otp })
          : await completeSignup(flowId, flow.nextStep === 'role_required' ? role : undefined);
      if (!result.ok) {
        setError(authErrorMessage(result, 'signup'));
        if (flow.nextStep === 'phone_verification') {
          setOtpStatus('bad');
          resetTimerRef.current = setTimeout(() => {
            setOtpStatus('idle');
            setOtp('');
          }, 900);
        }
        return;
      }
      if (result.redirecting) return;
      if (flow.nextStep === 'phone_verification') setOtpStatus('ok');
      setOtp('');
      if (result.user) {
        navigate(defaultDestination(result.user.role), { replace: true });
      } else {
        const latest = await readFlow(flowId);
        if (latest.ok) {
          setFlow(latest.data);
          setOtpStatus('idle');
        } else {
          setError(authErrorMessage(latest, 'signup'));
        }
      }
    } catch {
      setError('Số điện thoại chưa đúng định dạng.');
      if (flow.nextStep === 'phone_verification') setOtpStatus('bad');
    } finally {
      setBusy(false);
    }
  };

  const isMethodLink = flow?.kind === 'oauth' && flow?.verificationTarget === 'current_phone';

  return (
    <AuthFrame kind="learner">
      <section className="auth-card" aria-labelledby="auth-onboarding-title">
        <header className="auth-card__head">
          <div className="auth-card__icon-header">
            <TNMIcon name="otp_verification" size={44} animated />
            <span>{isMethodLink ? 'LIÊN KẾT PHƯƠNG THỨC' : 'HOÀN TẤT ĐĂNG KÝ'}</span>
          </div>
          <h2 id="auth-onboarding-title">Xác minh tài khoản</h2>
          <p>
            {isMethodLink
              ? 'Xác minh SĐT chính trước khi tiếp tục liên kết tài khoản Google/Facebook.'
              : 'Phiên đăng ký đang chờ chưa có quyền thực hiện nghiệp vụ Learner/Tutor.'}
          </p>
        </header>

        {!flow && !error && <p className="auth-message auth-message--info" role="status">Đang tải trạng thái xác minh…</p>}

        {flow?.nextStep === 'email_verification' ? (
          <div className="auth-form">
            <p className="auth-message auth-message--info" role="status">
              Mở liên kết trong email để xác minh địa chỉ chính. Kiểm tra cả thư rác; đừng gửi lại liên tục.
            </p>
            <p className="auth-form__foot"><Link to="/login">Quay lại đăng nhập</Link></p>
          </div>
        ) : flow && (
          <form className="auth-form" onSubmit={submit}>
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
            {flow.nextStep === 'role_required' && (
              <label className="auth-field">
                <span>Vai trò đầu tiên</span>
                <select value={role} onChange={event => setRole(event.target.value)}>
                  <option value="learner">Người học</option>
                  <option value="tutor">Gia sư</option>
                </select>
              </label>
            )}
            {['phone_required', 'phone_verification', 'role_required', 'ready_to_complete'].includes(flow.nextStep) ? (
              <button className="auth-button auth-button--primary" disabled={busy}>
                {busy ? 'Đang xử lý…' : flow.nextStep === 'phone_required' ? 'Gửi mã xác minh' : 'Xác nhận và tiếp tục'}
              </button>
            ) : (
              <p className="auth-message auth-message--info" role="status">
                Phiên chưa sẵn sàng cho thao tác tiếp theo. Hãy kiểm tra hướng dẫn xác minh hoặc quay lại đăng nhập.
              </p>
            )}
          </form>
        )}

        {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
        {error && <p className="auth-form__foot"><Link to="/login">Quay lại đăng nhập</Link></p>}

        <p className="auth-form__foot">
          <Link to="/policies">Xem Điều khoản &amp; Chính sách</Link>
        </p>
      </section>
    </AuthFrame>
  );
}
