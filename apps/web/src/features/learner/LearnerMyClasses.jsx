import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  ClipboardList,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import useDemoDomain, { useLearnerRequests } from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerPage, mapApplication } from '../../api/learner.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import LearnerHeader from './LearnerHeader.jsx';
import Avatar from '../../components/Avatar.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { financialMoney, fundingLabel, wholeCourseAmount } from '../../api/payments.js';
import { requestLabel, requestTone } from '../domain/statusMetadata.js';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isFutureSession, proposalLabel } from '../../data/tutorSchedule.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem, Interactive3DCard } from '../../design-system/motion/MotionSystem.jsx';
import './learner.css';
import './learner-classes.css';

const money = (amount) =>
  typeof amount === 'string' && /^\d+$/.test(amount)
    ? `${BigInt(amount).toLocaleString('vi-VN')} đ / buổi`
    : Number.isFinite(amount)
      ? `${amount.toLocaleString('vi-VN')} đ / buổi`
      : 'Chưa có học phí cố định';

const FILTER_TABS = [
  ['all', 'Tất cả'],
  ['matched', 'Đã chốt / Đang học'],
  ['open', 'Đang tìm / Chờ phản hồi'],
  ['closed', 'Hoàn tất / Đã đóng'],
];

function getPostMeta(post, linkedRequest, linkedLessons = []) {
  if (post.moderationStatus === 'rejected') {
    return { label: 'Tin bị Admin ẩn', tone: 'danger', group: 'closed' };
  }
  const activeLessons = linkedLessons.filter((lesson) => lesson.status !== 'cancelled');
  const allCompleted = activeLessons.length > 0 && activeLessons.every((lesson) => lesson.status === 'completed');
  if (linkedRequest?.completed || (post.status === 'matched' && allCompleted)) {
    return { label: 'Hoàn tất', tone: 'info', group: 'closed' };
  }
  if (post.status === 'closed') {
    return { label: 'Đã đóng', tone: 'neutral', group: 'closed' };
  }
  if (post.status === 'cancelled') {
    return { label: 'Đã hủy', tone: 'danger', group: 'closed' };
  }
  if (post.status === 'expired') {
    return { label: 'Hết hạn', tone: 'danger', group: 'closed' };
  }
  if (post.status === 'matched') {
    return { label: 'Đã chốt gia sư', tone: 'success', group: 'matched' };
  }
  if (post.status === 'awaiting_deposit') {
    return { label: 'Đã chọn · Chờ chốt lớp', tone: 'warning', group: 'open' };
  }
  return { label: 'Đang mở nhận hồ sơ', tone: 'warning', group: 'open' };
}

function getRequestGroup(request) {
  if (request.completed || ['rejected', 'cancelled'].includes(request.status)) return 'closed';
  if (request.status === 'accepted') return 'matched';
  return 'open';
}

export default function LearnerMyClasses() {
  const { user } = useDemoAuth();
  const {
    classPosts = [],
    proposals: domainProposals = [],
    lessons = [],
    profiles = [],
    selectProposal,
    rejectProposal,
    openConversation,
    setListQuery,
  } = useDemoDomain();
  const [learnerRequests] = useLearnerRequests();
  const location = useLocation();
  const navigate = useNavigate();
  const isRequestsRoute = location.pathname === '/requests';

  const [activeTab, setActiveTab] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedPost, setSelectedPost] = useState(null);
  const [actionNotice, setActionNotice] = useState('');
  const [scheduling, setScheduling] = useState(null);
  const [depositThreadId, setDepositThreadId] = useState(null);
  const [applicationCache, setApplicationCache] = useState({});
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [paymentConsent, setPaymentConsent] = useState(false);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const paymentInFlight = useRef(false);
  const applicationRequest = useRef(0);

  const proposals = isApiMode()
    ? Object.values(applicationCache).flatMap((result) => result.rows)
    : domainProposals;

  const loadApplications = async (post, force = false, page = 1) => {
    if (selectedPost?.id !== post.id) setPaymentConsent(false);
    setSelectedPost(post);
    if (!isApiMode() || (!force && applicationCache[post.id]?.meta?.page === page)) return;
    const revision = ++applicationRequest.current;
    setApplicationsLoading(true);
    setActionNotice('');
    try {
      const result = await learnerPage(`/classes/${post.id}/applications`, { page, limit: 20 });
      if (revision === applicationRequest.current) {
        setApplicationCache((current) => ({
          ...current,
          [post.id]: { rows: result.data.map(mapApplication), meta: result.meta },
        }));
      }
    } catch (error) {
      if (revision === applicationRequest.current) setActionNotice(error.message);
    } finally {
      if (revision === applicationRequest.current) setApplicationsLoading(false);
    }
  };

  const close = () => {
    if (!paymentInFlight.current) {
      setSelectedPost(null);
      setPaymentConsent(false);
    }
  };
  const panelRef = useDialogFocus(close, Boolean(selectedPost));

  const ownedPosts = useMemo(
    () => classPosts.filter((post) => user?.id && post.learnerId === user.id),
    [classPosts, user?.id]
  );

  const ownedLessons = useMemo(
    () => lessons.filter((lesson) => user?.id && lesson.learnerId === user.id),
    [lessons, user?.id]
  );

  const upcoming = useMemo(
    () =>
      ownedLessons
        .filter((lesson) => ['confirmed', 'upcoming', 'scheduled'].includes(lesson.status) && isFutureSession(lesson))
        .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start),
    [ownedLessons]
  );

  const unifiedItems = useMemo(() => {
    const matchedRequestIds = new Set();
    const requestById = new Map(learnerRequests.map((item) => [item.id, item]));

    const postItems = ownedPosts.map((post) => {
      const linkedRequest = post.requestId ? requestById.get(post.requestId) || null : null;
      if (linkedRequest) matchedRequestIds.add(linkedRequest.id);
      const requestId = post.requestId || linkedRequest?.id || null;
      const tutorId = linkedRequest?.tutorId || post.tutorId || null;
      const tutor = tutorId
        ? profiles.find((profile) => profile.id === tutorId || profile.accountId === tutorId)
        : null;
      const linkedLessons = ownedLessons.filter(
        (lesson) => (requestId && lesson.requestId === requestId) || lesson.classPostId === post.id
      );
      const meta = getPostMeta(post, linkedRequest, linkedLessons);

      return {
        kind: 'class_post',
        id: post.id,
        post,
        request: linkedRequest,
        requestId,
        tutor,
        linkedLessons,
        filterGroup: meta.group,
        statusLabel: meta.label,
        statusTone: meta.tone,
        feeText:
          post.budgetMode === 'fixed'
            ? money(isApiMode() ? post.feePerSessionMinor : post.budgetAmount)
            : 'Tin cũ chưa có học phí cố định',
        searchText: `${post.subject || ''} ${post.grade || ''} ${tutor?.name || ''} ${post.learningGoal || ''}`,
      };
    });

    const unlinkedRequestItems = learnerRequests
      .filter((request) => !matchedRequestIds.has(request.id))
      .map((request) => {
        const tutor = profiles.find(
          (profile) => profile.id === request.tutorId || profile.accountId === request.tutorId
        );
        const linkedLessons = ownedLessons.filter((lesson) => lesson.requestId === request.id);
        const feeSource = isApiMode()
          ? request.feePerSessionMinor
          : (request.sessionFee ?? tutor?.price);

        return {
          kind: 'direct_request',
          id: `req-${request.id}`,
          post: null,
          request,
          requestId: request.id,
          tutor,
          linkedLessons,
          filterGroup: getRequestGroup(request),
          statusLabel: requestLabel(request),
          statusTone: requestTone(request),
          feeText: feeSource ? money(feeSource) : 'Chưa có học phí cố định',
          searchText: `${request.subject || ''} ${tutor?.name || request.tutorName || ''} ${request.goal || ''}`,
        };
      });

    return [...postItems, ...unlinkedRequestItems];
  }, [ownedPosts, learnerRequests, profiles, ownedLessons]);

  const groups = useMemo(
    () => ({
      all: unifiedItems,
      matched: unifiedItems.filter((item) => item.filterGroup === 'matched'),
      open: unifiedItems.filter((item) => item.filterGroup === 'open'),
      closed: unifiedItems.filter((item) => item.filterGroup === 'closed'),
    }),
    [unifiedItems]
  );

  useEffect(() => {
    if (!isApiMode()) return undefined;
    const timer = setTimeout(() => {
      if (isRequestsRoute) {
        setListQuery?.('requests', {
          status: activeTab === 'matched' ? 'accepted' : activeTab === 'open' ? 'pending' : undefined,
          completion:
            activeTab === 'closed' ? 'completed' : activeTab === 'matched' ? 'incomplete' : undefined,
          q: query || undefined,
          page: 1,
        });
      } else {
        setListQuery?.('classes', {
          q: query || undefined,
          status: ['open', 'matched'].includes(activeTab) ? activeTab : undefined,
          statuses: activeTab === 'closed' ? ['closed', 'expired', 'cancelled'] : undefined,
          page: 1,
        });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [activeTab, query, isRequestsRoute, setListQuery]);

  const normalizedQuery = query.trim().toLocaleLowerCase('vi');
  const visible = isApiMode()
    ? unifiedItems
    : groups[activeTab].filter((item) =>
        !normalizedQuery || item.searchText.toLocaleLowerCase('vi').includes(normalizedQuery)
      );

  const candidates = selectedPost
    ? proposals.filter((proposal) => proposal.classPostId === selectedPost.id)
    : [];

  const canSelect = (post, candidate) =>
    post.status === 'open' &&
    post.moderationStatus !== 'rejected' &&
    candidate.status === 'pending' &&
    post.budgetMode === 'fixed' &&
    (isApiMode()
      ? candidate.feePerSessionMinor === post.feePerSessionMinor
      : Number.isFinite(post.budgetAmount) && candidate.proposedFee === post.budgetAmount);

  const select = async (candidate) => {
    if (!selectedPost || !canSelect(selectedPost, candidate)) return;
    if (paymentInFlight.current || (isApiMode() && !paymentConsent)) return;
    paymentInFlight.current = true;
    setPaymentBusy(true);
    let result;
    try {
      result = await selectProposal(candidate.id, candidate.classPostId, { paymentConsent });
    } finally {
      paymentInFlight.current = false;
      setPaymentBusy(false);
    }
    if (result?.error) {
      setActionNotice(result.error);
      return;
    }
    if (isApiMode()) {
      setApplicationCache((current) => {
        const next = { ...current };
        delete next[candidate.classPostId];
        return next;
      });
    }
    if (isApiMode() && result.requestId && result.batchId) {
      setScheduling(result);
      setActionNotice('');
      close();
      return;
    }
    setActionNotice(
      result.apiRecord || result.ok
        ? 'Máy chủ đã nhận thao tác. Tải lại để kiểm tra kết quả ghép lớp.'
        : 'Đã chọn ứng viên trong demo. Mở hội thoại để xác nhận lịch và chốt lớp demo.'
    );
    setDepositThreadId(result.threadId);
    close();
  };

  const chat = async (candidate, post) => {
    const result = await openConversation(candidate.tutorId, post.id);
    if (result?.error) {
      setActionNotice(result.error);
      return;
    }
    navigate(`/messages?thread=${encodeURIComponent(result.threadId)}`);
  };

  const selectedProposalsCount = selectedPost?.proposals?.length || 0;

  return (
    <div className="public-page public-page--learner learner-flow learner-stitch learner-class-page">
      <LearnerHeader stitch />

      <main id="main-content" tabIndex={-1} className="learner-class-container">
        <Link className="learner-class-back" to="/learner/search">
          <BookOpen size={16} aria-hidden="true" /> Tìm gia sư
        </Link>

        <div className="learner-classes-heading">
          <div className="learner-class-intro">
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <TNMIcon name="my_classes" size={48} className="learner-heading-illustration" />
              <div>
                <span className="learner-dashboard-kicker">Quản lý lớp &amp; yêu cầu học</span>
                <h1>{isRequestsRoute ? 'Lớp học & Yêu cầu của tôi' : 'Lớp học của tôi'}</h1>
                <p>Theo dõi lớp đang học, tin đăng tìm gia sư, hồ sơ ứng tuyển và yêu cầu kết nối trực tiếp.</p>
              </div>
            </div>
          </div>
          <div className="learner-class-inline-actions">
            <Link className="button button--secondary button--md" to="/learner/post-class">
              <Plus size={17} aria-hidden="true" /> Đăng tin tìm gia sư
            </Link>
            <Link className="button button--primary button--md" to="/learner/schedule">
              <Calendar size={17} aria-hidden="true" /> Xem thời khóa biểu
            </Link>
          </div>
        </div>

        <p className="learner-class-demo">
          <ShieldCheck size={18} aria-hidden="true" />{' '}
          {isApiMode()
            ? 'Trạng thái lớp, yêu cầu học và ứng tuyển được đồng bộ từ API local. Chọn ứng viên cần xác nhận giữ học phí trên máy chủ.'
            : 'Sandbox demo: tin tìm gia sư và yêu cầu học được hợp nhất tại đây. Dữ liệu và trạng thái lưu cục bộ trên trình duyệt.'}
        </p>

        {scheduling && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}

        {actionNotice && (
          <div className="learner-class-notice" role="status">
            <span>{actionNotice}</span>
            {depositThreadId && (
              <Link to={`/messages?thread=${encodeURIComponent(depositThreadId)}`}>
                Mở hội thoại demo <ArrowRight size={15} />
              </Link>
            )}
          </div>
        )}

        {isApiMode() && <p>Thống kê theo danh sách dữ liệu hiện tại.</p>}

        <div className="learner-classes-stats">
          <div className="learner-classes-stat-card">
            <TNMIcon name="class_matched" confirmed={groups.matched.length > 0} size={38} />
            <span>
              Đã chốt / Đang học
              <strong>{groups.matched.length}</strong>
            </span>
          </div>
          <div className="learner-classes-stat-card">
            <TNMIcon name="post_class" size={38} />
            <span>
              Đang tìm / Chờ phản hồi
              <strong>{groups.open.length}</strong>
            </span>
          </div>
          <div className="learner-classes-stat-card">
            <TNMIcon name="schedule" size={38} />
            <span>
              Buổi học kế tiếp
              <strong>{upcoming[0] ? proposalLabel(upcoming[0]) : 'Chưa có lịch'}</strong>
            </span>
          </div>
          <div className="learner-classes-stat-card">
            <TNMIcon name="completed_lesson" confirmed={ownedLessons.some((l) => l.status === 'completed')} size={38} />
            <span>
              Tổng buổi đã hoàn tất
              <strong>{ownedLessons.filter((lesson) => lesson.status === 'completed').length}</strong>
            </span>
          </div>
        </div>

        <div className="learner-class-layout learner-classes-layout">
          <div className="learner-classes-main">
            {isApiMode() && (
              <ApiPagination
                resource={isRequestsRoute ? 'requests' : 'classes'}
                label={isRequestsRoute ? 'Yêu cầu học của tôi' : 'Lớp học của tôi'}
              />
            )}

            <div className="learner-classes-toolbar">
              <div className="learner-classes-filters" aria-label="Lọc lớp học và yêu cầu">
                {FILTER_TABS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={activeTab === value}
                    className={activeTab === value ? 'is-selected' : ''}
                    onClick={() => setActiveTab(value)}
                  >
                    {label}
                    {!isApiMode() && ` (${groups[value].length})`}
                  </button>
                ))}
              </div>
              <label className="learner-classes-search">
                <Search size={17} aria-hidden="true" />
                <span className="sr-only">Tìm môn học, khối lớp hoặc gia sư</span>
                <input
                  aria-label="Tìm môn học, khối lớp hoặc gia sư"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Tìm môn học, khối lớp, gia sư..."
                />
              </label>
            </div>

            {!visible.length && (
              <section className="learner-class-panel learner-class-empty">
                <TNMIcon name="empty_classes" size={96} animated className="learner-empty-illustration" />
                <h2>{query ? 'Không có lớp hoặc yêu cầu phù hợp' : 'Chưa có lớp hoặc yêu cầu trong nhóm này'}</h2>
                <p>
                  {query
                    ? 'Thử tìm bằng môn học, tên gia sư hoặc khối lớp khác.'
                    : 'Đăng tin tìm gia sư hoặc gửi yêu cầu học trực tiếp từ hồ sơ gia sư để bắt đầu.'}
                </p>
                <div className="learner-empty-actions">
                  <Link to="/learner/post-class" className="button button--primary button--md">
                    Đăng tin tìm gia sư ngay
                  </Link>
                  <Link to="/learner/search" className="button button--secondary button--md">
                    Tìm gia sư phù hợp
                  </Link>
                </div>
              </section>
            )}

            <StaggerGroup as="div" className="learner-classes-list" stagger={0.06}>
              {visible.map((item) => {
                const { post, request, tutor, linkedLessons } = item;
                const completed = linkedLessons.filter((lesson) => lesson.status === 'completed').length;
                const planned = linkedLessons.filter((lesson) => lesson.status !== 'cancelled').length;
                const applications = post ? proposals.filter((proposal) => proposal.classPostId === post.id) : [];

                const displayTitle =
                  item.kind === 'class_post'
                    ? `${post.subject}${post.grade ? ` – ${post.grade}` : ''}`
                    : `${request.subject}${tutor?.name || request.tutorName ? ` · ${tutor?.name || request.tutorName}` : ''}`;

                const primaryHref =
                  item.kind === 'class_post'
                    ? `/learner/classes/${encodeURIComponent(post.id)}`
                    : `/requests/${encodeURIComponent(request.id)}`;

                const tutorName = tutor?.name || request?.tutorName || 'Chưa chốt gia sư';
                const avatarSeed = tutor?.name || request?.tutorName || post?.subject || request?.subject || 'TN';
                const initials = avatarSeed
                  .split(' ')
                  .filter(Boolean)
                  .slice(-2)
                  .map((value) => value[0])
                  .join('');

                const locationText =
                  item.kind === 'class_post'
                    ? post.format === 'offline'
                      ? post.address || post.location || 'Tại nhà'
                      : 'Trực tuyến'
                    : request.format || 'Tại nhà';

                const scheduleText =
                  item.kind === 'class_post'
                    ? post.scheduleDesc || request?.schedule || 'Chưa có lịch học'
                    : request.schedule || 'Chưa có lịch học';

                const goalText = item.kind === 'class_post' ? post.learningGoal : request.goal;

                return (
                  <StaggerItem as="div" key={item.id} className="learner-class-card-wrap">
                    <Interactive3DCard as="article" className="learner-class-panel learner-owned-card" liftPx={14} maxTilt={5}>
                      <div className="learner-owned-card-top">
                        <div className="learner-owned-card-badges">
                          <Badge tone={item.statusTone}>{item.statusLabel}</Badge>
                          <span className={`learner-owned-kind-pill ${item.kind === 'direct_request' ? 'is-request' : 'is-post'}`}>
                            {item.kind === 'direct_request'
                              ? 'Yêu cầu trực tiếp'
                              : request
                                ? 'Lớp & Yêu cầu học'
                                : 'Tin tìm gia sư'}
                          </span>
                        </div>
                        <strong className="learner-owned-fee">{item.feeText}</strong>
                      </div>

                      <div className="learner-owned-card-title">
                        <Avatar name={avatarSeed} initials={initials} size="md" />
                        <div>
                          <h2>
                            <Link to={primaryHref}>{displayTitle}</Link>
                          </h2>
                          <p>
                            {tutorName}
                            {tutor?.university ? ` · ${tutor.university}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="learner-owned-meta">
                        <span>
                          <MapPin size={15} aria-hidden="true" />
                          {locationText}
                        </span>
                        <span>
                          <Calendar size={15} aria-hidden="true" />
                          {scheduleText}
                        </span>
                        {isApiMode() && request?.funding && (
                          <span>
                            <ClipboardList size={15} aria-hidden="true" />
                            {fundingLabel(request.funding)}
                          </span>
                        )}
                      </div>

                      {planned > 0 && (
                        <div className="learner-class-progress">
                          <div>
                            <span>Tiến độ buổi học</span>
                            <strong>
                              {completed} / {planned} buổi
                            </strong>
                          </div>
                          <progress
                            max={planned}
                            value={completed}
                            aria-label={`${completed} trong ${planned} buổi đã hoàn tất`}
                          />
                        </div>
                      )}

                      {goalText && <p className="learner-owned-goal">{goalText}</p>}

                      {post?.trialLessonRequested && (
                        <span className="learner-owned-trial">
                          Yêu cầu học thử {post.trialMinutes || 45} phút
                        </span>
                      )}

                      <div className="learner-owned-card-bottom">
                        <div className="learner-owned-card-left-actions">
                          {item.kind === 'class_post' && (
                            <button
                              type="button"
                              className="learner-applicants-link"
                              onClick={() => loadApplications(post)}
                            >
                              <Users size={17} aria-hidden="true" />
                              {isApiMode() && !Object.hasOwn(applicationCache, post.id)
                                ? 'Xem hồ sơ ứng tuyển'
                                : `${applications.length} hồ sơ${isApiMode() ? ' trong trang' : ' ứng tuyển'}`}
                              {applications.length > 1 ? ' · So sánh các ứng viên' : ''}
                            </button>
                          )}
                          {item.requestId && item.kind === 'class_post' && (
                            <Link
                              className="learner-request-inline-link"
                              to={`/requests/${encodeURIComponent(item.requestId)}`}
                            >
                              Chi tiết yêu cầu học <ArrowRight size={14} aria-hidden="true" />
                            </Link>
                          )}
                        </div>

                        <div className="learner-owned-card-right-actions">
                          {item.kind === 'class_post' ? (
                            <Link
                              className="button button--primary button--sm"
                              to={`/learner/classes/${encodeURIComponent(post.id)}`}
                            >
                              Xem chi tiết lớp <ArrowRight size={16} aria-hidden="true" />
                            </Link>
                          ) : (
                            <Link
                              className="button button--primary button--sm"
                              to={`/requests/${encodeURIComponent(request.id)}`}
                            >
                              Xem chi tiết yêu cầu <ArrowRight size={16} aria-hidden="true" />
                            </Link>
                          )}
                        </div>
                      </div>

                      {item.kind === 'class_post' && applications.length > 0 && (
                        <div className="myclass-proposals-list" style={{ marginTop: '12px' }}>
                          {applications.map((prop) => (
                            <div
                              key={prop.id}
                              className={`myclass-proposal-card ${prop.status === 'selected' ? 'is-selected' : ''}`}
                            >
                              <div className="myclass-proposal-tutor">
                                <Avatar
                                  initials={
                                    prop.tutorName
                                      ?.split(' ')
                                      .slice(-2)
                                      .map((s) => s[0])
                                      .join('') || 'GS'
                                  }
                                  name={prop.tutorName}
                                  size="sm"
                                />
                                <div>
                                  <strong>{prop.tutorName}</strong>
                                  <p style={{ margin: 0, fontSize: '0.8rem', color: '#4b5874' }}>
                                    {prop.tutorUniversity}
                                  </p>
                                </div>
                              </div>
                              <div className="myclass-proposal-metrics">
                                <span className="myclass-proposal-metric is-rating">
                                  ★ {Number.isFinite(prop.tutorRating) ? `${prop.tutorRating}/${isApiMode() ? 10 : 5}` : 'Chưa có đánh giá'}
                                </span>
                                <span className="myclass-proposal-metric is-punctuality">
                                  {Number.isFinite(prop.tutorPunctualityRate)
                                    ? `${prop.tutorPunctualityRate}% đúng giờ`
                                    : 'Chưa có dữ liệu'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </Interactive3DCard>
                  </StaggerItem>
                );
              })}
            </StaggerGroup>
          </div>

          <aside className="learner-classes-sidebar">
            <ScrollReveal as="section" className="learner-class-panel" variant="fade-up">
              <h2>
                <Calendar size={20} aria-hidden="true" /> Lịch học sắp tới
              </h2>
              {upcoming.length ? (
                <ul className="learner-class-agenda">
                  {upcoming.slice(0, 4).map((lesson) => (
                    <li key={lesson.id}>
                      <strong>{lesson.subject}</strong>
                      <span>{proposalLabel(lesson)}</span>
                      {lesson.requestId && (
                        <Link to={`/requests/${encodeURIComponent(lesson.requestId)}`}>
                          Xem yêu cầu học <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Chưa có buổi học sắp tới được xác nhận.</p>
              )}
              <Link className="learner-class-text-link" to="/learner/schedule">
                Xem toàn bộ lịch học <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </ScrollReveal>

            <ScrollReveal as="section" className="learner-post-sandbox" variant="fade-up">
              <ShieldCheck size={23} aria-hidden="true" />
              <h2>{isApiMode() ? 'Đồng bộ lớp & yêu cầu học' : 'Quản lý hợp nhất trong demo'}</h2>
              <p>
                Tin tìm gia sư và yêu cầu gửi trực tiếp đều được theo dõi tiến độ buổi học tại một màn hình duy nhất.
              </p>
              <Link to="/learner/search">
                Tìm thêm gia sư <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </ScrollReveal>

            <ScrollReveal as="section" className="learner-classes-cta" variant="fade-up">
              <h2>Cần tìm gia sư cho môn mới?</h2>
              <p>Đặt học phí cố định và cho gia sư biết mục tiêu của bạn.</p>
              <Link to="/learner/post-class" className="button button--secondary button--md">
                <Plus size={17} aria-hidden="true" /> Đăng tin tìm gia sư
              </Link>
            </ScrollReveal>
          </aside>
        </div>
      </main>

      {selectedPost && (
        <div className="learner-post-modal-scrim" onClick={close}>
          <section
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="comparison-title"
            className="learner-applications-modal"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="learner-applications-heading">
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <TNMIcon name="my_classes" size={68} animated />
                <div>
                  <h2 id="comparison-title">
                    Ứng viên gia sư · {selectedPost.subject} – {selectedPost.grade}
                  </h2>
                  <p>
                    {isApiMode()
                      ? 'So sánh hồ sơ ứng tuyển do máy chủ trả về.'
                      : 'So sánh các ứng viên bằng thông tin có trong sandbox demo.'}
                  </p>
                </div>
              </div>
              <button
                className="icon-button"
                aria-label="Đóng bảng so sánh"
                onClick={close}
              >
                <X size={20} />
              </button>
            </div>

            {actionNotice && (
              <p className="learner-class-notice" role="status">
                {actionNotice}
              </p>
            )}

            <p className="learner-class-demo">
              Học phí lớp:{' '}
              {selectedPost.budgetMode === 'fixed'
                ? money(isApiMode() ? selectedPost.feePerSessionMinor : selectedPost.budgetAmount)
                : 'Dữ liệu cũ chưa có mức cố định'}
              . Không xác minh danh tính thật trong demo.
            </p>

            {applicationsLoading && <p role="status">Đang tải hồ sơ ứng tuyển…</p>}

            {!candidates.length && (!isApiMode() || Object.hasOwn(applicationCache, selectedPost.id)) && (
              <div className="learner-empty-inline" style={{ textAlign: 'center', padding: '24px 16px' }}>
                <TNMIcon name="no_applications" size={80} animated />
                <p style={{ margin: '12px 0 0', fontWeight: 600 }}>
                  Chưa có gia sư nào ứng tuyển vào lớp này.
                </p>
              </div>
            )}

            {isApiMode() && (
              <ApiPagination
                meta={applicationCache[selectedPost.id]?.meta}
                onPageChange={(page) => loadApplications(selectedPost, false, page)}
                disabled={applicationsLoading}
                label="Hồ sơ ứng tuyển"
              />
            )}

            <div>
              {isApiMode() && (
                <>
                  <p>
                    {selectedProposalsCount} buổi · Tổng học phí:{' '}
                    <strong>
                      {financialMoney(
                        wholeCourseAmount(selectedPost.feePerSessionMinor, selectedProposalsCount)
                      )}
                    </strong>
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={paymentConsent}
                      disabled={paymentBusy}
                      onChange={(event) => setPaymentConsent(event.target.checked)}
                    />{' '}
                    Tôi đồng ý giữ toàn bộ học phí từ số dư khả dụng khi chọn gia sư. Máy chủ chỉ xác nhận lịch khi giữ tiền thành công.
                  </label>
                  <Link to="/learner/wallet">Mở ví</Link>
                </>
              )}
            </div>

            <div className="learner-applications-grid">
              {candidates.map((candidate) => {
                const candidateProfile = profiles.find(
                  (profile) => profile.id === candidate.tutorId || profile.accountId === candidate.tutorId
                );
                return (
                  <article className="learner-application" key={candidate.id}>
                    <Avatar
                      name={candidate.tutorName}
                      initials={
                        candidate.tutorName
                          ?.split(' ')
                          .slice(-2)
                          .map((value) => value[0])
                          .join('') || 'GS'
                      }
                      size="md"
                    />
                    <h3>{candidate.tutorName}</h3>
                    <p>{candidate.tutorUniversity || 'Chưa có thông tin học vấn'}</p>
                    <dl>
                      <div>
                        <dt>Học phí trong hồ sơ</dt>
                        <dd>
                          {money(isApiMode() ? candidate.feePerSessionMinor : candidate.proposedFee)}
                        </dd>
                      </div>
                      <div>
                        <dt>Đánh giá mẫu</dt>
                        <dd>
                          {Number.isFinite(candidate.tutorRating)
                            ? `${candidate.tutorRating} / ${isApiMode() ? 10 : 5}`
                            : 'Chưa có đánh giá'}
                        </dd>
                      </div>
                      <div>
                        <dt>Dữ liệu đúng giờ mẫu</dt>
                        <dd>
                          {Number.isFinite(candidate.tutorPunctualityRate)
                            ? `${candidate.tutorPunctualityRate}%`
                            : 'Chưa có dữ liệu'}
                        </dd>
                      </div>
                      <div>
                        <dt>Trạng thái</dt>
                        <dd>
                          {candidate.status === 'selected'
                            ? 'Đã chọn gia sư này'
                            : candidate.status === 'matched'
                              ? 'Đã chốt lớp'
                              : candidate.status === 'pending'
                                ? 'Chờ lựa chọn'
                                : candidate.status === 'withdrawn'
                                  ? 'Đã rút đơn'
                                  : 'Không chọn'}
                        </dd>
                      </div>
                    </dl>
                    <p className="learner-application-note">
                      {candidate.coverNote || 'Gia sư chưa gửi thư giới thiệu.'}
                    </p>
                    {(isApiMode()
                      ? candidate.feePerSessionMinor !== selectedPost.feePerSessionMinor
                      : candidate.proposedFee !== selectedPost.budgetAmount) && (
                      <p className="learner-post-hint">
                        Hồ sơ cũ có học phí khác mức cố định của lớp; chưa thể chọn trong luồng này.
                      </p>
                    )}
                    {(candidateProfile || (isApiMode() && candidate.tutorId)) && (
                      <Link
                        className="button button--secondary button--md"
                        to={`/tutors/${encodeURIComponent(
                          isApiMode() ? candidate.tutorId : candidateProfile.id
                        )}?classPost=${encodeURIComponent(selectedPost.id)}`}
                      >
                        Xem hồ sơ chi tiết
                      </Link>
                    )}
                    <Button
                      disabled={
                        paymentBusy ||
                        !canSelect(selectedPost, candidate) ||
                        (isApiMode() &&
                          (!paymentConsent ||
                            !wholeCourseAmount(selectedPost.feePerSessionMinor, selectedProposalsCount)))
                      }
                      onClick={() => select(candidate)}
                    >
                      {candidate.status === 'selected'
                        ? 'Đã chọn gia sư này'
                        : isApiMode()
                          ? paymentBusy
                            ? 'Đang xác nhận…'
                            : 'Xác nhận giữ học phí & chọn gia sư'
                          : 'Chọn gia sư này'}
                    </Button>
                    <Button
                      variant="secondary"
                      icon={MessageSquare}
                      onClick={() => chat(candidate, selectedPost)}
                    >
                      Nhắn tin phỏng vấn
                    </Button>
                    {isApiMode() && candidate.status === 'pending' && (
                      <Button
                        variant="secondary"
                        onClick={async () => {
                          const result = await rejectProposal(candidate.id, candidate.classPostId);
                          if (!result.error) await loadApplications(selectedPost, true);
                          setActionNotice(result.error || 'Đã từ chối hồ sơ ứng tuyển.');
                        }}
                      >
                        Từ chối ứng viên
                      </Button>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
