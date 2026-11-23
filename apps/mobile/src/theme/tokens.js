import { Platform } from 'react-native';
import astryxPalette from './astryxPalette.json';

const accentLight = astryxPalette.palette.accent.light;
const accentDark = astryxPalette.palette.accent.dark;
const escrowLight = astryxPalette.palette.escrow.light;
const escrowDark = astryxPalette.palette.escrow.dark;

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
  sm: 8,
  control: 10,
  card: 16,
  sheet: 20,
  full: 999,
});

export function createThemeTokens(mode = 'light') {
  const isDark = mode === 'dark';
  return {
    mode,
    isDark,
    colors: {
      canvas: isDark ? '#111312' : '#F6F5F0',
      surface: isDark ? '#191C1A' : '#FFFFFF',
      surfaceRaised: isDark ? '#232725' : '#ECEAE3',
      surfaceSubtle: isDark ? '#151816' : '#FAF9F5',
      hairline: isDark ? 'rgba(238, 242, 239, 0.11)' : 'rgba(22, 27, 24, 0.09)',
      hairlineStrong: isDark ? 'rgba(238, 242, 239, 0.22)' : 'rgba(22, 27, 24, 0.18)',
      inkPrimary: isDark ? '#EEF2EF' : '#161B18',
      inkSecondary: isDark ? '#A7B0AA' : '#4E5852',
      inkMuted: isDark ? '#8B958F' : '#657069',
      accent: isDark ? accentDark['65'] : accentLight['45'], // #34b391 dark, #0f6e56 light
      accentDeep: isDark ? accentDark['45'] : accentLight['35'], // #007d62 dark, #075844 light
      accentInk: isDark ? accentDark['75'] : accentLight['35'],
      accentSubtle: isDark ? '#15332B' : '#E6F4EF',
      onAccent: isDark ? '#0B1A15' : '#FFFFFF',
      escrow: isDark ? escrowDark['70'] : escrowLight['45'],
      escrowBg: isDark ? '#1B263B' : '#EDF2FA',
      positive: isDark ? '#4CC38A' : '#16794B',
      positiveBg: isDark ? '#142E22' : '#E8F7EE',
      warning: isDark ? '#E8B349' : '#9A6108',
      warningBg: isDark ? '#302614' : '#FDF4E3',
      danger: isDark ? '#F06A60' : '#C2352B',
      dangerBg: isDark ? '#351918' : '#FDECEB',
      chartLow: isDark ? '#7FA3E8' : '#3B5998',
      chartMedium: isDark ? '#E8B349' : '#B7791F',
      chartHigh: isDark ? accentDark['65'] : accentLight['45'],
      scrim: isDark ? 'rgba(0, 0, 0, 0.72)' : 'rgba(22, 27, 24, 0.45)',
    },
  };
}

export function platformShadow(level = 'sm', isDark = false) {
  if (isDark) {
    return {
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.11)',
    };
  }
  if (level === 'none') return {};
  if (level === 'md') {
    return Platform.select({
      ios: {
        shadowColor: '#161B18',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.08,
        shadowRadius: 14,
      },
      android: { elevation: 3 },
      default: {},
    });
  }
  return Platform.select({
    ios: {
      shadowColor: '#161B18',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 6,
    },
    android: { elevation: 1 },
    default: {},
  });
}

export const typography = Object.freeze({
  display: { fontSize: 26, lineHeight: 32, fontWeight: '600' },
  pageTitle: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  cardTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  caption: { fontSize: 12.5, lineHeight: 18, fontWeight: '400' },
  meta: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  figureLg: { fontSize: 24, lineHeight: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  figureMd: { fontSize: 18, lineHeight: 22, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tabular: { fontVariant: ['tabular-nums'] },
});
