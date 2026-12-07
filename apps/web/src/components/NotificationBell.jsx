import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ShieldAlert, Sparkles, Info, BookOpen } from 'lucide-react';
import useDemoDomain from '../features/domain/DemoDomainContext.jsx';
import useDemoAuth from '../features/auth/DemoAuthContext.jsx';
import { isApiMode } from '../api/mode.js';
import ApiPagination from './ApiPagination.jsx';

export default function NotificationBell() {
  const { notifications = [], notificationError, notificationRequestId, notificationStreamError,
    markNotificationAsRead, markAllNotificationsAsRead, loadNotifications } = useDemoDomain();
  const { user } = useDemoAuth();
  const navigate = useNavigate();

  const panelId = useId();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (isApiMode() && open) loadNotifications?.(); }, [open, loadNotifications]);

  const [position, setPosition] = useState({
    left: 16,
    top: 80,
    width: 340,
    '--notif-origin-x': 'calc(100% - 24px)',
    '--notif-caret-x': 'auto',
    '--notif-caret-right': '20px',
  });
  const dropdownRef = useRef(null);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);

  const placePanel = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect || typeof window === 'undefined') return;
    const width = Math.min(340, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12));
    const top = rect.bottom + 10;
    const triggerCenterInPanel = Math.max(24, Math.min(width - 24, rect.left + rect.width / 2 - left));
    setPosition({
      width,
      left,
      top,
      '--notif-origin-x': `${triggerCenterInPanel}px`,
      '--notif-caret-x': `${triggerCenterInPanel - 5}px`,
      '--notif-caret-right': 'auto',
    });
  }, []);

  // Filter notifications relevant to current user
  const userNotifications = notifications.filter((n) => {
    if (!user) return false;
    if (n.recipientId === user.id) return true;
    if (user.role === 'admin' && (n.recipientId === 'demo-admin' || n.type === 'sos_alert')) return true;
    return false;
  });

  const unreadCount = userNotifications.filter((n) => !n.isRead).length;

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      const target = event.target;
      if (dropdownRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener('resize', placePanel);
    window.addEventListener('scroll', placePanel, { passive: true, capture: true });
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('resize', placePanel);
      window.removeEventListener('scroll', placePanel, true);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, placePanel]);

  const handleItemClick = async (n) => {
    const result = await markNotificationAsRead(n.id);
    if (result?.ok === false) return;
    setOpen(false);
    if (n.link) {
      navigate(n.link);
    }
  };

  const getNotifIcon = (type) => {
    switch (type) {
      case 'sos_alert':
        return <ShieldAlert size={16} color="var(--ux-danger, #DC2626)" aria-hidden="true" />;
      case 'bid_received':
      case 'new_class':
        return <Sparkles size={16} color="var(--ux-accent-deep, #f45e43)" aria-hidden="true" />;
      case 'verification_request':
        return <BookOpen size={16} color="var(--status-warning, #D97706)" aria-hidden="true" />;
      default:
        return <Info size={16} color="var(--ux-ink-3, #64748B)" aria-hidden="true" />;
    }
  };

  const panelNode = (
    <div
      id={panelId}
      ref={panelRef}
      role="region"
      aria-label="Thông báo của bạn"
      aria-hidden={!open}
      className={`u408-notif-panel${open ? ' is-open' : ''}`}
      style={{
        ...position,
        maxHeight: `calc(100dvh - ${position.top + 16}px)`,
      }}
    >
      <div className="u408-notif-inner">
        <div className="u408-notif-head">
          <div className="u408-notif-title">
            Thông báo {unreadCount > 0 && <span>({unreadCount})</span>}
          </div>
          {unreadCount > 0 && (
            <button
              type="button"
              className="u408-notif-markall"
              tabIndex={open ? 0 : -1}
              onClick={() => markAllNotificationsAsRead(user?.id)}
            >
              <CheckCheck size={14} aria-hidden="true" />
              {isApiMode() ? 'Đọc trang này' : 'Đã đọc tất cả'}
            </button>
          )}
        </div>

        <div className="u408-notif-list">
          {notificationStreamError && (
            <p className="u408-notif-empty" role={open ? 'status' : undefined}>
              Không thể cập nhật thông báo theo thời gian thực.
              {notificationStreamError.requestId && <> Mã yêu cầu {notificationStreamError.requestId}.</>}
            </p>
          )}
          {notificationError ? (
            <p className="u408-notif-empty" role={open ? 'alert' : undefined}>
              {notificationError}
              {notificationRequestId && <> · Mã yêu cầu {notificationRequestId}</>}
            </p>
          ) : userNotifications.length === 0 ? (
            <div className="u408-notif-empty">
              <Bell size={28} style={{ display: 'block', margin: '0 auto 0.5rem auto', opacity: 0.4 }} aria-hidden="true" />
              <p>Bạn chưa có thông báo mới.</p>
            </div>
          ) : (
            userNotifications.map((n, idx) => (
              <div
                key={n.id}
                role="button"
                tabIndex={open ? 0 : -1}
                className={`u408-notif-item${n.isRead ? '' : ' is-unread'}`}
                style={{ '--i': Math.min(idx, 10) }}
                onClick={() => handleItemClick(n)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleItemClick(n);
                  }
                }}
              >
                <div className={`u408-notif-item__icon${n.type === 'sos_alert' ? ' is-sos' : ''}`}>
                  {getNotifIcon(n.type)}
                </div>
                <div className="u408-notif-item__body">
                  <div className="u408-notif-item__title">{n.title}</div>
                  <div className="u408-notif-item__msg">{n.message}</div>
                  <div className="u408-notif-item__time">
                    {new Date(n.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} · {new Date(n.createdAt).toLocaleDateString('vi-VN')}
                  </div>
                </div>
                {!n.isRead && <div className="u408-notif-item__dot" aria-hidden="true" />}
              </div>
            ))
          )}
        </div>
        <ApiPagination resource="notifications" label="Phân trang thông báo" />
      </div>
    </div>
  );

  return (
    <div ref={dropdownRef} className={`u408-notif-wrap${open ? ' is-open' : ''}`}>
      <button
        type="button"
        ref={buttonRef}
        className="u408-notif-btn"
        onClick={() => {
          placePanel();
          setOpen((prev) => !prev);
        }}
        aria-label="Thông báo"
        aria-expanded={open}
        aria-controls={panelId}
        title="Thông báo hệ thống"
      >
        <Bell size={19} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="u408-notif-badge">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {typeof document !== 'undefined' && document.body
        ? createPortal(panelNode, document.body)
        : panelNode}
    </div>
  );
}
