import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  HelpCircle,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import { isApiMode } from '../../api/mode.js';
import { ThemeHeaderToggle } from '../theme/ThemeContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain, { useLearnerRequests, useSavedTutors } from '../domain/DemoDomainContext.jsx';
import { tutorMoney } from '../../api/tutor.js';
import { useScheduledTutors } from '../tutor/TutorWorkspaceState.jsx';
import { canonicalPostClassCatalog, canonicalTutorOfferings } from '../../data/canonicalDemoData.js';
import {
  isFutureSession,
  localDateKey,
  shortDate,
  timeLabel,
  weekDates,
} from '../../data/tutorSchedule.js';
import { requestLabel, requestTone } from '../domain/statusMetadata.js';
import ApiPagination from '../../components/ApiPagination.jsx';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import UserAvatarMenu from '../../components/UserAvatarMenu.jsx';
import useSidebarMotion from '../../components/useSidebarMotion.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './search.css';
import './dashboard.css';
import './learner-stitch-workspace.css';

const SIDEBAR_COLLAPSE_KEY = 'tnm.learner.sidebarCollapsed';

const SIDEBAR_LINKS = [
  { label: 'Tổng quan', to: '/learner/dashboard', icon: LayoutDashboard },
  { label: 'Tìm lớp học', to: '/learner/search', icon: Search },
  { label: 'Lớp của tôi', to: '/learner/my-classes', icon: BookOpen },
  { label: 'Thời khóa biểu', to: '/learner/schedule', icon: CalendarDays },
  { label: 'Ví của tôi', to: '/learner/wallet', icon: Wallet },
  { label: 'Hồ sơ cá nhân', to: '/learner/profile', icon: UserRound },
];

function readInitialSidebarCollapsed() {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage?.getItem(SIDEBAR_COLLAPSE_KEY) === 'true'
    );
  } catch {
    return false;
  }
}

const WEEK_LABELS = canonicalPostClassCatalog.dayLabels;

function subjectIconName(subject = '') {
  const lower = subject.toLowerCase();
  if (lower.includes('toán')) return 'mathematics';
  if (lower.includes('anh') || lower.includes('ielts')) return 'english';
  if (lower.includes('lý')) return 'physics';
  if (lower.includes('hóa')) return 'chemistry';
  if (lower.includes('sinh')) return 'biology';
  if (lower.includes('văn')) return 'literature';
  if (lower.includes('tin') || lower.includes('lập trình')) return 'computer_science';
  if (lower.includes('sử')) return 'subject_history';
  if (lower.includes('địa')) return 'geography';
  return 'my_classes';
}

function formatModePill(format = '') {
  const isOnline = String(format).toLowerCase().includes('online');
  return isOnline
    ? { label: 'Online', tone: 'sky' }
    : { label: 'Tại nhà', tone: 'coral' };
}

function buildWeeklyActivity(ownedLessons) {
  const dates = weekDates(0);
  const todayKey = localDateKey(new Date());
  const counts = dates.map((d, idx) => {
    const key = localDateKey(d);
    const dayLessons = ownedLessons.filter(
      (lesson) => lesson.date === key && lesson.status !== 'cancelled'
    );
    const completed = dayLessons.filter((l) => l.status === 'completed').length;
    const total = dayLessons.length;
    return {
      key,
      label: WEEK_LABELS[idx],
      total,
      completed,
      isToday: key === todayKey,
    };
  });
  const maxCount = Math.max(1, ...counts.map((c) => c.total));
  return {
    days: counts.map((c) => ({
      ...c,
      heightPct: c.total > 0 ? Math.max(24, Math.round((c.total / maxCount) * 100)) : 12,
    })),
    totalWeek: counts.reduce((sum, c) => sum + c.total, 0),
    completedWeek: counts.reduce((sum, c) => sum + c.completed, 0),
  };
}

function resolveLearnerClassUrl(lesson, classPosts = [], userId = null) {
  if (!lesson) return '/learner/my-classes';
  if (lesson.classPostId) {
    const ownedPost = classPosts.find((p) => p.id === lesson.classPostId && (!userId || p.learnerId === userId));
    if (ownedPost) return `/learner/classes/${encodeURIComponent(ownedPost.id)}`;
  }
  if (lesson.requestId) {
    const matched = classPosts.find((p) => p.requestId === lesson.requestId && (!userId || p.learnerId === userId));
    if (matched) return `/learner/classes/${encodeURIComponent(matched.id)}`;
  }
  return '/learner/my-classes';
}

function buildActiveClasses(ownedLessons, confirmedRequests, tutors, classPosts = [], userId = null) {
  const grouped = new Map();
  for (const lesson of ownedLessons) {
    if (lesson.status === 'cancelled') continue;
    const key = lesson.courseId || lesson.classPostId || lesson.requestId || `${lesson.subject || 'Lớp học'}::${lesson.tutorId || 'tutor'}`;
    if (!grouped.has(key)) {
      const tutor = tutors.find((t) => t.id === lesson.tutorId);
      grouped.set(key, {
        key,
        subject: lesson.subject || 'Buổi học',
        tutorName: tutor?.name || lesson.tutorName || 'Gia sư phụ trách',
        total: 0,
        completed: 0,
        primaryLessonId: lesson.id,
        classTo: resolveLearnerClassUrl(lesson, classPosts, userId),
        format: lesson.format || 'offline',
      });
    }
    const entry = grouped.get(key);
    entry.total += 1;
    if (lesson.status === 'completed') entry.completed += 1;
    if (['confirmed', 'upcoming', 'in_progress', 'ongoing'].includes(lesson.status)) {
      entry.primaryLessonId = lesson.id;
    }
    const candidateUrl = resolveLearnerClassUrl(lesson, classPosts, userId);
    if (candidateUrl !== '/learner/my-classes') {
      entry.classTo = candidateUrl;
    }
  }

  if (grouped.size > 0) {
    const allItems = Array.from(grouped.values()).map((item) => ({
      ...item,
      percent: item.total > 0 ? Math.round((item.completed / item.total) * 100) : 0,
      to: item.classTo || '/learner/my-classes',
    }));
    const ongoing = allItems.filter((item) => item.completed < item.total);
    return (ongoing.length > 0 ? ongoing : allItems).slice(0, 4);
  }

  return confirmedRequests.map((req) => {
    const tutor = tutors.find((t) => t.id === req.tutorId);
    return {
      key: req.id,
      subject: req.subject,
      tutorName: tutor?.name || 'Gia sư phụ trách',
      total: 1,
      completed: 0,
      percent: 0,
      format: req.format || 'offline',
      scheduleText: req.schedule,
      to: `/requests/${req.id}`,
    };
  });
}

function buildMonthCalendar(viewDate, ownedLessons) {
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const mondayStartOffset = (firstDay.getDay() + 6) % 7;
  const todayKey = localDateKey(new Date());

  const lessonDays = new Set(
    ownedLessons
      .filter((l) => l.status !== 'cancelled' && l.date)
      .map((l) => l.date)
  );

  const cells = [];
  for (let i = 0; i < mondayStartOffset; i += 1) {
    cells.push({ empty: true, key: `empty-${i}` });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const d = new Date(year, month, day);
    const key = localDateKey(d);
    cells.push({
      empty: false,
      day,
      key,
      isToday: key === todayKey,
      hasLesson: lessonDays.has(key),
    });
  }
  return cells;
}

export default function LearnerDashboard() {
  const { user, logout } = useDemoAuth();
  const { lessons = [], wallets, classPosts = [], tutorOfferings = [], profiles = [],
    savedOfferings = [], savedOfferingSourceError, dashboardSuggestions = [], dashboardSuggestionError,
    dashboardRecentRequests = [], dashboardRecentRequestError, listMeta, loading } = useDemoDomain();
  const tutors = useScheduledTutors();
  const [saved, setSaved] = useSavedTutors();
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [bookmarkError, setBookmarkError] = useState(null);
  const [requests] = useLearnerRequests();
  const location = useLocation();
  const navRef = useRef(null);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage?.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
      } catch {
        // Ignore storage errors in restricted environments
      }
      return next;
    });
  };

  const ownedLessons = useMemo(
    () =>
      isApiMode()
        ? lessons
        : lessons.filter((lesson) => user?.id && lesson.learnerId === user.id),
    [lessons, user]
  );

  const wallet = wallets?.[user?.id];
  const balance = isApiMode()
    ? wallet?.availableBalance == null
      ? 'Chưa tải được số dư'
      : BigInt(wallet.availableBalance).toLocaleString('vi-VN')
    : (wallet?.availableBalance || 0).toLocaleString('vi-VN');

  const savedTutors = tutors.filter((tutor) => saved.includes(tutor.id));
  const liveBookmarks = isApiMode();
  const bookmarkCount = liveBookmarks ? savedOfferings.length : savedTutors.length;
  const bookmarkPage = listMeta?.saved;
  const removeBookmark = async (offeringId) => {
    if (savingBookmark) return;
    setSavingBookmark(true);
    setBookmarkError(null);
    try {
      const result = await setSaved(ids => ids.filter(id => id !== offeringId));
      if (result?.ok === false) setBookmarkError(result);
    } finally { setSavingBookmark(false); }
  };
  const recentRequests = isApiMode() ? dashboardRecentRequests : requests.slice(-3).reverse();
  const pendingRequestsCount = (isApiMode() ? recentRequests : requests).filter((r) => r.status === 'pending').length;
  const confirmed = requests.filter(
    (request) => request.status === 'accepted' && !request.completed
  );
  const displayName = user?.fullName || user?.username || 'bạn';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join('');

  const { pillStyle, pillAnimate, handleNavKeyDown } = useSidebarMotion({
    role: 'learner',
    navRef,
    activeKey: location.pathname,
    collapsed: sidebarCollapsed,
  });

  const emailVerified = Boolean(user?.verified?.email ?? user?.emailVerified);
  const phoneVerified = Boolean(user?.verified?.phone ?? user?.phoneVerified);
  const kycStatus =
    user?.identityVerificationStatus || user?.identityStatus || user?.kycStatus;
  const kycVerified = Boolean(user?.verified?.identity || kycStatus === 'verified');

  const suggestedClasses = useMemo(() => {
    if (isApiMode()) return dashboardSuggestions;
    const source = Array.isArray(tutorOfferings) && tutorOfferings.length
      ? tutorOfferings
      : Array.isArray(canonicalTutorOfferings)
        ? canonicalTutorOfferings
        : [];
    const approvedIds = new Set(
      (profiles || [])
        .filter((p) => (p.moderationStatus || 'approved') === 'approved')
        .map((p) => p.id),
    );
    return source
      .filter(
        (item) =>
          item.published !== false &&
          (item.moderationStatus || 'approved') === 'approved' &&
          (!approvedIds.size || approvedIds.has(item.tutorId)),
      )
      .slice(0, 3);
  }, [dashboardSuggestions, tutorOfferings, profiles]);

  const weeklyActivity = useMemo(
    () => buildWeeklyActivity(ownedLessons),
    [ownedLessons]
  );

  const upcomingLessons = useMemo(() => {
    return ownedLessons
      .filter(
        (lesson) =>
          ['confirmed', 'upcoming', 'in_progress'].includes(lesson.status) &&
          isFutureSession(lesson)
      )
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
      .slice(0, 4);
  }, [ownedLessons]);

  const activeClasses = useMemo(
    () => buildActiveClasses(ownedLessons, confirmed, tutors, classPosts, user?.id),
    [ownedLessons, confirmed, tutors, classPosts, user?.id]
  );
  const visibleCompleted = activeClasses.reduce((total, item) => total + item.completed, 0);

  const calendarCells = useMemo(
    () => buildMonthCalendar(calendarMonth, ownedLessons),
    [calendarMonth, ownedLessons]
  );

  const attentionItems = useMemo(() => {
    const todayKey = localDateKey(new Date());
    const items = [];
    for (const lesson of ownedLessons) {
      if (lesson.status === 'cancelled' || lesson.status === 'completed') continue;
      const hasSubmittedHw =
        (Array.isArray(lesson.submissions) && lesson.submissions.length > 0) ||
        (Array.isArray(lesson.homeworkList) &&
          lesson.homeworkList.some(
            (hw) => Array.isArray(hw.submissions) && hw.submissions.length > 0,
          ));
      const isFutureDate = lesson.date ? lesson.date >= todayKey : true;
      if (Array.isArray(lesson.homeworkList) && lesson.homeworkList.length > 0 && !hasSubmittedHw) {
        items.push({
          id: `hw-${lesson.id}`,
          sortKey: lesson.date || '9999-12-31',
          title: `Bài tập: ${lesson.subject || 'Buổi học'}`,
          meta: lesson.date ? shortDate(lesson.date) : 'Cần nộp bài',
          badge: isFutureDate ? 'Bài tập' : 'Cần nộp bài',
          tone: 'purple',
          to: resolveLearnerClassUrl(lesson, classPosts, user?.id),
        });
      } else if (['confirmed', 'upcoming'].includes(lesson.status) && isFutureSession(lesson)) {
        items.push({
          id: `up-${lesson.id}`,
          sortKey: lesson.date || '9999-12-31',
          title: `Chuẩn bị: ${lesson.subject || 'Buổi học'}`,
          meta: `${shortDate(lesson.date)} · ${timeLabel(lesson.start)}`,
          badge: 'Sắp diễn ra',
          tone: 'lime',
          to: resolveLearnerClassUrl(lesson, classPosts, user?.id),
        });
      }
    }
    for (const req of requests) {
      if (req.status === 'pending' || req.status === 'accepted') {
        items.push({
          id: `req-${req.id}`,
          sortKey: '9999-12-30',
          title: `Yêu cầu: ${req.subject}`,
          meta: req.schedule || 'Đang xử lý',
          badge: req.status === 'accepted' ? 'Đã xác nhận' : 'Chờ phản hồi',
          tone: 'sun',
          to: '/learner/my-classes',
        });
      }
    }
    return items.sort((a, b) => a.sortKey.localeCompare(b.sortKey)).slice(0, 4);
  }, [ownedLessons, requests, classPosts, user?.id]);

  const monthTitle = calendarMonth.toLocaleDateString('vi-VN', {
    month: 'long',
    year: 'numeric',
  });

  const navItems = [
    ...SIDEBAR_LINKS,
    ...(isApiMode()
      ? [{ label: 'Bảo mật tài khoản', to: '/account/security', icon: ShieldCheck }]
      : []),
    { label: 'Trợ giúp', to: '/help', icon: HelpCircle },
  ];

  return (
    <div className="public-page public-page--learner learner-search-page learner-dashboard-page learner-stitch density-comfortable bento-dashboard-root">
      <a className="skip-link" href="#main-content">
        Chuyển đến nội dung chính
      </a>

      {/* Mobile/Tablet Backdrop */}
      {sidebarOpen && (
        <div
          className="bento-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className={`bento-shell${sidebarCollapsed ? ' has-collapsed-sidebar' : ''}`}>
        {/* Left Sidebar */}
        <aside
          id="bento-learner-sidebar"
          className={`bento-sidebar${sidebarOpen ? ' is-open' : ''}${
            sidebarCollapsed ? ' is-collapsed' : ''
          }`}
          aria-label="Điều hướng học viên"
        >
          <div className="bento-sidebar__brand-row">
            <Link className="bento-brand" to="/" aria-label="TutorNearMe — trang chủ">
              <span className="bento-brand__mark" aria-hidden="true">TN</span>
              <span className="bento-brand__word u417-lb">TutorNearMe</span>
            </Link>
            <button
              type="button"
              className="bento-sidebar__close"
              aria-label="Đóng menu điều hướng"
              onClick={() => setSidebarOpen(false)}
            >
              <X size={20} />
            </button>
          </div>

          <nav
            className="bento-sidebar__nav u417-nav"
            ref={navRef}
            onKeyDown={handleNavKeyDown}
            aria-label="Menu điều hướng học viên"
          >
            <span
              className={`u417-pl${!pillAnimate ? ' is-instant' : ''}`}
              style={pillStyle}
              aria-hidden="true"
            />
            {navItems.map(({ label, to, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/learner/dashboard'}
                title={label}
                aria-label={label}
                className={({ isActive }) =>
                  `bento-nav-link ${
                    isActive || (to === '/learner/my-classes' && location.pathname.startsWith('/requests'))
                      ? 'is-active'
                      : ''
                  }`
                }
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={18} aria-hidden="true" />
                <span className="u417-lb">{label}</span>
                {to === '/learner/my-classes' && pendingRequestsCount > 0 && (
                  <span className="u417-bd" aria-hidden="true">
                    {pendingRequestsCount}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="bento-sidebar__cta">
            <span className="bento-sidebar__cta-kicker">Cần gia sư nhanh?</span>
            <strong>Đăng tin tìm lớp phù hợp</strong>
            <p>Nhận đề xuất từ gia sư đã xác minh quanh khu vực của bạn.</p>
            <Link
              to="/learner/post-class"
              className="bento-sidebar__cta-btn"
              title="Đăng tin tìm lớp"
              aria-label="Đăng tin tìm lớp"
              onClick={() => setSidebarOpen(false)}
            >
              <Plus size={16} aria-hidden="true" />
              <span className="u417-lb">Đăng tin tìm lớp</span>
            </Link>
          </div>

          <button
            type="button"
            className="bento-sidebar__logout learner-logout"
            onClick={logout}
            aria-label="Đăng xuất"
            title="Đăng xuất"
          >
            <LogOut size={16} aria-hidden="true" />
            <span className="u417-lb">Đăng xuất</span>
          </button>

          <button
            type="button"
            className="u417-tg bento-sidebar__collapse-btn"
            onClick={toggleSidebarCollapse}
            aria-controls="bento-learner-sidebar"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            title={sidebarCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
          >
            <ChevronLeft size={13} aria-hidden="true" />
          </button>
        </aside>

        {/* Main Workspace + Right Rail */}
        <main id="main-content" className="bento-content-wrap">
          {/* Top Greeting & Actions Bar */}
          <header className="bento-topbar">
            <div className="bento-topbar__left">
              <button
                type="button"
                className="bento-menu-trigger"
                aria-label="Mở menu điều hướng"
                aria-expanded={sidebarOpen}
                aria-controls="bento-learner-sidebar"
                onClick={() => setSidebarOpen(true)}
              >
                <Menu size={20} />
              </button>
              <div className="bento-greeting">
                <h1>Bảng học tập · {displayName}</h1>
                <div className="bento-greeting__meta">
                  <span>
                    @{user?.username} · {user?.accountType === 'parent' ? 'Phụ huynh' : 'Người học'}
                  </span>
                </div>
              </div>
            </div>

            <div className="bento-topbar__right">
              <div className="bento-topbar__actions">
                <Link className="stitch-post-link" to="/learner/post-class">
                  <Plus size={16} aria-hidden="true" /> Đăng tin tìm lớp
                </Link>
                <ThemeHeaderToggle compact />
                <NotificationBell />
                <UserAvatarMenu
                  role="learner"
                  user={user}
                  displayName={displayName}
                  initials={initials}
                  tone="coral"
                  onLogout={logout}
                  triggerClassName="bento-avatar-btn learner-account"
                />
              </div>
            </div>
          </header>

          <div className="bento-grid-layout">
            {/* Center 2-Column Bento Main Area */}
            <div className="bento-main-col">
              {/* Compact Bento KPI Strip */}
              <div className="learner-dashboard-stats bento-kpi-strip" aria-label="Chỉ số học tập nhanh">
                <Link to="/learner/schedule" className="bento-kpi-pill">
                  <TNMIcon name="my_classes" size={32} decorative />
                  <div>
                    <strong>{visibleCompleted}</strong>
                    <span>Buổi hoàn tất trong lớp đang hiển thị</span>
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <Link to="/learner/my-classes" className="bento-kpi-pill">
                  <TNMIcon name="schedule" size={32} decorative />
                  <div>
                    <strong>{activeClasses.length}</strong>
                    <span>Lớp đã chốt đang hiển thị</span>
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
                <a href="#saved-tutors" className="bento-kpi-pill">
                  <TNMIcon name="favorite" size={32} decorative />
                  <div>
                    <strong>{bookmarkCount}</strong>
                    <span>{liveBookmarks ? 'Gói dạy đã lưu đang hiển thị' : 'Gia sư đã lưu'}</span>
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                </a>
                <Link to="/learner/wallet" className="bento-kpi-pill">
                  <TNMIcon name="wallet_balance" size={32} decorative />
                  <div>
                    <strong>{balance}đ</strong>
                    <span>Số dư ví</span>
                  </div>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>

              {/* Row 1: Lớp học gợi ý */}
              <section className="bento-section" aria-labelledby="suggested-classes-title">
                <div className="bento-section__head">
                  <div>
                    <span className="bento-kicker">Khám phá lớp học</span>
                    <h2 id="suggested-classes-title">Lớp học gợi ý</h2>
                  </div>
                  <Link to="/learner/search" className="bento-link-all">
                    Xem tất cả <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>

                {dashboardSuggestionError && (
                  <p role="status">Không tải được lớp gợi ý. {dashboardSuggestionError.requestId}</p>
                )}
                {!dashboardSuggestionError && !suggestedClasses.length && (
                  <p>Chưa có lớp gợi ý.</p>
                )}
                <div className="bento-suggested-grid">
                  {suggestedClasses.map((item) => (
                    <Link
                      key={item.id}
                      to={`/tutors/${item.tutorId}?offering=${encodeURIComponent(item.id)}`}
                      className="bento-class-card"
                    >
                      <div className="bento-class-card__top">
                        <div className="bento-class-card__icon">
                          <TNMIcon
                            name={subjectIconName(item.subject)}
                            size={40}
                            decorative
                          />
                        </div>
                        {item.rating != null && <span className="bento-rating-pill">
                          <Star size={13} fill="#FEDA75" color="#d97706" aria-hidden="true" />
                          <strong>{item.rating}</strong>
                          <small>({item.reviews})</small>
                        </span>}
                      </div>

                      <h3 className="bento-class-card__title">{item.title || item.classTitle}</h3>

                      <div className="bento-class-card__meta">
                        <span className="bento-subject-pill">{item.subject}</span>
                        <span className="bento-price-tag">
                          {tutorMoney(item.feePerSessionMinor ?? item.price)} / buổi
                        </span>
                      </div>

                      <div className="bento-class-card__footer">
                        <span>{item.name || item.tutorName}</span>
                        <span className="bento-format-dot">{item.formats?.join(' · ') || item.format}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>

              {/* Row 2: 2 Columns - Hoạt động học tập & Lịch học sắp tới */}
              <div className="bento-row-two">
                {/* Left: Hoạt động học tập */}
                <section className="bento-card" aria-labelledby="activity-chart-title">
                  <div className="bento-section__head">
                    <div>
                      <span className="bento-kicker">Tuần này</span>
                      <h2 id="activity-chart-title">Hoạt động học tập</h2>
                    </div>
                    <span className="bento-stat-pill bento-stat-pill--lime">
                      {weeklyActivity.completedWeek}/{weeklyActivity.totalWeek} buổi
                    </span>
                  </div>

                  <div className="bento-bar-chart" role="img" aria-label="Biểu đồ hoạt động học tập từ Thứ 2 đến Chủ nhật">
                    {weeklyActivity.days.map((day) => (
                      <div key={day.key} className="bento-bar-col">
                        <span className="bento-bar-col__value">
                          {day.total > 0 ? day.total : ''}
                        </span>
                        <div className="bento-bar-col__track">
                          <div
                            className={`bento-bar-col__fill ${
                              day.isToday
                                ? 'is-today'
                                : day.completed > 0
                                ? 'is-completed'
                                : day.total > 0
                                ? 'is-scheduled'
                                : 'is-empty'
                            }`}
                            style={{ height: `${day.heightPct}%` }}
                          />
                        </div>
                        <span className={`bento-bar-col__label ${day.isToday ? 'is-today' : ''}`}>
                          {day.label}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="bento-chart-legend">
                    <span><i className="dot dot--lime" /> Đã hoàn tất / Hôm nay</span>
                    <span><i className="dot dot--coral" /> Đã lên lịch</span>
                  </div>
                </section>

                {/* Right: Lịch học sắp tới */}
                <section className="bento-card" aria-labelledby="upcoming-lessons-title">
                  <div className="bento-section__head">
                    <div>
                      <span className="bento-kicker">Lịch trình</span>
                      <h2 id="upcoming-lessons-title">Lịch học sắp tới</h2>
                    </div>
                    <Link to="/learner/schedule" className="bento-link-all">
                      Thời khóa biểu <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </div>

                  {upcomingLessons.length > 0 ? (
                    <div className="bento-upcoming-list">
                      {upcomingLessons.map((lesson) => {
                        const mode = formatModePill(lesson.format);
                        const tutor = tutors.find((t) => t.id === lesson.tutorId);
                        return (
                          <Link
                            key={lesson.id}
                            to={resolveLearnerClassUrl(lesson, classPosts, user?.id)}
                            className="bento-upcoming-item"
                          >
                            <div className="bento-upcoming-item__icon">
                              <TNMIcon
                                name={subjectIconName(lesson.subject)}
                                size={36}
                                decorative
                              />
                            </div>
                            <div className="bento-upcoming-item__body">
                              <strong>{lesson.subject || 'Buổi học'}</strong>
                              <span>
                                <Clock size={12} aria-hidden="true" />
                                {shortDate(lesson.date)} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                              </span>
                              {tutor && <small>GS. {tutor.name}</small>}
                            </div>
                            <span className={`bento-mode-tag is-${mode.tone}`}>
                              {mode.label}
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  ) : confirmed.length > 0 ? (
                    <div className="bento-upcoming-list">
                      {confirmed.slice(0, 3).map((req) => {
                        const tutor = tutors.find((t) => t.id === req.tutorId);
                        return (
                          <Link
                            key={req.id}
                            to={`/requests/${req.id}`}
                            className="bento-upcoming-item"
                          >
                            <div className="bento-upcoming-item__icon">
                              <TNMIcon
                                name={subjectIconName(req.subject)}
                                size={36}
                                decorative
                              />
                            </div>
                            <div className="bento-upcoming-item__body">
                              <strong>{req.subject}</strong>
                              <span>{req.schedule}</span>
                              <small>{tutor?.name || 'Gia sư đã xác nhận'}</small>
                            </div>
                            <span className="bento-mode-tag is-coral">Đã chốt</span>
                          </Link>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="bento-empty-compact">
                      <TNMIcon name="schedule" size={44} decorative />
                      <p>Chưa có buổi học sắp tới.</p>
                      <Link to="/learner/search" className="bento-link-all">
                        Tìm lớp ngay <ArrowRight size={14} />
                      </Link>
                    </div>
                  )}
                </section>
              </div>

              {/* Row 3: Lớp bạn đang theo học */}
              <section className="bento-card" aria-labelledby="active-classes-title">
                <div className="bento-section__head">
                  <div>
                    <span className="bento-kicker">Tiến độ học tập</span>
                    <h2 id="active-classes-title">Lớp bạn đang theo học</h2>
                  </div>
                  <Link
                    to="/learner/post-class"
                    className="bento-plus-btn"
                    aria-label="Đăng tin tìm lớp mới"
                    title="Đăng tin tìm lớp mới"
                  >
                    <Plus size={18} aria-hidden="true" />
                    <span>Đăng tin</span>
                  </Link>
                </div>

                {activeClasses.length > 0 ? (
                  <div className="bento-active-classes-grid">
                    {activeClasses.map((cls) => (
                      <Link key={cls.key} to={cls.to} className="bento-active-class-card">
                        <div className="bento-active-class-card__info">
                          <span className="bento-subject-pill">{cls.subject}</span>
                          <h3>{cls.tutorName}</h3>
                          <p>
                            {cls.scheduleText
                              ? cls.scheduleText
                              : `${cls.completed}/${cls.total} buổi đã hoàn thành`}
                          </p>
                        </div>
                        <CompletionRing percent={cls.percent} />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="bento-empty-compact">
                    <TNMIcon name="empty_classes" size={48} decorative />
                    <p>Bạn chưa tham gia lớp học nào. Hãy tìm gia sư hoặc đăng tin tìm lớp.</p>
                    <Link to="/learner/my-classes" className="bento-link-all">
                      Quản lý lớp của tôi <ArrowRight size={14} />
                    </Link>
                  </div>
                )}
              </section>

              {/* Row 4: Preserved Saved Tutors, Recent Requests & Support */}
              <div className="bento-row-two">
                <section className="bento-card" id="saved-tutors" aria-labelledby="saved-tutors-title">
                  <div className="bento-section__head">
                    <div>
                      <span className="bento-kicker">Danh sách quan tâm</span>
                      <h2 id="saved-tutors-title">
                        {liveBookmarks ? 'Gói dạy đã lưu' : 'Gia sư đã lưu'} <span className="bento-count-chip">{bookmarkCount}</span>
                      </h2>
                    </div>
                    <Link to="/learner/search" className="bento-link-all">
                      Khám phá <ArrowRight size={14} />
                    </Link>
                  </div>

                  {liveBookmarks ? <>
                    {loading && !savedOfferings.length && <p role="status">Đang tải gói dạy đã lưu…</p>}
                    {savedOfferingSourceError && <p role="status">Không tải được gói dạy đã lưu.
                      {savedOfferingSourceError.requestId && <> Mã yêu cầu {savedOfferingSourceError.requestId}.</>}
                    </p>}
                    {bookmarkError && <p role="status">Chưa bỏ lưu được gói dạy.
                      {bookmarkError.requestId && <> Mã yêu cầu {bookmarkError.requestId}.</>}
                    </p>}
                    <div className="bento-saved-list">
                      {savedOfferings.map(offering => <article key={offering.offeringId} className="bento-saved-item">
                        <Avatar name={offering.displayName} size="sm" />
                        <div className="bento-saved-item__body">
                          <Link to={`/tutors/${encodeURIComponent(offering.tutorId)}?offering=${encodeURIComponent(offering.offeringId)}`}>
                            <strong>{offering.title}</strong>
                          </Link>
                          <p>{offering.displayName} · {offering.discipline.name}</p>
                          <small>{BigInt(offering.feePerSessionMinor).toLocaleString('vi-VN')} đ/buổi</small>
                        </div>
                        <button type="button" className="bento-unsave-btn" aria-label={`Bỏ lưu ${offering.title}`}
                          disabled={savingBookmark} onClick={() => removeBookmark(offering.offeringId)}>
                          <BookOpen size={16} aria-hidden="true" />
                        </button>
                      </article>)}
                    </div>
                    {!loading && !savedOfferingSourceError && !bookmarkCount && <p>Chưa có gói dạy đã lưu.</p>}
                    {(bookmarkPage?.hasMore || bookmarkPage?.page > 1) && <ApiPagination resource="saved" label="Phân trang gói dạy đã lưu" />}
                  </> : savedTutors.length > 0 ? (
                    <div className="bento-saved-list">
                      {savedTutors.map((tutor) => (
                        <article key={tutor.id} className="bento-saved-item">
                          <Avatar initials={tutor.initials} name={tutor.name} tone={tutor.avatarTone} size="sm" />
                          <div className="bento-saved-item__body">
                            <Link to={`/tutors/${tutor.id}`}>
                              <strong>{tutor.name}</strong>
                            </Link>
                            <p>{tutor.subjects.join(' · ')}</p>
                            <small>
                              <MapPin size={12} aria-hidden="true" />
                              {tutor.location} · {tutor.price?.toLocaleString('vi-VN') || 'Chưa có giá'}đ/buổi
                            </small>
                          </div>
                          <button
                            type="button"
                            className="bento-unsave-btn"
                            aria-label={`Bỏ lưu ${tutor.name}`}
                            onClick={() => setSaved(saved.filter((id) => id !== tutor.id))}
                          >
                            <BookOpen size={16} aria-hidden="true" />
                          </button>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="bento-empty-compact">
                      <TNMIcon name="favorite" size={44} decorative />
                      <p>Nhấn nút lưu trên thẻ gia sư để lưu lại và so sánh.</p>
                    </div>
                  )}
                </section>

                <section className="bento-card" id="learning-requests" aria-labelledby="requests-title">
                  <div className="bento-section__head">
                    <div>
                      <span className="bento-kicker">Kết nối &amp; hỗ trợ</span>
                      <h2 id="requests-title">Yêu cầu học gần đây</h2>
                    </div>
                    <Link to="/requests" className="bento-link-all">
                      Tất cả <ArrowRight size={14} />
                    </Link>
                  </div>

                  {dashboardRecentRequestError ? (
                    <p role="status">Không tải được yêu cầu gần đây. {dashboardRecentRequestError.requestId}</p>
                  ) : recentRequests.length > 0 ? (
                    <div className="bento-request-list">
                      {recentRequests.map((request) => {
                          const tutor = tutors.find((item) => item.id === request.tutorId);
                          return (
                            <Link key={request.id} to={`/requests/${request.id}`} className="bento-request-item">
                              <div>
                                <strong>{request.subject}</strong>
                                <p>{tutor?.name || request.tutorName || 'Gia sư'} · {request.goal}</p>
                              </div>
                              <Badge tone={requestTone(request)}>{requestLabel(request)}</Badge>
                            </Link>
                          );
                        })}
                    </div>
                  ) : (
                    <div className="bento-empty-compact">
                      <TNMIcon name="empty_classes" size={44} decorative />
                      <p>Chưa có yêu cầu học nào được gửi.</p>
                    </div>
                  )}

                  <div className="bento-support-strip">
                    <Link to="/appeals" className="bento-support-btn">
                      <ShieldCheck size={15} aria-hidden="true" />
                      Khiếu nại & Sự cố
                    </Link>
                    <Link to="/help" className="bento-support-link">
                      Trung tâm trợ giúp <ArrowRight size={14} />
                    </Link>
                  </div>
                </section>
              </div>
            </div>

            {/* Right Utility Rail (~320px) */}
            <aside className="bento-right-rail" aria-label="Tiện ích học viên">
              {/* Wallet & Account Summary Card */}
              <section className="bento-wallet-dark" id="account-profile-rail">
                <div className="bento-wallet-dark__head">
                  <div>
                    <span className="bento-wallet-dark__kicker">Ví học phí &amp; tài khoản</span>
                    <h2>Số dư khả dụng</h2>
                  </div>
                  <span className="bento-wallet-dark__icon" aria-hidden="true">
                    <Wallet size={20} />
                  </span>
                </div>

                <div className="bento-wallet-dark__balance">
                  <strong>{balance}đ</strong>
                  <span>{isApiMode() ? 'Số dư ví tài khoản' : 'Số dư khả dụng'}</span>
                </div>

                <div className="bento-wallet-dark__actions">
                  <Link to="/learner/wallet" className="bento-wallet-dark__btn">
                    Quản lý ví <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    disabled
                    className="bento-wallet-dark__lock"
                    title="Liên kết ngân hàng đang chờ API bảo mật"
                  >
                    <Lock size={14} aria-hidden="true" /> Chờ API ngân hàng
                  </button>
                </div>

                <div className="bento-wallet-dark__profile-summary">
                  <div className="bento-verify-summary" aria-label="Trạng thái xác minh tài khoản">
                    <span className={`bento-verify-chip ${emailVerified ? 'is-ok' : ''}`}>
                      {emailVerified ? 'Email đã xác minh' : 'Email chưa xác minh'}
                    </span>
                    <span className={`bento-verify-chip ${phoneVerified ? 'is-ok' : ''}`}>
                      {phoneVerified ? 'SĐT đã xác minh' : 'SĐT chưa xác minh'}
                    </span>
                    <span
                      data-testid="dashboard-kyc-verification-status"
                      className={`bento-verify-chip ${kycVerified ? 'is-ok' : ''}`}
                    >
                      {kycVerified ? 'KYC đã xác minh' : 'KYC chưa xác minh'}
                    </span>
                  </div>

                  <Link to="/learner/profile" className="bento-wallet-dark__profile-link">
                    <UserRound size={15} aria-hidden="true" />
                    Hồ sơ cá nhân &amp; Xác minh KYC
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              </section>

              {/* Mini Month Calendar */}
              <section className="bento-card bento-calendar-card" aria-labelledby="mini-cal-title">
                <div className="bento-calendar-card__head">
                  <div>
                    <span className="bento-kicker">Lịch tháng</span>
                    <h2 id="mini-cal-title">{monthTitle}</h2>
                  </div>
                  <div className="bento-calendar-nav">
                    <button
                      type="button"
                      aria-label="Tháng trước"
                      onClick={() =>
                        setCalendarMonth(
                          (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                        )
                      }
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="Tháng sau"
                      onClick={() =>
                        setCalendarMonth(
                          (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                        )
                      }
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>

                <div className="bento-calendar-weekdays" aria-hidden="true">
                  {WEEK_LABELS.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>

                <div className="bento-calendar-grid">
                  {calendarCells.map((cell) =>
                    cell.empty ? (
                      <span key={cell.key} className="bento-cal-cell is-empty" />
                    ) : (
                      <Link
                        key={cell.key}
                        to="/learner/schedule"
                        className={`bento-cal-cell ${cell.isToday ? 'is-today' : ''} ${
                          cell.hasLesson ? 'has-lesson' : ''
                        }`}
                        aria-label={`Ngày ${cell.day}${cell.hasLesson ? ', có lịch học' : ''}`}
                      >
                        <span>{cell.day}</span>
                        {cell.hasLesson && <i className="bento-cal-dot" aria-hidden="true" />}
                      </Link>
                    )
                  )}
                </div>

                <Link to="/learner/schedule" className="bento-link-all bento-calendar-footer">
                  Mở thời khóa biểu <ArrowRight size={14} />
                </Link>
              </section>

              {/* Buổi học & Bài tập cần chú ý */}
              <section className="bento-card" aria-labelledby="attention-list-title">
                <div className="bento-section__head">
                  <div>
                    <span className="bento-kicker">Nhắc nhở</span>
                    <h2 id="attention-list-title">Buổi học &amp; Bài tập cần chú ý</h2>
                  </div>
                </div>

                {attentionItems.length > 0 ? (
                  <div className="bento-attention-list">
                    {attentionItems.map((item) => (
                      <Link key={item.id} to={item.to} className="bento-attention-item">
                        <div className="bento-attention-item__body">
                          <strong>{item.title}</strong>
                          <small>{item.meta}</small>
                        </div>
                        <span className={`bento-accent-badge is-${item.tone}`}>
                          {item.badge}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="bento-empty-compact">
                    <Sparkles size={24} color="#58CC02" aria-hidden="true" />
                    <p>Mọi buổi học và bài tập đều đang đúng tiến độ.</p>
                    <Link to="/learner/my-classes" className="bento-link-all">
                      Xem lớp của tôi <ArrowRight size={14} />
                    </Link>
                  </div>
                )}
              </section>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}

function CompletionRing({ percent }) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="bento-ring" aria-label={`Hoàn thành ${clamped}%`}>
      <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
        <circle
          cx="26"
          cy="26"
          r={radius}
          fill="none"
          stroke="var(--accent-lime-bg, #eefce3)"
          strokeWidth="5"
        />
        <circle
          cx="26"
          cy="26"
          r={radius}
          fill="none"
          stroke="#58CC02"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform="rotate(-90 26 26)"
        />
      </svg>
      <span>{clamped}%</span>
    </div>
  );
}
