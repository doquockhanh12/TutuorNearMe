import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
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
} from 'lucide-react';
import Avatar from '../../components/Avatar.jsx';
import Brand from '../../components/Brand.jsx';
import SidebarItem from '../../components/SidebarItem.jsx';
import NotificationBell from '../../components/NotificationBell.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { useAdminOverview } from '../domain/useAdminDomain.js';
import { isApiMode } from '../../api/mode.js';

export function AdminHeader({ onOpenSidebar, title = 'Tổng quan' }) {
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

  return (
    <header className="workspace-topbar admin-topbar">
      <button
        className="icon-button workspace-topbar__menu"
        type="button"
        onClick={onOpenSidebar}
        aria-label="Mở điều hướng"
      >
        <Menu size={22} />
      </button>

      <span className="workspace-topbar__mobile-brand">
        <Brand compact />
      </span>

      <div className="workspace-topbar__location">
        Quản trị <ChevronRight size={15} /> <strong>{title}</strong>
      </div>

      <div className="admin-topbar__actions">
        {logoutError && <p role="alert">{logoutError}</p>}
        <NotificationBell />
        <span className="admin-topbar__user">
          <Avatar initials={adminInitials} name={adminName} tone="slate" size="sm" />
          <span>{adminName}</span>
        </span>
        <button
          className="icon-button admin-header__logout"
          type="button"
          aria-label="Đăng xuất"
          title="Đăng xuất"
          onClick={handleLogout}
          disabled={loggingOut}
        >
          <LogOut size={20} />
        </button>
      </div>
    </header>
  );
}

export function AdminSidebar({ open, onClose }) {
  const location = useLocation();
  const overview = useAdminOverview();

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
    { label: 'Nhật ký', icon: ClipboardList, to: '/admin/logs' },
  ];

  return (
    <aside className={`admin-sidebar ${open ? 'is-open' : ''}`} aria-label="Điều hướng quản trị">
      <div className="admin-sidebar__brand">
        <Brand compact />
        <button
          className="icon-button admin-sidebar__close"
          type="button"
          onClick={onClose}
          aria-label="Đóng điều hướng"
        >
          <X size={21} />
        </button>
      </div>
      <div className="admin-sidebar__label">Quản trị hệ thống</div>
      <nav className="admin-sidebar__nav" aria-label="Các mục quản trị">
        {navigation.map((item) => (
          <SidebarItem
            key={item.label}
            {...item}
            active={location.pathname === item.to}
            onClose={onClose}
          />
        ))}
      </nav>
      <div className="admin-sidebar__footer">
        <span className="admin-sidebar__environment">
          <span /> {isApiMode() ? 'Kết nối API' : 'Bản demo frontend'}
        </span>
        <small>TutorNearMe · Admin workspace</small>
      </div>
    </aside>
  );
}

export default function AdminShell({ title, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="workspace admin-workspace density-compact">
      <AdminSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      {sidebarOpen && (
        <button
          className="workspace-scrim"
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="Đóng điều hướng"
        />
      )}
      <div className="workspace__main">
        <AdminHeader onOpenSidebar={() => setSidebarOpen(true)} title={title} />
        <main className="admin-main">
          {children}
        </main>
      </div>
    </div>
  );
}
