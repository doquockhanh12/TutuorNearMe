import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  UserRound,
  Users,
  Wallet,
  Trophy,
  Gift,
  Settings,
  Scale,
  Plus,
  HelpCircle,
  X,
  LogOut,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import SidebarItem from '../../components/SidebarItem.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';

const navigation = [
  { label: 'Bàn làm việc', icon: LayoutDashboard, to: '/tutor/dashboard' },
  { label: 'Đăng tin mở lớp', icon: Plus, to: '/tutor/post-class' },
  { label: 'Tìm lớp mới', icon: Users, to: '/tutor/find-students' },
  { label: 'Yêu cầu học', icon: ClipboardList, to: '/tutor/requests' },
  { label: 'Lớp dạy', icon: BookOpen, to: '/tutor/classes' },
  { label: 'Thời khóa biểu', icon: CalendarDays, to: '/tutor/timetable' },
  { label: 'Ví thu nhập', icon: Wallet, to: '/tutor/wallet' },
  { label: 'Xét thưởng', icon: Trophy, to: '/tutor/rewards' },
  { label: 'Quỹ từ thiện', icon: Gift, to: '/tutor/charity' },
  { label: 'Hồ sơ & Xác minh', icon: UserRound, to: '/tutor/profile' },
  { label: 'Kháng cáo', icon: Scale, to: '/appeals' },
  { label: 'Trợ giúp', icon: HelpCircle, to: '/help' },
];

export default function TutorSidebar({ open, onClose, pendingCount }) {
  const { logout } = useDemoAuth();
  const navigate = useNavigate();
  const dialogRef = useDialogFocus(onClose, open);
  return (
    <aside ref={open ? dialogRef : undefined} tabIndex={open ? -1 : undefined} role={open ? 'dialog' : undefined} aria-modal={open ? true : undefined} className={`tutor-sidebar ${open ? 'is-open' : ''}`} aria-label="Điều hướng gia sư">
      <div className="tutor-sidebar__brand">
        <a className="tutor-sidebar__reference-brand" href="/">
          <strong>TutorNearMe</strong>
          <small>Gia sư gần bạn. Tri thức gần hơn.</small>
        </a>
        <button
          className="icon-button tutor-sidebar__close"
          type="button"
          onClick={onClose}
          aria-label="Đóng điều hướng"
        >
          <X size={21} />
        </button>
      </div>
      <nav className="tutor-sidebar__nav" aria-label="Các mục của gia sư">
        {navigation.map((item) => (
          <SidebarItem
            key={item.label}
            {...item}
            onClose={onClose}
            badge={item.label === 'Yêu cầu học' ? pendingCount : undefined}
          />
        ))}
        {isApiMode() && <SidebarItem label="Bảo mật tài khoản" icon={Settings} to="/account/security" onClose={onClose} />}
      </nav>
      <button type="button" className="tutor-sidebar__logout" onClick={async () => { const result = await logout(); if (!isApiMode() || !result || result.ok || result.status === 401) { onClose?.(); navigate('/login', { replace: true }); } }}><LogOut size={18} />Đăng xuất</button>
    </aside>
  );
}
