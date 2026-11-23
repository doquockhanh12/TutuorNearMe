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
  return String(name || 'HV')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

const LESSON_STATUS_META = {
  checked_in: { label: 'Đang diễn ra', tone: 'warning' },
  confirmed: { label: 'Đã xác nhận', tone: 'accent' },
  upcoming: { label: 'Sắp diễn ra', tone: 'accent' },
  trial: { label: 'Học thử 45p', tone: 'info' },
  completed: { label: 'Đã hoàn thành', tone: 'success' },
  cancelled: { label: 'Đã hủy', tone: 'danger' },
  no_show: { label: 'Vắng mặt', tone: 'danger' },
};

export default function LearnerMyClassesScreen({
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
    profiles = [],
  } = useMobileDomain();

  const [activeTab, setActiveTab] = useState('courses');
  const [statusFilter, setStatusFilter] = useState('all');

  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;
  const profileMap = useMemo(
    () => Object.fromEntries((profiles || []).map((p) => [p.id, p])),
    [profiles],
  );

  const myLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.learnerId === user?.id)
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    [lessons, user?.id],
  );

  const filteredCourses = useMemo(() => {
    return fourWeekCourses.filter((c) => {
      if (statusFilter === 'all') return true;
      const courseLessons = myLessons.filter((l) => l.courseId === c.id);
      if (statusFilter === 'active') {
        return courseLessons.some((l) => ['confirmed', 'upcoming', 'checked_in', 'trial'].includes(l.status));
      }
      if (statusFilter === 'completed') {
        return courseLessons.length > 0 && courseLessons.every((l) => l.status === 'completed');
      }
      return true;
    });
  }, [fourWeekCourses, myLessons, statusFilter]);

  const filteredLessons = useMemo(() => {
    return myLessons.filter((l) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'active') {
        return ['confirmed', 'upcoming', 'checked_in', 'trial'].includes(l.status);
      }
      if (statusFilter === 'completed') return l.status === 'completed';
      return true;
    });
  }, [myLessons, statusFilter]);

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Lớp học của tôi"
          subtitle="Theo dõi khóa 4 tuần & từng buổi"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('LearnerProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      <SegmentTabs
        tabs={[
          { key: 'courses', label: 'Khóa 4 tuần', count: filteredCourses.length },
          { key: 'lessons', label: 'Từng buổi học', count: filteredLessons.length },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      <View style={styles.chipRow}>
        {[
          { key: 'all', label: 'Tất cả' },
          { key: 'active', label: 'Đang diễn ra' },
          { key: 'completed', label: 'Đã hoàn thành' },
        ].map((f) => (
          <FilterChip
            key={f.key}
            label={f.label}
            selected={statusFilter === f.key}
            onPress={() => setStatusFilter(f.key)}
          />
        ))}
      </View>

      {activeTab === 'courses' ? (
        filteredCourses.length === 0 ? (
          <EmptyStateBox
            icon="book-open"
            title="Chưa có khóa học 4 tuần nào"
            description="Tìm lớp gia sư phù hợp hoặc xem hồ sơ gia sư đã ứng tuyển tin đăng của bạn."
            action={
              <AppButton
                label="Tìm lớp gia sư"
                icon="search"
                onPress={() => navigate('LearnerSearch')}
              />
            }
          />
        ) : (
          <View style={styles.listGap}>
            {filteredCourses.map((course) => {
              const courseLessons = myLessons
                .filter((l) => l.courseId === course.id)
                .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
              const completedCount = courseLessons.filter((l) => l.status === 'completed').length;
              const targetLesson =
                courseLessons.find((l) =>
                  ['checked_in', 'confirmed', 'upcoming', 'trial'].includes(l.status),
                ) || courseLessons[0];
              return (
                <SurfaceCard
                  key={course.id}
                  accentRule={completedCount < courseLessons.length}
                  onPress={() =>
                    targetLesson &&
                    navigate('LearnerClassDetail', {
                      lessonId: targetLesson.id,
                      courseId: course.id,
                    })
                  }
                >
                  <View style={styles.topRow}>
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
                    Gia sư: {course.tutorName} · {course.place || course.area}
                  </Text>
                  <View style={styles.progressRow}>
                    <BadgePill
                      label={`${completedCount}/${courseLessons.length || course.totalSessions || 8} buổi hoàn thành`}
                      tone={completedCount === courseLessons.length && courseLessons.length > 0 ? 'success' : 'neutral'}
                    />
                    <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
                      Chi tiết →
                    </Text>
                  </View>
                </SurfaceCard>
              );
            })}
          </View>
        )
      ) : filteredLessons.length === 0 ? (
        <EmptyStateBox
          icon="calendar-days"
          title="Chưa có buổi học phù hợp bộ lọc"
          description="Thử chuyển sang mục Tất cả để xem đầy đủ lịch sử các buổi học."
        />
      ) : (
        <View style={styles.listGap}>
          {filteredLessons.slice(0, 30).map((lesson) => {
            const meta = LESSON_STATUS_META[lesson.status] || {
              label: lesson.status,
              tone: 'neutral',
            };
            const tutorName = profileMap[lesson.tutorId]?.name || lesson.tutorName || 'Gia sư';
            return (
              <SurfaceCard
                key={lesson.id}
                onPress={() =>
                  navigate('LearnerClassDetail', {
                    lessonId: lesson.id,
                    courseId: lesson.courseId,
                  })
                }
              >
                <View style={styles.topRow}>
                  <BadgePill label={meta.label} tone={meta.tone} />
                  <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                    {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                  </Text>
                </View>
                <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                  {lesson.title || lesson.subject}
                </Text>
                <View style={styles.progressRow}>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {tutorName} · {lesson.format || 'Tại nhà'}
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
