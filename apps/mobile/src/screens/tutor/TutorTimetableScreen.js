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
  return String(name || 'GS')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function TutorTimetableScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    lessons = [],
    tutorOfferings = [],
    notifications = [],
    tutorId,
  } = useMobileDomain();
  const [weekOffset, setWeekOffset] = useState(0);

  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;

  const activeLessons = useMemo(
    () =>
      lessons.filter(
        (l) =>
          l.tutorId === tutorId &&
          !['cancelled', 'no_show'].includes(l.status),
      ),
    [lessons, tutorId],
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
    const classBlocks = weekLessons.map((l) => {
      const d = l.date ? new Date(`${l.date}T12:00:00`) : null;
      const dow = d && !Number.isNaN(d.getTime()) ? d.getDay() : 1;
      return {
        id: l.id,
        lessonId: l.id,
        courseId: l.courseId,
        dayOfWeek: dow,
        start: l.start,
        end: l.end,
        title: l.subject,
        subtitle: `${timeLabel(l.start)}–${timeLabel(l.end)} · ${l.learner}`,
        kind: l.status === 'trial' ? 'trial' : 'class',
      };
    });

    const offeringSlots = (tutorOfferings || [])
      .filter((o) => (o.tutorId === tutorId || o.accountId === user?.id) && !o.paused)
      .flatMap((o) =>
        (o.weeklySlots || []).map((s, idx) => ({
          id: `offer-${o.id}-${idx}`,
          dayOfWeek: s.dayOfWeek,
          weekday: s.weekday,
          start: s.start,
          end: s.end,
          title: `Gói mở: ${o.subject}`,
          subtitle: s.timeRange || `${timeLabel(s.start)}–${timeLabel(s.end)}`,
          kind: 'slot',
        })),
      );

    return [...classBlocks, ...offeringSlots];
  }, [weekLessons, tutorOfferings, tutorId, user?.id]);

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Lịch dạy cố định"
          subtitle="Chế độ chỉ xem · Đồng bộ 4 tuần"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('TutorProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      {/* Read-only Timetable Banner linking to TutorPostClass / OfferingsManage */}
      <SurfaceCard accentRule>
        <View style={styles.badgeRow}>
          <BadgePill label="Lịch dạy chỉ xem" icon="lock" tone="accent" />
          <BadgePill label={`${weekLessons.length} buổi tuần này`} tone="neutral" />
        </View>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Tuần {weekRangeLabel} · Lịch dạy tự động cập nhật theo từng tuần khi bạn mở gói môn mới hoặc nhận lớp. Để điều chỉnh khung rảnh mở lớp, vui lòng vào Quản lý gói môn.
        </Text>
        <View style={styles.weekNavRow}>
          <AppButton
            label="Tuần trước"
            variant="secondary"
            size="sm"
            onPress={() => setWeekOffset((v) => v - 1)}
            style={styles.halfBtn}
          />
          <AppButton
            label="Tuần này"
            variant={weekOffset === 0 ? 'primary' : 'secondary'}
            size="sm"
            onPress={() => setWeekOffset(0)}
            style={styles.halfBtn}
          />
          <AppButton
            label="Tuần sau"
            variant="secondary"
            size="sm"
            onPress={() => setWeekOffset((v) => v + 1)}
            style={styles.halfBtn}
          />
        </View>
        <View style={styles.twoBtns}>
          <AppButton
            label="Quản lý gói môn"
            variant="secondary"
            onPress={() => navigate('TutorOfferingsManage')}
            style={styles.halfBtn}
          />
          <AppButton
            label="Mở lớp mới"
            icon="plus"
            onPress={() => navigate('TutorPostClass')}
            style={styles.halfBtn}
          />
        </View>
      </SurfaceCard>

      <View style={styles.section}>
        <SectionHeader title="Khung giờ hàng tuần (06:00–24:00)" />
        {/* Strictly read-only: NO onChangeSlots / click-to-toggle */}
        <WeeklyTimelineNative
          mode="readonly"
          blocks={timelineBlocks}
          onSelectBlock={(blk) =>
            blk?.lessonId &&
            navigate('TutorClassDetail', {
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
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  weekNavRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  twoBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
    minWidth: 0,
  },
  section: {
    gap: spacing.sm,
  },
});
