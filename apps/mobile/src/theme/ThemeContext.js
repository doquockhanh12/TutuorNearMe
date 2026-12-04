import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';
import { THEME_STORAGE_KEY } from '../store/mobileStorage';
import { createThemeTokens } from './tokens';

const ThemeContext = createContext(null);

function normalizeMode(raw) {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
}

export function ThemeProvider({ storage, children }) {
  const systemScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState(() => {
    try {
      const saved = storage?.getItem?.(THEME_STORAGE_KEY);
      if (saved) return normalizeMode(saved);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        return normalizeMode(window.localStorage?.getItem(THEME_STORAGE_KEY));
      }
    } catch {
      // Fallback to system
    }
    return 'system';
  });
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => {
        if (mounted) setReducedMotion(Boolean(enabled));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      if (mounted) setReducedMotion(Boolean(enabled));
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  const resolvedTheme =
    themeMode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : themeMode;

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', resolvedTheme);
    }
  }, [resolvedTheme]);

  const setThemeMode = (next) => {
    const safe = normalizeMode(next);
    setThemeModeState(safe);
    try {
      storage?.setItem?.(THEME_STORAGE_KEY, safe);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.localStorage?.setItem(THEME_STORAGE_KEY, safe);
      }
    } catch {
      // Ignore persistence errors
    }
  };

  const toggleTheme = () => {
    setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  const value = useMemo(() => {
    const tokens = createThemeTokens(resolvedTheme);
    return {
      ...tokens,
      themeMode,
      reducedMotion,
      setThemeMode,
      toggleTheme,
    };
  }, [resolvedTheme, themeMode, reducedMotion]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useAppTheme must be used inside ThemeProvider');
  return ctx;
}
