import React from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { CoralIcon3D } from './CoralIcon3D';
import { LineIcon } from './LineIcon';

/**
 * Tactile Coral Bloom button matching Website CTAs:
 * - primary: Coral Deep (#D83D2E light / #F26457 dark)
 * - sun: Warm Sunlight (#FEDA75 with #18213B ink — Web hero & Tutor CTA)
 * - secondary / outline / ghost / danger
 */
export function CoralButton({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  disabled = false,
  loading = false,
  accessibilityLabel,
  style,
}) {
  const { colors, isDark } = useAppTheme();
  const isDisabled = disabled || loading;

  const palette = (() => {
    switch (variant) {
      case 'sun':
        return {
          bg: colors.sun,
          border: colors.sunBorder,
          ink: '#18213B',
          shadow: 'sm',
        };
      case 'secondary':
        return {
          bg: colors.brandTint,
          border: colors.borderCoral,
          ink: colors.brandText,
          shadow: 'none',
        };
      case 'outline':
        return {
          bg: colors.surface,
          border: colors.borderStrong,
          ink: colors.inkPrimary,
          shadow: 'none',
        };
      case 'ghost':
        return {
          bg: 'transparent',
          border: 'transparent',
          ink: colors.brandText,
          shadow: 'none',
        };
      case 'danger':
        return {
          bg: colors.dangerBg,
          border: colors.dangerBorder,
          ink: colors.dangerText,
          shadow: 'none',
        };
      case 'primary':
      default:
        return {
          bg: colors.brand,
          border: colors.brand,
          ink: colors.onBrand,
          shadow: 'coral',
        };
    }
  })();

  const minHeight = size === 'sm' ? 40 : 48;
  const padV = size === 'sm' ? 8 : 12;
  const padH = size === 'sm' ? 14 : 18;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      android_ripple={{ color: 'rgba(24, 33, 59, 0.12)' }}
      style={({ pressed }) => [
        styles.btnBase,
        {
          minHeight,
          paddingVertical: padV,
          paddingHorizontal: padH,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: isDisabled ? 0.52 : pressed ? 0.92 : 1,
          transform: pressed && !isDisabled ? [{ scale: 0.98 }] : [],
        },
        !isDisabled && palette.shadow !== 'none'
          ? platformShadow(palette.shadow, isDark)
          : null,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.ink} />
      ) : icon ? (
        <LineIcon name={icon} size={size === 'sm' ? 16 : 18} color={palette.ink} />
      ) : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.85}
        textBreakStrategy="simple"
        style={[
          size === 'sm' ? styles.btnTextSm : styles.btnTextMd,
          { color: palette.ink },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Semantic Badge matching Website Coral Bloom status pills.
 * Enforces max 1 icon per badge and natural text wrap (no mid-word ellipsis).
 */
export function CoralBadge({ label, tone = 'neutral', icon, style }) {
  const { colors } = useAppTheme();
  const map = {
    coral: { bg: colors.brandTint, border: colors.borderCoral, ink: colors.brandText },
    lime: { bg: colors.limeBg, border: colors.limeBorder, ink: colors.limeText },
    sky: { bg: colors.skyBg, border: colors.skyBorder, ink: colors.skyText },
    purple: { bg: colors.purpleBg, border: colors.purpleBorder, ink: colors.purpleText },
    sun: { bg: colors.sunBg, border: colors.sunBorder, ink: colors.sunText },
    danger: { bg: colors.dangerBg, border: colors.dangerBorder, ink: colors.dangerText },
    neutral: { bg: colors.surfaceRaised, border: colors.border, ink: colors.inkSecondary },
  };
  const t = map[tone] || map.neutral;

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: t.bg,
          borderColor: t.border,
        },
        style,
      ]}
    >
      {icon ? <LineIcon name={icon} size={13} color={t.ink} /> : null}
      <Text
        numberOfLines={1}
        textBreakStrategy="simple"
        style={[styles.badgeText, { color: t.ink }]}
      >
        {label}
      </Text>
    </View>
  );
}

export function CoralInput({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  multiline = false,
  keyboardType = 'default',
  secureTextEntry = false,
  rightSlot,
  editable = true,
  required = false,
  accessibilityLabel,
  style,
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.fieldWrap, style]}>
      {label ? (
        <Text style={[typography.caption, styles.fieldLabel, { color: colors.inkSecondary }]}>
          {label}
          {required ? <Text style={{ color: colors.brand }}> *</Text> : null}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: editable ? colors.surface : colors.surfaceSubtle,
            borderColor: error ? colors.danger : colors.borderStrong,
            minHeight: multiline ? 92 : 48,
            alignItems: multiline ? 'flex-start' : 'center',
          },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          multiline={multiline}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          editable={editable}
          accessibilityLabel={accessibilityLabel || label || placeholder}
          style={[
            typography.body,
            styles.textInput,
            {
              color: colors.inkPrimary,
              paddingTop: multiline ? 10 : 0,
              paddingBottom: multiline ? 10 : 0,
              textAlignVertical: multiline ? 'top' : 'center',
            },
          ]}
        />
        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
      </View>
      {error ? (
        <Text style={[typography.meta, { color: colors.danger }]}>{error}</Text>
      ) : hint ? (
        <Text style={[typography.caption, { color: colors.inkMuted }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

/**
 * Balanced KPI Grid (Gate 6 & Gate 7: max 1 icon/card, equal width/height siblings, zero orphan row).
 * Items are rendered in pairs (2 per row), and an odd final item spans full width cleanly.
 */
export function CoralKpiGrid({ items = [] }) {
  const { colors, isDark } = useAppTheme();
  const rows = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push(items.slice(i, i + 2));
  }

  const toneBg = {
    coral: colors.brandTint,
    lime: colors.limeBg,
    sky: colors.skyBg,
    purple: colors.purpleBg,
    sun: colors.sunBg,
  };
  const toneInk = {
    coral: colors.brandText,
    lime: colors.limeText,
    sky: colors.skyText,
    purple: colors.purpleText,
    sun: colors.sunText,
  };

  return (
    <View style={styles.kpiStack}>
      {rows.map((pair, rIdx) => (
        <View key={`row-${rIdx}`} style={styles.kpiRow}>
          {pair.map((item) => {
            const bg = toneBg[item.tone] || colors.brandTint;
            const ink = toneInk[item.tone] || colors.inkPrimary;
            return (
              <Pressable
                key={item.key || item.label}
                disabled={!item.onPress}
                onPress={item.onPress}
                style={({ pressed }) => [
                  styles.kpiCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    opacity: pressed && item.onPress ? 0.9 : 1,
                  },
                  platformShadow('sm', isDark),
                ]}
              >
                <View style={styles.kpiHead}>
                  <View style={[styles.kpiIconBox, { backgroundColor: bg }]}>
                    {item.icon3d ? (
                      <CoralIcon3D name={item.icon3d} size={28} confirmed={item.confirmed} />
                    ) : (
                      <LineIcon name={item.icon || 'book-open'} size={18} color={ink} />
                    )}
                  </View>
                  <Text style={[typography.meta, { color: colors.inkMuted, flex: 1, minWidth: 0 }]}>
                    {item.label}
                  </Text>
                </View>
                <Text
                  style={[
                    item.isTextValue ? typography.cardTitle : typography.figureMd,
                    { color: colors.inkPrimary },
                  ]}
                >
                  {item.value}
                </Text>
                {item.meta ? (
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {item.meta}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function CoralEmptyState({
  icon3d = 'empty_classes',
  title,
  message,
  actionLabel,
  onAction,
}) {
  const { colors, isDark } = useAppTheme();
  return (
    <View
      style={[
        styles.emptyBox,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        platformShadow('sm', isDark),
      ]}
    >
      <CoralIcon3D name={icon3d} size={84} />
      <Text style={[typography.sectionTitle, styles.emptyTitle, { color: colors.inkPrimary }]}>
        {title}
      </Text>
      {message ? (
        <Text style={[typography.caption, styles.emptyMsg, { color: colors.inkSecondary }]}>
          {message}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <CoralButton label={actionLabel} onPress={onAction} size="sm" style={{ marginTop: spacing.xs }} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  btnBase: {
    borderRadius: radii.md,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    gap: spacing.sm,
  },
  btnTextSm: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
    paddingHorizontal: 2,
  },
  btnTextMd: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
    paddingHorizontal: 2,
  },
  badgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    includeFontPadding: false,
    paddingHorizontal: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
    flexShrink: 0,
    maxWidth: '100%',
  },
  fieldWrap: {
    gap: 6,
  },
  fieldLabel: {
    fontWeight: '700',
  },
  inputBox: {
    borderRadius: radii.md,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}),
  },
  rightSlot: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  kpiStack: {
    gap: spacing.sm,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'stretch',
  },
  kpiCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.base,
    gap: 6,
    justifyContent: 'space-between',
  },
  kpiHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  kpiIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  emptyBox: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyTitle: {
    textAlign: 'center',
  },
  emptyMsg: {
    textAlign: 'center',
    maxWidth: 300,
  },
});
