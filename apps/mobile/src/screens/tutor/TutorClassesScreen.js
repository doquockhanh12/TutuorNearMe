import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { timeLabel } from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const STATUS_META = {
  pending: { tone: 'sun', label: 'Chờ xác nhận' },
  confirmed: { tone: 'sky', label: 'Sắp dạy' },
  upcoming: { tone: 'sky', label: 'Sắp dạy' },
  ongoing: { tone: 'coral', label: 'Đang dạy' },
  completed: { tone: 'lime', label: 'Hoàn tất' },
  cancelled: { tone: 'danger', label: 'Đã hủy' },
};

/**
 * M23 — Tutor My Classes & 4-Week Courses Screen.
 */
export default function TutorClassesScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const [tutorProfile] = useTutorProfile();
  const { lessons = [], fourWeekCourses = [] } = useMobileDomain();
  const [filter, setFilter] = useState('active');

  const myLessons = useMemo(
    () => (lessons || []).filter((l) => l.tutorId === tutorProfile?.id),
    [lessons, tutorProfile?.id],
  );

  const counts = useMemo(
    () => ({
      active: myLessons.filter((l) => !['completed', 'cancelled', 'no_show'].includes(l.status)).length,
      completed: myLessons.filter((l) => l.status === 'completed').length,
      cancelled: myLessons.filter((l) => ['cancelled', 'no_show'].includes(l.status)).length,
    }),
    [myLessons],
  );

  const visible = useMemo(() => {
    const filtered =
      filter === 'completed'
        ? myLessons.filter((l) => l.status === 'completed')
        : filter === 'cancelled'
          ? myLessons.filter((l) => ['cancelled', 'no_show'].includes(l.status))
          : myLessons.filter((l) => !['completed', 'cancelled', 'no_show'].includes(l.status));

    return [...filtered].sort((a, b) => {
      const dateCmp = String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0);
      return filter === 'active' ? dateCmp : -dateCmp;
    });
  }, [myLessons, filter]);

  const myCourses = useMemo(
    () =>
      (fourWeekCourses || []).filter((c) => {
        if (c.tutorId !== tutorProfile?.id) return false;
        const doneCount = c.completedSessions ?? c.completedCount ?? 0;
        const totalCount = c.totalSessions || 8;
        const isDone = (c.courseStatus || c.status) === 'completed' || doneCount >= totalCount;
        if (filter === 'completed') return isDone;
        if (filter === 'cancelled') return c.status === 'cancelled';
        return !isDone && c.status !== 'cancelled';
      }),
    [fourWeekCourses, tutorProfile?.id, filter],
  );

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Lớp đang dạy"
          subtitle={`${myLessons.length} buổi học`}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      <LucianCategoryBar
        items={[
          { key: 'active', label: 'Đang dạy', count: counts.active },
          { key: 'completed', label: 'Đã hoàn tất', count: counts.completed },
          { key: 'cancelled', label: 'Đã hủy', count: counts.cancelled },
        ]}
        activeKey={filter}
        onSelect={setFilter}
      />

      {myCourses.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <CoralSectionHeader title={`Khóa 4 tuần (${myCourses.length})`} />
          {myCourses.map((course) => {
            const doneCount = course.completedSessions ?? course.completedCount ?? 0;
            const totalCount = course.totalSessions || 8;
            const isDone = (course.courseStatus || course.status) === 'completed' || doneCount >= totalCount;
            const linkedLesson = myLessons.find(
              (l) =>
                (course.lessonIds || []).includes(l.id) ||
                (l.subject === course.subject && (!course.learnerId || l.learnerId === course.learnerId)),
            );
            return (
              <CoralCard
                key={course.id}
                variant="coralTint"
                onPress={linkedLesson ? () => navigate?.('TutorClassDetail', { lessonId: linkedLesson.id }) : undefined}
                style={{ gap: spacing.xs }}
              >
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(course.subject)} size={40} pedestal tone="sun" />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {course.title || course.subject}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {course.learnerName || 'Học viên'} · {doneCount}/{totalCount} buổi
                    </Text>
                  </View>
                  <CoralBadge tone={isDone ? 'lime' : 'coral'} label={isDone ? 'Hoàn tất' : 'Đang dạy'} />
                </View>
              </CoralCard>
            );
          })}
        </View>
      ) : null}

      {visible.length === 0 ? (
        <CoralEmptyState
          icon3d="empty_classes"
          title="Chưa có buổi dạy nào"
          message="Ứng tuyển lớp học mới hoặc mở gói lớp để kết nối học viên."
          actionLabel="Tìm lớp dạy"
          onAction={() => navigate?.('TutorFindStudents')}
        />
      ) : (
        <View style={styles.listGap}>
          {visible.map((lesson) => {
            const meta = STATUS_META[lesson.status] || { tone: 'neutral', label: lesson.status };
            const feeVal = lesson.sessionFee ?? lesson.feePerSessionMinor;
            return (
              <CoralCard
                key={lesson.id}
                onPress={() => navigate?.('TutorClassDetail', { lessonId: lesson.id })}
              >
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(lesson.subject)} size={40} pedestal tone="sky" />
                  <View style={styles.rowCol}>
                    <Text numberOfLines={2} style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {lesson.title || lesson.subject}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {lesson.learner || lesson.learnerName || 'Học viên'}
                    </Text>
                    <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                      {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                    </Text>
                  </View>
                  <View style={styles.rightCol}>
                    <CoralBadge tone={meta.tone} label={meta.label} />
                    <Text style={[typography.meta, typography.tabular, { color: colors.inkPrimary }]}>
                      {feeVal != null && Number(feeVal) > 0 ? formatVnd(feeVal) : 'Theo gói'}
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
