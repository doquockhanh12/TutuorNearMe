import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  BottomSheetModal,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { timeLabel } from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const CANCEL_WINDOW_CHOICES = [
  { key: 48, label: 'Báo trước trên 24h (Hoàn 100% học phí)' },
  { key: 6, label: 'Hủy sát giờ dưới 24h (Áp dụng chính sách đền bù)' },
];

export default function LearnerClassDetailScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const {
    lessons = [],
    profiles = [],
    submitAssignmentHomework,
    submitLessonReview,
    cancelLessonWithPenalty,
    rescheduleLesson,
    renewLesson,
    reportSuspiciousClass,
  } = useMobileDomain();

  const initialLesson = useMemo(() => {
    if (routeParams?.lessonId) {
      const exact = lessons.find((l) => l.id === routeParams.lessonId);
      if (exact) return exact;
    }
    if (routeParams?.courseId) {
      return lessons.find((l) => l.courseId === routeParams.courseId);
    }
    return lessons[0] || null;
  }, [routeParams?.lessonId, routeParams?.courseId, lessons]);

  const [selectedLessonId, setSelectedLessonId] = useState(initialLesson?.id || null);
  const activeLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) || initialLesson,
    [lessons, selectedLessonId, initialLesson],
  );

  const courseLessons = useMemo(() => {
    if (!activeLesson?.courseId) return activeLesson ? [activeLesson] : [];
    return lessons
      .filter((l) => l.courseId === activeLesson.courseId)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.start || 0) - (b.start || 0) || String(a.id || '').localeCompare(String(b.id || '')));
  }, [lessons, activeLesson]);

  const tutorProfile = useMemo(
    () => profiles.find((p) => p.id === activeLesson?.tutorId),
    [profiles, activeLesson?.tutorId],
  );

  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  // Homework Modal
  const [hwModalTarget, setHwModalTarget] = useState(null);
  const [hwNote, setHwNote] = useState('');

  // Review Modal
  const [reviewOpen, setReviewOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState('');

  // Cancel / Reschedule / Report Modals
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelHours, setCancelHours] = useState(48);
  const [cancelReason, setCancelReason] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');

  if (!activeLesson) {
    return (
      <ScreenShell header={<TopAppBar title="Chi tiết buổi học" onBack={goBack} />}>
        <EmptyStateBox
          icon="alert-circle"
          title="Không tìm thấy buổi học"
          action={<AppButton label="Quay lại" onPress={goBack} />}
        />
      </ScreenShell>
    );
  }

  const lessonIdx = Math.max(0, courseLessons.findIndex((l) => l.id === activeLesson.id));
  const safeLessonIndex = courseLessons.length > 0 ? lessonIdx + 1 : 1;
  const totalCourseCount = courseLessons.length || activeLesson.totalSessions || 1;
  const isCompleted = activeLesson.status === 'completed';
  const isCancelled = ['cancelled', 'no_show'].includes(activeLesson.status);
  const canModify = ['confirmed', 'upcoming', 'trial'].includes(activeLesson.status);

  const handleSubmitHomework = () => {
    setError('');
    if (!hwNote.trim()) {
      setError('Vui lòng nhập nội dung bài làm hoặc đường dẫn tệp đính kèm.');
      return;
    }
    const res = submitAssignmentHomework(activeLesson.id, hwModalTarget.id, {
      fileName: `BaiLam_${activeLesson.subject}_B${safeLessonIndex}.pdf`,
      note: hwNote.trim(),
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setHwModalTarget(null);
    setHwNote('');
    setBanner('Đã nộp bài tập thành công cho gia sư.');
  };

  const handleSubmitReview = () => {
    setError('');
    const res = submitLessonReview(activeLesson.id, {
      rating,
      comment: reviewText.trim() || 'Buổi học rõ ràng, đúng trọng tâm.',
      reviewerRole: 'learner',
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setReviewOpen(false);
    setReviewText('');
    setBanner('Đã gửi đánh giá cho buổi học.');
  };

  const handleCancel = () => {
    setError('');
    const res = cancelLessonWithPenalty(
      activeLesson.id,
      'learner',
      cancelHours,
      cancelReason.trim() || 'Học viên có việc bận đột xuất',
    );
    if (res?.error) {
      setError(res.error);
      return;
    }
    setCancelOpen(false);
    setCancelReason('');
    setBanner('Đã xử lý hủy buổi học và cập nhật ví ký quỹ theo đúng quy định.');
  };

  const handleReport = () => {
    setError('');
    if (!reportReason.trim()) {
      setError('Vui lòng mô tả cụ thể vấn đề cần báo cáo.');
      return;
    }
    const res = reportSuspiciousClass({
      lessonId: activeLesson.id,
      classPostId: activeLesson.classPostId,
      reason: reportReason.trim(),
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setReportOpen(false);
    setReportReason('');
    setBanner('Đã gửi báo cáo an toàn tới bộ phận hỗ trợ TutorNearMe.');
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title={`Buổi ${safeLessonIndex}/${totalCourseCount}`}
          subtitle={activeLesson.subject}
          onBack={goBack}
        />
      }
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      {error ? (
        <SurfaceCard>
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        </SurfaceCard>
      ) : null}

      {/* Course Session Selector if multiple sessions */}
      {courseLessons.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sessionTabs}>
          {courseLessons.map((item, idx) => {
            const active = item.id === activeLesson.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => setSelectedLessonId(item.id)}
                style={[
                  styles.sessionPill,
                  {
                    backgroundColor: active ? colors.accent : colors.surface,
                    borderColor: active ? colors.accent : colors.hairlineStrong,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onAccent : colors.inkPrimary, fontWeight: '600' }]}>
                  Buổi {idx + 1}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Overview Card */}
      <SurfaceCard accentRule>
        <View style={styles.headRow}>
          <BadgePill
            label={isCompleted ? 'Đã hoàn thành' : isCancelled ? 'Đã hủy' : 'Theo lịch 4 tuần'}
            tone={isCompleted ? 'success' : isCancelled ? 'danger' : 'accent'}
          />
          <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
            {formatVnd(activeLesson.sessionFee)}
          </Text>
        </View>
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
          {activeLesson.title || activeLesson.subject}
        </Text>
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          Gia sư: {tutorProfile?.name || activeLesson.tutorName || 'Gia sư'}
        </Text>
        <Text style={[typography.caption, typography.tabular, { color: colors.inkMuted }]}>
          {activeLesson.date} · {timeLabel(activeLesson.start)}–{timeLabel(activeLesson.end)} · {activeLesson.place || activeLesson.format}
        </Text>
      </SurfaceCard>

      {/* Learning Record & Materials */}
      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          Nội dung & Nhận xét buổi học
        </Text>
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          {activeLesson.topic || 'Chưa cập nhật chủ đề chi tiết'}
        </Text>
        {activeLesson.learningRecord?.progress ? (
          <View style={[styles.noteBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline }]}>
            <Text style={[typography.meta, { color: colors.accentInk }]}>Tiến độ ghi nhận:</Text>
            <Text style={[typography.caption, { color: colors.inkPrimary }]}>
              {activeLesson.learningRecord.progress}
            </Text>
          </View>
        ) : null}
        {(activeLesson.materials || []).length > 0 ? (
          <View style={styles.subList}>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>Tài liệu đính kèm:</Text>
            {activeLesson.materials.map((m) => (
              <View key={m.id} style={styles.materialRow}>
                <BadgePill label={m.name} icon="file-text" tone="neutral" />
              </View>
            ))}
          </View>
        ) : null}
      </SurfaceCard>

      {/* Homework Assignments */}
      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          Bài tập về nhà ({(activeLesson.homeworkList || []).length})
        </Text>
        {(activeLesson.homeworkList || []).length === 0 ? (
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Gia sư chưa giao bài tập cho buổi này.
          </Text>
        ) : (
          <View style={styles.subList}>
            {(activeLesson.homeworkList || []).map((hw) => {
              const submitted = (hw.submissions || []).length > 0;
              return (
                <View
                  key={hw.id}
                  style={[styles.hwBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline }]}
                >
                  <View style={styles.headRow}>
                    <Text style={[typography.cardTitle, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                      {hw.title}
                    </Text>
                    <BadgePill label={submitted ? 'Đã nộp bài' : 'Chưa nộp'} tone={submitted ? 'success' : 'warning'} />
                  </View>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>{hw.description}</Text>
                  <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                    Hạn nộp: {hw.dueDate || 'Theo buổi kế tiếp'}
                  </Text>
                  {!submitted ? (
                    <AppButton
                      label="Nộp bài tập"
                      variant="secondary"
                      icon="upload"
                      onPress={() => setHwModalTarget(hw)}
                    />
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </SurfaceCard>

      {/* Lesson Controls & Safety */}
      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Thao tác & An toàn</Text>
        <View style={styles.actionStack}>
          {isCompleted ? (
            <>
              <AppButton
                label="Đánh giá chất lượng buổi học"
                icon="star"
                onPress={() => setReviewOpen(true)}
              />
              <AppButton
                label="Gia hạn khóa học thêm 4 tuần"
                variant="secondary"
                onPress={() => {
                  const res = renewLesson(activeLesson.id, { weeks: 4 });
                  if (res?.error) setError(res.error);
                  else setBanner('Đã gửi yêu cầu gia hạn 4 tuần tiếp theo.');
                }}
              />
            </>
          ) : null}

          {canModify ? (
            <View style={styles.twoBtns}>
              <AppButton
                label="Đề nghị đổi giờ"
                variant="secondary"
                onPress={() => {
                  const res = rescheduleLesson(activeLesson.id, {
                    start: Math.min(1260, activeLesson.start + 30),
                  });
                  if (res?.error) setError(res.error);
                  else setBanner('Đã đề xuất dời giờ học thêm 30 phút.');
                }}
                style={styles.halfBtn}
              />
              <AppButton
                label="Hủy buổi học"
                variant="danger"
                onPress={() => setCancelOpen(true)}
                style={styles.halfBtn}
              />
            </View>
          ) : null}

          <AppButton
            label="An toàn & Chia sẻ chuyến đi (SOS)"
            variant="secondary"
            icon="shield-check"
            onPress={() => navigate('SafetyTrip', { lessonId: activeLesson.id })}
          />
          <AppButton
            label="Báo cáo lớp học bất thường"
            variant="ghost"
            icon="alert-circle"
            onPress={() => setReportOpen(true)}
          />
        </View>
      </SurfaceCard>

      {/* Homework Submit Modal */}
      <BottomSheetModal
        visible={Boolean(hwModalTarget)}
        onClose={() => setHwModalTarget(null)}
        title="Nộp bài tập về nhà"
        subtitle={hwModalTarget?.title}
      >
        <AppInput
          label="Ghi chú bài làm / Link file"
          value={hwNote}
          onChangeText={setHwNote}
          multiline
          placeholder="Ví dụ: Em đã giải xong 5 câu trong file đính kèm..."
        />
        <AppButton label="Xác nhận nộp bài" onPress={handleSubmitHomework} />
      </BottomSheetModal>

      {/* Review Modal */}
      <BottomSheetModal
        visible={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Đánh giá buổi học"
        subtitle={activeLesson.subject}
      >
        <View style={styles.chipRow}>
          {[5, 4, 3, 2, 1].map((s) => (
            <FilterChip key={s} label={`${s} ★`} selected={rating === s} onPress={() => setRating(s)} />
          ))}
        </View>
        <AppInput
          label="Nhận xét về gia sư"
          value={reviewText}
          onChangeText={setReviewText}
          multiline
          placeholder="Gia sư giảng dễ hiểu, đúng giờ..."
        />
        <AppButton label="Gửi đánh giá" onPress={handleSubmitReview} />
      </BottomSheetModal>

      {/* Cancel Modal */}
      <BottomSheetModal
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Xác nhận hủy buổi học"
        subtitle="Chính sách hoàn tiền ký quỹ minh bạch"
      >
        <View style={styles.subList}>
          {CANCEL_WINDOW_CHOICES.map((opt) => (
            <FilterChip
              key={opt.key}
              label={opt.label}
              selected={cancelHours === opt.key}
              onPress={() => setCancelHours(opt.key)}
            />
          ))}
        </View>
        <AppInput
          label="Lý do hủy buổi học"
          value={cancelReason}
          onChangeText={setCancelReason}
          placeholder="Ví dụ: Em bị trùng lịch kiểm tra ở trường"
        />
        <AppButton label="Xác nhận hủy buổi" variant="danger" onPress={handleCancel} />
      </BottomSheetModal>

      {/* Report Modal */}
      <BottomSheetModal
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        title="Báo cáo lớp học"
        subtitle="Hỗ trợ bảo vệ quyền lợi học viên"
      >
        <AppInput
          label="Nội dung phản ánh"
          value={reportReason}
          onChangeText={setReportReason}
          multiline
          placeholder="Mô tả chi tiết tình huống..."
        />
        <AppButton label="Gửi báo cáo" variant="danger" onPress={handleReport} />
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  sessionTabs: {
    gap: spacing.xs,
    flexDirection: 'row',
    paddingVertical: 2,
  },
  sessionPill: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  noteBox: {
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: 4,
  },
  subList: {
    gap: spacing.sm,
  },
  materialRow: {
    flexDirection: 'row',
  },
  hwBox: {
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.xs,
  },
  actionStack: {
    gap: spacing.sm,
  },
  twoBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
    minWidth: 0,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
