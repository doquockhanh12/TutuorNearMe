import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import WeeklyTimelineNative from '../../components/scheduling/WeeklyTimelineNative';
import {
  AppButton,
  BadgePill,
  ScreenShell,
  SectionHeader,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import {
  localDateKey,
  shortDate,
  timeLabel,
  weekDates,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

function deriveInitials(name) {
  return String(name || 'HV')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function LearnerScheduleScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { lessons = [], profiles = [], notifications = [] } = useMobileDomain();
  const [weekOffset, setWeekOffset] = useState(0);

  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;
  const profileMap = useMemo(
    () => Object.fromEntries((profiles || []).map((p) => [p.id, p])),
    [profiles],
  );

  const activeLessons = useMemo(
    () =>
      lessons.filter(
        (l) =>
          l.learnerId === user?.id &&
          !['cancelled', 'no_show'].includes(l.status),
      ),
    [lessons, user?.id],
  );

  const dates = useMemo(() => weekDates(weekOffset), [weekOffset]);
  const weekDateKeys = useMemo(() => new Set(dates.map(localDateKey)), [dates]);
  const weekRangeLabel = `${shortDate(dates[0])} – ${shortDate(dates[6])}`;

  const weekLessons = useMemo(
    () =>
      activeLessons
        .filter((l) => weekDateKeys.has(l.date))
        .sort(
          (a, b) =>
            String(a.date || '').localeCompare(String(b.date || '')) ||
            (Number(a.start) || 0) - (Number(b.start) || 0),
        ),
    [activeLessons, weekDateKeys],
  );

  const timelineBlocks = useMemo(() => {
    return weekLessons.map((l) => {
      const d = l.date ? new Date(`${l.date}T12:00:00`) : null;
      const dow = d && !Number.isNaN(d.getTime()) ? d.getDay() : 1;
      const tutorName = profileMap[l.tutorId]?.name || 'Gia sư';
      return {
        id: l.id,
        lessonId: l.id,
        courseId: l.courseId,
        dayOfWeek: dow,
        start: l.start,
        end: l.end,
        title: l.subject,
        subtitle: `${timeLabel(l.start)}–${timeLabel(l.end)} · ${tutorName}`,
        kind: l.status === 'trial' ? 'trial' : 'class',
      };
    });
  }, [weekLessons, profileMap]);

  const upcomingCount = activeLessons.filter((l) => l.status !== 'completed').length;

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Thời khóa biểu"
          subtitle="Lịch học 7 ngày (06:00–24:00)"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('LearnerProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      <SurfaceCard accentRule>
        <View style={styles.summaryRow}>
          <BadgePill label={`${weekLessons.length} buổi tuần này`} tone="accent" />
          <BadgePill label={`${upcomingCount} buổi sắp diễn ra`} tone="neutral" />
        </View>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Tuần {weekRangeLabel} · Chạm vào từng buổi học trên lưới thời gian để xem chi tiết tài liệu, bài tập hoặc an toàn di chuyển.
        </Text>
        <View style={styles.weekNavRow}>
          <AppButton
            label="Tuần trước"
            variant="secondary"
            size="sm"
            onPress={() => setWeekOffset((v) => v - 1)}
            style={styles.weekBtn}
          />
          <AppButton
            label="Tuần này"
            variant={weekOffset === 0 ? 'primary' : 'secondary'}
            size="sm"
            onPress={() => setWeekOffset(0)}
            style={styles.weekBtn}
          />
          <AppButton
            label="Tuần sau"
            variant="secondary"
            size="sm"
            onPress={() => setWeekOffset((v) => v + 1)}
            style={styles.weekBtn}
          />
        </View>
      </SurfaceCard>

      <View style={styles.section}>
        <SectionHeader title="Lịch học hàng tuần" />
        <WeeklyTimelineNative
          mode="readonly"
          blocks={timelineBlocks}
          onSelectBlock={(blk) =>
            blk?.lessonId &&
            navigate('LearnerClassDetail', {
              lessonId: blk.lessonId,
              courseId: blk.courseId,
            })
          }
        />
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  weekNavRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  weekBtn: {
    flex: 1,
    minWidth: 0,
  },
  section: {
    gap: spacing.sm,
  },
});
