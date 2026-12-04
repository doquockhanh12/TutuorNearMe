import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LineIcon } from '../../components/coral/LineIcon';
import {
  RANK_META,
  computeRewardPoolSummary,
  getTutorRewardPool,
  localDateKey,
  timeLabel,
  weekDates,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorIncome, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * M18 — Tutor Dashboard Screen (KPI Grid + Net Monthly Income + Rewards V2 Progress + Upcoming Classes).
 */
export default function TutorDashboardScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const domain = useMobileDomain();
  const { lessons = [], requests = [], tutorOfferings = [], fourWeekCourses = [] } = domain;

  const income = useTutorIncome(new Date(), { afterPlatformFee: true });

  const myLessons = useMemo(
    () => (lessons || []).filter((l) => l.tutorId === tutorProfile?.id),
    [lessons, tutorProfile?.id],
  );

  const weekKeySet = useMemo(() => new Set(weekDates(0).map(localDateKey)), []);
  const thisWeekCount = useMemo(
    () =>
      myLessons.filter(
        (l) => !['cancelled', 'no_show'].includes(l.status) && weekKeySet.has(String(l.date || '').slice(0, 10)),
      ).length,
    [myLessons, weekKeySet],
  );

  const pendingReqCount = useMemo(
    () =>
      (requests || []).filter(
        (r) =>
          (r.tutorId === tutorProfile?.id || r.tutorId === user?.id || r.tutorAccountId === user?.id) &&
          r.status === 'pending',
      ).length,
    [requests, tutorProfile?.id, user?.id],
  );

  const myOfferingsCount = useMemo(
    () =>
      (tutorOfferings || []).filter(
        (o) => o.tutorId === tutorProfile?.id || o.tutorAccountId === user?.id || o.accountId === user?.id,
      ).length,
    [tutorOfferings, tutorProfile?.id, user?.id],
  );

  const myFourWeekCount = useMemo(
    () => (fourWeekCourses || []).filter((c) => c.tutorId === tutorProfile?.id).length,
    [fourWeekCourses, tutorProfile?.id],
  );

  const upcoming = useMemo(
    () =>
      myLessons
        .filter((l) => ['confirmed', 'upcoming', 'ongoing'].includes(l.status))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0))
        .slice(0, 4),
    [myLessons],
  );

  const rewardPool = useMemo(
    () => getTutorRewardPool(domain, tutorProfile?.id, user?.id),
    [domain, tutorProfile?.id, user?.id],
  );
  const rewardSummary = useMemo(
    () => computeRewardPoolSummary(rewardPool, new Date()),
    [rewardPool],
  );
  const rankMeta = RANK_META[rewardPool?.rankCode] || RANK_META.standard;
  const qualifiedWeeks = rewardSummary?.unconsumedQualifiedWeeks ?? rewardSummary?.totalQualifiedWeeks ?? 0;

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Bảng điều khiển Gia sư"
          subtitle={tutorProfile?.name || user?.fullName || 'Gia sư'}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      {/* Hero Banner */}
      <CoralCard variant="sunTint" style={{ gap: spacing.md }}>
        <View style={styles.heroTop}>
          <View style={styles.heroText}>
            <CoralBadge
              tone={tutorProfile?.verified ? 'lime' : 'sun'}
              icon="shield-check"
              label={tutorProfile?.verified ? 'Hồ sơ đã xác minh eKYC' : 'Cần xác minh định danh'}
            />
            <Text style={[typography.pageTitle, { color: colors.inkPrimary, marginTop: 4 }]}>
              Xin chào, {String(tutorProfile?.name || user?.fullName || 'Gia sư').split(' ').slice(-2).join(' ')}
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Quản lý lớp dạy, thu nhập ròng 90% và lịch trống không trùng giờ.
            </Text>
          </View>
          <CoralIcon3D name="tutor_dashboard" size={56} pedestal tone="coral" />
        </View>

        <View style={styles.heroActions}>
          <CoralButton
            label="Mở gói lớp mới"
            variant="primary"
            icon="plus"
            onPress={() => navigate?.('TutorPostClass')}
            style={{ flex: 1 }}
          />
          <CoralButton
            label="Tìm học viên"
            variant="outline"
            icon="search"
            onPress={() => navigate?.('TutorFindStudents')}
            style={{ flex: 1 }}
          />
        </View>
      </CoralCard>

      {/* Balanced 2x2 KPI Grid */}
      <CoralKpiGrid
        items={[
          {
            key: 'income',
            label: 'Thu nhập ròng tháng',
            value: formatVnd(income?.currentMonth?.total || 0),
            meta: `Sau phí nền tảng ${income?.feePercent ?? 10}%`,
            icon: 'wallet',
            tone: 'lime',
          },
          {
            key: 'week',
            label: 'Buổi dạy tuần này',
            value: `${thisWeekCount}`,
            meta: `${myFourWeekCount} khóa 4 tuần`,
            icon: 'calendar-days',
            tone: 'sky',
          },
          {
            key: 'requests',
            label: 'Yêu cầu chờ duyệt',
            value: `${pendingReqCount}`,
            meta: 'Phản hồi sớm tăng hạng',
            icon: 'clock',
            tone: 'sun',
          },
          {
            key: 'offerings',
            label: 'Gói lớp đang mở',
            value: `${myOfferingsCount}`,
            meta: 'Hiển thị công khai',
            icon: 'book-open',
            tone: 'coral',
          },
        ]}
      />

      {/* Rewards V2.0 Card */}
      <CoralCard variant="purpleTint" onPress={() => navigate?.('TutorRewards')} style={{ gap: spacing.xs }}>
        <View style={styles.rewardRow}>
          <CoralIcon3D name="trophy_reward" size={42} pedestal tone="purple" />
          <View style={styles.heroText}>
            <CoralBadge
              tone="purple"
              icon="award"
              label={rewardSummary?.isUnlocked ? 'Rewards V2.0 · Đã mở khóa' : 'Tutor Rewards V2.0'}
            />
            <Text style={[typography.bodyMedium, { color: colors.inkPrimary, marginTop: 2 }]}>
              {rankMeta?.label || 'Chương trình Khen thưởng Gia sư'}
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Tuần đạt chuẩn: {qualifiedWeeks}/48 · Nhấn để xem quyền lợi & xếp hạng
            </Text>
          </View>
          <LineIcon name="chevron-right" size={18} color={colors.purpleText} />
        </View>
      </CoralCard>

      {/* Quick Operations */}
      <View style={styles.shortcutRow}>
        <Pressable
          onPress={() => navigate?.('TutorOfferingsManage')}
          style={[styles.shortcutTile, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <LineIcon name="book-open" size={17} color={colors.brand} />
          <Text style={[typography.caption, { color: colors.inkPrimary, fontWeight: '700' }]}>Gói lớp của tôi</Text>
        </Pressable>
        <Pressable
          onPress={() => navigate?.('TutorRequests')}
          style={[styles.shortcutTile, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <LineIcon name="file-text" size={17} color={colors.skyText} />
          <Text style={[typography.caption, { color: colors.inkPrimary, fontWeight: '700' }]}>Yêu cầu & Ứng tuyển</Text>
        </Pressable>
      </View>

      {!tutorProfile?.verified ? (
        <CoralButton
          label="Xác minh eKYC CCCD & Gương mặt"
          variant="sun"
          icon="shield-check"
          onPress={() => navigate?.('NativeEkyc')}
        />
      ) : null}

      {/* Upcoming Lessons */}
      <CoralSectionHeader
        title="Buổi dạy sắp tới"
        actionLabel="Tất cả lớp"
        onAction={() => navigate?.('TutorClasses')}
      />
      {upcoming.length === 0 ? (
        <CoralEmptyState
          icon3d="empty_classes"
          title="Chưa có buổi dạy sắp tới"
          message="Tìm lớp phù hợp hoặc mở gói lớp mới để nhận học viên."
          actionLabel="Tìm lớp dạy"
          onAction={() => navigate?.('TutorFindStudents')}
        />
      ) : (
        <View style={styles.listGap}>
          {upcoming.map((lesson) => (
            <CoralCard
              key={lesson.id}
              onPress={() => navigate?.('TutorClassDetail', { lessonId: lesson.id })}
            >
              <View style={styles.rewardRow}>
                <CoralIcon3D name={subjectToCoralIconName(lesson.subject)} size={40} pedestal tone="sky" />
                <View style={styles.heroText}>
                  <Text numberOfLines={2} style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                    {lesson.title || lesson.subject}
                  </Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {lesson.learner || lesson.learnerName || 'Học viên'}
                  </Text>
                  <Text style={[typography.meta, { color: colors.inkMuted }]}>
                    {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                  </Text>
                </View>
                <CoralBadge tone="sky" label={lesson.format || 'Tại nhà'} />
              </View>
            </CoralCard>
          ))}
        </View>
      )}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    alignItems: 'flex-start',
  },
  heroActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  rewardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  shortcutRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  shortcutTile: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  listGap: {
    gap: spacing.sm,
  },
});
