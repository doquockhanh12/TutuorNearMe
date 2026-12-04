// Lucian UX/UI Prompt #041 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#041
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from '../coral/LineIcon';

const USE_NATIVE = Platform.OS !== 'web';

export const LEARNER_ROOT_TABS = [
  { key: 'LearnerDashboard', label: 'Tổng quan', icon: 'home' },
  { key: 'LearnerSearch', label: 'Tìm lớp', icon: 'search' },
  { key: 'LearnerMyClasses', label: 'Lớp học', icon: 'book-open' },
  { key: 'LearnerSchedule', label: 'Lịch học', icon: 'calendar-days' },
  { key: 'LearnerWallet', label: 'Ví tiền', icon: 'wallet' },
];

export const TUTOR_ROOT_TABS = [
  { key: 'TutorDashboard', label: 'Tổng quan', icon: 'home' },
  { key: 'TutorFindStudents', label: 'Tìm lớp', icon: 'search' },
  { key: 'TutorClasses', label: 'Lớp dạy', icon: 'book-open' },
  { key: 'TutorTimetable', label: 'Lịch dạy', icon: 'calendar-days' },
  { key: 'TutorWallet', label: 'Ví & TN', icon: 'wallet' },
];

/**
 * Ported from Lucian #041: Notched Bottom Tab Bar adapted for React Native.
 * Sliding Coral indicator bubble rises above the active tab with spring physics,
 * lifting the active icon into the circle while revealing the active label underneath.
 */
export function LucianBottomTabBar({ tabs = [], activeTab, onSelectTab, badges = {} }) {
  const { colors, isDark, reducedMotion } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);

  const activeIdx = Math.max(
    0,
    tabs.findIndex((t) => t.key === activeTab),
  );
  const bubbleX = useRef(new Animated.Value(0)).current;
  const liftAnims = useRef(tabs.map((_, i) => new Animated.Value(i === activeIdx ? 1 : 0))).current;

  const colWidth = barWidth > 0 && tabs.length > 0 ? (barWidth - 16) / tabs.length : 0;
  const targetCenter = colWidth > 0 ? 8 + activeIdx * colWidth + colWidth / 2 : 0;

  useEffect(() => {
    if (colWidth <= 0) return;
    if (reducedMotion) {
      bubbleX.setValue(targetCenter);
      liftAnims.forEach((a, i) => a.setValue(i === activeIdx ? 1 : 0));
      return;
    }
    Animated.parallel([
      Animated.spring(bubbleX, {
        toValue: targetCenter,
        tension: 140,
        friction: 13,
        useNativeDriver: USE_NATIVE,
      }),
      ...liftAnims.map((a, i) =>
        Animated.spring(a, {
          toValue: i === activeIdx ? 1 : 0,
          tension: 150,
          friction: 12,
          useNativeDriver: USE_NATIVE,
        }),
      ),
    ]).start();
  }, [activeIdx, colWidth, targetCenter, reducedMotion, bubbleX, liftAnims]);

  return (
    <View
      style={[
        styles.outer,
        {
          backgroundColor: colors.canvas,
          paddingBottom: Math.max(spacing.sm, insets.bottom),
        },
      ]}
    >
      <View
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        style={[
          styles.bar,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
          platformShadow('md', isDark),
        ]}
      >
        {colWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.bubble,
              {
                backgroundColor: colors.brand,
                borderColor: colors.canvas,
                transform: [{ translateX: Animated.subtract(bubbleX, 24) }],
              },
              platformShadow('coral', isDark),
            ]}
          />
        ) : null}

        <View style={styles.row} accessibilityRole="tablist">
          {tabs.map((tab, idx) => {
            const isSelected = tab.key === activeTab;
            const badgeCount = badges[tab.key] || 0;
            const lift = liftAnims[idx] || new Animated.Value(isSelected ? 1 : 0);
            const iconTranslateY = lift.interpolate({
              inputRange: [0, 1],
              outputRange: [0, -16],
            });
            const labelOpacity = lift.interpolate({
              inputRange: [0, 0.5, 1],
              outputRange: [0.85, 0.95, 1],
            });

            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={tab.label}
                onPress={() => onSelectTab?.(tab.key)}
                style={styles.tabBtn}
              >
                <Animated.View
                  style={[
                    styles.iconWrap,
                    { transform: [{ translateY: iconTranslateY }] },
                  ]}
                >
                  <LineIcon
                    name={tab.icon}
                    size={21}
                    color={isSelected ? colors.onBrand : colors.inkMuted}
                  />
                  {!isSelected && badgeCount > 0 ? (
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: colors.brand, borderColor: colors.surface },
                      ]}
                    >
                      <Text style={styles.badgeText}>
                        {badgeCount > 9 ? '9+' : badgeCount}
                      </Text>
                    </View>
                  ) : null}
                </Animated.View>
                <Animated.Text
                  numberOfLines={1}
                  style={[
                    typography.meta,
                    styles.tabLabel,
                    {
                      opacity: labelOpacity,
                      color: isSelected ? colors.brandText : colors.inkMuted,
                      fontWeight: isSelected ? '800' : '600',
                    },
                  ]}
                >
                  {tab.label}
                </Animated.Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    paddingHorizontal: spacing.md,
    paddingTop: 14,
  },
  bar: {
    height: 64,
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingHorizontal: 8,
    position: 'relative',
    justifyContent: 'center',
  },
  bubble: {
    position: 'absolute',
    left: 0,
    top: -16,
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 3,
    zIndex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
    zIndex: 2,
  },
  tabBtn: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 7,
  },
  iconWrap: {
    position: 'relative',
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  badge: {
    position: 'absolute',
    right: -6,
    top: -4,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  tabLabel: {
    fontSize: 10.5,
    lineHeight: 13,
  },
});
