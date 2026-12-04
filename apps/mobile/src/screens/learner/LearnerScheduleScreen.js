import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge } from '../../components/coral/CoralControls';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { CoralWeeklyTimeline } from '../../components/coral/CoralWeeklyTimeline';
import { LineIcon } from '../../components/coral/LineIcon';
import { localDateKey, shortDate, weekDates } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * M15 — Learner Weekly Schedule Screen.
 * Enforces strict single-week calendar filtering (`weekDates(weekOffset)` + `localDateKey`)
 * so historical or future months NEVER collide on the same Monday column.
 */
export default function LearnerScheduleScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { lessons = [], profiles = [] } = useMobileDomain();
  const [weekOffset, setWeekOffset] = useState(0);

  const currentWeekDates = useMemo(() => weekDates(weekOffset).map(localDateKey), [weekOffset]);
  const weekDateSet = useMemo(() => new Set(currentWeekDates), [currentWeekDates]);

  const weekBlocks = useMemo(() => {
    return (lessons || [])
      .filter((l) => {
        if (l.learnerId !== user?.id) return false;
        if (['cancelled', 'no_show'].includes(l.status)) return false;
        const key = String(l.date || '').slice(0, 10);
        return weekDateSet.has(key);
      })
      .map((l) => {
        const dKey = String(l.date || '').slice(0, 10);
        const dow = new Date(`${dKey}T12:00:00`).getDay();
        const tutor = (profiles || []).find((p) => p.id === l.tutorId);
        return {
          ...l,
          weekday: dow === 0 ? 7 : dow,
          title: l.subject || l.title,
          subtitle: l.tutorName || tutor?.name || '',
        };
      });
  }, [lessons, profiles, user?.id, weekDateSet]);

  const weekLabel =
    currentWeekDates.length >= 7
      ? `${shortDate(currentWeekDates[0])} – ${shortDate(currentWeekDates[6])}`
      : 'Tuần hiện tại';

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Thời khóa biểu"
          subtitle={`${weekBlocks.length} buổi trong tuần`}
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
          {weekOffset !== 0 ? (
            <Pressable onPress={() => setWeekOffset(0)}>
              <Text style={[typography.meta, { color: colors.brandText }]}>Về tuần này</Text>
            </Pressable>
          ) : (
            <CoralBadge tone="coral" label="Tuần hiện tại" />
          )}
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
          if (block?.id) navigate?.('LearnerClassDetail', { lessonId: block.id });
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
    width: 40,
    height: 40,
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
