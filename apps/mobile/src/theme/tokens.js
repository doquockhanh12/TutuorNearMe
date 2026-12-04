import { Platform } from 'react-native';

/**
 * TutorNearMe Mobile — Unified Coral Bloom vNext (Light) & Warm Obsidian (Dark) Design Tokens.
 * 1:1 exact parity with apps/web/src/styles/tokens.css & dark-mode.css.
 */
export const spacing = Object.freeze({
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
});

export const radii = Object.freeze({
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
});

export const LIGHT_COLORS = Object.freeze({
  canvas: '#FAF8F6',
  surface: '#FFFFFF',
  surfaceSubtle: '#FAF6F3',
  surfaceRaised: '#F1F5F9',
  surfaceElevated: '#F1EDE8',
  surfaceWarm: '#FAF8F6',
  border: '#E8E4DC',
  borderStrong: '#CBD5E1',
  borderCoral: '#F2DCD6',
  inkPrimary: '#18213B',
  inkSecondary: '#4B5874',
  inkMuted: '#64748B',
  inkInverse: '#FFFFFF',
  brand: '#D83D2E',
  brandHover: '#B82F22',
  brandCoral: '#F26457',
  brandTint: '#FFF0ED',
  brandText: '#B82F22',
  onBrand: '#FFFFFF',
  lime: '#58CC02',
  limeBg: '#EEFCE3',
  limeText: '#2E7000',
  limeBorder: '#58CC02',
  sky: '#1CB0F6',
  skyBg: '#E6F7FF',
  skyText: '#07699A',
  skyBorder: '#1CB0F6',
  purple: '#962FBF',
  purpleBg: '#F8EBFC',
  purpleText: '#6D1B8F',
  purpleBorder: '#962FBF',
  sun: '#FEDA75',
  sunBg: '#FFF9E2',
  sunText: '#7A5800',
  sunBorder: '#FEDA75',
  danger: '#DC2626',
  dangerBg: '#FEF2F2',
  dangerText: '#93000A',
  dangerBorder: '#FECACA',
  chartLow: '#1CB0F6',
  chartMedium: '#FEDA75',
  chartHigh: '#D83D2E',
  scrim: 'rgba(24, 33, 59, 0.48)',
  skyDayTop: '#4CA9F5',
  skyDayBottom: '#78C7FA',
});

export const DARK_COLORS = Object.freeze({
  canvas: '#0D131F',
  surface: '#151D2E',
  surfaceSubtle: '#111827',
  surfaceRaised: '#1B253B',
  surfaceElevated: '#24314C',
  surfaceWarm: '#111827',
  border: '#263248',
  borderStrong: '#334155',
  borderCoral: 'rgba(242, 100, 87, 0.34)',
  inkPrimary: '#F8FAFC',
  inkSecondary: '#CBD5E1',
  inkMuted: '#94A3B8',
  inkInverse: '#0D131F',
  brand: '#F26457',
  brandHover: '#FF7A6E',
  brandCoral: '#F26457',
  brandTint: 'rgba(242, 100, 87, 0.16)',
  brandText: '#FF8A7A',
  onBrand: '#FFFFFF',
  lime: '#7EE33B',
  limeBg: 'rgba(88, 204, 2, 0.14)',
  limeText: '#7EE33B',
  limeBorder: 'rgba(126, 227, 59, 0.4)',
  sky: '#38BDF8',
  skyBg: 'rgba(56, 189, 248, 0.15)',
  skyText: '#38BDF8',
  skyBorder: 'rgba(56, 189, 248, 0.4)',
  purple: '#D8B4FE',
  purpleBg: 'rgba(168, 85, 247, 0.18)',
  purpleText: '#D8B4FE',
  purpleBorder: 'rgba(216, 180, 254, 0.4)',
  sun: '#FDE047',
  sunBg: 'rgba(254, 218, 117, 0.14)',
  sunText: '#FDE047',
  sunBorder: 'rgba(254, 218, 117, 0.4)',
  danger: '#FCA5A5',
  dangerBg: 'rgba(239, 68, 68, 0.18)',
  dangerText: '#FECACA',
  dangerBorder: 'rgba(248, 113, 113, 0.4)',
  chartLow: '#38BDF8',
  chartMedium: '#FDE047',
  chartHigh: '#F26457',
  scrim: 'rgba(0, 0, 0, 0.72)',
  skyNightTop: '#0F1A33',
  skyNightBottom: '#1C2C52',
});

export function createThemeTokens(mode = 'light') {
  const isDark = mode === 'dark';
  return {
    mode: isDark ? 'dark' : 'light',
    isDark,
    colors: isDark ? DARK_COLORS : LIGHT_COLORS,
  };
}

export function platformShadow(level = 'sm', isDark = false) {
  if (isDark) {
    return Platform.OS === 'android' ? { elevation: 0 } : {};
  }
  if (level === 'none') return {};
  if (level === 'coral') {
    return Platform.select({
      ios: {
        shadowColor: '#D83D2E',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.24,
        shadowRadius: 14,
      },
      android: { elevation: 4 },
      web: { boxShadow: '0 8px 22px -4px rgba(216, 61, 46, 0.30)' },
      default: {},
    });
  }
  if (level === 'md') {
    return Platform.select({
      ios: {
        shadowColor: '#18213B',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.08,
        shadowRadius: 14,
      },
      android: { elevation: 3 },
      web: { boxShadow: '0 6px 18px -4px rgba(24, 33, 59, 0.09)' },
      default: {},
    });
  }
  return Platform.select({
    ios: {
      shadowColor: '#18213B',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 6,
    },
    android: { elevation: 1 },
    web: { boxShadow: '0 2px 8px -2px rgba(24, 33, 59, 0.06)' },
    default: {},
  });
}

export const typography = Object.freeze({
  display: { fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5 },
  pageTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.3 },
  title: { fontSize: 19, lineHeight: 26, fontWeight: '800', letterSpacing: -0.25 },
  sectionTitle: { fontSize: 17.5, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  cardTitle: { fontSize: 15.5, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 14.5, lineHeight: 21, fontWeight: '400' },
  bodyMedium: { fontSize: 14.5, lineHeight: 21, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 19, fontWeight: '400' },
  meta: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  figureLg: { fontSize: 24, lineHeight: 29, fontWeight: '800', fontVariant: ['tabular-nums'] },
  figureMd: { fontSize: 18, lineHeight: 23, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tabular: { fontVariant: ['tabular-nums'] },
});
