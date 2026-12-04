import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { timeLabel } from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const STATUS_BADGE = {
  confirmed: { tone: 'sky', label: 'Sắp dạy' },
  upcoming: { tone: 'sky', label: 'Sắp dạy' },
  ongoing: { tone: 'coral', label: 'Đang dạy' },
  completed: { tone: 'lime', label: 'Đã hoàn thành' },
  cancelled: { tone: 'danger', label: 'Đã hủy' },
};

/**
 * M24 — Tutor Class Detail Screen.
 * Supports Check-in (M34), Safety Trip (M35), saving Learning Record, adding Homework,
 * grading submissions, completing lesson, reporting Learner No-Show, and cancelling.
 */
export default function TutorClassDetailScreen({ routeParams = {}, navigate, goBack }) {
  const { colors } = useAppTheme();
  const [tutorProfile] = useTutorProfile();
  const {
    lessons = [],
    twoWayReviews = [],
    saveLessonLearningRecord,
    addLessonHomework,
    gradeAssignmentHomework,
    completeLesson,
    markLearnerNoShow,
    cancelLessonWithPenalty,
    reviewLearner,
  } = useMobileDomain();

  const lesson = useMemo(
    () => (lessons || []).find((l) => l.id === routeParams?.lessonId && l.tutorId === tutorProfile?.id) || null,
    [lessons, routeParams?.lessonId, tutorProfile?.id],
  );

  const [topic, setTopic] = useState(lesson?.learningRecord?.topic ?? lesson?.topic ?? '');
  const [progress, setProgress] = useState(lesson?.learningRecord?.progress ?? lesson?.progress ?? '');
  const [notes, setNotes] = useState(lesson?.learningRecord?.notes ?? lesson?.notes ?? '');
  const [notice, setNotice] = useState(null);

  const [hwOpen, setHwOpen] = useState(false);
  const [hwTitle, setHwTitle] = useState('');
  const [hwDesc, setHwDesc] = useState('');

  const [reviewOpen, setReviewOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewNote, setReviewNote] = useState('');
  const [confirmOp, setConfirmOp] = useState(null);

  if (!lesson) {
    return (
      <CoralScreen header={<CoralHeader title="Chi tiết lớp dạy" onBack={goBack} showThemeToggle />}>
        <CoralEmptyState
          icon3d="empty_classes"
          title="Không tìm thấy buổi dạy"
          message="Buổi dạy không tồn tại hoặc không thuộc lịch dạy của bạn."
          actionLabel="Quay lại"
          onAction={goBack}
        />
      </CoralScreen>
    );
  }

  const meta = STATUS_BADGE[lesson.status] || { tone: 'neutral', label: lesson.status };
  const canTeach = ['confirmed', 'upcoming', 'ongoing'].includes(lesson.status);
  const canCancelLesson = ['confirmed', 'upcoming', 'pending'].includes(lesson.status);
  const isCompleted = lesson.status === 'completed';
  const alreadyReviewedLearner = (twoWayReviews || []).some(
    (r) => r.lessonId === lesson.id && r.reviewerRole === 'tutor',
  );

  const handleSaveNotes = () => {
    setNotice(null);
    const res = saveLessonLearningRecord?.(lesson.id, {
      topic: topic.trim() || lesson.topic,
      progress: progress.trim(),
      notes: notes.trim(),
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'success', msg: 'Đã lưu nhật ký tiến độ buổi học.' });
  };

  const handleAddHomework = () => {
    if (!hwTitle.trim()) {
      setNotice({ tone: 'danger', msg: 'Vui lòng nhập tiêu đề bài tập.' });
      return;
    }
    const res = addLessonHomework?.(lesson.id, {
      title: hwTitle.trim(),
      description: hwDesc.trim() || 'Hoàn thành trước buổi học kế tiếp.',
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setHwOpen(false);
    setHwTitle('');
    setHwDesc('');
    setNotice({ tone: 'success', msg: 'Đã giao bài tập về nhà cho học viên.' });
  };

  const handleGrade = (hwId, subId) => {
    const res = gradeAssignmentHomework?.(lesson.id, hwId, subId, {
      score: '9/10',
      feedback: 'Nắm vững kiến thức, trình bày rõ ràng.',
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'success', msg: 'Đã chấm điểm và gửi nhận xét cho học viên.' });
  };

  const handleComplete = () => {
    const res = completeLesson?.(lesson.id);
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'success', msg: 'Đã xác nhận hoàn thành buổi dạy và ghi nhận thu nhập ròng.' });
  };

  const handleNoShow = () => {
    const res = markLearnerNoShow?.(lesson.id, {
      confirmed: true,
      reason: 'Đã chờ quá 15 phút từ giờ hẹn và liên hệ học viên không phản hồi.',
    });
    if (typeof res === 'string' && res.trim()) {
      setNotice({ tone: 'danger', msg: res });
      return;
    }
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'warning', msg: 'Đã ghi nhận học viên vắng mặt không báo trước.' });
  };

  const handleCancel = () => {
    const res = cancelLessonWithPenalty?.(lesson.id, 'tutor', 24, 'Việc đột xuất không thể dạy');
    if (typeof res === 'string' && res.trim()) {
      setNotice({ tone: 'danger', msg: res });
      return;
    }
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'info', msg: 'Đã hủy buổi dạy và hoàn ký quỹ theo quy định.' });
  };

  const handleReviewLearner = () => {
    reviewLearner?.({
      lessonId: lesson.id,
      learnerId: lesson.learnerId,
      tutorId: lesson.tutorId,
      studentAttitudeRating: rating,
      punctualityRating: rating,
      comment: reviewNote.trim() || 'Học viên hợp tác tốt và chuẩn bị bài đầy đủ.',
    });
    setReviewOpen(false);
    setNotice({ tone: 'success', msg: 'Đã gửi đánh giá tinh thần học tập của học viên.' });
  };

  const homeworkList = lesson.homeworkList || [];

  return (
    <CoralScreen
      keyboardAware
      header={
        <CoralHeader
          title="Chi tiết buổi dạy"
          subtitle={lesson.subject || '1 kèm 1'}
          onBack={goBack}
          showThemeToggle
          rightSlot={
            canTeach ? (
              <CoralButton
                label="An toàn"
                variant="danger"
                icon="siren"
                onPress={() => navigate?.('SafetyTrip', { lessonId: lesson.id })}
              />
            ) : null
          }
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="sunTint" style={{ gap: spacing.sm }}>
        <View style={styles.heroRow}>
          <CoralIcon3D name={subjectToCoralIconName(lesson.subject)} size={48} pedestal tone="coral" />
          <View style={styles.heroCol}>
            <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
              {lesson.title || lesson.subject}
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Học viên: {lesson.learner || lesson.learnerName || 'Học viên'}
            </Text>
          </View>
          <CoralBadge tone={meta.tone} label={meta.label} />
        </View>

        <View style={styles.metaGrid}>
          <CoralBadge tone="sky" icon="calendar-days" label={`${lesson.date || ''} · ${timeLabel(lesson.start)}–${timeLabel(lesson.end)}`} />
          <CoralBadge tone="neutral" icon="map-pin" label={lesson.area || lesson.format || 'Tại nhà'} />
          <CoralBadge
            tone="lime"
            icon="wallet"
            label={
              Number(lesson.sessionFee ?? lesson.feePerSessionMinor ?? 0) > 0
                ? formatVnd(lesson.sessionFee ?? lesson.feePerSessionMinor)
                : 'Theo gói 4 tuần'
            }
          />
        </View>
      </CoralCard>

      {canTeach ? (
        <CoralButton
          label={lesson.checkInStatus ? 'Đã check-in điểm danh' : 'Check-in buổi dạy (Ảnh & vị trí)'}
          variant={lesson.checkInStatus ? 'outline' : 'sun'}
          icon="camera"
          onPress={() => navigate?.('MobileAttendanceCapture', { lessonId: lesson.id })}
        />
      ) : null}

      {/* Learning Record */}
      <CoralSectionHeader title="Nhật ký bài giảng" />
      <CoralCard style={{ gap: spacing.md }}>
        <CoralInput
          label="Chủ đề giảng dạy"
          value={topic}
          onChangeText={setTopic}
          placeholder="Trọng tâm kiến thức..."
          multiline
        />
        <CoralInput label="Tiến độ tiếp thu" value={progress} onChangeText={setProgress} placeholder="Mức độ hoàn thành mục tiêu..." multiline />
        <CoralInput label="Ghi chú riêng cho phụ huynh / học viên" value={notes} onChangeText={setNotes} multiline />
        <CoralButton label="Lưu nhật ký buổi học" variant="secondary" icon="check-circle" onPress={handleSaveNotes} />
      </CoralCard>

      {/* Homework */}
      <CoralSectionHeader
        title={`Bài tập về nhà (${homeworkList.length})`}
        actionLabel="+ Giao bài"
        onAction={() => setHwOpen(true)}
      />
      {homeworkList.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa giao bài tập cho buổi này. Nhấn "+ Giao bài" để tạo nhanh.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {homeworkList.map((hw) => {
            const subs = hw.submissions || [];
            return (
              <CoralCard key={hw.id} style={{ gap: spacing.xs }}>
                <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{hw.title}</Text>
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>{hw.description}</Text>
                {subs.length > 0 ? (
                  subs.map((sub, sIdx) => (
                    <View key={sub.id || sIdx} style={styles.subRow}>
                      <CoralBadge tone="lime" label={`Đã nộp (${sub.score || 'Chờ chấm'})`} />
                      {!sub.score ? (
                        <CoralButton
                          label="Chấm 9/10"
                          variant="secondary"
                          onPress={() => handleGrade(hw.id, sub.id || sIdx)}
                        />
                      ) : null}
                    </View>
                  ))
                ) : null}
              </CoralCard>
            );
          })}
        </View>
      )}

      {/* Operations */}
      <CoralSectionHeader title="Kết thúc / Xử lý buổi dạy" />
      <View style={styles.listGap}>
        {canTeach ? (
          <>
            <CoralButton label="Hoàn tất buổi dạy" icon="check-circle" onPress={handleComplete} />
            <CoralButton label="Báo học viên vắng mặt" variant="outline" icon="alert-circle" onPress={() => setConfirmOp('noshow')} />
            {canCancelLesson ? (
              <CoralButton label="Hủy buổi dạy" variant="danger" icon="x" onPress={() => setConfirmOp('cancel')} />
            ) : null}
          </>
        ) : null}
        {isCompleted ? (
          alreadyReviewedLearner ? (
            <CoralBadge tone="lime" icon="check-circle" label="Đã gửi đánh giá học viên" />
          ) : (
            <CoralButton label="Đánh giá học viên" variant="sun" icon="star" onPress={() => setReviewOpen(true)} />
          )
        ) : null}
      </View>

      <LucianBottomSheet
        visible={Boolean(confirmOp)}
        onClose={() => setConfirmOp(null)}
        title={confirmOp === 'cancel' ? 'Xác nhận hủy buổi dạy' : 'Xác nhận học viên vắng mặt'}
        subtitle={lesson.title || lesson.subject}
        footer={
          <View style={styles.subRow}>
            <CoralButton label="Quay lại" variant="outline" onPress={() => setConfirmOp(null)} style={{ flex: 1 }} />
            <CoralButton
              label={confirmOp === 'cancel' ? 'Xác nhận hủy' : 'Xác nhận vắng mặt'}
              variant={confirmOp === 'cancel' ? 'danger' : 'sun'}
              onPress={() => {
                const op = confirmOp;
                setConfirmOp(null);
                if (op === 'cancel') handleCancel();
                else handleNoShow();
              }}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          {confirmOp === 'cancel'
            ? 'Buổi dạy sẽ được hủy và hệ thống tự động đối soát hoàn ký quỹ theo chính sách hiện hành.'
            : 'Chỉ xác nhận khi đã chờ quá 15 phút từ giờ bắt đầu và liên hệ học viên không phản hồi.'}
        </Text>
      </LucianBottomSheet>

      <LucianBottomSheet
        visible={hwOpen}
        onClose={() => setHwOpen(false)}
        title="Giao bài tập về nhà"
        footer={<CoralButton label="Lưu & Giao bài" onPress={handleAddHomework} />}
      >
        <CoralInput label="Tên bài tập" value={hwTitle} onChangeText={setHwTitle} placeholder="VD: Phiếu bài tập Hàm số bậc nhất" required />
        <CoralInput label="Hướng dẫn chi tiết" value={hwDesc} onChangeText={setHwDesc} placeholder="Làm các bài 1–5..." multiline />
      </LucianBottomSheet>

      <LucianBottomSheet
        visible={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Đánh giá tinh thần học tập"
        footer={<CoralButton label="Gửi đánh giá" onPress={handleReviewLearner} />}
      >
        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((n) => (
            <Pressable
              key={n}
              onPress={() => setRating(n)}
              style={[
                styles.starBtn,
                {
                  backgroundColor: rating >= n ? colors.sunBg : colors.surfaceSubtle,
                  borderColor: rating >= n ? colors.sunBorder : colors.border,
                },
              ]}
            >
              <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{n}★</Text>
            </Pressable>
          ))}
        </View>
        <CoralInput label="Nhận xét" value={reviewNote} onChangeText={setReviewNote} multiline />
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  listGap: {
    gap: spacing.sm,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    marginTop: 4,
  },
  starsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  starBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
