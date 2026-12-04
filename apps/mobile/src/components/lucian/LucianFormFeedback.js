// Lucian UX/UI Prompt #244 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#244
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from '../coral/LineIcon';

/**
 * Ported from Lucian #244: Error summary box with jump links (rendered ONLY after user submit).
 * Enforces Gate 12: never pre-renders validation alerts on initial screen load.
 */
export function LucianFormErrorSummary({ errors = [], onJumpToField, title }) {
  const { colors } = useAppTheme();
  if (!Array.isArray(errors) || errors.length === 0) return null;

  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.box,
        {
          backgroundColor: colors.dangerBg,
          borderColor: colors.dangerBorder,
        },
      ]}
    >
      <View style={styles.head}>
        <View style={[styles.iconDot, { backgroundColor: colors.danger }]}>
          <Text style={styles.bang}>!</Text>
        </View>
        <Text style={[typography.bodyMedium, { color: colors.dangerText, flex: 1, minWidth: 0 }]}>
          {title || `Cần kiểm tra lại ${errors.length} mục trước khi tiếp tục`}
        </Text>
      </View>

      <View style={styles.list}>
        {errors.map((err) => (
          <Pressable
            key={err.key}
            onPress={() => onJumpToField?.(err.key)}
            style={({ pressed }) => [styles.itemRow, pressed && { opacity: 0.7 }]}
          >
            <LineIcon name="chevron-right" size={14} color={colors.dangerText} />
            <Text style={[typography.caption, { color: colors.dangerText, flex: 1, minWidth: 0 }]}>
              <Text style={{ fontWeight: '700' }}>{err.label}: </Text>
              {err.message}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: radii.md,
    borderWidth: 1.5,
    padding: spacing.md,
    gap: spacing.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bang: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  list: {
    gap: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingVertical: 2,
  },
});
