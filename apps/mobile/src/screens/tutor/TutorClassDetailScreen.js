import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import SosHoldButtonNative from '../../components/safety/SosHoldButtonNative';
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
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

export default function TutorClassDetailScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    lessons = [],
    tutorId,
    completeLesson,
    markLearnerNoShow,
    saveLessonLearningRecord,
    addLessonHomework,
    gradeAssignmentHomework,
    reviewLearner,
    triggerSOS,
  } = useMobileDomain();

  const initialLesson = useMemo(() => {
    if (routeParams?.lessonId) {
      const exact = lessons.find((l) => l.id === routeParams.lessonId);
      if (exact) return exact;
    }
    if (routeParams?.courseId) {
      return lessons.find((l) => l.courseId === routeParams.courseId);
    }
    return lessons.find((l) => l.tutorId === tutorId) || null;
  }, [routeParams, lessons, tutorId]);

  const [selectedLessonId, setSelectedLessonId] = useState(initialLesson?.id || null);
  const activeLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) || initialLesson,
    [lessons, selectedLessonId, initialLesson],
  );

  const courseLessons = useMemo(() => {
    if (!activeLesson?.courseId) return activeLesson ? [activeLesson] : [];
    return lessons
      .filter((l) => l.courseId === activeLesson.courseId)
      .sort(
        (a, b) =>
          String(a.date || '').localeCompare(String(b.date || '')) ||
          (a.start || 0) - (b.start || 0) ||
          String(a.id || '').localeCompare(String(b.id || '')),
      );
  }, [lessons, activeLesson]);

  const [progressNote, setProgressNote] = useState(activeLesson?.learningRecord?.progress || '');
  const [hwTitle, setHwTitle] = useState('');
  const [hwDesc, setHwDesc] = useState('');
  const [hwDueDate, setHwDueDate] = useState('2026-11-28');
  const [hwModalOpen, setHwModalOpen] = useState(false);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const [sosTriggered, setSosTriggered] = useState(false);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  if (!activeLesson) {
    return (
      <ScreenShell header={<TopAppBar title="Chi tiết buổi dạy" onBack={goBack} />}>
        <EmptyStateBox
          icon="alert-circle"
          title="Không tìm thấy buổi dạy"
          action={<AppButton label="Quay lại" onPress={goBack} />}
        />
      </ScreenShell>
    );
  }

  // Strictly safeLessonIndex everywhere (fixes Web runtime error)
  const rawIdx = courseLessons.findIndex((l) => l.id === activeLesson.id);
  const safeLessonIndex = rawIdx >= 0 ? rawIdx + 1 : 1;
  const totalSessions = courseLessons.length || activeLesson.totalSessions || 1;

  const isCompleted = activeLesson.status === 'completed';
  const isClosed = ['completed', 'cancelled', 'no_show'].includes(activeLesson.status);
  const canComplete = ['confirmed', 'upcoming', 'checked_in', 'trial'].includes(activeLesson.status);
  const netEstimated = Math.round(Number(activeLesson.sessionFee || 0) * 0.9);

  const handleSaveNotes = () => {
    setError('');
    const res = saveLessonLearningRecord(activeLesson.id, {
      progress: progressNote.trim() || 'Đã hoàn thành giáo án trọng tâm của buổi học.',
      topic: activeLesson.topic || activeLesson.subject,
    });
    if (res?.error) setError(res.error);
    else setBanner(`Đã lưu nhật ký giảng dạy Buổi ${safeLessonIndex}/${totalSessions}.`);
  };

  const handleCompleteLesson = () => {
    setError('');
    completeLesson(activeLesson.id);
    setBanner(
      `Đã hoàn thành Buổi ${safeLessonIndex}/${totalSessions}. Doanh thu ròng 90% (${formatVnd(netEstimated)}) đã được cập nhật và giải ngân theo trạng thái ký quỹ.`,
    );
  };

  const handleMarkNoShow = () => {
    setError('');
    const res = markLearnerNoShow(activeLesson.id, {
      note: 'Gia sư đã đến điểm hẹn đúng giờ và chờ đủ 15 phút.',
      confirmed: true,
    });
    if (res?.error) setError(res.error);
    else setBanner('Đã ghi nhận học viên vắng mặt và áp dụng chính sách bảo vệ thù lao.');
  };

  const handleCreateHomework = () => {
    setError('');
    if (!hwTitle.trim()) {
      setError('Vui lòng nhập tiêu đề bài tập.');
      return;
    }
    const res = addLessonHomework(activeLesson.id, {
      title: hwTitle.trim(),
      description: hwDesc.trim() || 'Làm đầy đủ các câu tự luận và nộp trước buổi học kế tiếp.',
      dueDate: hwDueDate,
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setHwModalOpen(false);
    setHwTitle('');
    setHwDesc('');
    setBanner(`Đã giao bài tập cho Buổi ${safeLessonIndex}.`);
  };

  const handleGradeFirstSubmission = (hw) => {
    const sub = hw.submissions?.[0];
    if (!sub) return;
    const res = gradeAssignmentHomework(activeLesson.id, hw.id, sub.id, {
      score: 9,
      feedback: 'Trình bày sạch sẽ, đúng phương pháp.',
    });
    if (res?.error) setError(res.error);
    else setBanner('Đã chấm điểm 9/10 cho bài nộp của học viên.');
  };

  const handleReviewLearner = () => {
    reviewLearner({
      lessonId: activeLesson.id,
      tutorId,
      learnerId: activeLesson.learnerId,
      rating,
      comment: reviewComment.trim() || 'Học viên tiếp thu nhanh và làm bài tập đầy đủ.',
    });
    setReviewOpen(false);
    setReviewComment('');
    setBanner('Đã gửi đánh giá 2 chiều cho học viên.');
  };

  const handleTriggerSos = () => {
    setSosTriggered(true);
    triggerSOS({
      lessonId: activeLesson.id,
      actorId: user?.id,
      actorRole: 'tutor',
      note: `SOS khẩn cấp từ gia sư tại ${activeLesson.place || 'buổi dạy'}`,
    });
    setBanner('Cảnh báo SOS đã được ghi nhận và phát tới hệ thống an toàn.');
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title={`Buổi ${safeLessonIndex}/${totalSessions}`}
          subtitle={`${activeLesson.subject} · ${activeLesson.learner}`}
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

      {courseLessons.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sessionTabs}>
          {courseLessons.map((item, idx) => {
            const active = item.id === activeLesson.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => {
                  setSelectedLessonId(item.id);
                  setProgressNote(item.learningRecord?.progress || '');
                }}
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

      {/* Overview & Fee Payout Info */}
      <SurfaceCard accentRule>
        <View style={styles.rowBetween}>
          <BadgePill
            label={
              isCompleted
                ? 'Đã hoàn thành & Giải ngân'
                : activeLesson.status === 'checked_in'
                  ? 'Đã check-in Camera + GPS'
                  : 'Chờ giảng dạy'
            }
            tone={isCompleted ? 'success' : activeLesson.status === 'checked_in' ? 'warning' : 'accent'}
          />
          <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
            {formatVnd(activeLesson.sessionFee)}
          </Text>
        </View>
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
          {activeLesson.title || activeLesson.subject}
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Thực nhận (90% sau 10% phí sàn): {formatVnd(netEstimated)} · {activeLesson.date} ({timeLabel(activeLesson.start)}–{timeLabel(activeLesson.end)})
        </Text>
        <Text style={[typography.caption, { color: colors.inkMuted }]}>
          Địa điểm: {activeLesson.place || activeLesson.format}
        </Text>
      </SurfaceCard>

      {/* Check-in & Lesson Completion Actions */}
      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Điều phối buổi dạy</Text>
        <View style={styles.stackGap}>
          {canComplete ? (
            <>
              <AppButton
                label="Check-in Camera & GPS"
                variant="secondary"
                icon="camera"
                onPress={() => navigate('MobileAttendanceCapture', { lessonId: activeLesson.id })}
              />
              <AppButton
                label={`Hoàn thành & Nhận ${formatVnd(netEstimated)}`}
                icon="check-circle"
                onPress={handleCompleteLesson}
              />
              <AppButton
                label="Báo học viên vắng mặt (No-show)"
                variant="ghost"
                onPress={handleMarkNoShow}
              />
            </>
          ) : null}
          {isCompleted ? (
            <AppButton
              label="Đánh giá thái độ học tập học viên"
              icon="star"
              onPress={() => setReviewOpen(true)}
            />
          ) : null}
          <AppButton
            label="Chia sẻ lộ trình an toàn"
            variant="secondary"
            icon="navigation"
            onPress={() => navigate('SafetyTrip', { lessonId: activeLesson.id })}
          />
          {!isClosed ? (
            <SosHoldButtonNative triggered={sosTriggered} onTrigger={handleTriggerSos} />
          ) : null}
        </View>
      </SurfaceCard>

      {/* Teaching Note */}
      <SurfaceCard>
        <AppInput
          label={`Nhật ký & tiến độ Buổi ${safeLessonIndex}/${totalSessions}`}
          value={progressNote}
          onChangeText={setProgressNote}
          multiline
          placeholder="Ghi chú nội dung đã giảng, điểm mạnh & bài cần ôn của học viên..."
        />
        <AppButton label="Lưu nhật ký giảng dạy" variant="secondary" onPress={handleSaveNotes} />
      </SurfaceCard>

      {/* Homework Assignment & Grading */}
      <SurfaceCard>
        <View style={styles.rowBetween}>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
            Bài tập đã giao ({(activeLesson.homeworkList || []).length})
          </Text>
          <AppButton
            label="Giao bài"
            icon="plus"
            variant="secondary"
            fullWidth={false}
            onPress={() => setHwModalOpen(true)}
          />
        </View>
        {(activeLesson.homeworkList || []).map((hw) => (
          <View
            key={hw.id}
            style={[styles.hwBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline }]}
          >
            <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>{hw.title}</Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>{hw.description}</Text>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>
              Hạn nộp: {hw.dueDate || 'Buổi sau'} · {(hw.submissions || []).length} bài đã nộp
            </Text>
            {(hw.submissions || []).length > 0 ? (
              <AppButton
                label="Chấm nhanh 9/10"
                variant="secondary"
                onPress={() => handleGradeFirstSubmission(hw)}
              />
            ) : null}
          </View>
        ))}
      </SurfaceCard>

      {/* Homework Modal */}
      <BottomSheetModal
        visible={hwModalOpen}
        onClose={() => setHwModalOpen(false)}
        title="Giao bài tập về nhà"
        subtitle={`Buổi ${safeLessonIndex}/${totalSessions} · ${activeLesson.subject}`}
      >
        <AppInput
          label="Tiêu đề bài tập"
          value={hwTitle}
          onChangeText={setHwTitle}
          placeholder="Ví dụ: Đề luyện tập phương trình bậc hai"
        />
        <AppInput
          label="Hướng dẫn chi tiết"
          value={hwDesc}
          onChangeText={setHwDesc}
          multiline
          placeholder="Giải từ bài 1 đến bài 6 trong đề cương..."
        />
        <AppInput label="Hạn nộp" value={hwDueDate} onChangeText={setHwDueDate} />
        <AppButton label="Giao bài ngay" onPress={handleCreateHomework} />
      </BottomSheetModal>

      {/* Review Learner Modal */}
      <BottomSheetModal
        visible={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Đánh giá học viên"
        subtitle={activeLesson.learner}
      >
        <View style={styles.chipWrap}>
          {[5, 4, 3, 2, 1].map((s) => (
            <FilterChip key={s} label={`${s} ★`} selected={rating === s} onPress={() => setRating(s)} />
          ))}
        </View>
        <AppInput
          label="Nhận xét buổi học"
          value={reviewComment}
          onChangeText={setReviewComment}
          multiline
          placeholder="Học viên hợp tác tốt, chuẩn bị bài kỹ..."
        />
        <AppButton label="Gửi đánh giá 2 chiều" onPress={handleReviewLearner} />
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  sessionTabs: {
    gap: spacing.xs,
    flexDirection: 'row',
  },
  sessionPill: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  stackGap: {
    gap: spacing.sm,
  },
  hwBox: {
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.xs,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
