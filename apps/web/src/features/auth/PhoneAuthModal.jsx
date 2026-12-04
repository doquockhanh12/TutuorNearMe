import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { normalizePhone } from './authUtils.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function PhoneAuthModal({ open, onClose, onVerified }) {
  const [phone, setPhone] = useState('');
  const [step, setStep] = useState('phone');
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(30);
  const otpInputRef = useRef(null);
  const timersRef = useRef([]);
  const verifiedRef = useRef(false);

  const clearTimers = () => {
    timersRef.current.forEach((timerId) => clearTimeout(timerId));
    timersRef.current = [];
  };

  const schedule = (fn, ms) => {
    const id = setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  };

  const dialogRef = useDialogFocus(() => { if (open) onClose(); }, open);

  useEffect(() => clearTimers, []);

  useEffect(() => {
    if (open) dialogRef.current?.querySelector('input')?.focus();
  }, [open, step]);

  useEffect(() => {
    if (!open || step !== 'otp' || seconds <= 0) return undefined;
    if (otpStatus === 'checking' || otpStatus === 'ok' || otpStatus === 'bad') return undefined;
    const timer = setTimeout(() => setSeconds((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [open, step, seconds, otpStatus]);

  useEffect(() => {
    if (open) {
      clearTimers();
      verifiedRef.current = false;
      setStep('phone');
      setOtp('');
      setOtpStatus('idle');
      setError('');
      setSeconds(30);
    } else {
      clearTimers();
    }
  }, [open]);

  if (!open) return null;

  const continuePhone = () => {
    const normalized = normalizePhone(phone);
    if (normalized.length < 10 || normalized.length > 11) {
      setError('Nhập số điện thoại Việt Nam hợp lệ.');
      return;
    }
    setPhone(normalized);
    setError('');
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

  const runAutoVerify = (code) => {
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
          onVerified({ phone: normalizePhone(phone), phoneVerified: true });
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

  const verify = () => {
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
      onVerified({ phone: normalizePhone(phone), phoneVerified: true });
    }
  };

  const timerLabel =
    otpStatus === 'checking'
      ? 'Đang kiểm tra mã…'
      : otpStatus === 'ok'
        ? 'Xác minh thành công'
        : otpStatus === 'bad'
          ? 'Mã chưa khớp'
          : seconds
            ? `Gửi lại mã sau ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
            : 'Bạn có thể gửi lại mã ngay';

  return (
    <div className="auth-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="auth-modal" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="auth-phone-title" tabIndex={-1}>
        <button className="auth-modal__close" type="button" onClick={onClose} aria-label="Đóng">
          <X size={20}/>
        </button>

        {step === 'phone' ? (
          <>
            <div className="auth-modal__icon-badge">
              <TNMIcon name="otp_verification" size={48} animated />
            </div>
            <p className="auth-eyebrow">XÁC THỰC TUTORNEARME</p>
            <h2 id="auth-phone-title">Tiếp tục bằng số điện thoại</h2>
            <p>Nhập số điện thoại của bạn để nhận mã OTP demo.</p>

            <label className="auth-field">
              <span>Số điện thoại</span>
              <input
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09xx xxx xxx"
              />
            </label>

            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}
            <button className="auth-button auth-button--primary" type="button" onClick={continuePhone}>
              Tiếp tục
            </button>
          </>
        ) : (
          <>
            <OtpCodeInput
              showHeader
              id="auth-phone-otp-input"
              label="Mã OTP 6 chữ số"
              title="Nhập mã OTP"
              titleId="auth-phone-title"
              subtitle={<>Mã 6 chữ số đã gửi tới <b>{phone}</b></>}
              value={otp}
              onChange={handleOtpChange}
              onComplete={runAutoVerify}
              status={otpStatus}
              statusMessage={timerLabel}
              inputRef={otpInputRef}
            />

            <small className="auth-demo-note" style={{ textAlign: 'center', marginTop: 10 }}>
              Dùng mã 123456 để hoàn tất xác minh.
            </small>
            {error && <p className="auth-message auth-message--error" role="alert">{error}</p>}

            <button className="auth-button auth-button--primary" type="button" onClick={verify} disabled={otpStatus === 'ok'}>
              Xác minh
            </button>

            <div className="auth-modal__actions">
              <button type="button" onClick={() => { clearTimers(); setStep('phone'); setOtpStatus('idle'); setError(''); }}>
                <ArrowLeft size={16}/> Đổi số điện thoại
              </button>
              <button type="button" disabled={seconds > 0} onClick={() => setSeconds(30)}>
                {seconds ? `Gửi lại mã sau ${seconds}s` : 'Gửi lại mã'}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
