/**
 * Pure domain/keyboard model for the Lucian #408 header UserAvatarMenu.
 */

export function formatAvatarIdentity({ user, fallbackName, role = 'learner' } = {}) {
  const isTutor = role === 'tutor';
  const isAdmin = role === 'admin';
  const defaultName = isAdmin ? 'Quản trị viên' : isTutor ? 'Gia sư' : 'Học viên';
  const name = String(fallbackName || user?.fullName || user?.username || defaultName).trim() || defaultName;

  const initials =
    isAdmin && name === 'Quản trị viên'
      ? 'AD'
      : name
          .split(' ')
          .filter(Boolean)
          .slice(-2)
          .map((part) => part[0])
          .join('')
          .toUpperCase() || (isAdmin ? 'AD' : isTutor ? 'GS' : 'HV');

  const roleLabel = isAdmin
    ? 'Quản trị viên'
    : isTutor
      ? 'Gia sư'
      : user?.accountType === 'parent'
        ? 'Phụ huynh'
        : 'Người học';

  const handle = user?.username ? `@${user.username}` : user?.email || '';
  const subtitle = handle ? `${handle} · ${roleLabel}` : roleLabel;

  return { name, initials, subtitle, roleLabel };
}

export function buildAvatarMenuItems({ role = 'learner', apiMode = false } = {}) {
  if (role === 'admin') {
    return [
      { id: 'dashboard', label: 'Tổng quan hệ thống', to: '/admin/dashboard', icon: 'dashboard', dividerBefore: false },
      { id: 'settings', label: 'Cài đặt hệ thống', to: '/admin/settings', icon: 'settings', dividerBefore: false },
      { id: 'theme', label: 'Cài đặt giao diện', to: '/admin/settings#theme-settings', icon: 'theme', dividerBefore: false },
      { id: 'logs', label: 'Nhật ký hoạt động', to: '/admin/logs', icon: 'logs', dividerBefore: false },
      ...(apiMode
        ? [{ id: 'security', label: 'Bảo mật tài khoản', to: '/account/security', icon: 'security', dividerBefore: false }]
        : []),
      { id: 'logout', label: 'Đăng xuất', action: 'logout', icon: 'logout', danger: true, dividerBefore: true },
    ];
  }

  const isTutor = role === 'tutor';

  if (isTutor) {
    return [
      { id: 'profile', label: 'Hồ sơ & Xác minh', to: '/tutor/profile', icon: 'user', dividerBefore: false },
      { id: 'wallet', label: 'Ví thu nhập', to: '/tutor/wallet', icon: 'wallet', dividerBefore: false },
      { id: 'theme', label: 'Cài đặt giao diện', to: '/tutor/profile#theme-settings', icon: 'theme', dividerBefore: false },
      ...(apiMode
        ? [{ id: 'security', label: 'Bảo mật tài khoản', to: '/account/security', icon: 'security', dividerBefore: false }]
        : []),
      { id: 'help', label: 'Kháng cáo & Hỗ trợ', to: '/appeals', icon: 'help', dividerBefore: false },
      { id: 'logout', label: 'Đăng xuất', action: 'logout', icon: 'logout', danger: true, dividerBefore: true },
    ];
  }

  return [
    { id: 'profile', label: 'Hồ sơ cá nhân', to: '/learner/profile', icon: 'user', dividerBefore: false },
    { id: 'wallet', label: 'Ví của tôi', to: '/learner/wallet', icon: 'wallet', dividerBefore: false },
    { id: 'theme', label: 'Cài đặt giao diện', to: '/learner/profile#theme-settings', icon: 'theme', dividerBefore: false },
    ...(apiMode
      ? [{ id: 'security', label: 'Bảo mật tài khoản', to: '/account/security', icon: 'security', dividerBefore: false }]
      : []),
    { id: 'help', label: 'Trợ giúp & An toàn', to: '/help', icon: 'help', dividerBefore: false },
    { id: 'logout', label: 'Đăng xuất', action: 'logout', icon: 'logout', danger: true, dividerBefore: true },
  ];
}

export function resolveAvatarMenuKeyIndex(key, currentIndex, itemCount) {
  if (!Number.isInteger(itemCount) || itemCount <= 0) return -1;
  const safeCurrent = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < itemCount
    ? currentIndex
    : 0;

  switch (key) {
    case 'ArrowDown':
      return (safeCurrent + 1) % itemCount;
    case 'ArrowUp':
      return (safeCurrent - 1 + itemCount) % itemCount;
    case 'Home':
      return 0;
    case 'End':
      return itemCount - 1;
    default:
      return -1;
  }
}
