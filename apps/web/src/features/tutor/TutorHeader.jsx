import { NavLink, Link, useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  LayoutDashboard,
  Search,
  BookOpen,
  CalendarDays,
  Wallet,
  MessageSquare,
  Plus,
  Menu,
  LogOut,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { useTutorProfile } from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';

export default function TutorHeader({ onOpen }) {
  const { user, logout } = useDemoAuth();
  const [profile] = useTutorProfile();
  const navigate = useNavigate();
  const name = profile?.name || user?.fullName || 'Trần Gia Bảo';
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(-2)
    .map((part) => part[0])
    .join('');

  return (
    <header className="tutor-stitch-header" role="banner">
      <div className="tutor-stitch-header__inner">
        {/* Brand & Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
          <Link to="/tutor/dashboard" className="tutor-stitch-brand">
            <div className="tutor-stitch-brand__icon">
              <GraduationCap size={22} />
            </div>
            <div className="tutor-stitch-brand__text">
              <span className="tutor-stitch-brand__name">TutorNearMe</span>
              <span className="tutor-stitch-brand__tag">Cổng Gia Sư</span>
            </div>
          </Link>

          {/* Stitch Pill Navigation */}
          <nav className="tutor-stitch-nav" aria-label="Điều hướng chính cổng gia sư">
            <NavLink to="/tutor/dashboard" className={({ isActive }) => (isActive ? 'active' : '')}>
              <LayoutDashboard size={16} />
              <span>Bàn làm việc</span>
            </NavLink>
            <NavLink to="/tutor/find-students" className={({ isActive }) => (isActive ? 'active' : '')}>
              <Search size={16} />
              <span>Tìm lớp mới</span>
            </NavLink>
            <NavLink to="/tutor/classes" className={({ isActive }) => (isActive ? 'active' : '')}>
              <BookOpen size={16} />
              <span>Lớp dạy</span>
            </NavLink>
            <NavLink to="/tutor/timetable" className={({ isActive }) => (isActive ? 'active' : '')}>
              <CalendarDays size={16} />
              <span>Thời khóa biểu</span>
            </NavLink>
            <NavLink to="/tutor/wallet" className={({ isActive }) => (isActive ? 'active' : '')}>
              <Wallet size={16} />
              <span>Ví thu nhập</span>
            </NavLink>
            <NavLink to="/messages" className={({ isActive }) => (isActive ? 'active' : '')}>
              <MessageSquare size={16} />
              <span>Tin nhắn</span>
            </NavLink>
          </nav>
        </div>

        {/* Right Action Bar */}
        <div className="tutor-stitch-actions">
          <NavLink
            to="/tutor/post-class"
            className={({ isActive }) => 'tutor-stitch-post-link' + (isActive ? ' is-active' : '')}
            title="Đăng tin tìm lớp"
          >
            <Plus size={16} />
            <span>Đăng tin tìm lớp</span>
          </NavLink>

          <NotificationBell />
          {isApiMode() && <Link to="/account/security" className="tutor-stitch-post-link">Bảo mật</Link>}

          <Link to="/tutor/profile" className="tutor-stitch-profile-link" title="Quản lý hồ sơ gia sư">
            <div className="tutor-stitch-avatar">
              <Avatar initials={initials} name={name} tone="blue" size="sm" />
            </div>
            <span className="tutor-stitch-username">
              {user?.username || name}
            </span>
          </Link>

          <button
            className="icon-button tutor-stitch-logout-btn"
            type="button"
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={async () => {
              const result = await logout();
              if (!isApiMode() || result?.ok || result?.status === 401) navigate('/login', { replace: true });
            }}
            style={{ color: 'var(--error)' }}
          >
            <LogOut size={18} />
          </button>

          {/* Mobile hamburger menu toggle */}
          <button
            className="tutor-stitch-menu-btn"
            type="button"
            onClick={onOpen}
            aria-label="Mở menu"
          >
            <Menu size={22} />
          </button>
        </div>
      </div>
    </header>
  );
}
