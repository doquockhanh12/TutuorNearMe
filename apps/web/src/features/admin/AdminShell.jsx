import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  FileWarning,
  Scale,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  ShieldCheck,
  UserCheck,
  Users,
  X,
  GraduationCap,
  Landmark,
  BookOpen,
  Settings,
  ClipboardList,
  ScrollText,
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import Brand from '../../components/Brand.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import UserAvatarMenu from '../../components/UserAvatarMenu.jsx';
import useSidebarMotion from '../../components/useSidebarMotion.js';
import {
  readSidebarCollapsed,
  writeSidebarCollapsed,
} from '../../components/sidebarMotionUtils.js';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ThemeHeaderToggle } from '../theme/ThemeContext.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { useAdminOverview } from '../domain/useAdminDomain.js';
import { isApiMode } from '../../api/mode.js';

const SIDEBAR_COLLAPSE_KEY = 'tnm.admin.sidebarCollapsed';

export function AdminHeader({ onOpenSidebar, title = 'Tổng quan', externalLogoutError = '' }) {
  const { user, logout } = useDemoAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const adminName = user?.fullName || 'Quản trị viên';
  const adminInitials = adminName === 'Quản trị viên'
    ? 'AD'
    : adminName.split(' ').filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase() || 'AD';

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError('');
    try {
      const result = await logout();
      if (result?.ok === false && result.status !== 401 && result.data?.localRevocation !== 'committed') {
        setLogoutError(`Chưa thể hoàn tất đăng xuất. Vui lòng thử lại.${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`);
        return;
      }
      navigate('/login', { replace: true });
    } catch {
      setLogoutError('Chưa thể hoàn tất đăng xuất. Vui lòng thử lại.');
    } finally {
      setLoggingOut(false);
    }
  };

  const visibleLogoutError = logoutError || externalLogoutError;

  return (
    <header className="workspace-topbar admin-topbar">
      <button
        className="icon-button workspace-topbar__menu admin-topbar__menu"
        type="button"
        onClick={onOpenSidebar}
        aria-label="Mở điều hướng"
      >
        <Menu size={20} />
      </button>

      <span className="workspace-topbar__mobile-brand">
        <Brand compact />
      </span>

      <div className="workspace-topbar__location">
        <span className="admin-mode-pill">
          <ShieldCheck size={13} aria-hidden="true" />
          Quản trị
        </span>
        <ChevronRight size={14} aria-hidden="true" />
        <strong>{title}</strong>
      </div>

      <div className="admin-topbar__actions">
        {visibleLogoutError && (
          <p className="admin-logout-error" role="alert">
            {visibleLogoutError}
          </p>
        )}
        <ThemeHeaderToggle compact />
        <NotificationBell />
        <UserAvatarMenu
          role="admin"
          user={user}
          displayName={adminName}
          initials={adminInitials}
          tone="coral"
          onLogout={handleLogout}
          logoutDisabled={loggingOut}
          triggerClassName="admin-topbar__avatar"
          showUsername
        />
      </div>
    </header>
  );
}

export function AdminSidebar({
  open,
  onClose,
  collapsed = false,
  onToggleCollapse,
  onLogoutError,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const overview = useAdminOverview();
  const { user, logout } = useDemoAuth();
  const navRef = useRef(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const { pillStyle, pillAnimate, handleNavKeyDown } = useSidebarMotion({
    role: 'admin',
    navRef,
    activeKey: location.pathname,
    collapsed,
  });

  const adminName = user?.fullName || 'Quản trị viên';
  const adminInitials = adminName === 'Quản trị viên'
    ? 'AD'
    : adminName.split(' ').filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase() || 'AD';

  const handleSidebarLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    onLogoutError?.('');
    try {
      const result = await logout();
      if (result?.ok === false && result.status !== 401 && result.data?.localRevocation !== 'committed') {
        onLogoutError?.(`Chưa thể hoàn tất đăng xuất. Vui lòng thử lại.${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`);
        return;
      }
      navigate('/login', { replace: true });
    } catch {
      onLogoutError?.('Chưa thể hoàn tất đăng xuất. Vui lòng thử lại.');
    } finally {
      setLoggingOut(false);
    }
  };

  const navigation = [
    { label: 'Tổng quan', icon: LayoutDashboard, to: '/admin/dashboard' },
    { label: 'Gia sư', icon: UserCheck, to: '/admin/tutors', badge: overview?.pendingTutorsCount || undefined },
    { label: 'Danh tính', icon: ShieldCheck, to: '/admin/identity' },
    { label: 'Người dùng', icon: Users, to: '/admin/users' },
    { label: 'Đánh giá', icon: MessageSquareWarning, to: '/admin/reviews', badge: overview?.pendingReviewsCount || undefined },
    { label: 'Báo cáo & sự cố', icon: FileWarning, to: '/admin/issues', badge: overview?.openIssuesCount || undefined },
    { label: 'Kháng cáo', icon: Scale, to: '/admin/appeals' },
    { label: 'Lớp học', icon: GraduationCap, to: '/admin/classes', badge: overview?.hiddenClassPostsCount || undefined },
    { label: 'Tài chính Escrow', icon: Landmark, to: '/admin/finance', badge: overview?.openFinancialDisputesCount || undefined },
    { label: 'Môn học', icon: BookOpen, to: '/admin/subjects' },
    { label: 'Cài đặt', icon: Settings, to: '/admin/settings' },
    { label: 'Pháp lý & Chính sách', icon: ScrollText, to: '/admin/policies' },
    { label: 'Lịch sử hồ sơ', icon: ClipboardList, to: '/admin/logs' },
  ];

  return (
    <aside
      id="admin-desktop-sidebar"
      className={`admin-sidebar${open ? ' is-open' : ''}${collapsed ? ' is-collapsed' : ''}`}
      aria-label="Điều hướng quản trị"
    >
      <div className="admin-sidebar__top">
        <div className="admin-sidebar__brand">
          <Link
            to="/admin/dashboard"
            className="admin-brand"
            onClick={onClose}
            title="TutorNearMe — Không gian quản trị"
          >
            <span className="admin-brand__mark" aria-hidden="true">
              <TNMIcon name="trusted_support" size={22} animated={false} />
            </span>
            <span className="admin-brand__text u417-lb">
              <strong>TutorNearMe</strong>
              <span>Không gian quản trị</span>
            </span>
          </Link>
          <button
            className="icon-button admin-sidebar__close"
            type="button"
            onClick={onClose}
            aria-label="Đóng điều hướng"
          >
            <X size={20} />
          </button>
        </div>

        <div className="admin-sidebar__label u417-lb">Quản trị hệ thống</div>
      </div>

      <nav
        className="admin-sidebar__nav u417-nav"
        ref={navRef}
        onKeyDown={handleNavKeyDown}
        aria-label="Các mục quản trị"
      >
        <span
          className={`u417-pl${!pillAnimate ? ' is-instant' : ''}`}
          style={pillStyle}
          aria-hidden="true"
        />
        {navigation.map(({ label, icon: Icon, to, badge }) => (
          <NavLink
            key={to}
            to={to}
            title={label}
            aria-label={label}
            onClick={onClose}
            className={({ isActive }) => `admin-nav-link${location.pathname === to || isActive ? ' is-active' : ''}`}
          >
            <Icon size={17} strokeWidth={2} aria-hidden="true" />
            <span className="u417-lb">{label}</span>
            {badge > 0 && (
              <span className="u417-bd" aria-hidden="true">
                {badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="admin-sidebar__footer">
        <div className="admin-sidebar__account" title={adminName}>
          <Avatar initials={adminInitials} name={adminName} tone="coral" size="sm" />
          <div className="admin-sidebar__account-meta u417-lb">
            <strong>{adminName}</strong>
            <span>{isApiMode() ? 'Kết nối máy chủ' : 'Quản trị hệ thống'}</span>
          </div>
        </div>
        <button
          type="button"
          className="admin-sidebar__logout"
          onClick={handleSidebarLogout}
          disabled={loggingOut}
          aria-label="Đăng xuất khỏi quản trị"
          title="Đăng xuất"
        >
          <LogOut size={16} aria-hidden="true" />
          <span className="u417-lb">Đăng xuất</span>
        </button>
      </div>

      {typeof onToggleCollapse === 'function' && (
        <button
          type="button"
          className="u417-tg admin-sidebar__collapse-btn"
          onClick={onToggleCollapse}
          aria-controls="admin-desktop-sidebar"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
          title={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
        >
          <ChevronLeft size={13} aria-hidden="true" />
        </button>
      )}
    </aside>
  );
}

export default function AdminShell({ title, children }) {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarLogoutError, setSidebarLogoutError] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readSidebarCollapsed(SIDEBAR_COLLAPSE_KEY),
  );

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === SIDEBAR_COLLAPSE_KEY) {
        setSidebarCollapsed(event.newValue === 'true');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleSidebarCollapse = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    writeSidebarCollapsed(SIDEBAR_COLLAPSE_KEY, next);
  };

  return (
    <div className={`workspace admin-workspace density-compact${sidebarCollapsed ? ' has-collapsed-sidebar' : ''}`}>
      <AdminSidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapse}
        onLogoutError={setSidebarLogoutError}
      />
      {sidebarOpen && (
        <button
          className="workspace-scrim"
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Đóng điều hướng"
        />
      )}
      <div className="workspace__main">
        <AdminHeader
          onOpenSidebar={() => setSidebarOpen(true)}
          title={title}
          externalLogoutError={sidebarLogoutError}
        />
        <main className="admin-main">
          {children}
        </main>
      </div>
    </div>
  );
}
