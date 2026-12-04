import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LineIcon } from '../../components/coral/LineIcon';
import { localDateKey, requestIsCompleted, timeLabel, weekDates } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useSavedTutors } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * M07 — Learner Dashboard Screen (Coral Bloom Hero + KPI Grid + 4-Week Courses + Upcoming Lessons).
 */
export default function LearnerDashboardScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    lessons = [],
    requests = [],
    classPosts = [],
    profiles = [],
    fourWeekCourses = [],
  } = useMobileDomain();
  const [savedIds = []] = useSavedTutors();

  const myLessons = useMemo(
    () => (lessons || []).filter((l) => l.learnerId === user?.id),
    [lessons, user?.id],
  );

  const weekKeySet = useMemo(() => new Set(weekDates(0).map(localDateKey)), []);
  const thisWeekCount = useMemo(
    () => myLessons.filter((l) => weekKeySet.has(String(l.date || '').slice(0, 10))).length,
    [myLessons, weekKeySet],
  );

  const upcomingLessons = useMemo(
    () =>
      myLessons
        .filter((l) => ['confirmed', 'upcoming', 'pending'].includes(l.status))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0))
        .slice(0, 4),
    [myLessons],
  );

  const pendingReqCount = useMemo(() => {
    const reqs = (requests || []).filter(
      (r) => r.learnerId === user?.id && r.status === 'pending' && !requestIsCompleted({ lessons }, r),
    ).length;
    const posts = (classPosts || []).filter((p) => p.learnerId === user?.id && p.status === 'open').length;
    return reqs + posts;
  }, [requests, classPosts, lessons, user?.id]);

  const savedTutors = useMemo(
    () => (profiles || []).filter((p) => savedIds.includes(p.id)).slice(0, 3),
    [profiles, savedIds],
  );

  const activeCourses = useMemo(
    () => (fourWeekCourses || []).filter((c) => c.learnerId === user?.id).slice(0, 3),
    [fourWeekCourses, user?.id],
  );

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Tổng quan học tập"
          subtitle={user?.fullName || 'Học viên'}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      {/* Hero Banner */}
      <CoralCard variant="coralTint" style={styles.heroCard}>
        <View style={styles.heroTop}>
          <View style={styles.heroText}>
            <CoralBadge
              tone="coral"
              icon="shield-check"
              label={user?.accountType === 'parent' ? 'Phụ huynh quản lý' : 'Học viên 1-1'}
            />
            <Text style={[typography.pageTitle, { color: colors.inkPrimary, marginTop: 4 }]}>
              Xin chào, {String(user?.fullName || 'bạn').split(' ').slice(-2).join(' ')}
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Theo dõi lớp học, lịch tuần chuẩn và kết nối gia sư gần khu vực của bạn.
            </Text>
          </View>
          <CoralIcon3D name="one_on_one_tutoring" size={56} pedestal tone="sun" />
        </View>

        <View style={styles.heroActions}>
          <CoralButton
            label="Tìm gia sư"
            icon="search"
            size="sm"
            onPress={() => navigate?.('LearnerSearch')}
            style={styles.halfBtn}
          />
          <CoralButton
            label="Đăng tìm lớp"
            variant="sun"
            icon="plus"
            size="sm"
            onPress={() => navigate?.('LearnerPostClass')}
            style={styles.halfBtn}
          />
        </View>
      </CoralCard>

      {/* Balanced 2x2 KPI Grid */}
      <CoralKpiGrid
        items={[
          {
            key: 'courses',
            label: 'Khóa học 4 tuần',
            value: `${activeCourses.length}`,
            meta: 'Lộ trình đang theo học',
            icon: 'book-open',
            tone: 'coral',
          },
          {
            key: 'week',
            label: 'Buổi tuần này',
            value: `${thisWeekCount}`,
            meta: 'Khớp lịch thực tế',
            icon: 'calendar-days',
            tone: 'sky',
          },
          {
            key: 'pending',
            label: 'Yêu cầu mở',
            value: `${pendingReqCount}`,
            meta: 'Chờ gia sư xác nhận',
            icon: 'clock',
            tone: 'sun',
          },
          {
            key: 'saved',
            label: 'Gia sư đã lưu',
            value: `${savedIds.length}`,
            meta: 'Danh sách quan tâm',
            icon: 'bookmark',
            tone: 'purple',
          },
        ]}
      />

      {/* Quick Shortcuts */}
      <View style={styles.shortcutRow}>
        <Pressable
          onPress={() => navigate?.('LearnerRequests')}
          style={[styles.shortcutTile, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <LineIcon name="file-text" size={18} color={colors.brand} />
          <Text style={[typography.caption, { color: colors.inkPrimary, fontWeight: '700' }]}>
            Yêu cầu & Bài đăng
          </Text>
        </Pressable>
        <Pressable
          onPress={() => navigate?.('LearnerSchedule')}
          style={[styles.shortcutTile, { backgroundColor: colors.surface, borderColor: colors.border }]}
        >
          <LineIcon name="calendar-days" size={18} color={colors.skyText} />
          <Text style={[typography.caption, { color: colors.inkPrimary, fontWeight: '700' }]}>
            Xem thời khóa biểu
          </Text>
        </Pressable>
      </View>

      {/* Upcoming Lessons */}
      <CoralSectionHeader
        title="Buổi học sắp tới"
        actionLabel="Tất cả lớp"
        onAction={() => navigate?.('LearnerMyClasses')}
      />
      {upcomingLessons.length === 0 ? (
        <CoralEmptyState
          icon3d="empty_classes"
          title="Chưa có buổi học sắp tới"
          message="Tìm gia sư hoặc đăng bài tìm lớp để lên lịch học 4 tuần đầu tiên."
          actionLabel="Tìm gia sư ngay"
          onAction={() => navigate?.('LearnerSearch')}
        />
      ) : (
        <View style={styles.listGap}>
          {upcomingLessons.map((lesson) => {
            const matchedTutor = (profiles || []).find((p) => p.id === lesson.tutorId);
            const tutorLabel = lesson.tutorName || matchedTutor?.name || 'Gia sư 1-1';
            return (
              <CoralCard
                key={lesson.id}
                onPress={() => navigate?.('LearnerClassDetail', { lessonId: lesson.id })}
              >
                <View style={styles.rowItem}>
                  <CoralIcon3D name={subjectToCoralIconName(lesson.subject)} size={40} pedestal tone="sky" />
                  <View style={styles.rowCol}>
                    <Text numberOfLines={2} style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {lesson.title || lesson.subject}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary }]}>
                      {tutorLabel} · {lesson.date} ({timeLabel(lesson.start)}–{timeLabel(lesson.end)})
                    </Text>
                  </View>
                  <CoralBadge tone="sky" label={lesson.format || '1 kèm 1'} />
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}

      {/* Saved Tutors Preview */}
      {savedTutors.length > 0 ? (
        <View style={styles.sectionBlock}>
          <CoralSectionHeader
            title="Gia sư đã quan tâm"
            actionLabel="Khám phá thêm"
            onAction={() => navigate?.('LearnerSearch')}
          />
          <View style={styles.listGap}>
            {savedTutors.map((tutor) => (
              <CoralCard
                key={tutor.id}
                onPress={() => navigate?.('TutorPublicProfile', { tutorId: tutor.id })}
              >
                <View style={styles.rowItem}>
                  <CoralIcon3D
                    name={subjectToCoralIconName(tutor.subjects?.[0])}
                    size={38}
                    pedestal
                    tone="coral"
                  />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{tutor.name}</Text>
                    <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary }]}>
                      {(tutor.subjects || []).join(', ')} · {formatVnd(tutor.price || 180000)}/buổi
                    </Text>
                  </View>
                  <LineIcon name="chevron-right" size={18} color={colors.inkMuted} />
                </View>
              </CoralCard>
            ))}
          </View>
        </View>
      ) : null}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    gap: spacing.md,
  },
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
  halfBtn: {
    flex: 1,
  },
  shortcutRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  shortcutTile: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  listGap: {
    gap: spacing.sm,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
