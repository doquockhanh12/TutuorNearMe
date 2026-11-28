export const THEME_STORAGE_KEY = 'tnm.theme';
export const THEME_CHANGE_EVENT = 'tnm:theme-change';
const VALID_MODES = new Set(['light', 'dark', 'system']);

export function normalizeMode(value) {
  return VALID_MODES.has(value) ? value : 'light';
}

export function readStoredThemeMode() {
  try {
    if (typeof window === 'undefined') return 'light';
    return normalizeMode(window.localStorage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function getSystemPrefersDark() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    );
  } catch {
    return false;
  }
}

export function resolveTheme(mode, prefersDark = getSystemPrefersDark()) {
  if (mode === 'dark') return 'dark';
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return 'light';
}

export function applyThemeToDocument(resolvedTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolvedTheme);
  root.style.colorScheme = resolvedTheme;
  if (document.body) {
    document.body.setAttribute('data-theme', resolvedTheme);
  }
}
