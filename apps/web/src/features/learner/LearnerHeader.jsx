import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  ShieldCheck,
  UserRound,
  Wallet,
  X,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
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
  const location = useLocation();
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
            <span className="bento-brand__word">TutorNearMe</span>
          </Link>
          <button
            type="button"
            className="bento-sidebar__collapse-btn"
            onClick={toggleSidebarCollapse}
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            title={sidebarCollapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={17} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={17} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="bento-sidebar__close"
            aria-label="Đóng menu điều hướng"
            onClick={() => setMenuOpen(false)}
          >
            <X size={20} />
          </button>
        </div>

        <nav className="bento-sidebar__nav">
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
              <span>{label}</span>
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
            <span>Đăng tin tìm lớp</span>
          </Link>
        </div>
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
              <span className={`bento-mode-pill ${isApiMode() ? 'is-api' : 'is-demo'}`}>
                {isApiMode() ? 'Hồ sơ API local' : 'Thông tin demo'}
              </span>
            </div>
          </div>
        </div>

        <div className="bento-topbar__right">
          <div className="bento-topbar__actions">
            <Link className="stitch-post-link" to="/learner/post-class">
              <Plus size={16} aria-hidden="true" /> Đăng tin tìm lớp
            </Link>
            <NotificationBell />
            {isApiMode() && (
              <Link
                className="learner-account"
                to="/account/security"
                aria-label="Bảo mật tài khoản"
                title="Bảo mật tài khoản"
              >
                <ShieldCheck size={18} aria-hidden="true" />
              </Link>
            )}
            <Link
              className="learner-account bento-avatar-btn"
              to="/learner/profile"
              aria-label={`Hồ sơ ${displayName}`}
              title="Hồ sơ cá nhân & KYC"
            >
              <Avatar initials={initials} name={displayName} size="sm" />
            </Link>
            <button
              type="button"
              className="bento-logout-btn learner-logout"
              onClick={logout}
            >
              <LogOut size={16} aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
