import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Calendar,
  CheckCircle2,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import OtpCodeInput from '../../components/OtpCodeInput.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { canonicalDemoData } from '../../data/canonicalDemoData.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isApiMode } from '../../api/mode.js';
import LearnerHeader from './LearnerHeader.jsx';
import LearnerStudentProfileCard from './LearnerStudentProfileCard.jsx';
import { ThemeSettingsCard } from '../theme/ThemeContext.jsx';
import './learner.css';
import './learner-classes.css';

function normalizeLocalPhone(raw = '') {
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('84') ? `0${digits.slice(2)}` : digits;
}

function getKycMeta(status) {
  switch (status) {
    case 'verified':
      return {
        tone: 'success',
        badge: 'Đã xác minh eKYC',
        icon: 'id_verified',
        confirmed: true,
        headline: 'Danh tính tài khoản đã được đối chiếu hợp lệ',
        guidance:
          'Hồ sơ CCCD/định danh của bạn đã hoàn tất xác minh. Gia sư sẽ tin tưởng hơn khi nhận lớp học trực tiếp tại nhà.',
      };
    case 'pending':
    case 'under_review':
      return {
        tone: 'warning',
        badge: 'Đang xét duyệt eKYC',
        icon: 'kyc_pending',
        confirmed: false,
        headline: 'Hồ sơ định danh đang chờ đối chiếu',
        guidance:
          'Quản trị viên đang kiểm tra giấy tờ bạn đã gửi. Bạn vẫn có thể tìm lớp và trao đổi trong thời gian chờ duyệt.',
      };
    case 'rejected':
      return {
        tone: 'danger',
        badge: 'Cần bổ sung',
        icon: 'alert_warning',
        confirmed: false,
        headline: 'Giấy tờ định danh chưa đạt yêu cầu',
        guidance:
          'Ảnh giấy tờ có thể bị mờ hoặc thiếu góc. Vui lòng kiểm tra hướng dẫn và gửi lại bản chụp rõ nét.',
      };
    case 'unavailable':
      return {
        tone: 'neutral', badge: 'Chưa tải được trạng thái', icon: 'learner_profile', confirmed: false,
        headline: 'Trạng thái xác minh tạm thời chưa có', guidance: 'Tải lại trang để kiểm tra trạng thái.',
      };
    default:
      return {
        tone: 'neutral',
        badge: 'Chưa xác minh danh tính',
        icon: 'learner_profile',
        confirmed: false,
        headline: 'Tài khoản chưa hoàn tất xác minh danh tính',
        guidance: 'Xác minh danh tính giúp bảo vệ an toàn khi học trực tiếp tại nhà và mở khóa đầy đủ tính năng đặt lịch.',
      };
  }
}

export default function LearnerProfilePage() {
  const { user, updateProfile } = useDemoAuth();
  const { learnerProfile, learnerProfiles = [], educationLevels, refresh } = useDemoDomain();

  const matchedLearnerProfile =
    learnerProfile ||
    learnerProfiles.find((item) => item.accountId === user?.id) ||
    (!isApiMode()
      ? canonicalDemoData.learnerProfiles.find((item) => item.accountId === user?.id) || null
      : null);

  const displayName = user?.fullName || user?.username || 'Học viên';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((word) => word[0])
    .join('');

  const defaultAddress =
    user?.address ||
    matchedLearnerProfile?.defaultAddress ||
    matchedLearnerProfile?.default_address?.address_line ||
    '';

  const studyTarget =
    matchedLearnerProfile?.studyTarget ||
    matchedLearnerProfile?.study_target ||
    user?.studyTarget ||
    '';

  const kycStatus =
    user?.identityVerificationStatus ||
    user?.identityStatus ||
    user?.kycStatus ||
    matchedLearnerProfile?.identityVerificationStatus ||
    (user?.verified?.identity ? 'verified' : 'unverified');

  const kycMeta = getKycMeta(kycStatus);
  const legalName = isApiMode() ? matchedLearnerProfile?.registrantName || user?.legalName : user?.fullName;

  // Personal Info edit state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    fullName: '',
    accountType: 'learner',
    email: '',
    phone: '',
  });
  const [profileError, setProfileError] = useState('');
  const [profileNotice, setProfileNotice] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);

  // Address edit state
  const [editingAddress, setEditingAddress] = useState(false);
  const [addressDraft, setAddressDraft] = useState('');
  const [addressError, setAddressError] = useState('');
  const [addressNotice, setAddressNotice] = useState('');
  const [addressBusy, setAddressBusy] = useState(false);

  // Demo OTP contact verification modal state
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyChanges, setVerifyChanges] = useState({});

  const startProfileEdit = () => {
    setProfileDraft({
      fullName: user?.fullName || '',
      accountType: user?.accountType === 'parent' ? 'parent' : 'learner',
      email: user?.email || '',
      phone: user?.phone || '',
    });
    setProfileError('');
    setProfileNotice('');
    setEditingProfile(true);
  };

  const cancelProfileEdit = () => {
    setEditingProfile(false);
    setProfileError('');
  };

  const submitProfile = async (event) => {
    event.preventDefault();
    if (profileBusy) return;

    const trimmedName = profileDraft.fullName.trim();
    // The API maps fullName to displayName. Only the demo stores both names in a single field.
    const nameChanges = !isApiMode() && kycMeta.confirmed ? {} : { fullName: trimmedName };
    const trimmedEmail = profileDraft.email.trim();
    const cleanPhone = normalizeLocalPhone(profileDraft.phone);

    if ((isApiMode() || !kycMeta.confirmed) && !trimmedName) {
      setProfileError(isApiMode() ? 'Vui lòng nhập tên hiển thị.' : 'Vui lòng nhập họ và tên.');
      return;
    }
    if (!['learner', 'parent'].includes(profileDraft.accountType)) {
      setProfileError('Vui lòng chọn loại tài khoản Người học hoặc Phụ huynh.');
      return;
    }

    if (isApiMode()) {
      if (trimmedEmail !== (user?.email || '') || (profileDraft.phone.trim() !== (user?.phone || ''))) {
        setProfileError('Thay đổi email hoặc số điện thoại cần thực hiện tại trang Bảo mật tài khoản.');
        return;
      }
      setProfileBusy(true);
      setProfileError('');
      try {
        const result = await updateProfile({
          ...nameChanges,
          accountType: profileDraft.accountType,
        });
        if (result?.error || result?.ok === false) {
          setProfileError(result?.error || 'Không thể cập nhật hồ sơ trên máy chủ.');
          return;
        }
        await refresh?.();
        setEditingProfile(false);
        setProfileNotice('Đã lưu thay đổi hồ sơ trên máy chủ.');
      } finally {
        setProfileBusy(false);
      }
      return;
    }

    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setProfileError('Email chưa đúng định dạng.');
      return;
    }
    if (!profileDraft.phone.trim() || !/^0\d{9,10}$/.test(cleanPhone)) {
      setProfileError('Số điện thoại cần bắt đầu bằng 0 và có 10–11 chữ số.');
      return;
    }

    const emailChanged = trimmedEmail.toLowerCase() !== (user?.email || '').toLowerCase();
    const phoneChanged = cleanPhone !== normalizeLocalPhone(user?.phone || '');

    if (emailChanged || phoneChanged) {
      setVerifyChanges({
        ...nameChanges,
        accountType: profileDraft.accountType,
        ...(emailChanged ? { email: trimmedEmail } : {}),
        ...(phoneChanged ? { phone: cleanPhone } : {}),
      });
      setVerifyOpen(true);
      return;
    }

    const result = updateProfile({
      ...nameChanges,
      accountType: profileDraft.accountType,
    });
    if (result?.error) {
      setProfileError(result.error);
      return;
    }
    setEditingProfile(false);
    setProfileNotice('Đã cập nhật thông tin cá nhân trong demo.');
  };

  const handleVerified = (verifiedChanges) => {
    const result = updateProfile(verifiedChanges);
    if (result?.error) {
      setProfileError(result.error);
      setVerifyOpen(false);
      return;
    }
    setVerifyOpen(false);
    setEditingProfile(false);
    setProfileNotice('Đã xác thực OTP và cập nhật thông tin liên hệ thành công.');
  };

  const startDirectVerify = (field) => {
    if (isApiMode()) {
      setProfileError('Xác minh email/số điện thoại trên máy chủ thực hiện qua trang Bảo mật tài khoản.');
      return;
    }
    setVerifyChanges({ [field]: user?.[field] || '' });
    setVerifyOpen(true);
  };

  const startAddressEdit = () => {
    setAddressDraft(defaultAddress);
    setAddressError('');
    setAddressNotice('');
    setEditingAddress(true);
  };

  const submitAddress = async (event) => {
    event.preventDefault();
    if (addressBusy) return;
    const trimmed = addressDraft.trim();
    if (!trimmed) {
      setAddressError('Vui lòng nhập địa chỉ học mặc định.');
      return;
    }
    setAddressBusy(true);
    setAddressError('');
    try {
      const result = await updateProfile({ address: trimmed });
      if (result?.error || result?.ok === false) {
        setAddressError(result?.error || 'Không thể lưu địa chỉ.');
        return;
      }
      if (isApiMode()) await refresh?.();
      setEditingAddress(false);
      setAddressNotice(
        isApiMode() ? 'Đã lưu địa chỉ học mặc định lên máy chủ.' : 'Đã lưu địa chỉ học mặc định trong demo.'
      );
    } finally {
      setAddressBusy(false);
    }
  };

  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page learner-profile-page">
      <LearnerHeader stitch />

      <main id="main-content" tabIndex={-1} className="learner-class-container learner-profile-container">
        <Link className="learner-class-back" to="/learner/dashboard">
          <ArrowLeft size={16} aria-hidden="true" /> Quay về Tổng quan
        </Link>

        <section className="learner-classes-heading learner-profile-hero" aria-label="Tiêu đề hồ sơ học viên">
          <div className="learner-class-intro">
            <div className="learner-profile-hero__row">
              <TNMIcon name="learner_profile" size={56} className="learner-heading-illustration" />
              <div>
                <span className="learner-dashboard-kicker">Hồ sơ tài khoản &amp; định danh</span>
                <h1>Hồ sơ cá nhân &amp; Xác minh KYC</h1>
                <p>
                  Quản lý thông tin liên hệ, địa chỉ học mặc định và trạng thái xác minh danh tính của bạn.
                </p>
              </div>
            </div>
          </div>
          <div className="learner-profile-hero__meta">
            <Badge tone={kycMeta.tone}>{kycMeta.badge}</Badge>
          </div>
        </section>

        <div className="learner-profile-grid">
          {/* LEFT COLUMN: Personal Info & Default Address */}
          <div className="learner-profile-col">
            <section className="learner-class-panel learner-profile-card" aria-labelledby="profile-info-title">
              <div className="learner-profile-card__head">
                <div className="learner-profile-identity">
                  <Avatar initials={initials} name={displayName} size="lg" />
                  <div className="learner-profile-identity__text">
                    <span className="learner-dashboard-kicker">Thông tin cá nhân</span>
                    <h2 id="profile-info-title">{displayName}</h2>
                    <div className="learner-profile-identity__tags">
                      <span className="learner-profile-username">@{user?.username || 'learner'}</span>
                      <span className="learner-profile-role-pill">
                        <UserRound size={13} aria-hidden="true" />
                        {user?.accountType === 'parent' ? 'Phụ huynh' : 'Người học'}
                      </span>
                    </div>
                  </div>
                </div>
                {!editingProfile && (
                  <button
                    type="button"
                    className="learner-profile-btn learner-profile-btn--coral-outline"
                    onClick={startProfileEdit}
                  >
                    <Pencil size={15} aria-hidden="true" /> Chỉnh sửa
                  </button>
                )}
              </div>

              {editingProfile ? (
                <form className="learner-profile-form" onSubmit={submitProfile} noValidate>
                  <div className="learner-profile-form__grid">
                    <label className="learner-profile-field">
                      <span>
                        Họ và tên *{' '}
                        <Badge tone={kycMeta.confirmed && Boolean(legalName) ? 'success' : 'neutral'}>
                          {kycMeta.confirmed && Boolean(legalName) ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                        </Badge>
                      </span>
                      <input
                        type="text"
                        value={isApiMode() ? legalName || '' : profileDraft.fullName}
                        readOnly={isApiMode() || kycMeta.confirmed}
                        onChange={(e) => {
                          setProfileDraft((curr) => ({ ...curr, fullName: e.target.value }));
                          setProfileError('');
                        }}
                        placeholder="Nhập họ và tên"
                        maxLength={100}
                      />
                      {kycMeta.confirmed && legalName && <small className="learner-profile-field__hint">Họ tên đã được xác minh qua eKYC.</small>}
                    </label>
                    {isApiMode() && (
                      <label className="learner-profile-field">
                        <span>Tên hiển thị *</span>
                        <input
                          type="text"
                          maxLength={100}
                          value={profileDraft.fullName}
                          onChange={e => {
                            setProfileDraft(curr => ({ ...curr, fullName: e.target.value }));
                            setProfileError('');
                          }}
                        />
                      </label>
                    )}

                    <label className="learner-profile-field">
                      <span>
                        Ngày sinh{' '}
                        <Badge tone={kycMeta.confirmed && Boolean(user?.birthDate) ? 'success' : 'neutral'}>
                          {kycMeta.confirmed && Boolean(user?.birthDate) ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                        </Badge>
                      </span>
                      <input
                        type="text"
                        readOnly
                        value={user?.birthDate || 'Chưa cập nhật'}
                      />
                      <small className="learner-profile-field__hint">
                        {kycMeta.confirmed
                          ? 'Ngày sinh đã được đối chiếu qua luồng eKYC của hệ thống.'
                          : 'Ngày sinh tự khai khi đăng ký (chưa xác minh cho tới khi hoàn tất eKYC).'}
                      </small>
                    </label>

                    <label className="learner-profile-field">
                      <span>Loại tài khoản *</span>
                      <select
                        value={profileDraft.accountType}
                        onChange={(e) => {
                          setProfileDraft((curr) => ({ ...curr, accountType: e.target.value }));
                          setProfileError('');
                        }}
                      >
                        <option value="learner">Người học</option>
                        <option value="parent">Phụ huynh</option>
                      </select>
                    </label>

                    <label className="learner-profile-field">
                      <span>Email *</span>
                      <input
                        type="email"
                        readOnly={isApiMode()}
                        value={profileDraft.email}
                        onChange={(e) => {
                          setProfileDraft((curr) => ({ ...curr, email: e.target.value }));
                          setProfileError('');
                        }}
                        autoComplete="email"
                      />
                      <small className="learner-profile-field__hint">
                        {isApiMode()
                          ? 'Thay đổi email được xác minh tại trang Bảo mật tài khoản.'
                          : profileDraft.email.trim() !== (user?.email || '')
                            ? 'Email mới cần xác thực OTP demo (123456) trước khi lưu.'
                            : 'Email dùng để nhận thông báo lớp học.'}
                      </small>
                    </label>

                    <label className="learner-profile-field">
                      <span>Số điện thoại *</span>
                      <input
                        type="tel"
                        readOnly={isApiMode()}
                        value={profileDraft.phone}
                        onChange={(e) => {
                          setProfileDraft((curr) => ({ ...curr, phone: e.target.value }));
                          setProfileError('');
                        }}
                        autoComplete="tel"
                      />
                      <small className="learner-profile-field__hint">
                        {isApiMode()
                          ? 'Thay đổi số điện thoại được xác minh tại trang Bảo mật tài khoản.'
                          : normalizeLocalPhone(profileDraft.phone) !== normalizeLocalPhone(user?.phone || '')
                            ? 'Số điện thoại mới cần xác thực OTP demo (123456) trước khi lưu.'
                            : 'Định dạng 10–11 chữ số bắt đầu bằng 0.'}
                      </small>
                    </label>
                  </div>

                  {profileError && (
                    <p className="learner-profile-alert learner-profile-alert--error" role="alert">
                      <AlertCircle size={16} aria-hidden="true" />
                      <span>{profileError}</span>
                    </p>
                  )}

                  <div className="learner-profile-form__actions">
                    <button
                      type="submit"
                      className="learner-profile-btn learner-profile-btn--lime"
                      disabled={profileBusy}
                    >
                      <CheckCircle2 size={16} aria-hidden="true" />
                      {profileBusy ? 'Đang lưu…' : 'Lưu thay đổi'}
                    </button>
                    <button
                      type="button"
                      className="learner-profile-btn learner-profile-btn--coral-outline"
                      onClick={cancelProfileEdit}
                      disabled={profileBusy}
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              ) : (
                <dl className="learner-profile-dl">
                  <div className="learner-profile-dl__item">
                    <dt>Họ và tên</dt>
                    <dd style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                      <span>{legalName || 'Chưa cập nhật'}</span>
                      <span data-testid="learner-name-verification-status">
                        <Badge tone={kycMeta.confirmed && Boolean(legalName) ? 'success' : 'neutral'}>
                          {kycMeta.confirmed && Boolean(legalName) ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                        </Badge>
                      </span>
                    </dd>
                  </div>

                  <div className="learner-profile-dl__item">
                    <dt>Ngày sinh</dt>
                    <dd style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                      <span>{user?.birthDate || 'Chưa cập nhật'}</span>
                      <span data-testid="learner-dob-verification-status">
                        <Badge tone={kycMeta.confirmed && Boolean(user?.birthDate) ? 'success' : 'neutral'}>
                          {kycMeta.confirmed && Boolean(user?.birthDate) ? 'Đã xác minh eKYC' : 'Chưa xác minh'}
                        </Badge>
                      </span>
                    </dd>
                  </div>

                  <div className="learner-profile-dl__item">
                    <dt>Tên đăng nhập</dt>
                    <dd>@{user?.username || '—'}</dd>
                  </div>

                  <div className="learner-profile-dl__item">
                    <dt>Loại tài khoản</dt>
                    <dd>{user?.accountType === 'parent' ? 'Phụ huynh' : 'Người học'}</dd>
                  </div>

                  {studyTarget && (
                    <div className="learner-profile-dl__item">
                      <dt>Mục tiêu học tập</dt>
                      <dd>{studyTarget}</dd>
                    </div>
                  )}

                  <div className="learner-profile-dl__item learner-profile-dl__item--full">
                    <dt>Email liên hệ</dt>
                    <dd className="learner-profile-contact-row">
                      <span className="learner-profile-contact-value">{user?.email || 'Chưa cập nhật'}</span>
                      <ContactVerificationPill
                        verified={Boolean(user?.verified?.email)}
                        onVerify={isApiMode() ? undefined : () => startDirectVerify('email')}
                      />
                    </dd>
                  </div>

                  <div className="learner-profile-dl__item learner-profile-dl__item--full">
                    <dt>Số điện thoại</dt>
                    <dd className="learner-profile-contact-row">
                      <span className="learner-profile-contact-value">{user?.phone || 'Chưa cập nhật'}</span>
                      <ContactVerificationPill
                        verified={Boolean(user?.verified?.phone)}
                        onVerify={isApiMode() ? undefined : () => startDirectVerify('phone')}
                      />
                    </dd>
                  </div>
                </dl>
              )}

              {profileNotice && (
                <p className="learner-profile-alert learner-profile-alert--success" role="status">
                  <BadgeCheck size={16} aria-hidden="true" />
                  <span>{profileNotice}</span>
                </p>
              )}
            </section>

            {/* Default Study Address Card */}
            <section className="learner-class-panel learner-profile-card" aria-labelledby="profile-address-title">
              <div className="learner-profile-card__head">
                <div className="learner-profile-card__title-group">
                  <span className="learner-profile-icon-box learner-profile-icon-box--sky">
                    <MapPin size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <span className="learner-dashboard-kicker">ĐỊA CHỈ HỌC MẶC ĐỊNH</span>
                    <h2 id="profile-address-title">Địa chỉ sinh sống &amp; học tại nhà</h2>
                  </div>
                </div>
                {!editingAddress && (
                  <button
                    type="button"
                    className="learner-profile-btn learner-profile-btn--coral-outline"
                    onClick={startAddressEdit}
                  >
                    <Pencil size={15} aria-hidden="true" /> Sửa địa chỉ
                  </button>
                )}
              </div>

              {editingAddress ? (
                <form className="learner-profile-form" onSubmit={submitAddress} noValidate>
                  <label className="learner-profile-field">
                    <span>Địa chỉ học mặc định *</span>
                    <textarea
                      rows={3}
                      maxLength={400}
                      autoComplete="street-address"
                      value={addressDraft}
                      onChange={(e) => {
                        setAddressDraft(e.target.value);
                        setAddressError('');
                      }}
                      placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
                    />
                  </label>

                  {addressError && (
                    <p className="learner-profile-alert learner-profile-alert--error" role="alert">
                      <AlertCircle size={16} aria-hidden="true" />
                      <span>{addressError}</span>
                    </p>
                  )}

                  <div className="learner-profile-form__actions">
                    <button
                      type="submit"
                      className="learner-profile-btn learner-profile-btn--lime"
                      disabled={addressBusy}
                    >
                      <CheckCircle2 size={16} aria-hidden="true" />
                      {addressBusy ? 'Đang lưu…' : 'Lưu địa chỉ'}
                    </button>
                    <button
                      type="button"
                      className="learner-profile-btn learner-profile-btn--coral-outline"
                      onClick={() => {
                        setEditingAddress(false);
                        setAddressError('');
                      }}
                      disabled={addressBusy}
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              ) : (
                <div className="learner-profile-address-box">
                  <TNMIcon name="classroom_location" size={38} decorative />
                  <div>
                    <strong>{defaultAddress || 'Bạn chưa cập nhật địa chỉ mặc định'}</strong>
                    <p>
                      Địa chỉ cụ thể được bảo mật, chỉ sử dụng để tìm gia sư theo bán kính và cung cấp cho gia sư sau khi chốt lớp tại nhà.
                    </p>
                  </div>
                </div>
              )}

              {addressNotice && (
                <p className="learner-profile-alert learner-profile-alert--success" role="status">
                  <BadgeCheck size={16} aria-hidden="true" />
                  <span>{addressNotice}</span>
                </p>
              )}
            </section>

            {/* Student Profile Card (API 4.19.1 — separated from eKYC Account Holder) */}
            <LearnerStudentProfileCard
              key={user?.id}
              profile={learnerProfile?.studentProfile}
              educationLevels={educationLevels}
            />
          </div>

          {/* RIGHT COLUMN: eKYC Status, Security Link, Quick Links */}
          <div className="learner-profile-col">
            <section className="learner-class-panel learner-profile-card learner-profile-kyc-card" aria-labelledby="profile-kyc-title">
              <div className="learner-profile-kyc-card__top">
                <TNMIcon name={kycMeta.icon} confirmed={kycMeta.confirmed} size={52} />
                <div className="learner-profile-kyc-card__heading">
                  <span className="learner-dashboard-kicker">Xác minh danh tính</span>
                  <h2 id="profile-kyc-title">{kycMeta.headline}</h2>
                </div>
              </div>
              <div className="learner-profile-kyc-card__status">
                <Badge tone={kycMeta.tone}>{kycMeta.badge}</Badge>
              </div>
              <p className="learner-profile-kyc-card__copy">{kycMeta.guidance}</p>
              <div className="learner-profile-kyc-checklist">
                <div className={`learner-profile-check-row ${user?.verified?.email ? 'is-done' : ''}`}>
                  <Mail size={15} aria-hidden="true" />
                  <span>Email liên hệ</span>
                  <strong>{user?.verified?.email ? 'Đã xác thực' : 'Chưa xác thực'}</strong>
                </div>
                <div className={`learner-profile-check-row ${user?.verified?.phone ? 'is-done' : ''}`}>
                  <Phone size={15} aria-hidden="true" />
                  <span>Số điện thoại</span>
                  <strong>{user?.verified?.phone ? 'Đã xác thực' : 'Chưa xác thực'}</strong>
                </div>
                <div className={`learner-profile-check-row ${kycStatus === 'verified' ? 'is-done' : ''}`}>
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>Đối chiếu eKYC / CCCD</span>
                  <strong>{kycMeta.badge}</strong>
                </div>
              </div>
            </section>

            <ThemeSettingsCard role="learner" />

            <section className="learner-class-panel learner-profile-card" aria-labelledby="profile-security-title">
              <div className="learner-profile-card__title-group">
                <span className="learner-profile-icon-box learner-profile-icon-box--purple">
                  <Lock size={20} aria-hidden="true" />
                </span>
                <div>
                  <span className="learner-dashboard-kicker">AN TOÀN ĐĂNG NHẬP</span>
                  <h2 id="profile-security-title">Bảo mật tài khoản</h2>
                </div>
              </div>
              <p className="learner-profile-card__desc">
                Đổi mật khẩu, liên kết tài khoản Google/Facebook, thay đổi liên hệ chính và kiểm soát các phiên đăng nhập đang hoạt động.
              </p>
              <Link to="/account/security" className="learner-profile-action-link learner-profile-action-link--coral">
                <ShieldCheck size={17} aria-hidden="true" />
                <span>Mở Bảo mật tài khoản</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </section>

            <section className="learner-class-panel learner-profile-card" aria-labelledby="profile-shortcuts-title">
              <span className="learner-dashboard-kicker">TRUY CẬP NHANH</span>
              <h2 id="profile-shortcuts-title">Quản lý học tập &amp; tài chính</h2>
              <div className="learner-profile-shortcuts">
                <Link to="/learner/my-classes" className="learner-profile-shortcut">
                  <span className="learner-profile-icon-box learner-profile-icon-box--lime">
                    <BookOpen size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>Lớp của tôi</strong>
                    <small>Theo dõi tin tìm gia sư, ứng viên và yêu cầu học</small>
                  </div>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link to="/learner/wallet" className="learner-profile-shortcut">
                  <span className="learner-profile-icon-box learner-profile-icon-box--sun">
                    <Wallet size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>Ví của tôi</strong>
                    <small>Số dư khả dụng, ký quỹ học phí và lịch sử 6 tháng</small>
                  </div>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link to="/learner/schedule" className="learner-profile-shortcut">
                  <span className="learner-profile-icon-box learner-profile-icon-box--sky">
                    <Calendar size={18} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>Thời khóa biểu</strong>
                    <small>Lịch học theo tuần và chi tiết từng buổi</small>
                  </div>
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>

      <ProfileContactVerifyModal
        open={verifyOpen}
        onClose={() => setVerifyOpen(false)}
        pendingChanges={verifyChanges}
        onVerified={handleVerified}
      />
    </div>
  );
}

function ContactVerificationPill({ verified, onVerify }) {
  if (verified) {
    return (
      <span className="learner-profile-verify-pill is-verified">
        <CheckCircle2 size={13} aria-hidden="true" /> Đã xác thực
      </span>
    );
  }
  return (
    <span className="learner-profile-verify-wrap">
      <span className="learner-profile-verify-pill is-pending">
        <AlertCircle size={13} aria-hidden="true" /> Chưa xác thực
      </span>
      {onVerify && (
        <button type="button" className="learner-profile-verify-btn" onClick={onVerify}>
          Xác thực ngay
        </button>
      )}
    </span>
  );
}

function ProfileContactVerifyModal({ open, onClose, pendingChanges, onVerified }) {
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
    return () => clearTimeout(timer);
  }, [open, seconds, otpStatus]);

  if (!open) return null;

  const handleOtpChange = (next) => {
    clearTimers();
    setOtp(next);
    if (otpStatus !== 'idle') setOtpStatus('idle');
    if (error) setError('');
  };

  const runProfileOtpCheck = (code) => {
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
            ...(pendingChanges.email ? { emailVerified: true } : {}),
            ...(pendingChanges.phone ? { phoneVerified: true } : {}),
          });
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

  const handleVerify = () => {
    clearTimers();
    if (otp !== '123456') {
      const rm = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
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
      onVerified({
        ...pendingChanges,
        ...(pendingChanges.email ? { emailVerified: true } : {}),
        ...(pendingChanges.phone ? { phoneVerified: true } : {}),
      });
    }
  };

  return createPortal(
    <div className="learner-post-modal-scrim" onClick={onClose}>
      <div
        className="learner-post-modal learner-profile-otp-modal"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-otp-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="learner-applications-heading">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <TNMIcon name="otp_verification" size={44} decorative />
            <div>
              <span className="learner-dashboard-kicker">Xác thực bảo mật</span>
              <h2 id="profile-otp-title" style={{ margin: 0 }}>
                Xác thực thông tin liên hệ
              </h2>
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Đóng cửa sổ xác thực">
            <X size={20} />
          </button>
        </div>

        <p style={{ marginTop: '12px' }}>
          Nhập mã OTP 6 chữ số để hoàn tất cập nhật thông tin liên hệ của bạn.
        </p>

        <dl>
          {pendingChanges.email && (
            <div>
              <dt>Email</dt>
              <dd>{pendingChanges.email}</dd>
            </div>
          )}
          {pendingChanges.phone && (
            <div>
              <dt>Số điện thoại</dt>
              <dd>{pendingChanges.phone}</dd>
            </div>
          )}
        </dl>

        <div className="learner-profile-field" style={{ marginTop: '14px' }}>
          <label htmlFor="profile-otp-input" style={{ display: 'block', marginBottom: '8px', textAlign: 'center', fontWeight: 700 }}>
            Mã OTP 6 chữ số
          </label>
          <OtpCodeInput
            id="profile-otp-input"
            label="Mã OTP 6 chữ số"
            value={otp}
            onChange={handleOtpChange}
            onComplete={runProfileOtpCheck}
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
          <p className="learner-profile-alert learner-profile-alert--error" role="alert" style={{ marginTop: '12px' }}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        <div className="learner-post-modal-actions">
          <button
            type="button"
            className="learner-profile-btn learner-profile-btn--coral-outline"
            disabled={seconds > 0}
            onClick={() => setSeconds(30)}
          >
            {seconds > 0 ? `Gửi lại sau ${seconds}s` : 'Gửi lại mã'}
          </button>
          <Button type="button" onClick={handleVerify} disabled={otpStatus === 'ok'}>
            Xác thực &amp; Lưu
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
