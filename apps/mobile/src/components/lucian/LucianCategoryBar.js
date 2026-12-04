// Lucian UX/UI Prompt #242 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#242
import React, { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { CoralIcon3D } from '../coral/CoralIcon3D';
import { LineIcon } from '../coral/LineIcon';

/**
 * Ported from Lucian #242: Horizontal category chip bar with crisp Coral active pill
 * and optional Coral Bloom 3D mini icons.
 */
export function LucianCategoryBar({
  items = [], // [{ key, label, icon3d?, icon?, count? }]
  activeKey,
  onSelect,
  style,
}) {
  const { colors } = useAppTheme();
  const scrollRef = useRef(null);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.row, style]}
    >
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect?.(item.key)}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: active ? colors.brand : colors.surface,
                borderColor: active ? colors.brand : colors.border,
                opacity: pressed ? 0.85 : 1,
              },
            ]}
          >
            {item.icon3d ? (
              <CoralIcon3D name={item.icon3d} size={22} />
            ) : item.icon ? (
              <LineIcon
                name={item.icon}
                size={15}
                color={active ? colors.onBrand : colors.inkSecondary}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={[
                typography.caption,
                {
                  color: active ? colors.onBrand : colors.inkPrimary,
                  fontWeight: active ? '700' : '600',
                },
              ]}
            >
              {item.label}
              {typeof item.count === 'number' ? ` (${item.count})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  chip: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1.25,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
