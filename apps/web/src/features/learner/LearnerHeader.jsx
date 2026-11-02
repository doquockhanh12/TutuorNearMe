import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { LogOut, Menu, Plus, X } from 'lucide-react';
import Brand from '../../components/Brand.jsx';
import Avatar from '../../components/Avatar.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { PublicHeader } from '../public/PublicChrome.jsx';
import './learner-stitch.css';

const navigation = [
  ['Tìm gia sư', '/learner/search'],
  ['Đăng tin lớp', '/learner/post-class'],
  ['Lớp của tôi', '/learner/my-classes'],
  ['Lịch học', '/learner/schedule'],
  ['Ví của tôi', '/learner/wallet'],
  ['Trợ giúp', '/help'],
];

export default function LearnerHeader({ stitch = false }) {
  const { user, logout } = useDemoAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const initials = (user.fullName || user.username).split(' ').slice(-2).map((word) => word[0]).join('');
  const actions = <>
    <NotificationBell />
    <Link className="learner-account" to="/learner/dashboard" aria-label={`Hồ sơ ${user.fullName || user.username}`}><Avatar initials={initials} name={user.fullName || user.username} size="sm" /><span>{user.username}</span></Link>
    <button className="learner-logout" type="button" onClick={logout}><LogOut size={17} aria-hidden="true" /> Đăng xuất</button>
  </>;
  if (!stitch) return <PublicHeader kind="learner" navigation={navigation} actions={actions} />;
  return <>
    <a className="stitch-skip-link" href="#main-content">Chuyển đến nội dung chính</a>
    <header className="stitch-header">
      <div className="learner-container stitch-header-inner">
        <Brand compact />
        <nav className="stitch-navigation" aria-label="Điều hướng người học">
          {[
            ['Tìm gia sư', '/learner/search'],
            ['Lớp học', '/learner/my-classes'],
            ['Thời khóa biểu', '/learner/schedule'],
            ['Ví của tôi', '/learner/wallet'],
            ['Tin nhắn', '/messages'],
          ].map(([label, to]) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="stitch-header-actions">
          <NotificationBell />
          <Link className="stitch-post-link" to="/learner/post-class">
            <Plus size={17} /> Đăng tin tìm lớp
          </Link>
          <Link className="learner-account" to="/learner/dashboard" aria-label={`Hồ sơ ${user.fullName || user.username}`}>
            <Avatar initials={initials} name={user.fullName || user.username} size="sm" />
          </Link>
          <button className="learner-logout" type="button" onClick={logout}>
            <LogOut size={16} aria-hidden="true" /> Đăng xuất
          </button>
          <button
            className="icon-button stitch-menu-button"
            type="button"
            aria-label={menuOpen ? 'Đóng menu' : 'Mở menu'}
            aria-expanded={menuOpen}
            aria-controls="stitch-mobile-menu"
            onClick={() => setMenuOpen((value) => !value)}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
      {menuOpen && (
        <nav id="stitch-mobile-menu" className="learner-container stitch-mobile-menu" aria-label="Menu tài khoản">
          {[
            ['Tìm gia sư', '/learner/search'],
            ['Lớp học', '/learner/my-classes'],
            ['Thời khóa biểu', '/learner/schedule'],
            ['Ví của tôi', '/learner/wallet'],
            ['Tin nhắn', '/messages'],
            ['Đăng tin tìm lớp', '/learner/post-class'],
            ['Hồ sơ cá nhân', '/learner/dashboard'],
            ['Yêu cầu học', '/requests'],
            ['Trợ giúp', '/help'],
          ].map(([label, to]) => (
            <Link key={to} to={to} onClick={() => setMenuOpen(false)}>
              {label}
            </Link>
          ))}
          <button className="learner-logout" type="button" onClick={logout}>
            <LogOut size={17} /> Đăng xuất
          </button>
        </nav>
      )}
    </header>
  </>;
}
