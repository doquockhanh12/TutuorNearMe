import { useEffect, useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import {
  Award,
  BookOpen,
  CalendarDays,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { useTutorProfile } from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import './tutor-stitch.css';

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

export default function TutorHeader({ onOpen }) {
  const { user, logout } = useDemoAuth();
  const [profile] = useTutorProfile();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed);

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
      // Ignore custom event dispatch errors
    }
  };

  const name = profile?.name || user?.fullName || 'Gia sư';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join('');

  const handleLogout = async () => {
    const result = await logout();
    if (!isApiMode() || result?.ok || result?.status === 401) {
      navigate('/login', { replace: true });
    }
  };

  return (
    <>
      <aside
        className={`tutor-3col-sidebar tutor-global-sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}
        aria-label="Điều hướng cổng gia sư"
      >
        <div className="tutor-3col-sidebar__top">
          <div className="tutor-3col-sidebar__brand-row">
            <Link to="/tutor/dashboard" className="tutor-3col-brand" title="TutorNearMe">
              <div className="tutor-3col-brand__mark" aria-hidden="true">
                <TNMIcon name="tutor_dashboard" size={24} animated={false} />
              </div>
              <div className="tutor-3col-brand__text">
                <strong>TutorNearMe</strong>
                <span>Cổng Gia Sư</span>
              </div>
            </Link>
            <button
              type="button"
              className="tutor-3col-sidebar__collapse-btn"
              onClick={toggleSidebarCollapse}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              title={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen size={17} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={17} aria-hidden="true" />
              )}
            </button>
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
            <span>Tạo lớp dạy mới</span>
          </Link>
        </div>

        <nav className="tutor-3col-nav" aria-label="Điều hướng chính cổng gia sư">
          <NavLink
            to="/tutor/dashboard"
            title="Bàn làm việc"
            aria-label="Bàn làm việc"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <LayoutDashboard size={17} />
            <span>Bàn làm việc</span>
          </NavLink>
          <NavLink
            to="/tutor/find-students"
            title="Tìm lớp mới"
            aria-label="Tìm lớp mới"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <Search size={17} />
            <span>Tìm lớp mới</span>
          </NavLink>
          <NavLink
            to="/tutor/classes"
            title="Lớp dạy"
            aria-label="Lớp dạy"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <BookOpen size={17} />
            <span>Lớp dạy</span>
          </NavLink>
          <NavLink
            to="/tutor/timetable"
            title="Thời khóa biểu"
            aria-label="Thời khóa biểu"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <CalendarDays size={17} />
            <span>Thời khóa biểu</span>
          </NavLink>
          <NavLink
            to="/tutor/wallet"
            title="Ví thu nhập"
            aria-label="Ví thu nhập"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <Wallet size={17} />
            <span>Ví thu nhập</span>
          </NavLink>
          <NavLink
            to="/tutor/profile"
            title="Hồ sơ & Xác minh"
            aria-label="Hồ sơ & Xác minh"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <UserCheck size={17} />
            <span>Hồ sơ &amp; Xác minh</span>
          </NavLink>
          <NavLink
            to="/appeals"
            title="Kháng cáo"
            aria-label="Kháng cáo"
            className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
          >
            <Scale size={17} />
            <span>Kháng cáo</span>
          </NavLink>
          {isApiMode() && (
            <NavLink
              to="/account/security"
              title="Bảo mật tài khoản"
              aria-label="Bảo mật tài khoản"
              className={({ isActive }) => `tutor-3col-nav__link ${isActive ? 'is-active' : ''}`}
            >
              <ShieldCheck size={17} />
              <span>Bảo mật tài khoản</span>
            </NavLink>
          )}
        </nav>

        <div className="tutor-3col-sidebar__footer">
          <Link to="/tutor/profile" className="tutor-3col-account" title={name} aria-label={name}>
            <Avatar initials={initials} name={name} tone="blue" size="sm" />
            <div className="tutor-3col-account__meta">
              <strong>{name}</strong>
              <span>{isApiMode() ? 'Tài khoản Local' : 'Không gian Demo'}</span>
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
            <span>Đăng xuất</span>
          </button>
        </div>
      </aside>

      <header className="tutor-3col-topbar tutor-global-topbar" role="banner">
        <div className="tutor-3col-topbar__left">
          <button
            type="button"
            className="tutor-3col-menu-btn"
            onClick={onOpen}
            aria-label="Mở menu"
          >
            <Menu size={20} />
          </button>
          <Link to="/tutor/dashboard" className="tutor-3col-mobile-brand">
            <TNMIcon name="tutor_dashboard" size={22} animated={false} />
            <span>TutorNearMe</span>
          </Link>
          <span className="tutor-3col-mode-pill">
            <Award size={13} /> Không gian gia sư · {isApiMode() ? 'Local' : 'Demo'}
          </span>
        </div>

        <div className="tutor-3col-topbar__right">
          <NavLink
            to="/tutor/post-class"
            className={({ isActive }) => 'tutor-stitch-post-link' + (isActive ? ' is-active' : '')}
            title="Đăng tin mở lớp"
          >
            <Plus size={16} />
            <span>Đăng tin mở lớp</span>
          </NavLink>

          <NotificationBell />
          {isApiMode() && (
            <Link to="/account/security" className="tutor-stitch-switch-btn" title="Bảo mật tài khoản">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>Bảo mật</span>
            </Link>
          )}

          <Link to="/tutor/profile" className="tutor-3col-topbar__avatar tutor-stitch-profile-link" title="Quản lý hồ sơ gia sư">
            <Avatar initials={initials} name={name} tone="blue" size="sm" />
            <span className="tutor-3col-topbar__username">{user?.username || name}</span>
          </Link>

          <button
            className="icon-button tutor-stitch-logout-btn"
            type="button"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={handleLogout}
            style={{ color: 'var(--error)' }}
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>
    </>
  );
}
