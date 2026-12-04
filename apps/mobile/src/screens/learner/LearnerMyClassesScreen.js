import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const STATUS_BADGE = {
  confirmed: { tone: 'sky', label: 'Sắp diễn ra' },
  upcoming: { tone: 'sky', label: 'Sắp diễn ra' },
  pending: { tone: 'sun', label: 'Chờ xác nhận' },
  ongoing: { tone: 'coral', label: 'Đang diễn ra' },
  completed: { tone: 'lime', label: 'Đã hoàn thành' },
  cancelled: { tone: 'danger', label: 'Đã hủy' },
};

/**
 * M12 — Learner My Classes Screen (4-Week Course Bundles + Scoped Lesson Cards).
 */
export default function LearnerMyClassesScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { lessons = [], fourWeekCourses = [], profiles = [] } = useMobileDomain();
  const [filter, setFilter] = useState('active');

  const myLessons = useMemo(
    () =>
      (lessons || [])
        .filter((l) => l.learnerId === user?.id)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    [lessons, user?.id],
  );

  const visibleLessons = useMemo(() => {
    if (filter === 'completed') {
      return myLessons.filter((l) => l.status === 'completed');
    }
    if (filter === 'cancelled') {
      return myLessons.filter((l) => ['cancelled', 'no_show'].includes(l.status));
    }
    return myLessons.filter((l) => !['completed', 'cancelled', 'no_show'].includes(l.status));
  }, [myLessons, filter]);

  const myCourses = useMemo(
    () => (fourWeekCourses || []).filter((c) => c.learnerId === user?.id),
    [fourWeekCourses, user?.id],
  );

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Lớp học của tôi"
          subtitle={`${myLessons.length} buổi học`}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      {myCourses.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <CoralSectionHeader title="Lộ trình 4 tuần đang theo" />
          {myCourses.slice(0, 3).map((course) => {
            const doneCount = course.completedSessions ?? course.completedCount ?? 0;
            const totalCount = course.totalSessions || 8;
            const isDone = (course.courseStatus || course.status) === 'completed' || doneCount >= totalCount;
            return (
              <CoralCard key={course.id} variant="coralTint" style={{ gap: spacing.xs }}>
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(course.subject)} size={40} pedestal tone="sun" />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {course.title || course.subject}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {course.tutorName || 'Gia sư'} · Hoàn thành {doneCount}/{totalCount} buổi
                    </Text>
                  </View>
                  <CoralBadge
                    tone={isDone ? 'lime' : 'coral'}
                    label={isDone ? 'Hoàn tất' : 'Đang học'}
                  />
                </View>
              </CoralCard>
            );
          })}
        </View>
      ) : null}

      <LucianCategoryBar
        items={[
          { key: 'active', label: 'Đang học' },
          { key: 'completed', label: 'Đã xong' },
          { key: 'cancelled', label: 'Đã hủy' },
        ]}
        activeKey={filter}
        onSelect={setFilter}
      />

      {visibleLessons.length === 0 ? (
        <CoralEmptyState
          icon3d="empty_classes"
          title="Chưa có buổi học nào trong mục này"
          message="Tìm gia sư phù hợp để mở lớp học đầu tiên."
          actionLabel="Tìm gia sư"
          onAction={() => navigate?.('LearnerSearch')}
        />
      ) : (
        <View style={styles.listGap}>
          {visibleLessons.map((lesson) => {
            const meta = STATUS_BADGE[lesson.status] || { tone: 'neutral', label: lesson.status };
            const tutor = (profiles || []).find((p) => p.id === lesson.tutorId);
            const tutorLabel = lesson.tutorName || tutor?.name || 'Gia sư 1-1';
            return (
              <CoralCard
                key={lesson.id}
                onPress={() => navigate?.('LearnerClassDetail', { lessonId: lesson.id })}
              >
                <View style={styles.rowTop}>
                  <CoralIcon3D
                    name={subjectToCoralIconName(lesson.subject)}
                    size={40}
                    pedestal
                    tone={meta.tone === 'lime' ? 'lime' : 'sky'}
                  />
                  <View style={styles.rowCol}>
                    <Text numberOfLines={2} style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {lesson.title || lesson.subject}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary }]}>
                      {tutorLabel} · {lesson.date} ({timeLabel(lesson.start)}–{timeLabel(lesson.end)})
                    </Text>
                  </View>
                  <View style={styles.rightCol}>
                    <CoralBadge tone={meta.tone} label={meta.label} />
                    <Text style={[typography.meta, { color: colors.inkPrimary }]}>
                      {formatVnd(lesson.sessionFee || lesson.feePerSessionMinor || 0)}
                    </Text>
                  </View>
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  listGap: {
    gap: spacing.sm,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rightCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
});
