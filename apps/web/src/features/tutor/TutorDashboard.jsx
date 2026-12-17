import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Compass,
  Gift,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  TrendingUp,
  Trophy,
  UserCheck,
  Wallet,
} from 'lucide-react';
import SchedulingStatus from '../scheduling/SchedulingStatus.jsx';
import { useTutorProfile, useTutorIncome } from '../domain/DemoDomainContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import Button from '../../components/Button.jsx';
import Avatar from '../../components/Avatar.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import UserAvatarMenu from '../../components/UserAvatarMenu.jsx';
import useSidebarMotion from '../../components/useSidebarMotion.js';
import { ThemeHeaderToggle } from '../theme/ThemeContext.jsx';
import { formatFee } from '../../data/tutorClassSearch.js';
import { selectFourWeekCourses } from '../domain/demoDomain.js';
import { resolveClassLifecycleMeta, sessionStatusMeta } from '../domain/statusMetadata.js';
import { generateFourWeekCourseLessons } from '../../data/canonicalDemoData.js';
import { tutorIncomeTier } from '../learner/workspaceMetrics.js';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import { timeLabel } from '../../data/tutorSchedule.js';
import { isApiMode } from '../../api/mode.js';
import { tutorMoney } from '../../api/tutor.js';
import { financialHundredths } from '../../api/payments.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import TutorSidebar from './TutorSidebar.jsx';
import TutorOnboarding, { onboardingSteps } from './TutorOnboarding.jsx';
import TutorFooter from './TutorFooter.jsx';
import './tutor-stitch.css';
import './tutor-profile-stitch.css';

const SIDEBAR_COLLAPSE_KEY = 'tnm.tutor.sidebarCollapsed';
const SIDEBAR_TOGGLE_EVENT = 'tnm:tutor-sidebar-toggle';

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

function preferredDaysLabel(schedule = '') {
  return schedule.replace(/\s*\([^)]*\)\s*$/, '').trim() || 'Chưa có';
}

function toBigIntSafe(value) {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return BigInt(Math.round(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return BigInt(value.trim());
  return 0n;
}

function DashboardRequests({ requests, onDecision, pending, scheduling }) {
  return (
    <section className="tutor-3col-card" aria-labelledby="requests-title">
      <div className="tutor-3col-card__head">
        <div className="tutor-3col-card__title-group">
          <div className="tutor-3col-icon-pill tutor-3col-icon-pill--coral">
            <TNMIcon name="applications" size={22} />
          </div>
          <div>
            <h2 id="requests-title" className="tutor-3col-card__title">
              Yêu cầu học mới ({pending})
            </h2>
            <p className="tutor-3col-card__desc">Phụ huynh đang chờ bạn phản hồi lịch học</p>
          </div>
        </div>
        <Link to="/tutor/requests" className="tutor-3col-link">
          Xem tất cả <ArrowRight size={14} />
        </Link>
      </div>

      <div className="tutor-3col-requests-list">
        {requests.map((request) => (
          <article key={request.id} className="reference-request tutor-3col-request-item">
            <div className="tutor-3col-request-item__top">
              <div>
                <span className="tutor-3col-badge tutor-3col-badge--coral">{request.subject}</span>
                <h3>{request.learner || 'Người học chưa cập nhật tên'}</h3>
              </div>
              <strong className="tutor-3col-request-item__fee">
                {isApiMode()
                  ? `${tutorMoney(request.feePerSessionMinor)} / buổi`
                  : Number.isFinite(request.sessionFee)
                  ? `${request.sessionFee.toLocaleString('vi-VN')}đ / buổi`
                  : 'Chưa có mức phí'}
              </strong>
            </div>

            <div className="tutor-3col-request-item__meta">
              <p><strong>Mong muốn:</strong> {request.note || 'Chưa có ghi chú'}</p>
              <p><strong>Lịch học:</strong> {preferredDaysLabel(request.schedule)}</p>
            </div>

            <div className="tutor-3col-request-item__foot">
              <span className="tutor-3col-request-item__time">
                {request.parent ? `${request.parent} • ` : ''}{request.received}
              </span>

              <div className="tutor-3col-request-item__actions">
                <Link className="tutor-stitch-btn tutor-stitch-btn--white tutor-3col-btn-sm" to={`/tutor/requests/${request.id}`}>
                  Xem chi tiết
                </Link>

                {request.status === 'pending' ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onDecision(request.id, 'rejected')}
                      style={{ borderRadius: 'var(--radius-full)' }}
                    >
                      Từ chối
                    </Button>
                    <Button
                      size="sm"
                      disabled={scheduling?.requestId === request.id || (isApiMode() && !['reserved', 'bound'].includes(request.funding?.fundingStatus))}
                      title={isApiMode() && request.funding?.fundingStatus !== 'reserved' ? 'Người học cần giữ toàn bộ học phí trước khi gia sư nhận.' : undefined}
                      onClick={() => onDecision(request.id, 'accepted')}
                      style={{ borderRadius: 'var(--radius-full)' }}
                    >
                      Chấp nhận
                    </Button>
                  </>
                ) : (
                  <span
                    className={`tutor-stitch-badge ${request.status === 'accepted' ? 'tutor-stitch-badge--success flow-success' : 'tutor-stitch-badge--danger flow-error'}`}
                    role="status"
                  >
                    {request.status === 'accepted' ? 'Đã nhận' : 'Đã từ chối'}
                  </span>
                )}
              </div>
            </div>
          </article>
        ))}

        {!requests.length && (
          <div className="tutor-3col-empty">
            <TNMIcon name="no_applications" size={44} />
            <p>Bạn đã phản hồi tất cả yêu cầu học mới.</p>
          </div>
        )}
      </div>
    </section>
  );
}

export default function TutorDashboard() {
  const [profile] = useTutorProfile();
  const income = useTutorIncome(undefined, { afterPlatformFee: true });
  const { user, logout } = useDemoAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const navRef = useRef(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed);
  const { pillStyle, pillAnimate, handleNavKeyDown } = useSidebarMotion({
    role: 'tutor',
    navRef,
    activeKey: location.pathname,
    collapsed: sidebarCollapsed,
  });

  useEffect(() => {
    const handleSync = (event) => {
      if (typeof event?.detail?.collapsed === 'boolean') {
        setSidebarCollapsed(event.detail.collapsed);
      } else {
        setSidebarCollapsed(readInitialSidebarCollapsed());
      }
    };
    const handleStorage = (event) => {
      if (event.key === SIDEBAR_COLLAPSE_KEY) {
        setSidebarCollapsed(event.newValue === 'true');
      }
    };
    window.addEventListener(SIDEBAR_TOGGLE_EVENT, handleSync);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SIDEBAR_TOGGLE_EVENT, handleSync);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const toggleSidebarCollapse = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try {
      window.localStorage?.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
    } catch {
      // Ignore storage errors in restricted environments
    }
    try {
      window.dispatchEvent(
        new CustomEvent(SIDEBAR_TOGGLE_EVENT, { detail: { collapsed: next } }),
      );
    } catch {
      // Ignore event errors
    }
  };

  const domain = useTutorWorkspace();
  const {
    requests: allRequests,
    lessons = [],
    availability = [],
    profiles = [],
    tutorId,
    decide,
    wallets,
    escrowTransactions = [],
    incomeSummary,
  } = domain;

  const rawProfile = profiles.find((p) => p.id === tutorId);
  const tutorName = profile?.name || user?.fullName || 'Gia sư';
  const initials = tutorName
    .split(/\s+/)
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join('') || 'GB';

  const requests = allRequests.filter((item) => item.status === 'pending').slice(0, 3);
  const [error, setError] = useState('');
  const [scheduling, setScheduling] = useState(null);

  const pending = isApiMode()
    ? incomeSummary?.stats?.pendingCount ?? 0
    : allRequests.filter((item) => item.status === 'pending').length;

  const activeWallet = wallets?.[user?.id] || {};
  const availableBal = toBigIntSafe(activeWallet.availableBalance ?? 0);
  const rawEscrow = toBigIntSafe(activeWallet.escrowBalance ?? 0);
  const derivedHeldEscrow = isApiMode() || rawEscrow > 0n
    ? rawEscrow
    : BigInt(
        (escrowTransactions || [])
          .filter(
            (tx) =>
              tx.status === 'held' &&
              (tx.tutorId === tutorId ||
                (user?.id && (tx.tutorId === user.id || tx.tutorAccountId === user.id))),
          )
          .reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0),
      );
  const escrowBal = derivedHeldEscrow;

  const activeLessonsCount = isApiMode()
    ? incomeSummary?.stats?.activeLessons ?? 0
    : lessons.filter((l) => ['confirmed', 'upcoming', 'scheduled', 'ongoing', 'in_progress', 'started'].includes(l.status)).length;
  const completedCount = isApiMode()
    ? incomeSummary?.stats?.completedLessons ?? 0
    : lessons.filter((l) => l.status === 'completed').length;
  const eligibleCount = isApiMode()
    ? incomeSummary?.stats?.eligibleLessons ?? 0
    : lessons.filter((l) => l.status !== 'cancelled').length;
  const rating = isApiMode() ? incomeSummary?.stats?.ratingAverage : profile?.rating;
  const ratingValue = Number.isFinite(rating) ? rating : '—';
  const completionRate = isApiMode()
    ? incomeSummary?.stats?.completionRate ?? null
    : eligibleCount
    ? Math.round((completedCount / eligibleCount) * 100)
    : null;
  const monthlyTotal = income?.currentMonth?.total ?? 0;
  const fallbackNow = new Date();
  const monthLabel = income?.currentMonth?.key
    ? `${income.currentMonth.key.slice(5)}/${income.currentMonth.key.slice(0, 4)}`
    : `${String(fallbackNow.getMonth() + 1).padStart(2, '0')}/${fallbackNow.getFullYear()}`;

  const todayFormatted = useMemo(() => {
    try {
      return new Date().toLocaleDateString('vi-VN', {
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return 'Hôm nay';
    }
  }, []);

  // Profile completion percentage
  const profileCompletion = useMemo(() => {
    const steps = onboardingSteps(rawProfile || profile, availability, {
      courses: domain?.fourWeekCourses,
      offerings: domain?.tutorOfferings,
    });
    const done = steps.filter((s) => s.done).length;
    return Math.round((done / steps.length) * 100);
  }, [rawProfile, profile, availability, domain?.fourWeekCourses, domain?.tutorOfferings]);

  // Upcoming 3 active lessons
  const upcomingLessons = useMemo(() => {
    const now = new Date();
    const sorted = [...lessons]
      .filter((l) =>
        ['confirmed', 'upcoming', 'scheduled', 'ongoing', 'in_progress', 'started'].includes(l.status),
      )
      .sort((a, b) => `${a.date}:${a.start}`.localeCompare(`${b.date}:${b.start}`));
    const future = sorted.filter((l) => new Date(l.endsAt || `${l.date}T23:59:59`) >= now);
    return (future.length ? future : sorted).slice(0, 3);
  }, [lessons]);

  const nextLesson = upcomingLessons[0] || null;

  // 4-week course lifecycle rows strictly scoped to current tutor (SSOT)
  const fourWeekCourses = useMemo(() => {
    const ownedCourses = isApiMode() ? [] : selectFourWeekCourses(domain, { tutorId });
    return ownedCourses.map((course) => {
      const derivedLessons = Array.isArray(course.lessons) && course.lessons.length
        ? course.lessons
        : generateFourWeekCourseLessons({
            courseId: course.id,
            subject: course.subject,
            weeklySlots: course.weeklySlots,
            connectedAt: course.connectedAt,
            completedCount: course.completedSessions || 0,
          });
      const totalSessions = Number(course.totalSessions || derivedLessons.length || 0);
      const completedSessions = Math.min(totalSessions, Number(course.completedSessions || 0));
      const pct = totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0;
      const rawPhase =
        course.courseStatus === 'completed' ||
        course.lifecyclePhase === 'completed' ||
        (totalSessions > 0 && completedSessions >= totalSessions)
          ? 'completed'
          : course.lifecyclePhase === 'upcoming' || completedSessions === 0
            ? 'upcoming'
            : 'active';
      const lifecycleMeta = resolveClassLifecycleMeta(
        {
          status: rawPhase === 'completed' ? 'closed' : 'matched',
          courseStatus: course.courseStatus,
          lifecyclePhase: rawPhase === 'active' ? 'ongoing' : course.lifecyclePhase,
          completedSessions,
          totalSessions,
        },
        null,
        derivedLessons,
      );
      const phase =
        rawPhase === 'completed'
          ? 'completed'
          : rawPhase === 'upcoming'
            ? 'upcoming'
            : 'active';
      const badgeLabel = lifecycleMeta.label;
      const badgeTone =
        phase === 'completed'
          ? 'tutor-3col-badge--purple'
          : phase === 'upcoming'
            ? 'tutor-3col-badge--sky'
            : 'tutor-3col-badge--lime';
      const slotSummary = (course.weeklySlots || [])
        .map((slot) => `${slot.dayLabel} (${slot.timeRange})`)
        .join(', ');
      const nextUnfinished = derivedLessons.find((l) => !['completed', 'cancelled'].includes(l.status));
      const nextSessionHint = phase === 'completed'
        ? `Hoàn tất ${totalSessions}/${totalSessions} buổi`
        : nextUnfinished?.date
          ? `Buổi ${completedSessions + 1}/${totalSessions} · ${nextUnfinished.date}`
          : course.firstSessionDayLabel
            ? `Bắt đầu ${course.firstSessionDayLabel}`
            : `Buổi ${completedSessions + 1}/${totalSessions}`;
      return {
        ...course,
        totalSessions,
        completedSessions,
        pct,
        phase,
        badgeLabel,
        badgeTone,
        slotSummary,
        nextSessionHint,
      };
    });
  }, [domain, tutorId]);

  // 6-month income bars colored with 3-tier flat thresholds (tutorIncomeTier)
  const monthlyIncomeBars = useMemo(() => {
    const rawMonths = Array.isArray(income?.months) && income.months.length > 0
      ? income.months.slice(-6)
      : Array.from({ length: 6 }, (_, index) => {
          const now = new Date();
          const d = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
          return {
            key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
            total: 0,
            lessonCount: 0,
          };
        });
    const maxTotal = Math.max(1, ...rawMonths.map((m) => Number(m.total ?? 0) || 0));
    return rawMonths.map((m) => {
      const amount = m.total ?? 0;
      const numericAmount = Number(amount) || 0;
      const hasAmount = typeof amount === 'bigint' ? amount > 0n : numericAmount > 0;
      const tier = hasAmount
        ? tutorIncomeTier(amount, { feePercent: isApiMode() ? 0 : (income?.feePercent ?? 10) })
        : null;
      const pct = hasAmount ? Math.max(18, Math.round((numericAmount / maxTotal) * 100)) : 8;
      const shortLabel = m.key && m.key.length >= 7 ? `${m.key.slice(5)}/${m.key.slice(2, 4)}` : '—';
      const fullMonthLabel = m.key && m.key.length >= 7 ? `${m.key.slice(5)}/${m.key.slice(0, 4)}` : '—';
      const compactVal = hasAmount
        ? numericAmount >= 1000000
          ? `${(numericAmount / 1000000).toFixed(2).replace(/\.?0+$/, '')}Tr`
          : `${Math.round(numericAmount / 1000)}k`
        : '0đ';
      return {
        key: m.key || shortLabel,
        label: shortLabel,
        fullMonthLabel,
        amount,
        hasAmount,
        tier,
        count: m.lessonCount ?? 0,
        pct,
        compactVal,
      };
    });
  }, [income]);

  // Tracked classes (prioritize active matched courses before completed history)
  const trackedClasses = useMemo(() => {
    const isActiveStatus = (s) =>
      ['ongoing', 'in_progress', 'started', 'confirmed', 'upcoming', 'scheduled'].includes(s);
    const prioritized = [...lessons]
      .filter((l) => l.status !== 'cancelled' && l.status !== 'pending')
      .sort((a, b) => {
        const aRank = isActiveStatus(a.status) ? 0 : 1;
        const bRank = isActiveStatus(b.status) ? 0 : 1;
        if (aRank !== bRank) return aRank - bRank;
        return `${b.date || ''}:${b.start || ''}`.localeCompare(`${a.date || ''}:${a.start || ''}`);
      });
    const seen = new Set();
    const list = [];
    for (const l of prioritized) {
      const key = l.courseId || l.classPostId || l.requestId || `${l.subject}-${l.learner}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(l);
      if (list.length >= 4) break;
    }
    return list;
  }, [lessons]);

  // Completion ring geometry
  const ringPct = completionRate === null ? 0 : Math.max(0, Math.min(100, completionRate));
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - ringPct / 100);

  // Profile avatar ring geometry
  const avatarRadius = 31;
  const avatarCircumference = 2 * Math.PI * avatarRadius;
  const avatarOffset = avatarCircumference * (1 - profileCompletion / 100);

  const showVerificationNotice =
    rawProfile && ((rawProfile.moderationStatus && rawProfile.moderationStatus !== 'approved') || rawProfile.verified === false);

  const handleLogout = async () => {
    const result = await logout();
    if (!isApiMode() || !result || result.ok || result.status === 401) {
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="tutor-stitch tutor-3col-page">
      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <TutorSidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          pendingCount={pending}
        />
      )}
      {sidebarOpen && (
        <button
          className="workspace-scrim"
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Đóng điều hướng"
        />
      )}

      <div className={`tutor-3col-shell${sidebarCollapsed ? ' has-collapsed-sidebar' : ''}`}>
        {/* ================= LEFT CLEAN WHITE SIDEBAR (~224px / 72px collapsed) ================= */}
        <aside
          id="tutor-desktop-sidebar"
          className={`tutor-3col-sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}
          aria-label="Điều hướng cổng gia sư"
        >
          <div className="tutor-3col-sidebar__top">
            <div className="tutor-3col-sidebar__brand-row">
              <Link to="/tutor/dashboard" className="tutor-3col-brand" title="TutorNearMe">
                <div className="tutor-3col-brand__mark" aria-hidden="true">
                  <TNMIcon name="tutor_dashboard" size={24} animated={false} />
                </div>
                <div className="tutor-3col-brand__text u417-lb">
                  <strong>TutorNearMe</strong>
                  <span>Cổng Gia Sư</span>
                </div>
              </Link>
            </div>

            <Link
              to="/tutor/post-class"
              className="tutor-3col-cta-btn"
              title="Tạo lớp dạy mới"
              aria-label="Tạo lớp dạy mới"
            >
              <span className="tutor-3col-cta-btn__icon" aria-hidden="true">
                <Plus size={15} strokeWidth={2.75} />
              </span>
              <span className="u417-lb">Tạo lớp dạy mới</span>
            </Link>
          </div>

          <nav
            className="tutor-3col-nav u417-nav"
            ref={navRef}
            onKeyDown={handleNavKeyDown}
            aria-label="Menu gia sư"
          >
            <span
              className={`u417-pl${!pillAnimate ? ' is-instant' : ''}`}
              style={pillStyle}
              aria-hidden="true"
            />
            <NavLink
              to="/tutor/dashboard"
              end
              title="Bàn làm việc"
              aria-label="Bàn làm việc"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <LayoutDashboard size={17} />
              <span className="u417-lb">Bàn làm việc</span>
            </NavLink>
            <NavLink
              to="/tutor/find-students"
              title="Tìm lớp mới"
              aria-label="Tìm lớp mới"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <Search size={17} />
              <span className="u417-lb">Tìm lớp mới</span>
            </NavLink>
            <NavLink
              to="/tutor/requests"
              title="Yêu cầu học"
              aria-label="Yêu cầu học"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <ClipboardList size={17} />
              <span className="u417-lb">Yêu cầu học</span>
              {pending > 0 && (
                <span className="u417-bd" aria-hidden="true">
                  {pending}
                </span>
              )}
            </NavLink>
            <NavLink
              to="/tutor/classes"
              title="Lớp dạy"
              aria-label="Lớp dạy"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <BookOpen size={17} />
              <span className="u417-lb">Lớp dạy</span>
            </NavLink>
            <NavLink
              to="/tutor/timetable"
              title="Thời khóa biểu"
              aria-label="Thời khóa biểu"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <CalendarDays size={17} />
              <span className="u417-lb">Thời khóa biểu</span>
            </NavLink>
            <NavLink
              to="/tutor/wallet"
              title="Ví thu nhập"
              aria-label="Ví thu nhập"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <Wallet size={17} />
              <span className="u417-lb">Ví thu nhập</span>
            </NavLink>
            <NavLink
              to="/tutor/rewards"
              title="Xét thưởng"
              aria-label="Xét thưởng"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <Trophy size={17} />
              <span className="u417-lb">Xét thưởng</span>
            </NavLink>
            <NavLink
              to="/tutor/charity"
              title="Quỹ từ thiện"
              aria-label="Quỹ từ thiện"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <Gift size={17} />
              <span className="u417-lb">Quỹ từ thiện</span>
            </NavLink>
            <NavLink
              to="/tutor/profile"
              title="Hồ sơ & Xác minh"
              aria-label="Hồ sơ & Xác minh"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <UserCheck size={17} />
              <span className="u417-lb">Hồ sơ &amp; Xác minh</span>
            </NavLink>
            <NavLink
              to="/appeals"
              title="Kháng cáo"
              aria-label="Kháng cáo"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <Scale size={17} />
              <span className="u417-lb">Kháng cáo</span>
            </NavLink>
            {isApiMode() && (
              <NavLink
                to="/account/security"
                title="Bảo mật tài khoản"
                aria-label="Bảo mật tài khoản"
                className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
              >
                <ShieldCheck size={17} />
                <span className="u417-lb">Bảo mật tài khoản</span>
              </NavLink>
            )}
          </nav>

          <div className="tutor-3col-sidebar__footer">
            <Link to="/tutor/profile" className="tutor-3col-account" title={tutorName} aria-label={tutorName}>
              <Avatar initials={initials} name={tutorName} tone="blue" size="sm" />
              <div className="tutor-3col-account__meta u417-lb">
                <strong>{tutorName}</strong>
                <span>{isApiMode() ? 'Tài khoản đã kết nối' : 'Hồ sơ gia sư'}</span>
              </div>
            </Link>
            <button
              type="button"
              className="tutor-3col-logout"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              title="Đăng xuất"
            >
              <LogOut size={16} />
              <span className="u417-lb">Đăng xuất</span>
            </button>
          </div>

          <button
            type="button"
            className="u417-tg tutor-3col-sidebar__collapse-btn"
            onClick={toggleSidebarCollapse}
            aria-controls="tutor-desktop-sidebar"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            title={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            <ChevronLeft size={13} aria-hidden="true" />
          </button>
        </aside>

        {/* ================= MAIN AREA (TOP BAR + CENTER + RIGHT RAIL) ================= */}
        <div className="tutor-3col-workspace">
          {/* Compact Top Utility Banner (preserves role="banner" + mobile menu + avatar) */}
          <header className="tutor-3col-topbar" role="banner">
            <div className="tutor-3col-topbar__left">
              <button
                type="button"
                className="tutor-3col-menu-btn"
                onClick={() => setSidebarOpen(true)}
                aria-label="Mở menu"
              >
                <Menu size={20} />
              </button>
              <Link to="/tutor/dashboard" className="tutor-3col-mobile-brand">
                <TNMIcon name="tutor_dashboard" size={22} animated={false} />
                <span>TutorNearMe</span>
              </Link>
              <span className="tutor-3col-mode-pill">
                <Award size={13} /> Không gian gia sư
              </span>
            </div>

            <div className="tutor-3col-topbar__right">
              <Link to="/tutor/requests" className="tutor-3col-pending-chip">
                <span>Yêu cầu mới</span>
                <strong>{pending}</strong>
              </Link>
              <ThemeHeaderToggle compact />
              <NotificationBell />
              <UserAvatarMenu
                role="tutor"
                user={user}
                displayName={tutorName}
                initials={initials}
                tone="blue"
                onLogout={handleLogout}
                triggerClassName="tutor-3col-topbar__avatar tutor-stitch-profile-link"
              />
            </div>
          </header>

          <main className="tutor-3col-main">
            {/* ================= CENTER COLUMN ================= */}
            <div className="tutor-3col-center">
              {/* Center Header: Title & Current Date */}
              <div className="tutor-3col-header tutor-stitch-page-head">
                <div>
                  <h1>Bàn làm việc của bạn</h1>
                  <p className="tutor-3col-date">{todayFormatted}</p>
                </div>

                <span className="tutor-3col-mode-pill">
                  <Clock size={13} /> Chu kỳ 4 tuần · Lịch gắn theo lớp
                </span>
              </div>

              <div className="reference-stat sr-only" style={{ display: 'none' }}>
                <span>Yêu cầu học mới</span>
                <strong>{pending}</strong>
              </div>

              {/* Warm Coral Peach Welcome Banner */}
              <section className="tutor-3col-welcome" aria-label="Tóm tắt giảng dạy hôm nay">
                <div className="tutor-3col-welcome__content">
                  <span className="tutor-3col-welcome__eyebrow">
                    <CalendarDays size={13} /> Tóm tắt hôm nay
                  </span>
                  <h2 className="tutor-3col-welcome__title">
                    Xin chào, {tutorName}
                  </h2>
                  <p className="tutor-3col-welcome__desc">
                    {nextLesson ? (
                      <>
                        Buổi tiếp theo: <strong>{nextLesson.subject}</strong> cùng{' '}
                        <strong>{nextLesson.learner}</strong> ({nextLesson.date} · {timeLabel(nextLesson.start)}–{timeLabel(nextLesson.end)}).
                      </>
                    ) : (
                      <>
                        Bạn đang phụ trách <strong>{activeLessonsCount} buổi học</strong> và có{' '}
                        <strong>{pending} yêu cầu mới</strong> chờ phản hồi.
                      </>
                    )}
                  </p>
                  <div className="tutor-3col-welcome__actions">
                    <Link to="/tutor/timetable" className="tutor-3col-btn-primary">
                      <CalendarDays size={15} /> Xem thời khóa biểu 4 tuần
                    </Link>
                    <Link to="/tutor/find-students" className="tutor-3col-btn-ghost">
                      <Compass size={15} /> Tìm lớp mới
                    </Link>
                  </div>
                </div>
                <div className="tutor-3col-welcome__art" aria-hidden="true">
                  <TNMIcon name="tutor_profile" size={76} />
                </div>
              </section>

              {/* eKYC / Moderation Restriction Notice */}
              {showVerificationNotice && (
                <div className="tutor-3col-notice" role="status">
                  <ShieldAlert size={18} />
                  <div>
                    <strong>Hồ sơ đang chờ hoàn tất xác minh</strong>
                    <span>
                      {rawProfile?.verified === false
                        ? ' Hoàn tất xác minh danh tính eKYC và thẻ sinh viên để tăng độ tin cậy với phụ huynh.'
                        : ' Hồ sơ của bạn đang được kiểm duyệt.'}
                    </span>
                  </div>
                  <Link to="/tutor/profile" className="tutor-3col-link">
                    Xác minh ngay <ChevronRight size={14} />
                  </Link>
                </div>
              )}

              {/* Middle Row: 4-Week Course Lifecycle + #58CC02 Progress Ring + 2 Stacked KPI Cards */}
              <div className="tutor-3col-mid-grid">
                {/* 1. Chu kỳ Khóa học 4 Tuần (Tự động theo lớp) */}
                <section className="tutor-3col-card tutor-3col-cycle-card" aria-label="Chu kỳ khóa học 4 tuần">
                  <div className="tutor-3col-card__head">
                    <div>
                      <h3 className="tutor-3col-card__title">Chu kỳ Khóa học 4 Tuần (Tự động theo lớp)</h3>
                      <p className="tutor-3col-card__desc">Lịch học cố định theo từng lớp · Tự động khởi tạo &amp; kết thúc</p>
                    </div>
                    <Link to="/tutor/timetable" className="tutor-3col-link">
                      Xem TKB <ArrowRight size={14} />
                    </Link>
                  </div>

                  <div className="tutor-3col-cycle-rule">
                    Mỗi khóa học diễn ra trong <strong>4 tuần (4 × số buổi/tuần)</strong>. Lịch học gắn trực tiếp với lớp; tự động cập nhật vào Thời khóa biểu từ buổi gần nhất khi 2 bên kết nối và tự động kết thúc khi học đủ số buổi.
                  </div>

                  <div className="tutor-3col-cycle-list">
                    {fourWeekCourses.map((course) => (
                      <Link
                        key={course.id}
                        to={`/tutor/classes/${encodeURIComponent(course.id)}`}
                        className="tutor-3col-cycle-row"
                        style={{ textDecoration: 'none', color: 'inherit' }}
                      >
                        <div className="tutor-3col-cycle-row__top">
                          <div className="tutor-3col-cycle-row__title">
                            <strong>{course.title}</strong>
                            <span>{course.learnerName} · {course.format}</span>
                          </div>
                          <span className={`tutor-3col-badge ${course.badgeTone}`}>
                            {course.badgeLabel}
                          </span>
                        </div>
                        <p className="tutor-3col-cycle-row__slots">{course.slotSummary}</p>
                        <div className="tutor-3col-cycle-row__meta">
                          <span>Kết nối {course.connectedDayLabel} · Bắt đầu {course.firstSessionDayLabel}</span>
                          <span>{course.completedSessions}/{course.totalSessions} buổi</span>
                        </div>
                        <div className="tutor-3col-cycle-progress" aria-hidden="true">
                          <div
                            className={`tutor-3col-cycle-progress__fill is-${course.phase}`}
                            style={{ width: `${course.pct}%` }}
                          />
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>

                {/* 2. Vertical #58CC02 Progress Ring Card */}
                <section className="tutor-3col-card tutor-3col-ring-card" aria-label="Tiến độ hoàn thành">
                  <div className="tutor-3col-ring-card__head">
                    <h3 className="tutor-3col-card__title">Tiến độ hoàn thành</h3>
                    <span className="tutor-3col-badge tutor-3col-badge--lime">Mục tiêu</span>
                  </div>

                  <div className="tutor-3col-ring-wrap">
                    <svg viewBox="0 0 112 112" className="tutor-3col-ring-svg" aria-hidden="true">
                      <circle
                        cx="56"
                        cy="56"
                        r={ringRadius}
                        fill="none"
                        stroke="var(--accent-lime-bg, #eefce3)"
                        strokeWidth="11"
                      />
                      <circle
                        cx="56"
                        cy="56"
                        r={ringRadius}
                        fill="none"
                        stroke="#58CC02"
                        strokeWidth="11"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        transform="rotate(-90 56 56)"
                      />
                    </svg>
                    <div className="tutor-3col-ring-center">
                      <strong>{completionRate === null ? '—' : `${completionRate}%`}</strong>
                      <span>hoàn tất</span>
                    </div>
                  </div>

                  <p className="tutor-3col-ring-card__sub">
                    {completedCount} / {eligibleCount} buổi trong toàn lịch sử dạy
                    {fourWeekCourses.length > 0 ? ` · ${fourWeekCourses.length} lộ trình đang theo dõi` : ''}
                  </p>

                  {fourWeekCourses.length > 0 && (
                    <ul className="tutor-3col-ring-breakdown" aria-label="Chi tiết tiến độ theo từng lớp">
                      {fourWeekCourses.map((course) => (
                        <li key={course.id} className="tutor-3col-ring-breakdown__item">
                          <Link
                            to={`/tutor/classes/${encodeURIComponent(course.id)}`}
                            style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}
                          >
                            <div className="tutor-3col-ring-breakdown__head">
                              <strong>{course.title || course.subject}</strong>
                              <span>{course.completedSessions}/{course.totalSessions} buổi</span>
                            </div>
                            <div className="tutor-3col-ring-breakdown__meta">
                              <span>{course.learnerName || 'Học viên'}</span>
                              <span>{course.nextSessionHint}</span>
                            </div>
                            <div className="tutor-3col-cycle-progress" aria-hidden="true">
                              <div
                                className={`tutor-3col-cycle-progress__fill is-${course.phase}`}
                                style={{ width: `${course.pct}%` }}
                              />
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* 3. 2 Stacked KPI Cards */}
                <div className="tutor-3col-kpi-stack">
                  <div className="tutor-3col-card tutor-3col-kpi-mini">
                    <div className="tutor-3col-kpi-mini__icon tutor-3col-kpi-mini__icon--sky">
                      <CalendarDays size={18} />
                    </div>
                    <div className="tutor-3col-kpi-mini__body">
                      <span>Buổi học phụ trách</span>
                      <strong>
                        {activeLessonsCount} <small>buổi sắp tới</small>
                      </strong>
                    </div>
                  </div>

                  <div className="tutor-3col-card tutor-3col-kpi-mini">
                    <div className="tutor-3col-kpi-mini__icon tutor-3col-kpi-mini__icon--sun">
                      <Star size={18} fill="currentColor" />
                    </div>
                    <div className="tutor-3col-kpi-mini__body">
                      <span>Đánh giá trung bình</span>
                      <strong>
                        {ratingValue} <small>/ {isApiMode() ? '10' : '5.0'}</small>
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Row: Monthly 3-Color Earnings Bars + Tracked Classes */}
              <div className="tutor-3col-bottom-grid">
                {/* 1. Monthly Earnings Card (#tutor-income preserved for e2e) */}
                <section id="tutor-income" className="tutor-3col-card tutor-3col-income-card" aria-label={isApiMode() ? 'Học phí buổi hoàn tất theo tháng' : 'Thu nhập theo tháng'}>
                  <div className="tutor-3col-card__head">
                    <div>
                      <h3 className="tutor-3col-card__title">{isApiMode() ? 'Học phí buổi hoàn tất (6 tháng gần nhất)' : 'Thu nhập theo tháng (6 tháng gần nhất)'}</h3>
                      <p className="tutor-3col-card__desc">
                        Tháng {monthLabel}{isApiMode() ? '' : ` · Sau phí sàn ${income?.feePercent ?? 10}%`}
                      </p>
                    </div>
                    <Link to="/tutor/wallet?tab=income" className="tutor-3col-link">
                      Xem thêm <ArrowRight size={14} />
                    </Link>
                  </div>

                  <div className="tutor-3col-income-hero">
                    <strong className="tutor-3col-income-amount">{formatFee(monthlyTotal)}</strong>
                    <span className="tutor-3col-badge tutor-3col-badge--coral">
                      <TrendingUp size={12} /> {income?.currentMonth?.lessonCount ?? 0} buổi hoàn tất
                    </span>
                  </div>

                  {isApiMode() && <section className="tutor-3col-expected-income" aria-label="Thu nhập dự kiến">
                    <div className="tutor-3col-expected-income__row">
                      <span>Thu nhập dự kiến</span>
                      <strong>{financialHundredths(incomeSummary?.expectedTeachingIncomeHundredths)}</strong>
                    </div>
                    <p>Sau phí và nghĩa vụ, trước quyết toán.</p>
                  </section>}

                  <div className="tutor-3col-bars" role="img" aria-label={isApiMode() ? 'Biểu đồ học phí buổi hoàn tất 6 tháng gần nhất' : 'Biểu đồ cột thu nhập 6 tháng gần nhất'}>
                    {monthlyIncomeBars.map((bar) => (
                      <div
                        key={bar.key}
                        className="tutor-3col-bar-col"
                        title={`Tháng ${bar.fullMonthLabel}: ${formatFee(bar.amount)} (${bar.count} buổi)`}
                      >
                        <span className="tutor-3col-bar-val">{bar.compactVal}</span>
                        <div className="tutor-3col-bar-track">
                          <div
                            className={`tutor-3col-bar-fill ${bar.tier ? `is-tier-${bar.tier}` : 'is-zero'}`}
                            style={{ height: `${bar.pct}%` }}
                          />
                        </div>
                        <span className="tutor-3col-bar-label">{bar.label}</span>
                      </div>
                    ))}
                  </div>

                  <div className="tutor-3col-income-legend" aria-label={isApiMode() ? 'Chú giải mức học phí theo tháng' : 'Chú giải mức thu nhập theo tháng'}>
                    <span className="tutor-3col-legend-item">
                      <i className="tutor-3col-legend-dot is-tier-high" aria-hidden="true" />
                      Cao · Cam
                    </span>
                    <span className="tutor-3col-legend-item">
                      <i className="tutor-3col-legend-dot is-tier-medium" aria-hidden="true" />
                      Bình ổn · Vàng
                    </span>
                    <span className="tutor-3col-legend-item">
                      <i className="tutor-3col-legend-dot is-tier-low" aria-hidden="true" />
                      Thấp · Xanh lá
                    </span>
                  </div>
                </section>

                {/* 2. Tracked Classes List */}
                <section className="tutor-3col-card tutor-3col-classes-card" aria-label="Lớp dạy đang theo dõi">
                  <div className="tutor-3col-card__head">
                    <div>
                      <h3 className="tutor-3col-card__title">Lớp dạy đang theo dõi</h3>
                      <p className="tutor-3col-card__desc">Liên kết trực tiếp đến từng lớp học</p>
                    </div>
                    <Link to="/tutor/classes" className="tutor-3col-link">
                      Xem tất cả <ArrowRight size={14} />
                    </Link>
                  </div>

                  <div className="tutor-3col-class-list">
                    {trackedClasses.map((lesson) => {
                      const sessionMeta = sessionStatusMeta(
                        lesson.status === 'absent' ? 'no_show' : lesson.status,
                      );
                      const badgeToneClass =
                        lesson.status === 'completed'
                          ? 'tutor-3col-badge--purple'
                          : ['ongoing', 'in_progress', 'started'].includes(lesson.status)
                            ? 'tutor-3col-badge--lime'
                            : 'tutor-3col-badge--sky';
                      const badgeText = sessionMeta.label;
                      return (
                        <Link
                          key={lesson.id}
                          to={`/tutor/classes/${encodeURIComponent(lesson.courseId || lesson.classPostId || lesson.requestId || lesson.id)}`}
                          className="tutor-3col-class-row"
                        >
                          <div className="tutor-3col-class-row__icon">
                            <BookOpen size={16} />
                          </div>
                          <div className="tutor-3col-class-row__info">
                            <strong>{lesson.subject}</strong>
                            <span>{lesson.learner || 'Học viên'} · {lesson.date} ({timeLabel(lesson.start)})</span>
                          </div>
                          <span className={`tutor-3col-badge ${badgeToneClass}`}>
                            {badgeText}
                          </span>
                        </Link>
                      );
                    })}
                    {!trackedClasses.length && (
                      <div className="tutor-3col-empty">
                        <TNMIcon name="empty_classes" size={44} />
                        <p>Chưa có lớp dạy nào được ghi nhận.</p>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {/* Pending Requests & Onboarding Checklist */}
              <DashboardRequests
                scheduling={scheduling}
                pending={pending}
                requests={requests}
                onDecision={async (id, status) => {
                  const result = await decide(id, status);
                  if (typeof result === 'string') setError(result);
                  else {
                    setError('');
                    setScheduling(result);
                  }
                }}
              />

              {scheduling && <SchedulingStatus key={scheduling.batchId} receipt={scheduling} />}
              {error && <p role="alert" style={{ color: 'var(--error)', margin: 0 }}>{error}</p>}

              <details className="tutor-3col-card tutor-3col-onboarding">
                <summary className="tutor-3col-onboarding__summary">Checklist hồ sơ giảng dạy</summary>
                <div style={{ marginTop: '0.85rem' }}>
                  <TutorOnboarding />
                </div>
              </details>
            </div>

            {/* ================= RIGHT RAIL (~310px) ================= */}
            <aside className="tutor-3col-right" aria-label="Thông tin nhanh gia sư">
              {/* 1. Hồ sơ của tôi (#tutor-profile-summary preserved for e2e) */}
              <section id="tutor-profile-summary" className="tutor-3col-card tutor-3col-profile-card" aria-label="Hồ sơ của tôi">
                <div className="tutor-3col-card__head">
                  <h2 className="tutor-3col-card__title">Hồ sơ của tôi</h2>
                  <span className="tutor-3col-badge tutor-3col-badge--lime">{profileCompletion}%</span>
                </div>

                <div className="tutor-3col-profile-hero">
                  <div className="tutor-3col-avatar-ring">
                    <svg viewBox="0 0 72 72" className="tutor-3col-avatar-ring__svg" aria-hidden="true">
                      <circle cx="36" cy="36" r={avatarRadius} fill="none" stroke="var(--accent-lime-bg, #eefce3)" strokeWidth="4" />
                      <circle
                        cx="36"
                        cy="36"
                        r={avatarRadius}
                        fill="none"
                        stroke="#58CC02"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={avatarCircumference}
                        strokeDashoffset={avatarOffset}
                        transform="rotate(-90 36 36)"
                      />
                    </svg>
                    <Avatar initials={initials} name={tutorName} tone="blue" size="lg" />
                  </div>

                  <div className="tutor-3col-profile-hero__text">
                    <h3>{tutorName}</h3>
                    <p>{profile?.subjects || 'Chưa cập nhật môn dạy'}</p>
                    <span className="tutor-3col-profile-hero__loc">
                      {profile?.area || 'Chưa có khu vực'} ·{' '}
                      {isApiMode()
                        ? 'Theo từng offering'
                        : profile?.fee
                        ? `${formatFee(Number(profile.fee))} / buổi`
                        : 'Chưa cập nhật'}
                      {!Number.isFinite(rating) ? ' · Chưa có đánh giá' : ''}
                    </span>
                  </div>
                </div>

                <div className="tutor-3col-stat-tiles">
                  <Link to="/tutor/wallet?tab=income" className="tutor-3col-stat-tile tutor-3col-stat-tile--purple">
                    <span>{isApiMode() ? 'Học phí buổi hoàn tất tháng này' : 'Thu nhập ròng tháng này'}</span>
                    <strong>{formatFee(monthlyTotal)}</strong>
                  </Link>
                  <Link to="/tutor/classes" className="tutor-3col-stat-tile tutor-3col-stat-tile--sun">
                    <span>Buổi dạy đang mở</span>
                    <strong>{activeLessonsCount} buổi</strong>
                  </Link>
                </div>

                <Link to="/tutor/profile" className="tutor-stitch-btn tutor-stitch-btn--secondary" style={{ width: '100%' }}>
                  Chỉnh sửa hồ sơ
                </Link>
              </section>

              {/* 2. Ca dạy sắp tới (up to 3 lessons, NO check-in/checkout controls) */}
              <section className="tutor-3col-card" aria-label="Ca dạy sắp tới">
                <div className="tutor-3col-card__head">
                  <h2 className="tutor-3col-card__title">Ca dạy sắp tới</h2>
                  <Link to="/tutor/timetable" className="tutor-3col-link">
                    Xem tất cả
                  </Link>
                </div>

                <div className="tutor-3col-upcoming-list">
                  {upcomingLessons.map((lesson) => (
                    <Link
                      key={lesson.id}
                      to={`/tutor/classes/${encodeURIComponent(lesson.courseId || lesson.classPostId || lesson.requestId || lesson.id)}`}
                      className="tutor-3col-upcoming-item"
                      style={{ textDecoration: 'none', color: 'inherit' }}
                    >
                      <div className="tutor-3col-upcoming-item__dot" aria-hidden="true" />
                      <div className="tutor-3col-upcoming-item__body">
                        <strong>{lesson.subject}</strong>
                        <span>{lesson.learner || 'Học viên'}</span>
                        <small>
                          <Clock size={12} /> {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                        </small>
                      </div>
                    </Link>
                  ))}
                  {!upcomingLessons.length && (
                    <p className="tutor-3col-card__desc" style={{ margin: 0 }}>
                      Chưa có ca dạy nào sắp tới.
                    </p>
                  )}
                </div>
              </section>

              {/* 3. Compact Wallet Summary */}
              <section className="tutor-3col-card tutor-3col-wallet-mini" aria-label="Ví thu nhập nhanh">
                <div className="tutor-3col-card__head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Wallet size={16} color="var(--brand-primary)" aria-hidden="true" />
                    <h2 className="tutor-3col-card__title">Ví thu nhập</h2>
                  </div>
                  <Link to="/tutor/wallet" className="tutor-3col-link">Chi tiết</Link>
                </div>
                <div className="tutor-3col-wallet-mini__row">
                  <span>Khả dụng</span>
                  <strong>{formatFee(availableBal)}</strong>
                </div>
                <div className="tutor-3col-wallet-mini__row">
                  <span>Ký quỹ</span>
                  <strong>{formatFee(escrowBal)}</strong>
                </div>
              </section>
            </aside>
          </main>

          <TutorFooter />
        </div>
      </div>
    </div>
  );
}
