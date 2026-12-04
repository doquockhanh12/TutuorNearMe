import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import DayNightSwitch from '../../review/DayNightSwitch.jsx';
import {
  THEME_STORAGE_KEY,
  THEME_CHANGE_EVENT,
  normalizeMode,
  readStoredThemeMode,
  getSystemPrefersDark,
  resolveTheme,
  applyThemeToDocument,
} from './themeUtils.js';

export {
  THEME_STORAGE_KEY,
  readStoredThemeMode,
  getSystemPrefersDark,
  resolveTheme,
  applyThemeToDocument,
};

const ThemeContext = createContext(null);

// Synchronize initial attribute immediately on module load to minimize FOUC
if (typeof document !== 'undefined') {
  applyThemeToDocument(resolveTheme(readStoredThemeMode()));
}

function persistAndBroadcastTheme(mode) {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(THEME_STORAGE_KEY, mode);
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { mode } }));
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function ThemeProvider({ children }) {
  const [themeMode, setThemeModeState] = useState(readStoredThemeMode);
  const [systemDark, setSystemDark] = useState(getSystemPrefersDark);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = (event) => setSystemDark(Boolean(event.matches));
    setSystemDark(Boolean(mq.matches));
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onSystemChange);
      return () => mq.removeEventListener('change', onSystemChange);
    }
    mq.addListener?.(onSystemChange);
    return () => mq.removeListener?.(onSystemChange);
  }, []);

  useEffect(() => {
    const onCustomSync = (event) => {
      if (event?.detail?.mode) {
        setThemeModeState(normalizeMode(event.detail.mode));
      }
    };
    const onStorageSync = (event) => {
      if (event.key === THEME_STORAGE_KEY) {
        setThemeModeState(normalizeMode(event.newValue));
      }
    };
    window.addEventListener(THEME_CHANGE_EVENT, onCustomSync);
    window.addEventListener('storage', onStorageSync);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onCustomSync);
      window.removeEventListener('storage', onStorageSync);
    };
  }, []);

  const resolvedTheme = resolveTheme(themeMode, systemDark);

  useEffect(() => {
    applyThemeToDocument(resolvedTheme);
  }, [resolvedTheme]);

  const setThemeMode = (nextMode) => {
    const safeMode = normalizeMode(nextMode);
    setThemeModeState(safeMode);
    applyThemeToDocument(resolveTheme(safeMode, systemDark));
    persistAndBroadcastTheme(safeMode);
  };

  const toggleTheme = () => {
    setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  const value = useMemo(
    () => ({
      themeMode,
      theme: resolvedTheme,
      isDark: resolvedTheme === 'dark',
      setThemeMode,
      toggleTheme,
    }),
    [themeMode, resolvedTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  const [fallbackMode, setFallbackMode] = useState(readStoredThemeMode);
  const [systemDark, setSystemDark] = useState(getSystemPrefersDark);

  useEffect(() => {
    if (ctx) return undefined;
    const onSync = (event) => {
      if (event?.detail?.mode) setFallbackMode(normalizeMode(event.detail.mode));
    };
    const onStorage = (event) => {
      if (event.key === THEME_STORAGE_KEY) setFallbackMode(normalizeMode(event.newValue));
    };
    window.addEventListener(THEME_CHANGE_EVENT, onSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onSync);
      window.removeEventListener('storage', onStorage);
    };
  }, [ctx]);

  useEffect(() => {
    if (ctx || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event) => setSystemDark(Boolean(event.matches));
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, [ctx]);

  if (ctx) return ctx;

  const resolved = resolveTheme(fallbackMode, systemDark);
  const setThemeMode = (nextMode) => {
    const safeMode = normalizeMode(nextMode);
    setFallbackMode(safeMode);
    applyThemeToDocument(resolveTheme(safeMode, systemDark));
    persistAndBroadcastTheme(safeMode);
  };

  return {
    themeMode: fallbackMode,
    theme: resolved,
    isDark: resolved === 'dark',
    setThemeMode,
    toggleTheme: () => setThemeMode(resolved === 'dark' ? 'light' : 'dark'),
  };
}

export function ThemeHeaderToggle({ compact = false, className = '', ...rest }) {
  return <DayNightSwitch compact={compact} className={className} {...rest} />;
}

const MODE_OPTIONS = [
  {
    id: 'light',
    label: 'Sáng',
    desc: 'Nền trắng ấm, rõ nét ban ngày',
    icon: Sun,
  },
  {
    id: 'dark',
    label: 'Tối',
    desc: 'Nền tối dịu mắt, phù hợp buổi tối',
    icon: Moon,
  },
  {
    id: 'system',
    label: 'Theo thiết bị',
    desc: 'Tự đồng bộ cài đặt hệ điều hành',
    icon: Monitor,
  },
];

export function ThemeSettingsCard({ role = 'learner' }) {
  const { themeMode, isDark, setThemeMode } = useTheme();
  const statusText = isDark ? 'Đang áp dụng: Chế độ Tối' : 'Đang áp dụng: Chế độ Sáng';

  const cardClass =
    role === 'admin'
      ? 'admin-card theme-settings-card theme-settings-card--admin'
      : role === 'tutor'
        ? 'tutor-stitch-card theme-settings-card'
        : role === 'security'
          ? 'auth-security-panel theme-settings-card theme-settings-card--security'
          : 'learner-class-panel learner-profile-card theme-settings-card';

  return (
    <section
      id="theme-settings"
      className={cardClass}
      aria-labelledby={`theme-settings-title-${role}`}
      data-testid="theme-settings-card"
    >
      <div className="theme-settings-card__head">
        <div className="theme-settings-card__title-group">
          <span className="theme-settings-card__icon" aria-hidden="true">
            {isDark ? <Moon size={18} /> : <Sun size={18} />}
          </span>
          <div>
            <h2 id={`theme-settings-title-${role}`}>Cài đặt giao diện</h2>
            <p>Chuyển đổi chế độ Sáng / Tối, đồng bộ tức thì với thanh tiêu đề.</p>
          </div>
        </div>
        <span className={`theme-settings-card__badge${isDark ? ' is-dark' : ''}`} role="status">
          {statusText}
        </span>
      </div>

      <div className="theme-settings-options" role="radiogroup" aria-label="Chế độ hiển thị giao diện">
        {MODE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = themeMode === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`theme-settings-option${active ? ' is-selected' : ''}`}
              data-theme-option={option.id}
              onClick={() => setThemeMode(option.id)}
            >
              <span className="theme-settings-option__top">
                <Icon size={16} aria-hidden="true" />
                <strong>{option.label}</strong>
              </span>
              <small>{option.desc}</small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
