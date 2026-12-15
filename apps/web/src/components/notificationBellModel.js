const NOTIFICATION_ROLES = new Set(['learner', 'tutor', 'admin']);

export function canAccessNotifications(user) {
  if (!user) return false;
  if (user.appealOnly) return false;
  if (['onboarding', 'limited'].includes(user.accessScope)) return false;
  return NOTIFICATION_ROLES.has(user.role);
}

export function filterRecipientNotifications(notifications, user, { apiMode = false } = {}) {
  if (!Array.isArray(notifications) || !canAccessNotifications(user) || typeof user.id !== 'string' || !user.id) return [];
  return notifications.filter((item) => {
    if (!item) return false;
    if (item.recipientId != null && item.recipient_id != null && item.recipientId !== item.recipient_id) return false;
    if (apiMode) {
      return item.recipientId === user.id && (!item.recipient_id || item.recipient_id === user.id);
    }
    if (item.recipientId === user.id) return true;
    return user.role === 'admin' && (item.recipientId === 'demo-admin' || item.type === 'sos_alert');
  });
}

export function safeNotificationLink(link) {
  if (typeof link !== 'string') return null;
  if (/[\u0000-\u001F\u007F]/.test(link)) return null;
  const trimmed = link.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  if (/[\\\u0000-\u001F\u007F]/.test(trimmed) || /%(?:0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(trimmed) || /^\/%2f/i.test(trimmed)) return null;
  return trimmed;
}

export function formatNotificationTimestamp(createdAt) {
  if (!createdAt) return '';
  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  return `${date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · ${date.toLocaleDateString('vi-VN')}`;
}

export function formatNotificationActionError(
  result,
  fallback = 'Không thể đánh dấu đã đọc thông báo. Vui lòng thử lại.',
) {
  const message = result?.error || fallback;
  if (result?.requestId && !String(message).includes(String(result.requestId))) {
    return `${message} Mã yêu cầu ${result.requestId}.`;
  }
  return message;
}

export async function resolveNotificationItemClick({
  notification,
  isBusy = false,
  markAsRead,
  navigate,
  onClose,
  onError,
  isCurrent = () => true,
}) {
  if (!notification?.id || isBusy || !isCurrent()) return { ok: false, skipped: true };
  if (!notification.isRead) {
    const result = await markAsRead?.(notification.id);
    if (!isCurrent()) return { ok: false, stale: true };
    if (result?.ok === false) {
      onError?.(formatNotificationActionError(result));
      return result;
    }
  }
  onError?.('');
  onClose?.();
  const safeLink = safeNotificationLink(notification.link);
  if (safeLink) navigate?.(safeLink);
  return { ok: true, navigatedTo: safeLink };
}

export async function resolveMarkAllNotifications({
  unreadCount = 0,
  isBusy = false,
  userId,
  markAllAsRead,
  onError,
  isCurrent = () => true,
}) {
  if (isBusy || unreadCount <= 0 || !isCurrent()) return { ok: false, skipped: true };
  onError?.('');
  const result = await markAllAsRead?.(userId);
  if (!isCurrent()) return { ok: false, stale: true };
  if (result?.ok === false) {
    onError?.(
      formatNotificationActionError(
        result,
        'Không thể đánh dấu đã đọc các thông báo. Vui lòng thử lại.',
      ),
    );
    return result;
  }
  return { ok: true };
}
