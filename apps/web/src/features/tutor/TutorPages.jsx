import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  SlidersHorizontal,
  Home,
  ChevronRight,
  CheckCircle2,
  Video,
  Check,
  MapPin,
  ShieldCheck,
  CreditCard,
  Lock,
  Sparkles,
  School,
  Clock,
  DollarSign,
  User,
  Phone,
  Mail,
  Award,
} from 'lucide-react';

import Badge from '../../components/Badge.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Avatar from '../../components/Avatar.jsx';
import { requestLabel, requestTone } from '../domain/statusMetadata.js';
import TutorHeader from './TutorHeader.jsx';
import useDemoDomain, { useTutorProfile } from '../domain/DemoDomainContext.jsx';
import { teachingLevels } from '../../data/tutorProfiles.js';
import TutorVerification from './TutorVerification.jsx';
import TutorCredentialsPanel from './TutorCredentialsPanel.jsx';
import TutorTierSummary from './TutorTierSummary.jsx';
import TutorSidebar from './TutorSidebar.jsx';
import TutorFooter from './TutorFooter.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { proposedLessons, timeLabel, shortDate } from '../../data/tutorSchedule.js';
import { formatFee } from '../../data/tutorClassSearch.js';
import { isApiMode } from '../../api/mode.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './tutor-stitch.css';
import './tutor-profile-stitch.css';

function proposalDateLabel(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  const weekday = date.toLocaleDateString('vi-VN', { weekday: 'long' });
  const dateLabel = date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return { weekday, date: dateLabel };
}

export function TutorShell({ title, subtitle, children }) {
  const [open, setOpen] = useState(false);
  const { requests } = useTutorWorkspace();

  return (
    <div className="tutor-stitch">
      {open && (
        <>
          <TutorSidebar
            open={open}
            onClose={() => setOpen(false)}
            pendingCount={requests.filter((item) => item.status === 'pending').length}
          />
          <button
            className="workspace-scrim"
            aria-label="Đóng điều hướng"
            onClick={() => setOpen(false)}
          />
        </>
      )}
      <TutorHeader onOpen={() => setOpen(true)} />
      <main className="tutor-stitch-container">
        <nav className="tutor-stitch-breadcrumb" aria-label="Đường dẫn trang">
          <Link to="/tutor/dashboard"><Home size={14} /> Bàn làm việc</Link>
          <ChevronRight size={14} /><span className="current">{title}</span>
        </nav>
        <div className="tutor-stitch-page-head">
          <div className="tutor-stitch-page-head__title-group">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        {children}
      </main>
      <TutorFooter />
    </div>
  );
}

export function TutorProfile() {
  const { subjects: catalogSubjects = [], educationLevels = [], profiles, tutorId, reviews = [] } = useDemoDomain();
  const { sessionMinutes, setSessionMinutes, lessons, availability } = useTutorWorkspace();
  const [searchParams] = useSearchParams();
  const [profile, setProfile] = useTutorProfile();

  const [draft, setDraft] = useState(() => ({
    ...profile,
    levels: Array.isArray(profile.levels) ? profile.levels : ['THCS', 'THPT'],
    sessionMinutes,
  }));

  const [saved, setSaved] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [hydratedTutorId, setHydratedTutorId] = useState(null);
  const hasProfile = Boolean(tutorId && profiles.some(item => item.id === tutorId));
  const profileReady = !isApiMode() || hasProfile && hydratedTutorId === tutorId;
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    if (!isApiMode() || !hasProfile || hydratedTutorId === tutorId) return;
    setDraft({ ...profile, sessionMinutes });
    setHydratedTutorId(tutorId);
  }, [tutorId, hasProfile]);

  const change = (key, value) => {
    setDraft({ ...draft, [key]: value });
    setSaved(false);
  };

  // 1. Preview Mode
  if (searchParams.get('view') === 'preview') {
    const storedProfile = profiles.find(item => item.id === tutorId);
    const publicReviews = reviews.filter(review => review.tutorId === tutorId && review.visibility === 'public' && review.moderationStatus === 'approved');

    return (
      <TutorShell title="Hồ sơ & lịch sử giảng dạy" subtitle="Bản xem trước hồ sơ đã lưu · Không công khai thông tin riêng của người học">
        <nav className="tutor-profile-view-tabs" aria-label="Chế độ hồ sơ">
          <Link to="/tutor/profile">Chỉnh sửa hồ sơ</Link>
          <Link to="/tutor/profile?view=preview" aria-current="page">Xem trước & lịch sử</Link>
        </nav>
        <div className="tutor-stitch-profile-grid tutor-profile-preview">
          <div className="tutor-profile-preview-main">
            <section className="tutor-stitch-card tutor-profile-preview-hero" aria-labelledby="tutor-preview-name">
              <div className="tutor-profile-preview-avatar" aria-hidden="true">
                {profile.name?.charAt(0) || 'G'}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <TNMIcon name="tutor_profile" size={24} motion="lift" />
                  <span className="tutor-stitch-badge tutor-stitch-badge--primary">Hồ sơ gia sư</span>
                </div>
                <h2 id="tutor-preview-name">{profile.name || 'Chưa cập nhật tên'}</h2>
                <p>{profile.subjects || 'Chưa cập nhật môn dạy'}</p>
                <div className="tutor-profile-preview-facts">
                  <span>{profile.levels.join(' · ') || 'Chưa chọn cấp học'}</span>
                  <span>{Number.isFinite(profile.rating) ? `★ ${profile.rating} (demo)` : 'Chưa có đánh giá'}</span>
                </div>
              </div>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-intro">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <School size={20} />
                </div>
                <h2 id="tutor-preview-intro" className="tutor-stitch-card__title">Giới thiệu & phương pháp giảng dạy</h2>
              </div>
              <p className="tutor-profile-preview-bio">
                {profile.bio || 'Chưa bổ sung phần giới thiệu. Bạn có thể cập nhật tại chế độ chỉnh sửa hồ sơ.'}
              </p>
              <div className="tutor-profile-preview-facts">
                {profile.levels.map(level => (
                  <span key={level} className="tutor-stitch-badge tutor-stitch-badge--primary">{level}</span>
                ))}
              </div>
              <div className="tutor-profile-qualifications">
                <h3>Bằng cấp & kinh nghiệm</h3>
                <div className="tutor-profile-competency-grid">
                  <div>
                    <School size={20} />
                    <strong>Cơ sở học tập</strong>
                    <p>{storedProfile?.university || 'Chưa bổ sung cơ sở học tập.'}</p>
                    <small>Thông tin hồ sơ demo · Chưa đối chiếu văn bằng</small>
                  </div>
                  <div>
                    <Clock size={20} />
                    <strong>Kinh nghiệm giảng dạy</strong>
                    <p>{storedProfile?.experience || 'Chưa bổ sung kinh nghiệm.'}</p>
                    <small>Thông tin do hồ sơ demo cung cấp</small>
                  </div>
                </div>
              </div>
              <section className="tutor-profile-video" aria-labelledby="tutor-preview-video">
                <div className="tutor-profile-video-poster">
                  <Video size={40} aria-hidden="true" />
                  <span className="tutor-stitch-badge tutor-stitch-badge--neutral">Chưa có video</span>
                  <p>Video giới thiệu phương pháp giảng dạy</p>
                </div>
                <div className="tutor-profile-video-caption">
                  <h3 id="tutor-preview-video">Video giới thiệu bản thân</h3>
                  <p>Chưa có video đã lưu. Tích hợp tải và kiểm duyệt video chưa được hỗ trợ trong bản demo.</p>
                  <button type="button" className="tutor-stitch-btn tutor-stitch-btn--secondary" disabled>Xem video</button>
                </div>
              </section>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-competency">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <School size={20} />
                </div>
                <div>
                  <h2 id="tutor-preview-competency" className="tutor-stitch-card__title">Môn dạy & cấp độ chuyên môn</h2>
                  <p className="tutor-stitch-card__desc">Thông tin môn dạy và cấp học đã lưu trong hồ sơ demo.</p>
                </div>
              </div>
              <div className="tutor-profile-competency-grid">
                {profile.subjects.split(',').map(subject => subject.trim()).filter(Boolean).map(subject => (
                  <div key={subject}>
                    <School size={20} />
                    <h3>{subject}</h3>
                    <p>Nội dung chuyên môn từ hồ sơ đã lưu.</p>
                  </div>
                ))}
                {!profile.subjects && <p>Chưa bổ sung môn dạy.</p>}
              </div>
              <div className="tutor-profile-preview-facts">
                {profile.levels.map(level => (
                  <span key={level} className="tutor-stitch-badge tutor-stitch-badge--primary">{level}</span>
                ))}
              </div>
              <p className="tutor-stitch-card__desc">Cấp học ở đây thuộc hồ sơ demo; chưa thay thế danh sách cấp học riêng của từng offering.</p>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-achievements">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <Sparkles size={20} />
                </div>
                <div>
                  <h2 id="tutor-preview-achievements" className="tutor-stitch-card__title">Thành tích & chứng chỉ nổi bật</h2>
                  <p className="tutor-stitch-card__desc">Thông tin minh chứng cho quá trình giảng dạy.</p>
                </div>
              </div>
              <div className="tutor-profile-badges-row" style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', margin: '1rem 0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.65rem 1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)' }}>
                  <TNMIcon name="badge_friendly" confirmed={true} size={28} motion="lift" />
                  <div>
                    <strong style={{ fontSize: '0.85rem', display: 'block' }}>Gia sư thân thiện</strong>
                    <small style={{ fontSize: '0.72rem', color: 'var(--on-surface-variant)' }}>Tương tác tích cực</small>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.65rem 1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)' }}>
                  <TNMIcon name="badge_dedicated" confirmed={true} size={28} motion="lift" />
                  <div>
                    <strong style={{ fontSize: '0.85rem', display: 'block' }}>Gia sư tận tụy</strong>
                    <small style={{ fontSize: '0.72rem', color: 'var(--on-surface-variant)' }}>Hỗ trợ học tập chu đáo</small>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '0.65rem 1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)' }}>
                  <TNMIcon name="rank_elite" confirmed={true} size={28} motion="pulse" />
                  <div>
                    <strong style={{ fontSize: '0.85rem', display: 'block' }}>Gia sư ưu tú</strong>
                    <small style={{ fontSize: '0.72rem', color: 'var(--on-surface-variant)' }}>Cam kết chất lượng</small>
                  </div>
                </div>
              </div>
              <div className="tutor-profile-empty">
                <School size={26} aria-hidden="true" />
                <h3>Chưa có thành tích hoặc chứng chỉ đã đối chiếu</h3>
                <p>Không suy ra thành tích từ điểm đánh giá, số buổi học hoặc hình ảnh minh họa. Hồ sơ demo chưa hỗ trợ quản lý mục này.</p>
              </div>
            </section>

            {/* Strictly preserved for STITCH test: section[aria-labelledby="tutor-preview-history"] */}
            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-history">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <CalendarDays size={20} />
                  </div>
                  <div>
                    <h2 id="tutor-preview-history" className="tutor-stitch-card__title">Lịch sử giảng dạy</h2>
                    <p className="tutor-stitch-card__desc">Các buổi học thuộc tài khoản hiện tại; ẩn tên, địa chỉ và ghi chú riêng của người học.</p>
                  </div>
                </div>
                <span className="tutor-stitch-badge tutor-stitch-badge--primary">{lessons.length} buổi</span>
              </div>
              <div className="tutor-profile-history">
                {[...lessons].sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start).map(lesson => (
                  <article key={lesson.id}>
                    <div>
                      <strong>{lesson.subject || 'Buổi học'}</strong>
                      <p>{shortDate(lesson.date)} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}</p>
                    </div>
                    <span className={`tutor-stitch-badge ${lesson.status === 'completed' ? 'tutor-stitch-badge--success' : 'tutor-stitch-badge--primary'}`}>
                      {lesson.status === 'completed' ? 'Đã hoàn tất' : lesson.status === 'cancelled' ? 'Đã hủy' : 'Đã lên lịch'}
                    </span>
                  </article>
                ))}
                {!lessons.length && <p className="tutor-stitch-card__desc">Chưa có lịch sử giảng dạy trong tài khoản này.</p>}
              </div>
            </section>

            <section className="tutor-stitch-card" aria-labelledby="tutor-preview-reviews">
              <div className="tutor-stitch-card__head">
                <div className="tutor-stitch-card__title-group">
                  <div className="tutor-stitch-card__icon-wrap">
                    <User size={20} />
                  </div>
                  <div>
                    <h2 id="tutor-preview-reviews" className="tutor-stitch-card__title">Đánh giá & phản hồi</h2>
                    <p className="tutor-stitch-card__desc">Chỉ phản hồi công khai đã được duyệt trong dữ liệu demo.</p>
                  </div>
                </div>
                <span className="tutor-stitch-badge tutor-stitch-badge--primary">{publicReviews.length} phản hồi</span>
              </div>
              <div className="tutor-profile-review-grid">
                {publicReviews.map(review => (
                  <article key={review.id}>
                    <span className="tutor-stitch-badge tutor-stitch-badge--secondary">★ {review.rating} / {isApiMode() ? 10 : 5}</span>
                    <h3>Phản hồi học viên</h3>
                    <p>{review.text}</p>
                    <small>{review.date || 'Chưa có ngày đăng'}</small>
                  </article>
                ))}
              </div>
              {!publicReviews.length && (
                <div className="tutor-profile-empty">
                  <User size={26} aria-hidden="true" />
                  <h3>Chưa có phản hồi công khai</h3>
                  <p>Đánh giá riêng tư, chưa duyệt hoặc thuộc gia sư khác không hiển thị ở đây.</p>
                </div>
              )}
            </section>
          </div>

          <aside className="tutor-profile-preview-main" aria-label="Thông tin hồ sơ gia sư">
            <section className="tutor-stitch-widget">
              <h2 className="tutor-stitch-card__title">Thông tin chuyên môn</h2>
              <div className="tutor-stitch-info-list" style={{ marginTop: '1rem' }}>
                <div><strong>Môn dạy</strong><p>{profile.subjects || 'Chưa cập nhật'}</p></div>
                <div><strong>Cấp học</strong><p>{profile.levels.join(' · ') || 'Chưa cập nhật'}</p></div>
              </div>
              <Link to="/tutor/profile" className="tutor-stitch-btn tutor-stitch-btn--primary">Chỉnh sửa hồ sơ</Link>
            </section>
            <TutorTierSummary />
            <section className="tutor-stitch-widget">
              <h2 className="tutor-stitch-card__title">Lịch rảnh đã lưu</h2>
              <p className="tutor-profile-notice">Một lịch chung cho mọi nội dung dạy. Hiển thị dữ liệu demo đã lưu, không khẳng định khả dụng trên production.</p>
              <div className="tutor-profile-availability">
                {availability.slice(0, 8).map(slot => (
                  <p key={slot.id}>{shortDate(slot.date)}<strong>{timeLabel(slot.start)}–{timeLabel(slot.end)}</strong></p>
                ))}
                {!availability.length && <p>Chưa có lịch rảnh.</p>}
              </div>
              <Link to="/tutor/timetable" className="tutor-stitch-btn tutor-stitch-btn--secondary">Quản lý lịch rảnh</Link>
            </section>
          </aside>
        </div>
      </TutorShell>
    );
  }

  // 2. Edit Mode
  return (
    <TutorShell
      title="Hồ sơ gia sư"
      subtitle={isApiMode() ? "Hồ sơ sư phạm & thông tin chuyên môn · Dữ liệu tài khoản local" : "Hồ sơ sư phạm & thông tin chuyên môn · Bản demo lưu trên thiết bị"}
    >
      <nav className="tutor-profile-view-tabs" aria-label="Chế độ hồ sơ">
        <Link to="/tutor/profile" aria-current="page">Chỉnh sửa hồ sơ</Link>
        <Link to="/tutor/profile?view=preview">Xem trước & lịch sử</Link>
      </nav>
      <div className="tutor-stitch-profile-grid">
        {/* ================= LEFT COLUMN: 7 OF 12 ================= */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
          {/* 1. Personal Info & Pedagogy Card */}
          <div className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <TNMIcon name="tutor_profile" size={32} motion="lift" />
                <div>
                  <h2 className="tutor-stitch-card__title">Thông tin cá nhân & Hồ sơ sư phạm</h2>
                  <p className="tutor-stitch-card__desc">Hiển thị trực tiếp trên thẻ tìm kiếm gia sư</p>
                </div>
              </div>
              <span className="tutor-stitch-badge tutor-stitch-badge--primary">
                Hồ sơ demo
              </span>
            </div>

            {/* Avatar & Photo row */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1.25rem',
                padding: '1rem',
                background: 'var(--surface-container-low)',
                borderRadius: 'var(--radius-md)',
                marginBottom: '1.5rem',
              }}
            >
              <div style={{ position: 'relative' }}>
                <Avatar initials={draft.name?.charAt(0) || 'G'} name={draft.name || 'Gia sư'} size="lg" />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.25rem' }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>{draft.name}</h3>
                </div>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--on-surface-variant)' }}>
                  Ảnh chân dung sư phạm chuẩn nền tảng, nền sáng, trang phục lịch sự.
                </p>
              </div>
            </div>

            {/* Profile Form */}
            {profileError && <p role="alert" style={{ color: 'var(--error)', fontWeight: 600, fontSize: '0.85rem' }}>{profileError}</p>}
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (!profileReady || profileSaving) return;
                setProfileSaving(true);
                const result = await setProfile(draft);
                setProfileSaving(false);
                if (result?.error) { setProfileError(result.error); return; }
                if (!isApiMode()) setSessionMinutes(draft.sessionMinutes);
                setProfileError(''); setSaved(true);
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
            >
              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-name-input">Họ và tên</label>
                <input
                  id="tutor-name-input"
                  disabled={!profileReady || profileSaving}
                  readOnly
                  className="tutor-stitch-input"
                  required
                  value={draft.name}
                  onChange={(event) => change('name', event.target.value)}
                />
                <small>Thay đổi họ tên cần gửi yêu cầu và được đối chiếu giấy tờ danh tính; không sửa trực tiếp trong hồ sơ.</small>
              </div>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-subject-input">Môn có thể dạy</label>
                <input
                  id="tutor-subject-input"
                  disabled={isApiMode()}
                  className="tutor-stitch-input"
                  list="tutor-active-subjects"
                  required
                  value={draft.subjects}
                  onChange={(event) => change('subjects', event.target.value)}
                />
                <datalist id="tutor-active-subjects">
                  {catalogSubjects
                    .filter((item) => item.isActive)
                    .map((item) => (
                      <option key={item.id} value={item.name} />
                    ))}
                </datalist>
              </div>

              <fieldset disabled={!profileReady || profileSaving} className="tutor-level-options" style={{ border: '1px solid var(--surface-container-high)', padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)' }}>
                <legend style={{ fontWeight: 700, fontSize: '0.875rem', padding: '0 0.5rem', color: 'var(--on-surface)' }}>
                  Cấp độ có thể dạy
                </legend>
                <p style={{ margin: '0 0 0.5rem', fontSize: '0.78rem', color: 'var(--on-surface-variant)' }}>
                  Chọn một hoặc nhiều cấp độ phù hợp.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                  {(isApiMode() ? educationLevels.map(item => item.name) : teachingLevels).map((level) => (
                    <label key={level} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={draft.levels.includes(level)}
                        onChange={() =>
                          change(
                            'levels',
                            draft.levels.includes(level)
                              ? draft.levels.filter((item) => item !== level)
                              : [...draft.levels, level]
                          )
                        }
                      />
                      <span>{level}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-address-input">Địa chỉ giảng dạy cụ thể</label>
                <input
                  id="tutor-address-input"
                  className="tutor-stitch-input"
                  value={draft.area || ''}
                  disabled={isApiMode()}
                  onChange={(event) => change('area', event.target.value)}
                  placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố"
                />
                <small>Thông tin địa chỉ cụ thể từ hồ sơ; không sử dụng danh mục khu vực do Admin quản lý.
                  {isApiMode() ? ' Cập nhật địa chỉ qua quy trình hồ sơ API riêng.' : ''}
                </small>
              </div>

              <p className="tutor-profile-notice">Học phí và thời lượng được quy định riêng cho từng gói môn dạy. Không có thiết lập thời lượng chung trên hồ sơ gia sư.</p>

              <div className="tutor-stitch-form-group">
                <label htmlFor="tutor-bio-textarea">Giới thiệu cách dạy</label>
                <textarea
                  id="tutor-bio-textarea"
                  disabled={!profileReady || profileSaving}
                  className="tutor-stitch-textarea"
                  rows="4"
                  value={draft.bio}
                  onChange={(event) => change('bio', event.target.value)}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.75rem', paddingTop: '0.5rem' }}>
                {saved ? (
                  <span role="status" style={{ color: 'var(--tertiary)', fontWeight: 700, fontSize: '0.85rem' }}>
                    ✓ Đã lưu hồ sơ thành công.
                  </span>
                ) : <span />}

                <button type="submit" disabled={!profileReady || profileSaving} className="tutor-stitch-btn tutor-stitch-btn--primary">
                  {isApiMode() ? 'Lưu hồ sơ' : 'Lưu hồ sơ demo'}
                </button>
              </div>
            </form>
          </div>

          <TutorCredentialsPanel key={tutorId || 'no-tutor'} enabled={isApiMode()} />

          {/* 2. Video Introduction Section */}
          <div className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <div className="tutor-stitch-card__icon-wrap">
                  <Video size={20} />
                </div>
                <div>
                  <h2 className="tutor-stitch-card__title">Video Giới Thiệu Bản Thân</h2>
                  <p className="tutor-stitch-card__desc">Video ngắn giới thiệu cách dạy và chuyên môn</p>
                </div>
              </div>
              <span className="tutor-stitch-badge tutor-stitch-badge--success">
                Bản xem trước mẫu
              </span>
            </div>

            <div
              style={{
                position: 'relative',
                height: '200px',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                background: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 100%)',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
              }}
            >
              <img
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuATCOgnY_nE4E6_JQtRTnmmPq0sAzK6Ht5UeFIsQLUGOf6jd7EZo8AdhNdqDkCii-LwuP68FJ66bFiCleMxw0UDo2XRjma9jyy_RRXLy_pxEcZlx7t5Yy13Il6iJVHgj4I6eP7wWXr7ez6ZMFinZWYqGXyls103Nkl4HLxBRtQMsUxnwdSo93kHE-OLuCqjiY8O9O2BOxBqW2GjvHVEpNka_WZvZJXfRRxVoAdhOboxoytSbCzQPusX9A"
                alt="Video clip mockup"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.6 }}
              />
              <div style={{ position: 'relative', zIndex: 2, textAlign: 'center' }}>
                <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'rgba(255,255,255,0.25)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.5rem' }}>
                  <Video size={28} />
                </div>
                <strong style={{ fontSize: '0.95rem', display: 'block' }}>Phương pháp giải nhanh Toán 9 & 12</strong>
                <small style={{ opacity: 0.85 }}>Ảnh minh họa · Chưa kết nối video</small>
              </div>
            </div>

            <div className="tutor-stitch-form-group">
              <label htmlFor="tutor-video-link">Liên kết video (chờ tích hợp)</label>
              <input
                className="tutor-stitch-input"
                id="tutor-video-link"
                placeholder="https://..."
                disabled
              />
            </div>
          </div>
        </div>

        {/* ================= RIGHT COLUMN: 5 OF 12 ================= */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', minWidth: 0 }}>
          {/* 1. Tutor Tier Summary (Strict test contract: getByLabel('Danh hiệu gia sư')) */}
          <TutorTierSummary />

          {/* 2. Legal Identity & Degree Verification */}
          <div className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <TNMIcon name="id_verified" confirmed={Boolean(draft.verified)} size={32} motion="lift" />
                <div>
                  <h2 className="tutor-stitch-card__title">Định Danh Pháp Lý & Bằng Cấp</h2>
                  <p className="tutor-stitch-card__desc">Định danh và phê duyệt chuyên môn là hai quy trình riêng</p>
                </div>
              </div>
              <Lock size={16} color="var(--secondary)" />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--on-surface-variant)' }}>Tên hiển thị:</span>
                <strong style={{ color: 'var(--on-surface)' }}>{draft.name.toUpperCase()}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--on-surface-variant)' }}>Định danh thực tế:</span>
                <strong style={{ color: 'var(--on-surface)' }}>Chưa kết nối nhà cung cấp</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', background: 'var(--surface-container-low)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                <span style={{ color: 'var(--on-surface-variant)' }}>Bằng Cử nhân Sư phạm:</span>
                <span className="tutor-stitch-badge tutor-stitch-badge--neutral">Chờ đối chiếu</span>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--outline)', textAlign: 'center' }}>
              Giao diện demo không xác minh danh tính hoặc tự cấp trạng thái phê duyệt.
            </p>
          </div>

          {/* 3. Payout Account Bank Card */}
          <div className="tutor-stitch-card">
            <div className="tutor-stitch-card__head">
              <div className="tutor-stitch-card__title-group">
                <TNMIcon name="tutor_payout" confirmed={true} size={32} motion="lift" />
                <div>
                  <h2 className="tutor-stitch-card__title">Tài Khoản Nhận Thu Nhập</h2>
                  <p className="tutor-stitch-card__desc">Mẫu hiển thị tài khoản nhận thu nhập</p>
                </div>
              </div>
              <span className="tutor-stitch-badge tutor-stitch-badge--neutral">Demo</span>
            </div>

            <div className="tutor-stitch-bank-card">
              <span className="tutor-stitch-bank-card__brand">BẢN XEM TRƯỚC · KHÔNG GIAO DỊCH THẬT</span>
              <div className="tutor-stitch-bank-card__name">TÀI KHOẢN MẪU</div>
              <div className="tutor-stitch-bank-card__number">•••• •••• •••• ••••</div>
              <div className="tutor-stitch-bank-card__holder">
                <div>
                  <small style={{ opacity: 0.7, fontSize: '0.65rem' }}>CHỦ TÀI KHOẢN</small>
                  <strong style={{ display: 'block', fontSize: '0.85rem' }}>{draft.name.toUpperCase()}</strong>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <small style={{ opacity: 0.7, fontSize: '0.65rem' }}>LỊCH CHI TRẢ</small>
                  <strong style={{ display: 'block', fontSize: '0.85rem' }}>Chưa kết nối</strong>
                </div>
              </div>
            </div>

            <Link to="/tutor/wallet" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ width: '100%' }}>
              Quản lý tài khoản ngân hàng
            </Link>
          </div>

          {/* 4. Student Card Verification (Strict test contract: TutorVerification) */}
          <TutorVerification />

          {/* 5. Appeals & Support Link */}
          <div style={{ textAlign: 'center', padding: '0.5rem' }}>
            <Link to="/appeals" style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 700, textDecoration: 'none' }}>
              Cần thay đổi CCCD hoặc gửi kháng cáo tới Admin? →
            </Link>
          </div>
        </div>
      </div>
    </TutorShell>
  );
}

export function TutorRequests() {
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const { requests, setListQuery } = useTutorWorkspace();
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    if (!isApiMode()) return undefined;
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (isApiMode()) setListQuery('requests', {
      q: debouncedQuery.trim() || undefined,
      status: status === 'all' ? undefined : status,
      completion: status === 'accepted' ? 'incomplete' : undefined,
      page: 1,
    });
  }, [status, debouncedQuery, setListQuery]);

  const filtered = isApiMode() ? requests : requests.filter((item) => {
    if (status !== 'all' && item.status !== status) return false;
    if (!query) return true;
    const q = query.toLowerCase();
    return [item.subject, item.learner, item.area].some(value => typeof value === 'string' && value.toLowerCase().includes(q));
  });

  return (
    <TutorShell
      title="Hộp thư yêu cầu học"
      subtitle="Theo dõi các yêu cầu học, phân bổ buổi dạy và cập nhật nhật ký học tập"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        {/* Top Filter Bar */}
        <div className="tutor-stitch-card" style={{ padding: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '0.35rem', overflowX: 'auto', paddingBottom: '2px' }}>
              {[
                ['all', 'Tất cả'],
                ['pending', 'Chờ phản hồi'],
                ['accepted', 'Đã nhận'],
                ['rejected', 'Đã từ chối'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={status === val}
                  onClick={() => setStatus(val)}
                  style={{
                    padding: '0.45rem 1rem',
                    borderRadius: 'var(--radius-full)',
                    border: 'none',
                    background: status === val ? 'var(--primary)' : 'var(--surface-container-low)',
                    color: status === val ? '#ffffff' : 'var(--on-surface-variant)',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    transition: 'all 180ms ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', minWidth: '220px', flex: 1, maxWidth: '360px' }}>
              <input
                className="tutor-stitch-input"
                style={{ padding: '0.5rem 0.85rem' }}
                placeholder="Tìm kiếm môn, học sinh..."
                aria-label="Tìm yêu cầu học"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Requests List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {filtered.map((item) => (
            <Link
              key={item.id}
              to={`/tutor/requests/${item.id}`}
              aria-label={`Xem yêu cầu ${item.subject || 'học'} của ${item.learner || 'người học chưa cập nhật tên'}`}
              style={{
                textDecoration: 'none',
                color: 'inherit',
                display: 'block',
              }}
            >
              <article
                className="tutor-stitch-card flow-row"
                style={{
                  padding: '1.25rem',
                  transition: 'all 180ms ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', minWidth: 0 }}>
                    <div className="tutor-stitch-card__icon-wrap">
                      <CalendarDays size={20} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.2rem' }}>
                        <strong style={{ fontSize: '1.05rem', color: 'var(--on-surface)' }}>{item.subject}</strong>
                        <span>•</span>
                        <span style={{ fontWeight: 600, color: 'var(--on-surface)' }}>{item.learner || 'Chưa cập nhật người học'}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--on-surface-variant)' }}>
                        {item.schedule} • {item.received}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <Badge tone={requestTone(item)}>{requestLabel(item, 'tutor')}</Badge>
                    <ArrowRight size={18} color="var(--outline)" />
                  </div>
                </div>
              </article>
            </Link>
          ))}

          {!filtered.length && (
            <div className="tutor-stitch-card" style={{ textAlign: 'center', padding: '3rem 1.5rem', color: 'var(--outline)' }}>
              <p style={{ margin: 0, fontSize: '0.95rem' }}>Không có yêu cầu học nào khớp với bộ lọc.</p>
            </div>
          )}
        </div>
        <ApiPagination resource="requests" label="Phân trang yêu cầu học" />
      </div>
    </TutorShell>
  );
}

export function TutorRequestDetail() {
  const { id } = useParams();
  const { requests, decide } = useTutorWorkspace();
  const [error, setError] = useState('');
  const [scheduling, setScheduling] = useState(null);

  const request = requests.find((item) => item.id === id);

  if (!request) {
    return (
      <TutorShell
        title="Không tìm thấy yêu cầu"
        subtitle="Yêu cầu không tồn tại hoặc không thuộc tài khoản hiện tại."
      >
        <Link to="/tutor/requests" className="tutor-stitch-btn tutor-stitch-btn--secondary">
          Về danh sách
        </Link>
      </TutorShell>
    );
  }

  const proposals = proposedLessons(request);

  return (
    <TutorShell
      title="Chi tiết yêu cầu"
      subtitle={`Mã yêu cầu: #${request.id}${request.received ? ` • Ngày nhận: ${request.received}` : ''}`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <Link
          to="/tutor/requests"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.35rem',
            fontSize: '0.85rem',
            fontWeight: 700,
            color: 'var(--primary)',
            textDecoration: 'none',
          }}
        >
          <ArrowLeft size={16} /> Quay lại danh sách yêu cầu
        </Link>

        {/* Top 4 KPI Cards */}
        <div className="tutor-stitch-kpis">
          <div className="tutor-stitch-kpi-card">
            <div>
              <span className="tutor-stitch-kpi-card__label">Số buổi được yêu cầu</span>
              <div className="tutor-stitch-kpi-card__value" style={{ fontSize: '1.35rem', margin: '0.35rem 0' }}>
                {proposals.length || '—'} buổi
              </div>
              <p className="tutor-stitch-kpi-card__sub">Theo lịch người học đã chọn</p>
            </div>
          </div>

          <div className="tutor-stitch-kpi-card">
            <div>
              <span className="tutor-stitch-kpi-card__label">Trạng thái yêu cầu</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--tertiary)', fontWeight: 800, fontSize: '1.1rem', margin: '0.35rem 0' }}>
                {requestLabel(request, 'tutor')}
              </div>
              <p className="tutor-stitch-kpi-card__sub">Trạng thái của yêu cầu đã lưu</p>
            </div>
          </div>

          <div className="tutor-stitch-kpi-card">
            <div>
              <span className="tutor-stitch-kpi-card__label">Thù lao gia sư</span>
              <div className="tutor-stitch-kpi-card__value" style={{ fontSize: '1.35rem', color: 'var(--secondary)', margin: '0.35rem 0' }}>
                {Number.isFinite(request.sessionFee) ? `${formatFee(request.sessionFee)}` : 'Chưa có học phí'}
              </div>
              <p className="tutor-stitch-kpi-card__sub">/ buổi · Học phí cố định</p>
            </div>
          </div>

          <div className="tutor-stitch-kpi-card">
            <div>
              <span className="tutor-stitch-kpi-card__label">Hình thức học</span>
              <div className="tutor-stitch-kpi-card__value" style={{ fontSize: '1.35rem', color: 'var(--tertiary)', margin: '0.35rem 0' }}>
                {request.mode || 'Chưa cập nhật'}
              </div>
              <p className="tutor-stitch-kpi-card__sub">Không thương lượng giá hoặc lịch</p>
            </div>
          </div>
        </div>

        {/* 2-Column Detail Layout */}
        <div className="tutor-stitch-grid">
          {/* Main Info */}
          <div className="tutor-stitch-col-main">
            {/* Request Content Card */}
            <div className="tutor-stitch-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                <div>
                  <Badge tone={requestTone(request)}>{requestLabel(request, 'tutor')}</Badge>
                  <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0.5rem 0 0.25rem' }}>
                    {request.subject}
                  </h2>
                </div>
              </div>

              <div style={{ padding: '1rem', borderRadius: 'var(--radius-md)', background: 'var(--surface-container-low)', marginBottom: '1.25rem', fontStyle: 'italic', color: 'var(--on-surface)' }}>
                “{request.note}”
              </div>

              <div className="tutor-profile-form-columns" style={{ marginBottom: '1.5rem', fontSize: '0.88rem' }}>
                <div style={{ padding: '0.75rem', background: '#ffffff', borderRadius: 'var(--radius-sm)', border: '1px solid var(--surface-container)' }}>
                  <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--on-surface-variant)', fontWeight: 700 }}>Người học:</span>
                  <strong style={{ fontSize: '1rem' }}>{request.learner}</strong>
                </div>
              </div>

              {/* Preferred times section */}
              <section className="request-preferred-times">
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.75rem' }}>
                  Thời gian mong muốn
                </h3>

                {proposals.length ? (
                  <div className="request-preferred-times__table-wrap">
                    <table className="request-preferred-times__table">
                      <thead>
                        <tr>
                          <th>Ngày</th>
                          <th>Khung giờ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {proposals.map((proposal) => {
                          const date = proposalDateLabel(proposal.date);
                          return (
                            <tr key={proposal.id}>
                              <td>
                                <strong>{date.weekday}</strong>
                                <span>{date.date}</span>
                              </td>
                              <td>
                                {timeLabel(proposal.start)} – {timeLabel(proposal.end)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{ color: 'var(--on-surface-variant)', fontSize: '0.9rem' }}>
                    {request.schedule || 'Chưa có khung giờ cụ thể.'}
                  </p>
                )}
              </section>
            </div>
          </div>

          {/* Decision / Action Sidebar */}
          <div className="tutor-stitch-col-side">
            <div className="tutor-stitch-widget">
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 0.5rem' }}>Phản hồi yêu cầu</h3>
              {isApiMode() && <p>{['reserved', 'bound'].includes(request.funding?.fundingStatus) ? 'Người học đã giữ học phí.' : 'Người học chưa giữ học phí. Chưa thể nhận yêu cầu.'}{request.funding && ` ${request.funding.sessionCount} buổi · ${BigInt(request.funding.amountMinor).toLocaleString('vi-VN')} đ`}</p>}
              <p style={{ fontSize: '0.85rem', color: 'var(--on-surface-variant)', lineHeight: 1.5, margin: '0 0 1rem' }}>
                {isApiMode() ? 'Chấp nhận sẽ ghi các buổi dạy vào backend và vô hiệu hóa toàn bộ khung rảnh bị ảnh hưởng; không tự tạo phần dư.' : 'Nhận yêu cầu sẽ thêm các buổi dạy vào thời khóa biểu demo trên thiết bị.'} Học phí và lịch được giữ theo yêu cầu đã gửi.
              </p>

              {scheduling && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}
              {error && (
                <p role="alert" style={{ color: 'var(--error)', fontSize: '0.85rem', marginBottom: '0.75rem' }}>
                  {error}
                </p>
              )}

              {request.status === 'pending' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <button
                    type="button"
                    className="tutor-stitch-btn tutor-stitch-btn--primary"
                    disabled={Boolean(scheduling) || isApiMode() && !['reserved', 'bound'].includes(request.funding?.fundingStatus)}
                    onClick={async () => { const result = await decide(id, 'accepted'); if (typeof result === 'string') setError(result); else { setError(''); setScheduling(result); } }}
                  >
                    Nhận yêu cầu
                  </button>
                  <button
                    type="button"
                    className="tutor-stitch-btn tutor-stitch-btn--secondary"
                    onClick={async () => setError(await decide(id, 'rejected'))}
                  >
                    Từ chối
                  </button>
                </div>
              ) : (
                <div
                  className={`tutor-stitch-badge ${request.status === 'accepted' ? 'tutor-stitch-badge--success flow-success' : 'tutor-stitch-badge--danger flow-error'}`}
                  role="status"
                  style={{ width: '100%', justifyContent: 'center', padding: '0.5rem' }}
                >
                  {requestLabel(request, 'tutor')}
                </div>
              )}
            </div>

            <div className="tutor-stitch-widget">
              <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem', fontWeight: 700 }}>Hỗ trợ xử lý sự cố</h4>
              <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--on-surface-variant)' }}>
                Nếu phụ huynh không phản hồi hoặc yêu cầu đổi lịch đột xuất:
              </p>
              <Link to="/appeals" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ width: '100%' }}>
                Gửi báo cáo / Kháng cáo
              </Link>
            </div>
          </div>
        </div>
      </div>
    </TutorShell>
  );
}
