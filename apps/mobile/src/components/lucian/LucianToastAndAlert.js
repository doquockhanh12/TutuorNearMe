// Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435
// Lucian UX/UI Prompt #072 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#072
// Lucian UX/UI Prompt #439 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#439
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from '../coral/LineIcon';

/**
 * Ported from Lucian #435 & #072: Inline/Toast Runtime Notice (Gate 12: NEVER pre-rendered
 * before user triggers an action; only displays when message is truthy).
 */
export function LucianInlineAlert({
  tone = 'info', // 'info' | 'success' | 'warning' | 'danger'
  title,
  message,
  onDismiss,
  style,
}) {
  const { colors, isDark } = useAppTheme();
  if (!message && !title) return null;

  const palette = {
    success: { bg: colors.limeBg, border: colors.limeBorder, ink: colors.limeText, icon: 'check-circle' },
    warning: { bg: colors.sunBg, border: colors.sunBorder, ink: colors.sunText, icon: 'alert-circle' },
    danger: { bg: colors.dangerBg, border: colors.dangerBorder, ink: colors.dangerText, icon: 'alert-circle' },
    info: { bg: colors.skyBg, border: colors.skyBorder, ink: colors.skyText, icon: 'shield-check' },
  }[tone] || {
    bg: colors.skyBg,
    border: colors.skyBorder,
    ink: colors.skyText,
    icon: 'shield-check',
  };

  return (
    <View
      accessibilityRole={tone === 'danger' ? 'alert' : 'summary'}
      style={[
        styles.alertBox,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        platformShadow('sm', isDark),
        style,
      ]}
    >
      <LineIcon name={palette.icon} size={18} color={palette.ink} />
      <View style={styles.textCol}>
        {title ? (
          <Text style={[typography.bodyMedium, { color: palette.ink }]}>{title}</Text>
        ) : null}
        {message ? (
          <Text style={[typography.caption, { color: palette.ink }]}>{message}</Text>
        ) : null}
      </View>
      {onDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng thông báo"
          hitSlop={8}
          onPress={onDismiss}
        >
          <LineIcon name="x" size={16} color={palette.ink} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Ported from Lucian #439: Skeleton Card placeholder */
export function LucianSkeletonCard() {
  const { colors } = useAppTheme();
  return (
    <View
      style={[
        styles.skelCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.skelLine, { width: '42%', backgroundColor: colors.surfaceRaised }]} />
      <View style={[styles.skelLine, { width: '84%', height: 16, backgroundColor: colors.surfaceRaised }]} />
      <View style={[styles.skelLine, { width: '65%', backgroundColor: colors.surfaceRaised }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  alertBox: {
    borderRadius: radii.md,
    borderWidth: 1.5,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  skelCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.base,
    gap: spacing.sm,
  },
  skelLine: {
    height: 12,
    borderRadius: 6,
  },
});
