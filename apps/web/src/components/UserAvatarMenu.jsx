import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ClipboardList, HelpCircle, LayoutDashboard, LogOut, Moon, Settings, ShieldCheck, Sun, UserRound, Wallet } from 'lucide-react';
import Avatar from './Avatar.jsx';
import TutorAccountAvatar from './TutorAccountAvatar.jsx';
import { isApiMode } from '../api/mode.js';
import { useTheme } from '../features/theme/ThemeContext.jsx';
import {
  buildAvatarMenuItems,
  formatAvatarIdentity,
  resolveAvatarMenuKeyIndex,
} from './userAvatarMenuModel.js';

function renderMenuIcon(iconType, isDark) {
  switch (iconType) {
    case 'dashboard':
      return <LayoutDashboard size={17} aria-hidden="true" />;
    case 'settings':
      return <Settings size={17} aria-hidden="true" />;
    case 'logs':
      return <ClipboardList size={17} aria-hidden="true" />;
    case 'user':
      return <UserRound size={17} aria-hidden="true" />;
    case 'wallet':
      return <Wallet size={17} aria-hidden="true" />;
    case 'theme':
      return isDark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />;
    case 'security':
      return <ShieldCheck size={17} aria-hidden="true" />;
    case 'help':
      return <HelpCircle size={17} aria-hidden="true" />;
    case 'logout':
      return <LogOut size={17} aria-hidden="true" />;
    default:
      return <UserRound size={17} aria-hidden="true" />;
  }
}

export default function UserAvatarMenu({
  role = 'learner',
  user,
  displayName,
  initials: initialsProp,
  tone = role === 'tutor' ? 'blue' : 'coral',
  onLogout,
  logoutDisabled = false,
  triggerClassName = '',
  showUsername = false,
}) {
  const menuId = useId();
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const itemRefs = useRef([]);
  const focusRafRef = useRef(null);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;

  const location = useLocation();
  const navigate = useNavigate();
  const { isDark } = useTheme();
  const apiMode = isApiMode();

  const identity = useMemo(
    () => formatAvatarIdentity({ user, fallbackName: displayName, role }),
    [user, displayName, role],
  );
  const effectiveInitials = initialsProp || identity.initials;

  const items = useMemo(
    () => buildAvatarMenuItems({ role, apiMode }),
    [role, apiMode],
  );

  const closeMenu = useCallback((returnFocus = false) => {
    if (focusRafRef.current && typeof window !== 'undefined') {
      window.cancelAnimationFrame(focusRafRef.current);
      focusRafRef.current = null;
    }
    openRef.current = false;
    setOpen(false);
    if (returnFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  // Auto-close on route changes & scroll to #theme-settings when requested
  useEffect(() => {
    openRef.current = false;
    setOpen(false);
    if (location.hash === '#theme-settings' && typeof document !== 'undefined') {
      const target = document.getElementById('theme-settings');
      if (target) {
        const reduced =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
        window.requestAnimationFrame(() => {
          target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        });
      }
    }
  }, [location.pathname, location.hash]);

  // Capture outside pointerdown + Escape dismissal
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        closeMenu(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, closeMenu]);

  const focusItemAt = useCallback((index) => {
    if (typeof window === 'undefined') return;
    if (focusRafRef.current) window.cancelAnimationFrame(focusRafRef.current);
    focusRafRef.current = window.requestAnimationFrame(() => {
      focusRafRef.current = null;
      if (openRef.current) {
        itemRefs.current[index]?.focus();
      }
    });
  }, []);

  const handleTriggerKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const targetIndex = event.key === 'ArrowUp' ? items.length - 1 : 0;
      openRef.current = true;
      setOpen(true);
      focusItemAt(targetIndex);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      closeMenu(true);
    }
  };

  const handleMenuKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    const activeIndex = itemRefs.current.findIndex((el) => el === document.activeElement);
    const nextIndex = resolveAvatarMenuKeyIndex(event.key, activeIndex, items.length);
    if (nextIndex !== -1) {
      event.preventDefault();
      itemRefs.current[nextIndex]?.focus();
    }
  };

  const handleItemActivate = (item) => {
    if (item.action === 'logout') {
      if (logoutDisabled) return;
      closeMenu(false);
      onLogout?.();
      return;
    }

    if (item.to) {
      closeMenu(false);
      const [targetPath, targetHash] = item.to.split('#');
      if (targetPath === location.pathname && targetHash && typeof document !== 'undefined') {
        const el = document.getElementById(targetHash);
        if (el) {
          const reduced =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
          el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
          return;
        }
      }
      navigate(item.to);
    }
  };

  return (
    <div ref={wrapRef} className={`u408-wrap${open ? ' is-open' : ''}`}>
      <div className={`u408-trigger-group${showUsername ? ' has-username' : ''}`}>
        <button
          ref={triggerRef}
          type="button"
          className={`u408-av${triggerClassName ? ` ${triggerClassName}` : ''}`}
          aria-label={`Tài khoản ${identity.name}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          title={`${identity.name} — Menu tài khoản`}
          onClick={() => setOpen((prev) => !prev)}
          onKeyDown={handleTriggerKeyDown}
        >
          {apiMode && role === 'tutor' && user?.role === 'tutor' && user.id && user.context ? (
            <TutorAccountAvatar key={`${user.id}:${user.context}`} userId={user.id} accountContext={user.context}
              initials={effectiveInitials} name={identity.name} tone={tone} />
          ) : <Avatar initials={effectiveInitials} name={identity.name} tone={tone} size="sm" />}
          <span className="u408-dot" aria-hidden="true" />
        </button>
        {showUsername && (
          <button
            type="button"
            className="u408-name-pill"
            onClick={() => setOpen((prev) => !prev)}
            tabIndex={-1}
            aria-hidden="true"
          >
            <span>{user?.username || identity.name}</span>
          </button>
        )}
      </div>

      <div
        id={menuId}
        className="u408-m"
        role="menu"
        aria-label={`Tùy chọn tài khoản ${identity.name}`}
        aria-hidden={!open}
        onKeyDown={handleMenuKeyDown}
      >
        <div className="u408-hd" style={{ '--i': 0 }}>
          <b>{identity.name}</b>
          <span>{identity.subtitle}</span>
        </div>

        <div className="u408-hr" role="separator" style={{ '--i': 1 }} />

        {items.map((item, idx) => {
          const baseStagger = idx + 2 + (item.dividerBefore ? 1 : 0);
          return (
            <div key={item.id} className="u408-entry" style={{ '--i': baseStagger }}>
              {item.dividerBefore && <div className="u408-hr" role="separator" />}
              <button
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={open ? 0 : -1}
                disabled={item.action === 'logout' && logoutDisabled}
                className={`u408-it${item.danger ? ' is-out' : ''}`}
                data-avatar-menu-item={item.id}
                onClick={() => handleItemActivate(item)}
              >
                {renderMenuIcon(item.icon, isDark)}
                <span>{item.label}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
