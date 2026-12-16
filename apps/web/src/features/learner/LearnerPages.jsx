import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, Plus, ShieldCheck } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import RequestFunding from '../wallet/RequestFunding.jsx';
import RequestLoadFeedback from '../domain/RequestLoadFeedback.jsx';
import {
  requestLabel,
  requestTone,
  resolveClassLifecycleMeta,
  sessionStatusMeta,
} from '../domain/statusMetadata.js';
import RequestSelectionDetails from './RequestSelectionDetails.jsx';
import useDemoDomain, { useLearnerRequests, usePublicTutors } from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { canonicalTutorOfferings } from '../../data/canonicalDemoData.js';
import { isApiMode } from '../../api/mode.js';
import { money } from '../../data/public.js';
import { proposalLabel } from '../../data/tutorSchedule.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import LearnerMyClasses from './LearnerMyClasses.jsx';
import './learner.css';
import './learner-classes.css';

const terminalRequestNextStep = {
  rejected: 'Gia sư đã từ chối yêu cầu.',
  cancelled: 'Yêu cầu đã hủy.',
  schedule_conflict: 'Hệ thống không xếp được lịch phù hợp với yêu cầu này.',
  expired: 'Yêu cầu đã hết hạn.',
};

function LearnerShell({ children, title, intro, icon = 'direct_tutor_request', actions = null }) {
  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
      <LearnerHeader stitch />
      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <div className="learner-classes-heading">
          <div className="learner-class-intro">
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              {icon && <TNMIcon name={icon} size={52} className="learner-heading-illustration" />}
              <div>
                <span className="learner-dashboard-kicker">Không gian người học</span>
                <h1>{title}</h1>
                <p>{intro}</p>
              </div>
            </div>
          </div>
          {actions && <div className="learner-class-inline-actions">{actions}</div>}
        </div>
        {children}
      </main>
    </div>
  );
}

export function NewRequest() {
  const publicTutors = usePublicTutors();
  const { tutorOfferings = [] } = useDemoDomain();
  const [params] = useSearchParams();
  const offeringId = (params.get('offering') || '').trim();
  const requestedTutorId = (params.get('tutor') || '').trim();

  if (!offeringId) return <Navigate replace to="/learner/search" />;

  const detailLocation = tutorId => `/tutors/${encodeURIComponent(tutorId)}?${params.toString()}#profile-request`;
  if (isApiMode()) {
    return <Navigate replace to={requestedTutorId ? detailLocation(requestedTutorId) : '/learner/search'} />;
  }

  const demoOfferings = (tutorOfferings.length ? tutorOfferings : canonicalTutorOfferings).filter(
    (item) => item.published !== false && (item.moderationStatus || 'approved') === 'approved',
  );

  const tutorHasOffering = (tutorItem, targetOfferingId) => {
    const tid = tutorItem.tutorId || tutorItem.id;
    return (
      tutorItem.selectedOffering?.id === targetOfferingId ||
      tutorItem.offeringId === targetOfferingId ||
      (Array.isArray(tutorItem.offerings) && tutorItem.offerings.some((o) => o.id === targetOfferingId)) ||
      demoOfferings.some((o) => o.id === targetOfferingId && o.tutorId === tid)
    );
  };

  let resolvedTutorId = '';
  if (requestedTutorId) {
    const matchedTutor = publicTutors.find(
      (item) => item.id === requestedTutorId || item.tutorId === requestedTutorId,
    );
    if (matchedTutor && tutorHasOffering(matchedTutor, offeringId)) {
      resolvedTutorId = matchedTutor.tutorId || matchedTutor.id;
    }
  } else {
    const matchedTutor = publicTutors.find((item) => tutorHasOffering(item, offeringId));
    if (matchedTutor) {
      resolvedTutorId = matchedTutor.tutorId || matchedTutor.id;
    }
  }

  if (!resolvedTutorId) return <Navigate replace to="/learner/search" />;
  return <Navigate replace to={detailLocation(resolvedTutorId)} />;
}

export function MyRequests() {
  return <LearnerMyClasses />;
}

export function RequestDetail() {
  const publicTutors = usePublicTutors();
  const { id } = useParams();
  const { user } = useDemoAuth();
  const [requests, setRequests] = useLearnerRequests();
  const { cancelRequest, fundRequest, lessons = [], classPosts = [], tutorOfferings = [], requestLoadError, loading, refresh } = useDemoDomain();

  const request = requests.find((item) => item.id === id);
  const tutor = publicTutors.find((t) => t.id === request?.tutorId || t.tutorId === request?.tutorId);
  const [rating, setRating] = useState(5);
  const [review, setReview] = useState('');
  const [actionError, setActionError] = useState('');

  if (isApiMode() && (loading && !request || (requestLoadError && requestLoadError.status !== 404))) {
    return (
      <LearnerShell title="Chi tiết yêu cầu">
        <RequestLoadFeedback loading={loading} error={requestLoadError} retry={refresh} />
      </LearnerShell>
    );
  }
  if (!request) {
    return (
      <LearnerShell
        title="Không tìm thấy yêu cầu"
        intro="Không tìm thấy yêu cầu trong danh sách thuộc tài khoản của bạn."
        actions={
          <Link className="button button--primary button--md" to="/learner/my-classes">
            <ArrowLeft size={16} aria-hidden="true" /> Về Lớp của tôi
          </Link>
        }
      >
        <section className="learner-class-panel learner-class-empty">
          <TNMIcon name="no_applications" size={88} animated className="learner-empty-illustration" />
          <h2>Không tìm thấy yêu cầu học</h2>
          <p>Yêu cầu có thể thuộc tài khoản khác hoặc không còn tồn tại.</p>
          <Link className="button button--primary button--md" to="/requests">
            Xem các yêu cầu
          </Link>
        </section>
      </LearnerShell>
    );
  }

  const linkedLessons = lessons.filter(
    (lesson) => lesson.requestId === request.id && (!user?.id || lesson.learnerId === user.id)
  );
  const linkedPost = classPosts.find(
    (post) => post.requestId === request.id && (!user?.id || post.learnerId === user.id)
  );
  const classId = linkedPost?.id || (isApiMode() && request.status === 'accepted' && linkedLessons.length > 0 ? request.id : null);
  const lifecycleMeta = linkedPost ? resolveClassLifecycleMeta(linkedPost, request, linkedLessons) : null;
  const statusLabel = lifecycleMeta ? lifecycleMeta.label : !isApiMode() && request.status === 'pending' && request.funding?.consentStatus === 'approved' ? 'Chờ giữ học phí' : requestLabel(request);
  const statusTone = lifecycleMeta ? lifecycleMeta.tone : requestTone(request);

  const update = async (patch) => {
    if (isApiMode()) {
      if (patch.status !== 'cancelled') {
        setActionError('Đánh giá buổi học đã hoàn tất trong thời khóa biểu.');
        return;
      }
      const result = await cancelRequest(id);
      if (result?.error) setActionError(result.error);
      return;
    }
    setRequests(requests.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const feeDisplay = isApiMode()
    ? request.feePerSessionMinor
      ? `${BigInt(request.feePerSessionMinor).toLocaleString('vi-VN')} đ / buổi`
      : 'Chưa có học phí'
    : `${money(request.sessionFee ?? tutor?.fee ?? 0)} đ / buổi`;

  const requestOfferingId = (request.offeringId || '').trim();
  const isOfferingActive = (item) =>
    Boolean(item) &&
    item.published !== false &&
    item.status !== 'archived' &&
    item.status !== 'inactive' &&
    (item.moderationStatus || 'approved') === 'approved';
  const tutorIdForOfferings = tutor?.tutorId || tutor?.id || request.tutorId;
  const tutorOfferingsList = Array.isArray(tutor?.offerings) ? tutor.offerings : [];
  const demoOfferingsList = !isApiMode()
    ? (tutorOfferings.length ? tutorOfferings : canonicalTutorOfferings).filter(
        (item) => item.tutorId === tutorIdForOfferings,
      )
    : [];
  const matchedOffering = requestOfferingId
    ? tutorOfferingsList.find((o) => o.id === requestOfferingId) ||
      demoOfferingsList.find((o) => o.id === requestOfferingId) ||
      (tutor?.selectedOffering?.id === requestOfferingId ? tutor.selectedOffering : null)
    : null;
  const hasLoadedOfferingsList = tutorOfferingsList.length > 0 || demoOfferingsList.length > 0;
  const hasValidOffering = Boolean(
    requestOfferingId &&
      (matchedOffering
        ? isOfferingActive(matchedOffering)
        : tutor?.offeringId === requestOfferingId
          ? true
          : !hasLoadedOfferingsList && request.offeringActive !== false),
  );

  return (
    <LearnerShell
      title="Chi tiết yêu cầu học"
      intro={`Mã ${request.id} · ${statusLabel}`}
      icon="review_request"
      actions={
        <>
          <Link className="button button--secondary button--md" to="/learner/my-classes">
            <ArrowLeft size={16} aria-hidden="true" /> Lớp của tôi
          </Link>
          {request.tutorId && (
            hasValidOffering ? (
              <Link
                className="button button--primary button--md"
                to={`/requests/new?tutor=${encodeURIComponent(request.tutorId)}&offering=${encodeURIComponent(requestOfferingId)}`}
              >
                <Plus size={16} aria-hidden="true" /> Tạo yêu cầu mới
              </Link>
            ) : (
              <Link
                className="button button--primary button--md"
                to={`/tutors/${encodeURIComponent(request.tutorId)}#offerings`}
              >
                <Plus size={16} aria-hidden="true" /> Chọn lớp của gia sư để tạo yêu cầu
              </Link>
            )
          )}
        </>
      }
    >
      <Link className="learner-class-back" to="/requests">
        <ArrowLeft size={16} aria-hidden="true" /> Tất cả yêu cầu &amp; lớp học
      </Link>

      {request.tutorId && !hasValidOffering && (
        <p className="learner-class-notice" style={{ marginBottom: '16px' }}>
          Lớp học trong yêu cầu trước hiện không còn mở hoặc chưa gắn mã lớp; hãy chọn một lớp đang mở trên hồ sơ gia sư để tạo yêu cầu mới.
        </p>
      )}

      {actionError && (
        <p className="learner-class-error" role="alert" style={{ marginBottom: '20px' }}>
          {actionError}
        </p>
      )}

      <div className="learner-class-layout">
        <div className="learner-class-detail-main">
          <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
            <div className="learner-owned-card-top" style={{ marginBottom: '14px' }}>
              <Badge tone={statusTone}>{statusLabel}</Badge>
              <strong className="learner-owned-fee" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {feeDisplay}
              </strong>
            </div>

            <h2 style={{ fontSize: '22px', marginBottom: '8px' }}>
              {request.subject} với {tutor?.name || request.tutorName || 'Gia sư'}
            </h2>
            <p style={{ marginTop: 0 }}>{request.goal}</p>

            <dl className="learner-class-info">
              {request.offeringTitle && (
                <div>
                  <dt>Gói học</dt>
                  <dd>{request.offeringTitle}</dd>
                </div>
              )}
              <div>
                <dt>Thời gian</dt>
                <dd>{request.schedule || 'Chưa có lịch'}</dd>
              </div>
              <div>
                <dt>Hình thức</dt>
                <dd>{request.format || 'Tại nhà'}</dd>
              </div>
              <div>
                <dt>Khu vực gia sư</dt>
                <dd>{tutor?.area || request.area || linkedPost?.address || linkedPost?.districtLabel || linkedPost?.area || 'Chưa cập nhật'}</dd>
              </div>
              <div>
                <dt>Học phí tham khảo</dt>
                <dd style={{ fontVariantNumeric: 'tabular-nums' }}>{feeDisplay}</dd>
              </div>
            </dl>

            {Array.isArray(request.proposals) && request.proposals.length > 0 && (
              <div style={{ marginTop: '18px' }}>
                <span className="learner-dashboard-kicker">Khung lịch đã chọn</span>
                <div className="learner-post-slot-chips">
                  {request.proposals.map((slot, idx) => (
                    <span key={slot.id || idx} className="learner-post-slot-badge">
                      <CalendarDays size={14} aria-hidden="true" />
                      {proposalLabel(slot)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <RequestSelectionDetails request={request} />
            {isApiMode() && <RequestFunding key={request.id} request={request} />}
            {!isApiMode() && request.status === 'pending' && request.funding?.consentStatus === 'approved' && request.funding?.fundingStatus === 'unfunded' && (
              <div className="learner-class-notice" style={{ marginTop: 16 }}>
                <p>Gia sư đã chấp thuận. Giữ toàn bộ học phí {money(request.sessionFee * request.totalSessions)} đ cho {request.totalSessions} buổi để hệ thống xếp lịch.</p>
                <button type="button" className="button button--primary button--md" onClick={() => {
                  const result = fundRequest?.(request.id);
                  setActionError(result?.error || (result?.ok ? '' : 'Chưa thể giữ học phí.'));
                }}>Xác nhận giữ học phí</button>
              </div>
            )}
            {!isApiMode() && request.status === 'pending' && request.funding?.fundingStatus === 'reserved' && <p role="status">Đã giữ học phí. Hệ thống đang xếp lịch.</p>}
          </ScrollReveal>

          {linkedLessons.length > 0 && (
            <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
              <div className="learner-class-section-heading">
                <h2>Buổi học liên kết</h2>
                <span>{linkedLessons.length} buổi</span>
              </div>
              <ul className="learner-class-lesson-list">
                {linkedLessons.map((lesson) => {
                  const lessonMeta = sessionStatusMeta(lesson.status);
                  return (
                    <li key={lesson.id}>
                      <CalendarDays size={18} aria-hidden="true" />
                      <div>
                        <strong>{lesson.subject || request.subject}</strong>
                        <span>
                          {proposalLabel(lesson)} · {lessonMeta.label}
                        </span>
                      </div>
                      <Link
                        to={
                          classId
                            ? `/learner/classes/${encodeURIComponent(classId)}?lesson=${encodeURIComponent(lesson.id)}`
                            : '/learner/schedule'
                        }
                        aria-label="Xem buổi học"
                      >
                        <ArrowRight size={16} aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </ScrollReveal>
          )}

          {request.completed && !isApiMode() && (
            <section className="learner-class-panel">
              <form
                className="learner-post-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  update({ rating, review });
                }}
              >
                <h2>Đánh giá gia sư</h2>
                {request.review ? (
                  <p className="learner-class-notice" role="status">
                    Cảm ơn bạn đã đánh giá {request.rating}/5 sao: “{request.review}”
                  </p>
                ) : (
                  <>
                    <label>
                      Đánh giá
                      <select value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                        {[5, 4, 3, 2, 1].map((n) => (
                          <option key={n} value={n}>
                            {n} sao
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Nhận xét
                      <textarea
                        required
                        rows="3"
                        value={review}
                        onChange={(e) => setReview(e.target.value)}
                        placeholder="Buổi học giúp bạn tiến bộ ra sao?"
                      />
                    </label>
                    <div>
                      <Button type="submit">Gửi đánh giá</Button>
                    </div>
                  </>
                )}
              </form>
            </section>
          )}
        </div>

        <aside className="learner-classes-sidebar">
          <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
            <h2>Bước tiếp theo</h2>
            <p>
              {request.status === 'pending'
                ? isApiMode()
                  ? request.funding?.consentStatus === 'awaiting_tutor'
                    ? 'Yêu cầu đang chờ gia sư phản hồi.'
                    : request.funding?.fundingStatus === 'unfunded'
                      ? 'Gia sư đã chấp thuận. Bạn có thể giữ học phí để hệ thống xếp lịch.'
                      : 'Hệ thống đang xử lý lịch học.'
                  : request.funding?.consentStatus === 'approved'
                    ? 'Gia sư đã chấp thuận. Bạn có thể giữ học phí để hệ thống xếp lịch.'
                    : 'Yêu cầu đang chờ gia sư phản hồi.'
                : request.status === 'accepted' && !request.completed
                  ? 'Lịch học đã được xác nhận. Bạn có thể xem chi tiết buổi học trong lớp học hoặc thời khóa biểu.'
                  : request.completed
                    ? 'Buổi học đã hoàn tất. Bạn có thể để lại đánh giá.'
                    : terminalRequestNextStep[request.status] || 'Xem trạng thái yêu cầu để biết bước tiếp theo.'}
            </p>
            {request.status === 'pending' && (!isApiMode() || request.sourceType === 'direct') && (
              <button
                type="button"
                className="learner-profile-btn learner-profile-btn--coral-outline"
                onClick={() => update({ status: 'cancelled' })}
              >
                Hủy yêu cầu
              </button>
            )}
          </ScrollReveal>

          <ScrollReveal as="section" className="learner-post-sandbox" variant="fade-up">
            <ShieldCheck size={22} aria-hidden="true" />
            <h2>Liên kết lớp &amp; lịch học</h2>
            <p>Xem toàn bộ lớp học, tài liệu, bài tập và thời khóa biểu của bạn trong không gian học viên.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {classId && (
                <Link to={`/learner/classes/${encodeURIComponent(classId)}`}>
                  Mở chi tiết lớp học <ArrowRight size={15} aria-hidden="true" />
                </Link>
              )}
              <Link to="/learner/schedule">
                Mở thời khóa biểu <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link to="/learner/my-classes">
                Quay về Lớp của tôi <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </ScrollReveal>
        </aside>
      </div>
    </LearnerShell>
  );
}
