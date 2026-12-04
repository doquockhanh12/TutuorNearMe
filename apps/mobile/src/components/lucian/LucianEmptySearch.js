// Lucian UX/UI Prompt #092 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#092
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { CoralButton } from '../coral/CoralControls';
import { CoralIcon3D } from '../coral/CoralIcon3D';
import { LineIcon } from '../coral/LineIcon';

/**
 * Ported from Lucian #092: Empty search recovery state that computes how many
 * results removing each active filter unlocks and offers 1-tap loosening buttons.
 */
export function LucianEmptySearch({
  title = 'Chưa tìm thấy lớp phù hợp',
  subtitle = 'Thử nới lỏng một điều kiện lọc để xem thêm lựa chọn:',
  suggestions = [], // [{ key, currentLabel, resultCount, onRemove }]
  onResetAll,
}) {
  const { colors, isDark } = useAppTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        platformShadow('sm', isDark),
      ]}
    >
      <CoralIcon3D name="empty_search" size={90} />
      <Text style={[typography.sectionTitle, styles.title, { color: colors.inkPrimary }]}>
        {title}
      </Text>
      <Text style={[typography.caption, styles.subtitle, { color: colors.inkSecondary }]}>
        {subtitle}
      </Text>

      {suggestions.length > 0 ? (
        <View style={styles.sugs}>
          {suggestions.map((sg) => (
            <Pressable
              key={sg.key}
              accessibilityRole="button"
              onPress={sg.onRemove}
              style={({ pressed }) => [
                styles.sgRow,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View
                style={[
                  styles.struckPill,
                  { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                ]}
              >
                <Text
                  style={[
                    typography.meta,
                    {
                      color: colors.inkMuted,
                      textDecorationLine: 'line-through',
                      textDecorationColor: colors.danger,
                    },
                  ]}
                >
                  {sg.currentLabel}
                </Text>
              </View>
              <Text style={[typography.caption, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                Bỏ lọc này để xem{' '}
                <Text style={{ color: colors.brandText, fontWeight: '700' }}>
                  {sg.resultCount} kết quả
                </Text>
              </Text>
              <LineIcon name="chevron-right" size={16} color={colors.brand} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {onResetAll ? (
        <CoralButton
          label="Đặt lại toàn bộ bộ lọc"
          variant="secondary"
          size="sm"
          icon="repeat"
          onPress={onResetAll}
          style={{ marginTop: spacing.xs }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    maxWidth: 310,
  },
  sugs: {
    width: '100%',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sgRow: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  struckPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
});
