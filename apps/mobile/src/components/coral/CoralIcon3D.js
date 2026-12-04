import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { CORAL_BLOOM_ASSETS } from '../../assets/coralBloomAssets';
import { getTNMIcon } from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { LineIcon } from './LineIcon';

const ICON3D_ALIASES = {
  'book-portal': 'one_on_one_tutoring',
  graduation: 'graduation_books',
  'heart-care': 'trusted_support',
  policy: 'checklist',
  'support-chat': 'messages',
  bell: 'notification_bell',
  'sparkle-star': 'success_badge',
  'privacy-shield': 'id_verified',
  'verified-badge': 'success_badge',
  'empty-inbox': 'empty_messages',
  'all-categories': 'my_classes',
};

/**
 * Authentic Coral Bloom 3D Illustration Renderer for Mobile.
 * Uses the 130 installed Coral Bloom 512x512 RGBA PNGs synced from apps/web.
 * Strictly honors `requiresConfirmedState`: never renders verified/outcome icons prematurely.
 */
export function CoralIcon3D({
  name,
  size = 48,
  confirmed,
  pedestal = false,
  tone = 'coral',
  style,
}) {
  const { colors } = useAppTheme();
  const resolvedKey = ICON3D_ALIASES[name] || name;
  const meta = getTNMIcon(resolvedKey);
  if (meta?.requiresConfirmedState && confirmed === false) {
    return null;
  }

  const asset = CORAL_BLOOM_ASSETS[resolvedKey];
  const resolvedSize = Math.max(24, Number(size) || 48);

  const bgMap = {
    coral: colors.brandTint,
    lime: colors.limeBg,
    sky: colors.skyBg,
    purple: colors.purpleBg,
    sun: colors.sunBg,
    neutral: colors.surfaceRaised,
  };

  if (!asset) {
    return (
      <View
        style={[
          styles.fallback,
          {
            width: resolvedSize,
            height: resolvedSize,
            borderRadius: Math.round(resolvedSize * 0.3),
            backgroundColor: bgMap[tone] || colors.brandTint,
          },
          style,
        ]}
      >
        <LineIcon name="book-open" size={Math.round(resolvedSize * 0.52)} color={colors.brand} />
      </View>
    );
  }

  if (pedestal) {
    const boxSize = Math.round(resolvedSize * 1.28);
    return (
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.pedestal,
          {
            width: boxSize,
            height: boxSize,
            borderRadius: Math.round(boxSize * 0.32),
            backgroundColor: bgMap[tone] || colors.brandTint,
            borderColor: colors.border,
          },
          style,
        ]}
      >
        <Image
          source={asset}
          resizeMode="contain"
          fadeDuration={0}
          style={{ width: resolvedSize, height: resolvedSize }}
        />
      </View>
    );
  }

  return (
    <Image
      source={asset}
      resizeMode="contain"
      fadeDuration={0}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={[{ width: resolvedSize, height: resolvedSize }, style]}
    />
  );
}

export function subjectToCoralIconName(subject = '') {
  const lower = String(subject || '').toLowerCase();
  if (lower.includes('toán')) return 'mathematics';
  if (lower.includes('anh') || lower.includes('ielts')) return 'english';
  if (lower.includes('lý')) return 'physics';
  if (lower.includes('hóa')) return 'chemistry';
  if (lower.includes('sinh')) return 'biology';
  if (lower.includes('văn')) return 'literature';
  if (lower.includes('tin') || lower.includes('lập trình') || lower.includes('python')) {
    return 'computer_science';
  }
  if (lower.includes('sử')) return 'subject_history';
  if (lower.includes('địa')) return 'geography';
  if (lower.includes('nhạc') || lower.includes('piano') || lower.includes('guitar')) return 'music';
  if (lower.includes('vẽ') || lower.includes('mỹ thuật')) return 'art';
  return 'my_classes';
}

const styles = StyleSheet.create({
  pedestal: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    flexShrink: 0,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
