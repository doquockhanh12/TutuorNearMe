import React, { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { createThemeTokens } from './tokens';

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const systemScheme = useColorScheme();
  const [overrideMode, setOverrideMode] = useState(null); // null follows system, or 'light' | 'dark'
  const effectiveMode = overrideMode || (systemScheme === 'dark' ? 'dark' : 'light');

  const value = useMemo(() => {
    const tokens = createThemeTokens(effectiveMode);
    return {
      ...tokens,
      overrideMode,
      setThemeMode: (next) => setOverrideMode(next),
      toggleTheme: () => setOverrideMode((prev) => {
        const cur = prev || (systemScheme === 'dark' ? 'dark' : 'light');
        return cur === 'dark' ? 'light' : 'dark';
      }),
    };
  }, [effectiveMode, overrideMode, systemScheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useAppTheme must be used inside ThemeProvider');
  return ctx;
}
