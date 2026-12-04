// Lucian UX/UI Prompt #095 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#095
// Lucian UX/UI Prompt #098 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#098
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';

const TRACK_HEIGHT = 136;

/**
 * Ported from Lucian #095 & #098: Interactive Bar Chart with strict Y-axis grid alignment
 * anchored cleanly inside the bar track box (`chartGridAlignment === 0`), tap-to-pin bar
 * highlight tooltip, tier colors, and transparent legend.
 */
export function LucianBarChart({
  title,
  headlineValue,
  headlineSubtitle,
  bars = [], // [{ key, label, value, formattedValue, tierColor?, meta? }]
  legend = [], // [{ label, color }]
  maxScale,
}) {
  const { colors, isDark } = useAppTheme();
  const [pinnedIdx, setPinnedIdx] = useState(
    bars.length > 0 ? bars.length - 1 : -1,
  );

  const rawMax = Math.max(1, ...bars.map((b) => Number(b.value) || 0), Number(maxScale) || 0);
  const niceMax = rawMax;
  const activeBar = pinnedIdx >= 0 && bars[pinnedIdx] ? bars[pinnedIdx] : null;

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
      <View style={styles.topRow}>
        <View style={styles.titleCol}>
          {title ? (
            <Text style={[typography.meta, { color: colors.inkMuted }]}>{title}</Text>
          ) : null}
          <Text style={[typography.figureLg, { color: colors.inkPrimary }]}>
            {activeBar ? activeBar.formattedValue : headlineValue}
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {activeBar
              ? `${activeBar.label}${activeBar.meta ? ` · ${activeBar.meta}` : ''}`
              : headlineSubtitle}
          </Text>
        </View>
      </View>

      {/* Bar Track Area with anchored Y-axis gridlines (never crossing header or X labels) */}
      <View style={styles.chartWrap}>
        <View style={[styles.trackBox, { height: TRACK_HEIGHT }]}>
          {/* 3 evenly anchored horizontal hairlines (top, mid, baseline) strictly inside TRACK_HEIGHT */}
          <View style={[styles.gridLine, { top: 0, borderColor: colors.border }]} />
          <View style={[styles.gridLine, { top: TRACK_HEIGHT / 2, borderColor: colors.border }]} />
          <View style={[styles.gridLine, { bottom: 0, borderColor: colors.borderStrong }]} />

          <View style={styles.barsRow}>
            {bars.map((b, idx) => {
              const val = Math.max(0, Number(b.value) || 0);
              const barH = val > 0 ? Math.max(8, Math.round((val / niceMax) * (TRACK_HEIGHT - 12))) : 4;
              const isSelected = idx === pinnedIdx;
              const fill = b.tierColor || colors.brand;

              return (
                <Pressable
                  key={b.key || b.label}
                  accessibilityRole="button"
                  accessibilityLabel={`${b.label}: ${b.formattedValue}`}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setPinnedIdx(idx)}
                  style={styles.barSlot}
                >
                  <View
                    style={[
                      styles.bar,
                      {
                        height: barH,
                        backgroundColor: fill,
                        opacity: pinnedIdx >= 0 && !isSelected ? 0.45 : 1,
                        borderColor: isSelected ? colors.inkPrimary : 'transparent',
                        borderWidth: isSelected ? 1.5 : 0,
                      },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* X-Axis Labels strictly below trackBox */}
        <View style={styles.xLabelsRow}>
          {bars.map((b, idx) => {
            const isSelected = idx === pinnedIdx;
            return (
              <Text
                key={`x-${b.key || b.label}`}
                numberOfLines={1}
                style={[
                  typography.meta,
                  styles.xLabel,
                  {
                    color: isSelected ? colors.inkPrimary : colors.inkMuted,
                    fontWeight: isSelected ? '800' : '600',
                  },
                ]}
              >
                {b.label}
              </Text>
            );
          })}
        </View>
      </View>

      {legend.length > 0 ? (
        <View style={styles.legendRow}>
          {legend.map((item) => (
            <View key={item.label} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: item.color }]} />
              <Text style={[typography.meta, { color: colors.inkSecondary }]}>{item.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.base,
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  chartWrap: {
    gap: 6,
  },
  trackBox: {
    position: 'relative',
    justifyContent: 'flex-end',
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: '100%',
    gap: 6,
    paddingHorizontal: 2,
  },
  barSlot: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  bar: {
    width: '76%',
    maxWidth: 34,
    borderTopLeftRadius: radii.sm,
    borderTopRightRadius: radii.sm,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  xLabelsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 2,
  },
  xLabel: {
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
    fontSize: 11,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    paddingTop: 4,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
});
