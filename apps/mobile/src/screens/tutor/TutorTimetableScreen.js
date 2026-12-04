import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge } from '../../components/coral/CoralControls';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { CoralWeeklyTimeline } from '../../components/coral/CoralWeeklyTimeline';
import { LineIcon } from '../../components/coral/LineIcon';
import { localDateKey, shortDate, weekDates } from '../../shared/webSsotBridge';
import { useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * M25 — Tutor Read-Only Weekly Timetable Screen.
 * Enforces:
 * - Strictly read-only timeline (`mode="view"`), no slot dragging/editing.
 * - Strict week filtering (`weekDates(weekOffset)` + `localDateKey`) to avoid multi-month Monday overlaps.
 */
export default function TutorTimetableScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const [tutorProfile] = useTutorProfile();
  const { lessons = [] } = useMobileDomain();
  const [weekOffset, setWeekOffset] = useState(0);

  const currentWeekDates = useMemo(() => weekDates(weekOffset).map(localDateKey), [weekOffset]);
  const weekDateSet = useMemo(() => new Set(currentWeekDates), [currentWeekDates]);

  const weekBlocks = useMemo(() => {
    return (lessons || [])
      .filter((l) => {
        if (l.tutorId !== tutorProfile?.id) return false;
        if (['cancelled', 'no_show'].includes(l.status)) return false;
        return weekDateSet.has(String(l.date || '').slice(0, 10));
      })
      .map((l) => {
        const key = String(l.date || '').slice(0, 10);
        const dow = new Date(`${key}T12:00:00`).getDay();
        return {
          ...l,
          weekday: dow === 0 ? 7 : dow,
          title: l.subject || l.title,
          subtitle: l.learner || l.learnerName || '',
        };
      });
  }, [lessons, tutorProfile?.id, weekDateSet]);

  const weekLabel =
    currentWeekDates.length >= 7
      ? `${shortDate(currentWeekDates[0])} – ${shortDate(currentWeekDates[6])}`
      : 'Tuần hiện tại';

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Thời khóa biểu dạy"
          subtitle={`${weekBlocks.length} buổi trong tuần · Chỉ xem`}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      <CoralCard variant="subtle" style={styles.weekBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tuần trước"
          hitSlop={10}
          onPress={() => setWeekOffset((w) => w - 1)}
          style={[styles.navBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <LineIcon name="chevron-left" size={18} color={colors.inkPrimary} />
        </Pressable>

        <View style={styles.weekCenter}>
          <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{weekLabel}</Text>
          <CoralBadge tone="sky" icon="lock" label="Lịch đồng bộ tự động (Chỉ xem)" />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tuần sau"
          hitSlop={10}
          onPress={() => setWeekOffset((w) => w + 1)}
          style={[styles.navBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <LineIcon name="chevron-right" size={18} color={colors.inkPrimary} />
        </Pressable>
      </CoralCard>

      <CoralWeeklyTimeline
        mode="readonly"
        blocks={weekBlocks}
        onSelectBlock={(block) => {
          if (block?.id) navigate?.('TutorClassDetail', { lessonId: block.id });
        }}
      />
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  weekBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  navBtn: {
    width: 48,
    height: 48,
    borderRadius: radii.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCenter: {
    alignItems: 'center',
    gap: 4,
  },
});
