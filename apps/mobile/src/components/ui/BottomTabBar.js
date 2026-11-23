import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';
import { AppIcon } from './AppIcon';

export const LEARNER_ROOT_TABS = [
  { key: 'LearnerDashboard', label: 'Tổng quan', icon: 'home' },
  { key: 'LearnerSearch', label: 'Tìm lớp', icon: 'search' },
  { key: 'LearnerMyClasses', label: 'Lớp học', icon: 'book-open' },
  { key: 'LearnerSchedule', label: 'Lịch học', icon: 'calendar-days' },
  { key: 'LearnerWallet', label: 'Ví', icon: 'wallet' },
];

export const TUTOR_ROOT_TABS = [
  { key: 'TutorDashboard', label: 'Tổng quan', icon: 'home' },
  { key: 'TutorClasses', label: 'Lớp dạy', icon: 'book-open' },
  { key: 'TutorTimetable', label: 'Lịch dạy', icon: 'calendar-days' },
  { key: 'TutorFindStudents', label: 'Tìm lớp', icon: 'search' },
  { key: 'TutorWallet', label: 'Ví', icon: 'wallet' },
];

export function BottomTabBar({ tabs, activeTab, onSelectTab }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.hairline,
          paddingBottom: Math.max(spacing.xs, insets.bottom),
        },
      ]}
    >
      {tabs.map((tab) => {
        const active = tab.key === activeTab;
        const tint = active ? colors.accent : colors.inkMuted;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.label}
            onPress={() => onSelectTab(tab.key)}
            android_ripple={{ color: colors.hairline }}
            style={styles.item}
          >
            <View
              style={[
                styles.indicator,
                { backgroundColor: active ? colors.accentSubtle : 'transparent' },
              ]}
            >
              <AppIcon name={tab.icon} size={20} color={tint} />
            </View>
            <Text
              numberOfLines={1}
              style={[
                typography.meta,
                {
                  color: tint,
                  fontWeight: active ? '600' : '400',
                  fontSize: 11.5,
                },
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  item: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  indicator: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 10,
  },
});
