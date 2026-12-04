import React from 'react';
import { Image } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';

const ICON_SOURCES = {
  home: require('../../../assets/icons/home.png'),
  search: require('../../../assets/icons/search.png'),
  'book-open': require('../../../assets/icons/book-open.png'),
  'calendar-days': require('../../../assets/icons/calendar-days.png'),
  wallet: require('../../../assets/icons/wallet.png'),
  user: require('../../../assets/icons/user.png'),
  bell: require('../../../assets/icons/bell.png'),
  plus: require('../../../assets/icons/plus.png'),
  'arrow-left': require('../../../assets/icons/arrow-left.png'),
  'chevron-right': require('../../../assets/icons/chevron-right.png'),
  'chevron-left': require('../../../assets/icons/chevron-left.png'),
  'chevron-down': require('../../../assets/icons/chevron-down.png'),
  'chevron-up': require('../../../assets/icons/chevron-up.png'),
  'sliders-horizontal': require('../../../assets/icons/sliders-horizontal.png'),
  bookmark: require('../../../assets/icons/bookmark.png'),
  clock: require('../../../assets/icons/clock.png'),
  'map-pin': require('../../../assets/icons/map-pin.png'),
  video: require('../../../assets/icons/video.png'),
  'check-circle': require('../../../assets/icons/check-circle.png'),
  'alert-circle': require('../../../assets/icons/alert-circle.png'),
  'shield-check': require('../../../assets/icons/shield-check.png'),
  'scan-line': require('../../../assets/icons/scan-line.png'),
  camera: require('../../../assets/icons/camera.png'),
  navigation: require('../../../assets/icons/navigation.png'),
  siren: require('../../../assets/icons/siren.png'),
  'file-text': require('../../../assets/icons/file-text.png'),
  upload: require('../../../assets/icons/upload.png'),
  star: require('../../../assets/icons/star.png'),
  'trending-up': require('../../../assets/icons/trending-up.png'),
  'credit-card': require('../../../assets/icons/credit-card.png'),
  scale: require('../../../assets/icons/scale.png'),
  'help-circle': require('../../../assets/icons/help-circle.png'),
  sun: require('../../../assets/icons/sun.png'),
  moon: require('../../../assets/icons/moon.png'),
  repeat: require('../../../assets/icons/repeat.png'),
  'log-out': require('../../../assets/icons/log-out.png'),
  x: require('../../../assets/icons/x.png'),
  'edit-3': require('../../../assets/icons/edit-3.png'),
  'trash-2': require('../../../assets/icons/trash-2.png'),
  'share-2': require('../../../assets/icons/share-2.png'),
  award: require('../../../assets/icons/award.png'),
  lock: require('../../../assets/icons/lock.png'),
  eye: require('../../../assets/icons/eye.png'),
};

const ICON_ALIASES = {
  'graduation-cap': 'award',
  heart: 'star',
  check: 'check-circle',
  phone: 'navigation',
  users: 'user',
  'arrow-right': 'chevron-right',
  mail: 'bell',
};

/**
 * Single-stroke utilitarian line icon for buttons, form controls, and navigation rails.
 * Separate from CoralIcon3D (illustration system) to enforce Gate 6 (1 icon role, no duplicates).
 */
export function LineIcon({ name, size = 18, color, style }) {
  const { colors } = useAppTheme();
  const resolvedColor = color || colors.inkSecondary;
  const key = ICON_ALIASES[name] || name;
  const source = ICON_SOURCES[key] || ICON_SOURCES['help-circle'];
  return (
    <Image
      source={source}
      resizeMode="contain"
      fadeDuration={0}
      tintColor={resolvedColor}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[{ width: size, height: size, tintColor: resolvedColor }, style]}
    />
  );
}
