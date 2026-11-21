import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, Plus, ShieldCheck } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import RequestFunding from '../wallet/RequestFunding.jsx';
import { requestLabel, requestTone } from '../domain/statusMetadata.js';
import RequestSelectionDetails from './RequestSelectionDetails.jsx';
import useDemoDomain, { useLearnerRequests, usePublicTutors } from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { money } from '../../data/public.js';
import { proposalLabel } from '../../data/tutorSchedule.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal } from '../../design-system/motion/MotionSystem.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import LearnerMyClasses from './LearnerMyClasses.jsx';
import './learner.css';
import './learner-classes.css';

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
                <span className="learner-dashboard-kicker">
                  {isApiMode() ? 'Không gian người học · API' : 'Không gian người học · Demo'}
                </span>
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
  const [params] = useSearchParams();
  const tutorId = params.get('tutor') || publicTutors[0]?.id;
  if (!tutorId) return <Navigate replace to="/learner/search" />;
  return <Navigate replace to={`/tutors/${encodeURIComponent(tutorId)}?${params.toString()}#profile-request`} />;
}

export function MyRequests() {
  return <LearnerMyClasses />;
}

export function RequestDetail() {
  const publicTutors = usePublicTutors();
  const { id } = useParams();
  const { user } = useDemoAuth();
  const [requests, setRequests] = useLearnerRequests();
  const { cancelRequest, lessons = [], classPosts = [] } = useDemoDomain();

  const request = requests.find((item) => item.id === id);
  const tutor = publicTutors.find((t) => t.id === request?.tutorId);
  const [rating, setRating] = useState(5);
  const [review, setReview] = useState('');
  const [actionError, setActionError] = useState('');

  if (!request) {
    return (
      <LearnerShell
        title="Không tìm thấy yêu cầu"
        intro={
          isApiMode()
            ? 'Không tìm thấy yêu cầu trong các yêu cầu thuộc tài khoản của bạn.'
            : 'Yêu cầu này không có trong dữ liệu demo.'
        }
        actions={
          <Link className="button button--primary button--md" to="/learner/my-classes">
            <ArrowLeft size={16} aria-hidden="true" /> Về Lớp của tôi
          </Link>
        }
      >
        <section className="learner-class-panel learner-class-empty">
          <TNMIcon name="no_applications" size={88} animated className="learner-empty-illustration" />
          <h2>Không tìm thấy yêu cầu học</h2>
          <p>Yêu cầu có thể thuộc tài khoản khác hoặc đã bị xóa khỏi sandbox.</p>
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

  return (
    <LearnerShell
      title="Chi tiết yêu cầu học"
      intro={`Mã ${request.id} · ${requestLabel(request)}`}
      icon="review_request"
      actions={
        <>
          <Link className="button button--secondary button--md" to="/learner/my-classes">
            <ArrowLeft size={16} aria-hidden="true" /> Lớp của tôi
          </Link>
          {request.tutorId && (
            <Link
              className="button button--primary button--md"
              to={`/requests/new?tutor=${encodeURIComponent(request.tutorId)}`}
            >
              <Plus size={16} aria-hidden="true" /> Tạo yêu cầu mới
            </Link>
          )}
        </>
      }
    >
      <Link className="learner-class-back" to="/requests">
        <ArrowLeft size={16} aria-hidden="true" /> Tất cả yêu cầu &amp; lớp học
      </Link>

      {actionError && (
        <p className="learner-class-error" role="alert" style={{ marginBottom: '20px' }}>
          {actionError}
        </p>
      )}

      <div className="learner-class-layout">
        <div className="learner-class-detail-main">
          <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
            <div className="learner-owned-card-top" style={{ marginBottom: '14px' }}>
              <Badge tone={requestTone(request)}>{requestLabel(request)}</Badge>
              <strong className="learner-owned-fee" style={{ fontVariantNumeric: 'tabular-nums' }}>
                {feeDisplay}
              </strong>
            </div>

            <h2 style={{ fontSize: '22px', marginBottom: '8px' }}>
              {request.subject} với {tutor?.name || request.tutorName || 'Gia sư'}
            </h2>
            <p style={{ marginTop: 0 }}>{request.goal}</p>

            <dl className="learner-class-info">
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
          </ScrollReveal>

          {linkedLessons.length > 0 && (
            <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
              <div className="learner-class-section-heading">
                <h2>Buổi học liên kết</h2>
                <span>{linkedLessons.length} buổi</span>
              </div>
              <ul className="learner-class-lesson-list">
                {linkedLessons.map((lesson) => (
                  <li key={lesson.id}>
                    <CalendarDays size={18} aria-hidden="true" />
                    <div>
                      <strong>{lesson.subject || request.subject}</strong>
                      <span>
                        {proposalLabel(lesson)} · {lesson.status === 'completed' ? 'Hoàn tất' : lesson.status === 'cancelled' ? 'Đã hủy' : 'Đã lên lịch'}
                      </span>
                    </div>
                    <Link
                      to={
                        linkedPost
                          ? `/learner/classes/${encodeURIComponent(linkedPost.id)}`
                          : '/learner/schedule'
                      }
                      aria-label="Xem buổi học"
                    >
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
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
                      <Button type="submit">Gửi đánh giá demo</Button>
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
                  ? request.funding?.fundingStatus === 'unfunded'
                    ? 'Xác nhận giữ học phí để gia sư có thể nhận yêu cầu.'
                    : 'Yêu cầu đang chờ gia sư phản hồi.'
                  : 'Gia sư sẽ xem yêu cầu trong luồng demo.'
                : request.status === 'accepted' && !request.completed
                  ? 'Lịch học đã được xác nhận. Bạn có thể xem chi tiết buổi học trong lớp học hoặc thời khóa biểu.'
                  : request.completed
                    ? 'Buổi học đã hoàn tất. Bạn có thể để lại đánh giá.'
                    : request.status === 'rejected'
                      ? 'Gia sư đã từ chối yêu cầu.'
                      : isApiMode()
                        ? 'Yêu cầu đã hủy.'
                        : 'Yêu cầu đã hủy trong bản demo.'}
            </p>
            {request.status === 'pending' && (!isApiMode() || request.sourceType === 'direct') && (
              <button
                type="button"
                className="learner-profile-btn learner-profile-btn--coral-outline"
                onClick={() => update({ status: 'cancelled' })}
              >
                {isApiMode() ? 'Hủy yêu cầu' : 'Hủy yêu cầu demo'}
              </button>
            )}
          </ScrollReveal>

          <ScrollReveal as="section" className="learner-post-sandbox" variant="fade-up">
            <ShieldCheck size={22} aria-hidden="true" />
            <h2>Liên kết lớp &amp; lịch học</h2>
            <p>Xem toàn bộ lớp học, tài liệu, bài tập và thời khóa biểu của bạn trong không gian học viên.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {linkedPost && (
                <Link to={`/learner/classes/${encodeURIComponent(linkedPost.id)}`}>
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
