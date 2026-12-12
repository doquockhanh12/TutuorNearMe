import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeCheck,
  MapPin,
  Pencil,
  UserRound,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
  Mail,
  Phone,
} from 'lucide-react';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isApiMode } from '../../api/mode.js';

export default function LearnerAccountPanel({ addressOnly = false }) {
  const { user, updateProfile } = useDemoAuth();
  const { refresh } = useDemoDomain();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyChanges, setVerifyChanges] = useState({});

  const startEdit = () => {
    setDraft({
      fullName: user.fullName || '',
      email: user.email || '',
      phone: user.phone || '',
      accountType: user.accountType || 'learner',
      address: user.address || '',
    });
    setError('');
    setNotice('');
    setEditing(true);
  };

  const change = (key, value) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    if (isApiMode()) {
      if (draft.email !== user.email || draft.phone !== (user.phone || '')) {
        setError('Thay đổi email/điện thoại cần quy trình xác minh chưa được API hỗ trợ.');
        return;
      }
      const result = await updateProfile(
        addressOnly
          ? { address: draft.address }
          : { accountType: draft.accountType, ...(draft.address.trim() ? { address: draft.address.trim() } : {}) }
      );
      if (result?.error) {
        setError(result.error);
        return;
      }
      await refresh();
      setEditing(false);
      setNotice('Đã cập nhật hồ sơ trên máy chủ.');
      return;
    }
    if (addressOnly) {
      const result = updateProfile({ address: draft.address });
      if (result.error) {
        setError(result.error);
        return;
      }
      setEditing(false);
      setNotice('Đã lưu địa chỉ trong demo local.');
      return;
    }

    // Check email format
    if (draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
      setError('Email chưa đúng định dạng.');
      return;
    }

    // Check phone format
    const cleanPhone = draft.phone ? draft.phone.replace(/\D/g, '') : '';
    if (draft.phone && !/^0\d{9,10}$/.test(cleanPhone)) {
      setError('Số điện thoại cần bắt đầu bằng 0 và có 10–11 chữ số.');
      return;
    }

    const emailChanged = draft.email && draft.email.trim() !== (user.email || '');
    const phoneChanged = cleanPhone && cleanPhone !== (user.phone ? user.phone.replace(/\D/g, '') : '');

    // If email or phone changed, require OTP verification before saving!
    if (emailChanged || phoneChanged) {
      setVerifyChanges({
        email: emailChanged ? draft.email.trim() : user.email,
        phone: phoneChanged ? draft.phone.trim() : user.phone,
        accountType: draft.accountType,
      });
      setVerifyOpen(true);
      return;
    }

    // If neither email nor phone changed (e.g. only accountType)
    const result = updateProfile({ accountType: draft.accountType });
    if (result.error) {
      setError(result.error);
      return;
    }
    setEditing(false);
    setNotice('Đã cập nhật hồ sơ trong demo local.');
  };

  const handleVerified = (verifiedChanges) => {
    const result = updateProfile(verifiedChanges);
    if (result.error) {
      setError(result.error);
      setVerifyOpen(false);
      return;
    }
    setVerifyOpen(false);
    setEditing(false);
    setNotice('Đã xác thực và cập nhật thông tin liên hệ thành công!');
  };

  const startDirectVerify = (type) => {
    if (isApiMode()) {
      setError('Xác minh email/điện thoại chưa được API hỗ trợ; không sử dụng OTP demo.');
      return;
    }
    setVerifyChanges({
      [type]: user[type],
    });
    setVerifyOpen(true);
  };

  const iconName = addressOnly
    ? 'classroom_location'
    : user.accountType === 'parent'
    ? 'parent_guardian'
    : 'learner_profile';

  const isIdentityVerified =
    user?.identityVerificationStatus === 'verified' || Boolean(user?.verified?.identity);

  return (
    <section
      className="learner-dashboard-panel"
      id={addressOnly ? 'account-address' : 'account-profile'}
      aria-labelledby={addressOnly ? 'address-title' : 'profile-title'}
    >
      <div className="learner-dashboard-section-head">
        <div>
          <span className="learner-dashboard-kicker">
            {addressOnly ? 'ĐỊA CHỈ CỦA BẠN' : 'HỒ SƠ TÀI KHOẢN'}
          </span>
          <h2 id={addressOnly ? 'address-title' : 'profile-title'}>
            <TNMIcon name={iconName} size={22} decorative />
            {addressOnly ? 'Địa chỉ đang sinh sống' : 'Thông tin cá nhân'}
          </h2>
        </div>
        {!editing && (
          <Button variant="secondary" size="sm" onClick={startEdit}>
            <Pencil size={16} />
            {addressOnly ? 'Sửa địa chỉ' : 'Chỉnh sửa'}
          </Button>
        )}
      </div>

      {editing ? (
        <form onSubmit={submit} noValidate className="learner-dashboard-form">
          {addressOnly ? (
            <label>
              Địa chỉ đang sinh sống *
              <textarea
                autoFocus
                autoComplete="street-address"
                rows={3}
                maxLength={400}
                value={draft.address}
                onChange={(e) => change('address', e.target.value)}
                placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
              />
            </label>
          ) : (
            <div className="learner-dashboard-field-grid">
              <label>
                Họ và tên
                <input
                  readOnly
                  value={user.fullName || ''}
                  style={{ background: 'var(--surface-warm, #f8fafc)', cursor: 'not-allowed', color: 'var(--text-muted, #64748b)' }}
                />
                <small style={{ color: 'var(--text-muted)' }}>
                  Muốn thay đổi họ tên cần gửi yêu cầu đối chiếu CCCD/giấy tờ cho Admin; không sửa trực tiếp trong hồ sơ.
                </small>
              </label>

              <label>
                Bạn là *
                <select
                  value={draft.accountType}
                  onChange={(e) => change('accountType', e.target.value)}
                >
                  <option value="learner">Người học</option>
                  <option value="parent">Phụ huynh</option>
                </select>
              </label>

              <label>
                Email *
                <input
                  type="email"
                  readOnly={isApiMode()}
                  autoComplete="email"
                  value={draft.email}
                  onChange={(e) => change('email', e.target.value)}
                />
                {draft.email !== user.email && (
                  <small style={{ color: '#4f46e5' }}>
                    Email mới sẽ cần xác thực mã OTP trước khi cập nhật.
                  </small>
                )}
              </label>

              <label>
                Số điện thoại *
                <input
                  type="tel"
                  readOnly={isApiMode()}
                  autoComplete="tel"
                  value={draft.phone}
                  onChange={(e) => change('phone', e.target.value)}
                />
                {draft.phone !== user.phone && (
                  <small style={{ color: '#4f46e5' }}>
                    Số điện thoại mới sẽ cần xác thực mã OTP trước khi cập nhật.
                  </small>
                )}
              </label>
            </div>
          )}

          {error && (
            <p className="learner-dashboard-error" role="alert">
              {error}
            </p>
          )}

          <div className="learner-dashboard-form-actions">
            <Button type="submit">Lưu thay đổi</Button>
            <Button
              variant="secondary"
              onClick={() => {
                setEditing(false);
                setError('');
              }}
            >
              Hủy
            </Button>
          </div>
        </form>
      ) : addressOnly ? (
        <div className="learner-dashboard-address">
          <TNMIcon name="classroom_location" size={32} decorative />
          <div>
            <strong>{user.address || 'Bạn chưa cập nhật địa chỉ'}</strong>
            <p>
              {user.address
                ? 'Bạn có thể cập nhật khi thay đổi nơi sinh sống.'
                : 'Thêm địa chỉ để hồ sơ người học đầy đủ hơn.'}
            </p>
          </div>
        </div>
      ) : (
        <dl className="learner-dashboard-details">
          <div>
            <dt>Họ và tên</dt>
            <dd>
              <span>{user.fullName || 'Chưa cập nhật'}</span>
              <IdentityVerificationBadge
                verified={isIdentityVerified && Boolean(user.fullName)}
                testId="dashboard-name-verification-status"
              />
            </dd>
          </div>
          <div>
            <dt>Ngày sinh</dt>
            <dd>
              <span>{user.birthDate || 'Chưa cập nhật'}</span>
              <IdentityVerificationBadge
                verified={isIdentityVerified && Boolean(user.birthDate)}
                testId="dashboard-dob-verification-status"
              />
            </dd>
          </div>
          <div>
            <dt>Loại tài khoản</dt>
            <dd>{user.accountType === 'parent' ? 'Phụ huynh' : 'Người học'}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>
              {user.email || 'Chưa cập nhật'}
              <Verification
                verified={user.verified?.email}
                onVerify={isApiMode() ? undefined : () => startDirectVerify('email')}
              />
            </dd>
          </div>
          <div>
            <dt>Số điện thoại</dt>
            <dd>
              {user.phone || 'Chưa cập nhật'}
              <Verification
                verified={user.verified?.phone}
                onVerify={isApiMode() ? undefined : () => startDirectVerify('phone')}
              />
            </dd>
          </div>
          <div>
            <dt>Username</dt>
            <dd>@{user.username}</dd>
          </div>
        </dl>
      )}

      {notice && (
        <p className="learner-dashboard-success" role="status">
          <BadgeCheck size={18} />
          {notice}
        </p>
      )}

      {!addressOnly && (
        <p className="learner-dashboard-note">
          {isApiMode()
            ? 'Tên hiển thị, loại tài khoản học viên/phụ huynh và địa chỉ được lưu qua API. Thay đổi email/điện thoại chưa được API hỗ trợ.'
            : 'Chỉnh sửa được lưu trong demo trên trình duyệt. Username và Họ và tên được giữ nguyên. Khi thay đổi email hoặc số điện thoại, bạn cần xác thực mã OTP trước khi cập nhật.'}
        </p>
      )}

      {/* OTP Verification Modal */}
      <LearnerContactVerifyModal
        open={verifyOpen}
        onClose={() => setVerifyOpen(false)}
        pendingChanges={verifyChanges}
        onVerified={handleVerified}
      />
    </section>
  );
}

function IdentityVerificationBadge({ verified, testId }) {
  return (
    <small
      data-testid={testId}
      className={`learner-dashboard-verification${verified ? ' is-verified' : ''}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        marginLeft: '8px',
        color: verified ? '#16a34a' : '#d97706',
        fontWeight: 600,
      }}
    >
      {verified ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
      {verified ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
    </small>
  );
}

function Verification({ verified, onVerify }) {
  if (verified) {
    const isIdentityVerified =
    user?.identityVerificationStatus === 'verified' || Boolean(user?.verified?.identity);

  return (
      <small
        className="learner-dashboard-verification is-verified"
        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#16a34a', fontWeight: 600 }}
      >
        <CheckCircle2 size={13} /> Đã xác thực
      </small>
    );
  }
  const isIdentityVerified =
    user?.identityVerificationStatus === 'verified' || Boolean(user?.verified?.identity);

  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
      <small
        className="learner-dashboard-verification"
        style={{ color: '#d97706', display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 600 }}
      >
        <AlertCircle size={13} /> Chưa xác thực
      </small>
      {onVerify && (
        <button
          type="button"
          onClick={onVerify}
          style={{
            fontSize: '11px',
            padding: '2px 8px',
            borderRadius: '999px',
            border: '1px solid #d97706',
            background: '#fffbeb',
            color: '#b45309',
            cursor: 'pointer',
            fontWeight: 700,
          }}
        >
          Xác thực ngay
        </button>
      )}
    </span>
  );
}

function LearnerContactVerifyModal({ open, onClose, pendingChanges, onVerified }) {
  const [otp, setOtp] = useState('');
  const [otpStatus, setOtpStatus] = useState('idle');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(30);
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

  const dialogRef = useDialogFocus(() => {
    if (open) onClose();
  }, open);

  useEffect(() => clearTimers, []);

  useEffect(() => {
    if (open) {
      clearTimers();
      verifiedRef.current = false;
      setOtp('');
      setOtpStatus('idle');
      setError('');
      setSeconds(30);
    } else {
      clearTimers();
    }
  }, [open]);

  useEffect(() => {
    if (!open || seconds <= 0) return undefined;
    if (otpStatus === 'checking' || otpStatus === 'ok' || otpStatus === 'bad') return undefined;
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    const isIdentityVerified =
    user?.identityVerificationStatus === 'verified' || Boolean(user?.verified?.identity);

  return () => clearTimeout(timer);
  }, [open, seconds, otpStatus]);

  if (!open) return null;

  const emailTarget = pendingChanges.email;
  const phoneTarget = pendingChanges.phone;

  const handleOtpChange = (next) => {
    clearTimers();
    setOtp(next);
    if (otpStatus !== 'idle') setOtpStatus('idle');
    if (error) setError('');
  };

  const runContactOtpCheck = (code) => {
    clearTimers();
    setError('');
    setOtpStatus('checking');
    const rm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    schedule(() => {
      if (code === '123456') {
        setOtpStatus('ok');
        schedule(() => {
          if (verifiedRef.current) return;
          verifiedRef.current = true;
          onVerified({
            ...pendingChanges,
            emailVerified: true,
            phoneVerified: true,
          });
        }, rm ? 60 : 480);
      } else {
        setOtpStatus('bad');
        setError('Mã xác thực OTP chưa đúng. Vui lòng nhập mã demo là 123456.');
        schedule(() => {
          setOtpStatus('idle');
          setOtp('');
          otpInputRef.current?.focus();
        }, rm ? 600 : 900);
      }
    }, rm ? 60 : 640);
  };

  const handleVerify = () => {
    clearTimers();
    if (otp !== '123456') {
      const rm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setOtpStatus('bad');
      setError('Mã xác thực OTP chưa đúng. Vui lòng nhập mã demo là 123456.');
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
      onVerified({
        ...pendingChanges,
        emailVerified: true,
        phoneVerified: true,
      });
    }
  };

  return createPortal(
    <div className="wallet-modal-overlay learner-stitch stitch-workspace-modal" onClick={onClose}>
      <div
        className="wallet-modal"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-verify-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '460px', padding: '32px 28px' }}
      >
        <button
          type="button"
          className="wallet-modal-close"
          onClick={onClose}
          aria-label="Đóng cửa sổ xác thực"
        >
          <X size={20} />
        </button>

        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div style={{ margin: '0 auto 12px', display: 'grid', placeItems: 'center' }}>
            <TNMIcon name="otp_verification" size={48} animated decorative />
          </div>
          <span className="learner-dashboard-kicker">XÁC THỰC BẢO MẬT</span>
          <h2
            id="contact-verify-title"
            style={{ justifyContent: 'center', margin: '4px 0 8px', fontSize: '20px' }}
          >
            Xác thực thông tin liên hệ
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '13px', lineHeight: 1.6, margin: 0 }}>
            Để bảo vệ an toàn tài khoản, bạn cần nhập mã OTP xác thực trước khi cập nhật thông tin liên hệ mới.
          </p>
        </div>

        <div
          style={{
            background: 'var(--surface-warm, #f8fafc)',
            border: '1px solid var(--border-default-color, #e2e8f0)',
            borderRadius: '12px',
            padding: '12px 16px',
            marginBottom: '20px',
            fontSize: '13px',
            display: 'grid',
            gap: '8px',
          }}
        >
          {emailTarget && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Mail size={16} color="var(--text-muted, #64748b)" />
              <span>
                Email mới: <strong>{emailTarget}</strong>
              </span>
            </div>
          )}
          {phoneTarget && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Phone size={16} color="var(--text-muted, #64748b)" />
              <span>
                Số điện thoại mới: <strong>{phoneTarget}</strong>
              </span>
            </div>
          )}
        </div>

        <div style={{ marginBottom: '20px' }}>
          <label
            htmlFor="verify-otp-input"
            style={{ display: 'block', fontSize: '13px', fontWeight: 700, marginBottom: '10px', textAlign: 'center' }}
          >
            Mã OTP 6 chữ số
          </label>
          <OtpCodeInput
            id="verify-otp-input"
            label="Mã OTP 6 chữ số"
            value={otp}
            onChange={handleOtpChange}
            onComplete={runContactOtpCheck}
            status={otpStatus}
            statusMessage={
              otpStatus === 'checking'
                ? 'Đang kiểm tra mã…'
                : otpStatus === 'ok'
                  ? 'Đã xác thực'
                  : otpStatus === 'bad'
                    ? 'Mã chưa khớp'
                    : ''
            }
            inputRef={otpInputRef}
          />
          <small style={{ color: 'var(--text-muted, #64748b)', display: 'block', marginTop: '8px', textAlign: 'center' }}>
            Mã xác thực thử nghiệm: <strong>123456</strong>
          </small>
        </div>

        {error && (
          <p
            className="learner-dashboard-error"
            role="alert"
            style={{ textAlign: 'center', margin: '-10px 0 16px' }}
          >
            {error}
          </p>
        )}

        <div style={{ display: 'grid', gap: '10px' }}>
          <Button
            type="button"
            onClick={handleVerify}
            style={{ width: '100%', minHeight: '46px', borderRadius: '999px' }}
          >
            Xác thực & Lưu thay đổi
          </Button>

          <button
            type="button"
            disabled={seconds > 0}
            onClick={() => setSeconds(30)}
            style={{
              background: 'transparent',
              border: 'none',
              color: seconds > 0 ? '#94a3b8' : '#4f46e5',
              fontSize: '12px',
              fontWeight: 600,
              cursor: seconds > 0 ? 'default' : 'pointer',
              padding: '6px',
            }}
          >
            {seconds > 0 ? `Gửi lại mã sau ${seconds}s` : 'Gửi lại mã xác thực'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
