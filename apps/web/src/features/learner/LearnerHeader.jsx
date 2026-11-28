import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  Gift,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import NotificationBell from '../../components/NotificationBell.jsx';
import UserAvatarMenu from '../../components/UserAvatarMenu.jsx';
import useSidebarMotion from '../../components/useSidebarMotion.js';
import { ThemeHeaderToggle } from '../theme/ThemeContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { useLearnerRequests } from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import './learner-stitch.css';
import './dashboard.css';

const SIDEBAR_COLLAPSE_KEY = 'tnm.learner.sidebarCollapsed';

const SIDEBAR_LINKS = [
  { label: 'Tổng quan', to: '/learner/dashboard', icon: LayoutDashboard },
  { label: 'Tìm lớp học', to: '/learner/search', icon: Search },
  { label: 'Lớp của tôi', to: '/learner/my-classes', icon: BookOpen },
  { label: 'Thời khóa biểu', to: '/learner/schedule', icon: CalendarDays },
  { label: 'Ví của tôi', to: '/learner/wallet', icon: Wallet },
  { label: 'Quỹ từ thiện', to: '/learner/charity', icon: Gift },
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

export default function LearnerHeader({ stitch: _stitch = false }) {
  const { user, logout } = useDemoAuth();
  const [requests] = useLearnerRequests();
  const location = useLocation();
  const navRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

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

  const displayName = user?.fullName || user?.username || 'Học viên';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((word) => word[0])
    .join('');

  const pendingRequestsCount = requests.filter((r) => r.status === 'pending').length;

  const { pillStyle, pillAnimate, handleNavKeyDown } = useSidebarMotion({
    role: 'learner',
    navRef,
    activeKey: location.pathname,
    collapsed: sidebarCollapsed,
  });

  const navItems = [
    ...SIDEBAR_LINKS,
    ...(isApiMode()
      ? [{ label: 'Bảo mật tài khoản', to: '/account/security', icon: ShieldCheck }]
      : []),
    { label: 'Trợ giúp', to: '/help', icon: HelpCircle },
  ];

  return (
    <>
      <a className="skip-link" href="#main-content">
        Chuyển đến nội dung chính
      </a>

      {menuOpen && (
        <div
          className="bento-sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <aside
        id="bento-learner-sidebar"
        className={`bento-sidebar learner-global-sidebar${menuOpen ? ' is-open' : ''}${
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
            onClick={() => setMenuOpen(false)}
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
              onClick={() => setMenuOpen(false)}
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
            onClick={() => setMenuOpen(false)}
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

      <header className="bento-topbar learner-global-topbar">
        <div className="bento-topbar__left">
          <button
            type="button"
            className="bento-menu-trigger"
            aria-label={menuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
            aria-expanded={menuOpen}
            aria-controls="bento-learner-sidebar"
            onClick={() => setMenuOpen((value) => !value)}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="bento-greeting">
            <strong className="bento-greeting__title">{displayName}</strong>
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
    </>
  );
}
