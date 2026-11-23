import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SegmentTabs,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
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

const STATUS_META = {
  checked_in: { label: 'Đã check-in', tone: 'warning' },
  confirmed: { label: 'Đã xác nhận', tone: 'accent' },
  upcoming: { label: 'Sắp dạy', tone: 'accent' },
  trial: { label: 'Học thử 45p', tone: 'info' },
  completed: { label: 'Hoàn thành', tone: 'success' },
  cancelled: { label: 'Đã hủy', tone: 'danger' },
  no_show: { label: 'Học viên vắng', tone: 'danger' },
};

export default function TutorClassesScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    lessons = [],
    fourWeekCourses = [],
    notifications = [],
    tutorId,
  } = useMobileDomain();

  const [activeTab, setActiveTab] = useState('courses');
  const [filterKey, setFilterKey] = useState('all');

  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;

  const myLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.tutorId === tutorId)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    [lessons, tutorId],
  );

  const filteredCourses = useMemo(() => {
    return fourWeekCourses.filter((c) => {
      if (filterKey === 'all') return true;
      const clsLessons = myLessons.filter((l) => l.courseId === c.id);
      if (filterKey === 'active') {
        return clsLessons.some((l) => ['checked_in', 'confirmed', 'upcoming', 'trial'].includes(l.status));
      }
      if (filterKey === 'completed') {
        return clsLessons.length > 0 && clsLessons.every((l) => l.status === 'completed');
      }
      return true;
    });
  }, [fourWeekCourses, myLessons, filterKey]);

  const filteredLessons = useMemo(() => {
    return myLessons.filter((l) => {
      if (filterKey === 'all') return true;
      if (filterKey === 'active') {
        return ['checked_in', 'confirmed', 'upcoming', 'trial'].includes(l.status);
      }
      if (filterKey === 'completed') return l.status === 'completed';
      return true;
    });
  }, [myLessons, filterKey]);

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Lớp đang dạy"
          subtitle="Khóa 4 tuần & Điểm danh buổi học"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('TutorProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      <SegmentTabs
        tabs={[
          { key: 'courses', label: 'Khóa 4 tuần', count: filteredCourses.length },
          { key: 'lessons', label: 'Từng buổi dạy', count: filteredLessons.length },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      <View style={styles.chipRow}>
        {[
          { key: 'all', label: 'Tất cả' },
          { key: 'active', label: 'Sắp & đang dạy' },
          { key: 'completed', label: 'Hoàn thành' },
        ].map((f) => (
          <FilterChip
            key={f.key}
            label={f.label}
            selected={filterKey === f.key}
            onPress={() => setFilterKey(f.key)}
          />
        ))}
      </View>

      {activeTab === 'courses' ? (
        filteredCourses.length === 0 ? (
          <EmptyStateBox
            icon="book-open"
            title="Chưa có khóa dạy 4 tuần nào"
            description="Ứng tuyển lớp học viên hoặc mở gói lớp mới để bắt đầu lịch dạy cố định."
            action={
              <AppButton
                label="Tìm lớp học viên"
                icon="search"
                onPress={() => navigate('TutorFindStudents')}
              />
            }
          />
        ) : (
          <View style={styles.listGap}>
            {filteredCourses.map((course) => {
              const clsLessons = myLessons
                .filter((l) => l.courseId === course.id)
                .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
              const completedCount = clsLessons.filter((l) => l.status === 'completed').length;
              const targetLesson =
                clsLessons.find((l) =>
                  ['checked_in', 'confirmed', 'upcoming', 'trial'].includes(l.status),
                ) || clsLessons[0];
              return (
                <SurfaceCard
                  key={course.id}
                  accentRule={completedCount < clsLessons.length}
                  onPress={() =>
                    targetLesson &&
                    navigate('TutorClassDetail', {
                      lessonId: targetLesson.id,
                      courseId: course.id,
                    })
                  }
                >
                  <View style={styles.rowBetween}>
                    <BadgePill
                      label={`${course.subject} · ${course.format || 'Tại nhà'}`}
                      tone="accent"
                    />
                    <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                      {formatVnd(course.fee)}/buổi
                    </Text>
                  </View>
                  <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                    {course.title}
                  </Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    Học viên: {course.learnerName} · {course.place || course.area}
                  </Text>
                  <View style={styles.rowBetween}>
                    <BadgePill
                      label={`${completedCount}/${clsLessons.length || course.totalSessions || 8} buổi xong`}
                      tone={completedCount === clsLessons.length && clsLessons.length > 0 ? 'success' : 'neutral'}
                    />
                    <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
                      Quản lý lớp →
                    </Text>
                  </View>
                </SurfaceCard>
              );
            })}
          </View>
        )
      ) : (
        <View style={styles.listGap}>
          {filteredLessons.slice(0, 35).map((lesson) => {
            const meta = STATUS_META[lesson.status] || { label: lesson.status, tone: 'neutral' };
            return (
              <SurfaceCard
                key={lesson.id}
                onPress={() =>
                  navigate('TutorClassDetail', {
                    lessonId: lesson.id,
                    courseId: lesson.courseId,
                  })
                }
              >
                <View style={styles.rowBetween}>
                  <BadgePill label={meta.label} tone={meta.tone} />
                  <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                    {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                  </Text>
                </View>
                <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                  {lesson.title || lesson.subject}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {lesson.learner} · {lesson.format || 'Tại nhà'}
                  </Text>
                  <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                    {formatVnd(lesson.sessionFee)}
                  </Text>
                </View>
              </SurfaceCard>
            );
          })}
        </View>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  listGap: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
});
