import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';

import {
  ArrowLeft,
  ArrowLeftRight,
  Bookmark,
  Clock3,
  MapPin,
  ShieldAlert,
  Star,
  VideoOff,
} from 'lucide-react';

import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Brand from '../../components/Brand.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';

import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerRead, learnerPage, mapTutor } from '../../api/learner.js';
import { loadOfferingDetail } from '../../api/offeringDetail.js';

import ProfileCalendar from './ProfileCalendar.jsx';
import ProfileChoices from './ProfileChoices.jsx';

import {
  removeSelectedProposal,
} from './profileSelection.js';

import {
  usePublicTutorSchedule,
} from '../tutor/TutorWorkspaceState.jsx';

import { useSavedTutors } from '../domain/DemoDomainContext.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import TutorRequestForm from './TutorRequestForm.jsx';
import TutorPublishedMedia from './TutorPublishedMedia.jsx';
import OfferingReport from './OfferingReport.jsx';
import { learnerDemoPortraits } from './learnerDemoPortraits.js';
import { canonicalTutorOfferings } from '../../data/canonicalDemoData.js';

import './search.css';
import './profile.css';

export default function TutorProfilePage() {
  const { id } = useParams();
  const { user } = useDemoAuth();
  const [params] = useSearchParams();
  const requestedOffering = params.get('offering');
  const profileKey = `${user?.context || ''}:${id}:${requestedOffering || ''}`;
  const domain = useDemoDomain();
  const tutors = domain.profiles || [];
  const reviews = domain.reviews || [];
  const [loadedTutor, setLoadedTutor] = useState(null);
  const liveTutor = loadedTutor?.key === profileKey ? loadedTutor.tutor : null;
  const [detailError, setDetailError] = useState('');
  const [liveReviews, setLiveReviews] = useState([]);
  const [reviewsPage, setReviewsPage] = useState(1);
  const [reviewsMeta, setReviewsMeta] = useState(null);
  const [reviewsError, setReviewsError] = useState('');
  const [reviewsRequested, setReviewsRequested] = useState(false);
  const [detailLoading, setDetailLoading] = useState(isApiMode());

  useEffect(() => {
    if (!isApiMode()) return;
    let active = true;
    setLoadedTutor(null);
    setLiveReviews([]);
    setReviewsPage(1);
    setReviewsMeta(null);
    setReviewsError('');
    setReviewsRequested(false);
    setDetailError('');
    setDetailLoading(true);
    const load = requestedOffering
      ? loadOfferingDetail(id, requestedOffering)
      : learnerRead(`/tutors/${encodeURIComponent(id)}`).then(mapTutor);
    load
      .then((row) => {
        if (active) setLoadedTutor({ key: profileKey, tutor: row });
      })
      .catch((error) => {
        if (active)
          setDetailError(
            error.status === 403
              ? 'Cần xác minh danh tính trước khi xem hồ sơ chi tiết và lịch rảnh.'
              : error.message
          );
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, requestedOffering, profileKey]);

  useEffect(() => {
    if (!isApiMode() || liveTutor?.id !== id || !reviewsRequested) return;
    let active = true;
    setLiveReviews([]);
    setReviewsError('');
    learnerPage(`/tutors/${encodeURIComponent(id)}/reviews`, { page: reviewsPage, limit: 20 })
      .then((result) => {
        if (active) {
          setLiveReviews(
            result.data.map((record) => ({
              ...record,
              tutorId: id,
              moderationStatus: 'approved',
              visibility: 'public',
              date: record.created_at,
            }))
          );
          setReviewsMeta(result.meta);
        }
      })
      .catch((error) => {
        if (active) setReviewsError(error.message);
      });
    return () => {
      active = false;
    };
  }, [id, liveTutor?.id, reviewsPage, reviewsRequested]);

  const { hash } = useLocation();

  useLayoutEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));

    if (target) {
      target.scrollIntoView({
        behavior: 'instant',
      });
    } else {
      window.scrollTo({
        top: 0,
        behavior: 'instant',
      });
    }
  }, [id, hash]);

  const { tutorOfferings = [] } = useDemoDomain();
  const demoTutor = useMemo(() => {
    if (isApiMode()) return null;
    const base = tutors.find((item) => item.id === id);
    const offeringPool = tutorOfferings.length ? tutorOfferings : canonicalTutorOfferings;
    const curatedForTutor = offeringPool.filter(
      (c) => (c.tutorId === id || c.id === id) && c.published !== false,
    );
    const selectedCurated =
      curatedForTutor.find((c) => c.id === requestedOffering) || curatedForTutor[0] || null;
    if (!base && !selectedCurated) return null;
    if (!selectedCurated) return base;
    const baseSchedule = base?.schedule || selectedCurated.schedule || [];
    const resolvedMinutes = selectedCurated.sessionMinutes || base?.sessionMinutes || 90;
    return {
      ...(base || {}),
      id: selectedCurated.tutorId,
      name: selectedCurated.name,
      initials: selectedCurated.initials,
      avatarTone: selectedCurated.avatarTone,
      image: selectedCurated.image || base?.image,
      university: selectedCurated.university,
      degree: base?.degree || selectedCurated.university,
      experience: base?.experience || 'Gia sư chuyên môn',
      intro: selectedCurated.intro,
      bio: base?.bio || selectedCurated.intro,
      classTitle: selectedCurated.classTitle,
      subjects: selectedCurated.subjects,
      levels: selectedCurated.levels,
      formats: selectedCurated.formats,
      areas: base?.areas || selectedCurated.areas || [],
      price: selectedCurated.price,
      rating: selectedCurated.rating,
      reviews: selectedCurated.reviews,
      schedule: baseSchedule,
      sessionMinutes: resolvedMinutes,
      moderationStatus: base?.moderationStatus || 'approved',
      selectedOffering: {
        id: selectedCurated.id,
        title: selectedCurated.classTitle,
        subject: selectedCurated.subject,
        levels: selectedCurated.levels,
        formats: selectedCurated.formats,
        scheduleSummary: selectedCurated.scheduleSummary,
        description: selectedCurated.intro,
        sessionMinutes: resolvedMinutes,
      },
      otherClasses: curatedForTutor,
    };
  }, [id, requestedOffering, tutors, tutorOfferings]);

  const rawTutor = isApiMode() ? liveTutor : demoTutor;
  const tutor =
    rawTutor && (rawTutor.moderationStatus || 'approved') === 'approved'
      ? rawTutor
      : null;

  return (
    <div className="public-page public-page--learner learner-page learner-search-page learner-stitch learner-profile-stitch density-comfortable">
      <LearnerHeader stitch />

      <main className="learner-container tutor-profile-page">
        <nav className="profile-breadcrumb" aria-label="Đường dẫn">
          <Link to="/learner/search">
            <ArrowLeft size={17} />
            Tìm gia sư
          </Link>
          <span>/</span>
          <span>Hồ sơ gia sư</span>
        </nav>

        {tutor ? (
          <ProfileContent
            key={profileKey}
            tutorId={id}
            tutor={tutor}
            reviews={isApiMode() ? liveReviews : reviews}
            reviewsMeta={reviewsMeta}
            reviewsError={reviewsError}
            onReviewPage={setReviewsPage}
            reviewsRequested={reviewsRequested}
            onLoadReviews={() => setReviewsRequested(true)}
          />
        ) : (
          <ScrollReveal variant="scale-up">
            <section className="learner-empty">
              <TNMIcon name="empty_search" size={96} animated decorative />
              <h1>
                {detailLoading
                  ? 'Đang tải hồ sơ gia sư'
                  : detailError
                  ? 'Chưa thể xem hồ sơ'
                  : 'Không tìm thấy gia sư'}
              </h1>
              <p>
                {detailError ||
                  (isApiMode()
                    ? 'Máy chủ chưa trả về hồ sơ này.'
                    : 'Hồ sơ này không có trong dữ liệu minh họa.')}
              </p>
              <Link className="button button--primary button--md" to="/learner/search">
                Trở về tìm kiếm
              </Link>
            </section>
          </ScrollReveal>
        )}
      </main>

      <footer className="learner-footer">
        <div className="learner-container">
          <Brand compact />
          <p>Kết nối đúng người. Học theo cách của bạn.</p>
          <span>{isApiMode() ? 'TutorNearMe' : 'Hồ sơ và đánh giá minh họa · TutorNearMe'}</span>
        </div>
      </footer>
    </div>
  );
}

function ProfileContent({
  tutorId,
  tutor: incomingTutor,
  reviews: propReviews,
  reviewsMeta,
  reviewsError,
  onReviewPage,
  reviewsRequested,
  onLoadReviews,
}) {
  const domain = useDemoDomain();
  const navigate = useNavigate();
  const offeringId = incomingTutor.selectedOffering?.id || '';
  const selectedOffering = incomingTutor.offerings?.find((item) => item.id === offeringId);
  const tutor =
    isApiMode() && selectedOffering
      ? {
          ...incomingTutor,
          selectedOffering,
          subjects: [selectedOffering.subject],
          levels: selectedOffering.levels,
          formats: selectedOffering.formats,
          sessionMinutes: selectedOffering.sessionMinutes,
          schedule: selectedOffering.schedule,
        }
      : incomingTutor;
  const reviews = propReviews || domain.reviews || [];

  const visibleReviews = useMemo(() => {
    const tid = tutor?.id;
    return reviews.filter(
      (r) =>
        (r.tutorId === tid || r.tutorId === tutor?.id) &&
        (r.moderationStatus || 'approved') === 'approved' &&
        (r.visibility || 'public') === 'public'
    );
  }, [reviews, tutor?.id]);

  const ratingSummary = useMemo(() => {
    if (isApiMode() && tutor.ratingSummary) return tutor.ratingSummary;
    if (!visibleReviews.length) {
      return { averageRating: 0, reviewCount: 0, hasReviews: false };
    }
    const sum = visibleReviews.reduce((acc, r) => acc + (r.rating || 0), 0);
    const avg = Number((sum / visibleReviews.length).toFixed(1));
    return { averageRating: avg, reviewCount: visibleReviews.length, hasReviews: true };
  }, [visibleReviews, tutor.ratingSummary]);

  const [saved, setSaved] = useSavedTutors();
  const [portraitFailed, setPortraitFailed] = useState(false);
  const [params] = useSearchParams();
  const [validationErrors, setValidationErrors] = useState({});
  const [offeringUnavailable, setOfferingUnavailable] = useState('');

  const [selection, setSelection] = useState(() => ({
    subjects:
      isApiMode() && selectedOffering
        ? [selectedOffering.subject]
        : [
            ...new Set(
              params.getAll('subject').filter((subject) => tutor.subjects.includes(subject))
            ),
          ],
    levels: isApiMode() ? selectedOffering?.levels || [] : [],
    proposals: [],
    formats: isApiMode() ? selectedOffering?.formats.slice(0, 1) || [] : [],
    areas: [],
  }));

  const toggleChoice = (key, value) =>
    setSelection((current) => ({
      ...current,
      [key]:
        isApiMode() && key === 'formats'
          ? current.formats.includes(value)
            ? []
            : [value]
          : current[key].includes(value)
          ? current[key].filter((item) => item !== value)
          : [...current[key], value],
    }));

  const removeRange = (range) =>
    setSelection((current) => ({
      ...current,
      proposals: removeSelectedProposal(current.proposals, range),
    }));

  const { sessionMinutes: profileSessionMinutes } = usePublicTutorSchedule(tutor);
  const sessionMinutes = selectedOffering?.sessionMinutes || profileSessionMinutes;
  const profile = tutor;
  const savedId = isApiMode() ? selectedOffering?.id : tutor.id;
  const isSaved = saved.includes(savedId);

  const subjectInvalid = Boolean(validationErrors.subjects || validationErrors.levels);
  const calendarInvalid = Boolean(validationErrors.proposals);
  const locationInvalid = Boolean(validationErrors.formats);

  if (offeringUnavailable) {
    return (
      <section className="learner-empty">
        <h1>{offeringUnavailable}</h1>
        <Link className="button button--primary button--md" to="/learner/search">
          Trở về tìm kiếm
        </Link>
      </section>
    );
  }

  return (
    <>
      <section className="profile-demo-boundary" aria-label="Giới hạn xác minh danh tính">
        <ShieldAlert size={23} aria-hidden="true" />
        <div>
          <strong>Xác minh danh tính trước khi kết nối</strong>
          <p>
            {isApiMode()
              ? 'Quyền xem hồ sơ chi tiết và gửi yêu cầu được máy chủ kiểm tra theo trạng thái xác minh của tài khoản.'
              : 'Trang này chỉ là môi trường DEMO; thông tin trong trình duyệt không chứng minh danh tính.'}
          </p>
        </div>
        <span>{isApiMode() ? 'TÀI KHOẢN ĐÃ XÁC MINH' : 'DEMO'}</span>
      </section>

      <div className="tutor-profile-layout">
        <div className="tutor-profile-main">
          {/* Identity Header */}
          <ScrollReveal variant="fade-up" delay={0.04}>
            <section className="profile-identity">
              {tutor.image && !portraitFailed ? (
                <img
                  className="profile-portrait"
                  src={learnerDemoPortraits[tutor.id] || tutor.image}
                  alt={`Ảnh minh họa hồ sơ ${tutor.name}`}
                  onError={() => setPortraitFailed(true)}
                />
              ) : (
                <Avatar
                  initials={tutor.initials}
                  name={tutor.name}
                  tone={tutor.avatarTone}
                  size="xl"
                />
              )}

              <div className="profile-identity__info">
                <span className="eyebrow">
                  {isApiMode() ? 'HỒ SƠ GIA SƯ' : 'HỒ SƠ GIA SƯ · DEMO'}
                </span>
                <h1>{tutor.name}</h1>
                <span className={`profile-verification coral-badge-3d ${isApiMode() && tutor.verified ? 'coral-badge-3d--verified' : 'coral-badge-3d--neutral'}`}>
                  {Boolean(tutor.verified && isApiMode()) ? (
                    <TNMIcon name="certificate_verified" size={32} confirmed={true} animated decorative />
                  ) : (
                    <TNMIcon name="tutor_profile" size={30} animated decorative />
                  )}
                  {isApiMode()
                    ? (tutor.verified ? 'Hồ sơ đã xác minh từ máy chủ' : 'Hồ sơ công khai do máy chủ cung cấp')
                    : 'Dữ liệu minh họa · chưa xác thực bởi máy chủ'}
                </span>
                <p>
                  {tutor.university}
                  {' · '}
                  {tutor.experience}
                </p>

                {ratingSummary.hasReviews ? (
                  <span className="profile-rating coral-badge-3d">
                    <Star size={17} fill="currentColor" />
                    <strong>
                      {ratingSummary.averageRating}/{isApiMode() ? 10 : 5}
                    </strong>
                    {' · '}
                    {ratingSummary.reviewCount} đánh giá
                  </span>
                ) : (
                  <span className="profile-rating">Chưa có đánh giá</span>
                )}
              </div>

              <div className="profile-identity__action">
                <strong>
                  {isApiMode()
                    ? selectedOffering?.feePerSessionMinor
                      ? BigInt(selectedOffering.feePerSessionMinor).toLocaleString('vi-VN')
                      : 'Chưa có học phí công bố'
                    : new Intl.NumberFormat('vi-VN').format(tutor.price)}
                  đ <small>/ buổi</small>
                </strong>
                <span>
                  <Clock3 size={15} />
                  {sessionMinutes} phút / buổi
                </span>
                <button
                  className="button button--secondary button--sm"
                  disabled={!savedId}
                  aria-pressed={isSaved}
                  onClick={() =>
                    setSaved((ids) =>
                      isSaved ? ids.filter((value) => value !== savedId) : [...ids, savedId]
                    )
                  }
                >
                  <Bookmark
                    size={17}
                    fill={isSaved ? 'currentColor' : 'none'}
                  />
                  {isSaved
                    ? isApiMode()
                      ? 'Đã lưu lớp học'
                      : 'Đã lưu hồ sơ'
                    : isApiMode()
                    ? 'Lưu lớp học'
                    : 'Lưu hồ sơ'}
                </button>
                {isApiMode() && selectedOffering?.publicRevision && (
                  <OfferingReport tutorId={tutorId} offering={selectedOffering} onUnavailable={setOfferingUnavailable} />
                )}
              </div>
            </section>
          </ScrollReveal>

          {/* Introduction Section */}
          <ScrollReveal variant="fade-up" delay={0.06}>
            <section className="profile-section" id="profile-introduction">
              <h2>
                <TNMIcon name="offering_detail" size={36} animated decorative />
                Giới thiệu
              </h2>
              <p>{tutor.intro}</p>

              {isApiMode() ? <TutorPublishedMedia tutorId={tutorId} /> : <div className="profile-media-empty" role="status">
                <div className="profile-media-empty__illustration">
                  <TNMIcon name="reading_materials" size={72} animated decorative />
                </div>
                <strong>Chưa có video giới thiệu</strong>
                <span>Hồ sơ này chưa có nội dung video minh họa.</span>
              </div>}

              <h3>Phương pháp đồng hành</h3>
              <p>{profile.approach}</p>
            </section>
          </ScrollReveal>

          {/* Subjects & Levels Section */}
          <ScrollReveal variant="fade-up" delay={0.08}>
            <section
              className={'profile-section' + (subjectInvalid ? ' is-validation-error' : '')}
              id="profile-subjects"
              aria-invalid={subjectInvalid || undefined}
            >
              <h2>
                <TNMIcon name="one_on_one_tutoring" size={36} animated decorative />
                Môn dạy & cấp độ
              </h2>
              <p>
                Chọn ít nhất một môn và một cấp độ. Các lựa chọn tự thêm vào form gửi yêu cầu.
              </p>

              {isApiMode() && (
                <label>
                  Lớp học gia sư công bố
                  <select
                    aria-label="Lớp học gia sư công bố"
                    value={offeringId}
                    onChange={(event) => {
                      navigate(`/tutors/${incomingTutor.id}?offering=${encodeURIComponent(event.target.value)}`);
                    }}
                  >
                    <option value="" disabled>
                      Chọn lớp để xem chi tiết
                    </option>
                    {(incomingTutor.offerings || []).map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} · {item.sessionMinutes} phút ·{' '}
                        {BigInt(item.feePerSessionMinor).toLocaleString('vi-VN')} đ
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {isApiMode() && selectedOffering?.description && <p>{selectedOffering.description}</p>}

              <ProfileChoices
                title="Môn học"
                disabled={isApiMode()}
                options={tutor.subjects}
                selected={selection.subjects}
                onToggle={(value) => toggleChoice('subjects', value)}
              />

              <ProfileChoices
                title="Cấp độ *"
                disabled={isApiMode()}
                options={profile.levels}
                selected={selection.levels}
                onToggle={(value) => toggleChoice('levels', value)}
              />
            </section>
          </ScrollReveal>

          {/* Calendar Group */}
          <ScrollReveal variant="fade-up" delay={0.1}>
            <div className="profile-calendar-group">
              <p className="profile-calendar-scroll-hint">
                <ArrowLeftRight size={17} aria-hidden="true" />
                Cuộn ngang lịch để xem đủ 7 ngày. Khi chọn khung lịch, bạn có thể dùng phím mũi tên.
              </p>
              <ProfileCalendar
                tutor={tutor}
                selected={selection.proposals}
                invalid={calendarInvalid}
                onAdd={(proposal) =>
                  setSelection((current) => ({
                    ...current,
                    proposals: [...current.proposals, proposal],
                  }))
                }
                onRemove={removeRange}
              />
            </div>
          </ScrollReveal>

          {/* Teaching Format Section */}
          <ScrollReveal variant="fade-up" delay={0.12}>
            <section
              className={'profile-section' + (locationInvalid ? ' is-validation-error' : '')}
              id="profile-location"
              aria-invalid={locationInvalid || undefined}
            >
              <h2>
                <TNMIcon name="video_call" size={36} animated decorative />
                Hình thức dạy
              </h2>

              <ProfileChoices
                title="Hình thức học"
                options={profile.formats}
                selected={selection.formats}
                onToggle={(value) => toggleChoice('formats', value)}
              />

              <div className="profile-distance-note">
                <MapPin size={16} aria-hidden="true" />
                <span>
                  {isApiMode()
                    ? 'Khu vực hiển thị theo hồ sơ công bố'
                    : profile.areas?.length
                      ? `Khu vực dạy: ${profile.areas.join(', ')}`
                      : profile.location || 'Học trực tuyến (Online)'}
                </span>
              </div>

              <p>
                Có thể chọn nhiều phương án phù hợp. Địa điểm cụ thể sẽ được trao đổi khi gia sư phản hồi.
              </p>
            </section>
          </ScrollReveal>

          {/* Reviews Section */}
          <ScrollReveal variant="fade-up" delay={0.14}>
            <section className="profile-reviews" id="profile-reviews">
              <h2>
                <TNMIcon name="trophy_reward" size={36} animated decorative />
                Đánh giá gần đây
              </h2>
              <p className="profile-reviews__note">
                {isApiMode()
                  ? 'Nhận xét đã được duyệt trong trang hiện tại do API trả về.'
                  : 'Nhận xét minh họa cho giao diện.'}
              </p>

              {isApiMode() && reviewsError && <p role="alert">{reviewsError}</p>}
              {isApiMode() && !reviewsRequested && (
                <button
                  type="button"
                  className="button button--secondary button--sm"
                  onClick={onLoadReviews}
                >
                  Xem nhận xét đã duyệt
                </button>
              )}
              {isApiMode() && (
                <ApiPagination meta={reviewsMeta} onPageChange={onReviewPage} label="Đánh giá gia sư" />
              )}

              {visibleReviews.length === 0 ? (
                <p
                  className="profile-reviews__note"
                  style={{ fontStyle: 'italic', marginTop: 'var(--space-2)' }}
                >
                  {isApiMode() && !reviewsRequested
                    ? 'Nhấn để tải nội dung nhận xét.'
                    : 'Chưa có nhận xét trong trang này.'}
                </p>
              ) : (
                visibleReviews.map((review) => {
                  const reviewerName =
                    review.name || review.author || review.learnerName || 'Học viên';
                  const reviewerInitials =
                    review.initials ||
                    reviewerName
                      .trim()
                      .split(/\s+/)
                      .slice(-2)
                      .map((s) => s[0])
                      .join('')
                      .toUpperCase() ||
                    'HV';
                  const reviewText =
                    review.text || review.comment || review.excerpt || '';
                  const reviewDate =
                    review.date ||
                    (review.createdAt ? new Date(review.createdAt).toLocaleDateString('vi-VN') : '');

                  return (
                    <article key={review.id} className="profile-review-card">
                      <Avatar initials={reviewerInitials} name={reviewerName} size="sm" />
                      <div>
                        <div className="profile-review__meta">
                          <strong>{reviewerName}</strong>
                          {reviewDate && <time>{reviewDate}</time>}
                        </div>
                        <span className="profile-rating coral-badge-3d">
                          <Star size={14} fill="currentColor" />
                          {review.rating}/{isApiMode() ? 10 : 5}
                        </span>
                        <p>{reviewText}</p>
                      </div>
                    </article>
                  );
                })
              )}
            </section>
          </ScrollReveal>
        </div>

        <aside className="tutor-profile-aside">
          {(!isApiMode() || selectedOffering) && (
            <TutorRequestForm
              tutor={tutor}
              sessionMinutes={sessionMinutes}
              selection={selection}
              onToggle={toggleChoice}
              onRemoveRange={removeRange}
              onValidationErrors={setValidationErrors}
            />
          )}
        </aside>
      </div>
    </>
  );
}
