import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { proposalLabel, selectPublicTutorSchedule, timeLabel, weekDates } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const STATUS_BADGE = {
  confirmed: { tone: 'sky', label: 'Sắp diễn ra' },
  upcoming: { tone: 'sky', label: 'Sắp diễn ra' },
  pending: { tone: 'sun', label: 'Chờ xác nhận' },
  ongoing: { tone: 'coral', label: 'Đang diễn ra' },
  completed: { tone: 'lime', label: 'Đã hoàn thành' },
  cancelled: { tone: 'danger', label: 'Đã hủy' },
};

/**
 * M14 — Learner Class Detail Screen.
 * Enforces Gate 9 owner scoping (`l.learnerId === user?.id`),
 * submits homework, reviews completed lessons (1-5 stars), reschedules using real tutor
 * free slots from `selectPublicTutorSchedule`, renews 4/8/12 sessions, cancels cleanly, and Safety Trip.
 */
export default function LearnerClassDetailScreen({ routeParams = {}, navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const domain = useMobileDomain();
  const {
    lessons = [],
    profiles = [],
    submitAssignmentHomework,
    submitLearnerReview,
    renewLesson,
    rescheduleLesson,
    cancelLessonWithPenalty,
  } = domain;

  const lesson = useMemo(
    () => (lessons || []).find((l) => l.id === routeParams?.lessonId && l.learnerId === user?.id) || null,
    [lessons, routeParams?.lessonId, user?.id],
  );

  const tutorProfile = useMemo(
    () => (profiles || []).find((p) => p.id === lesson?.tutorId) || null,
    [profiles, lesson?.tutorId],
  );

  const freeSlots = useMemo(() => {
    if (!tutorProfile || !lesson) return [];
    const duration = Math.max(45, (Number(lesson.end) || 0) - (Number(lesson.start) || 0)) || 90;
    const allRanges = [
      ...(selectPublicTutorSchedule(domain, tutorProfile, weekDates(0), duration)?.ranges || []),
      ...(selectPublicTutorSchedule(domain, tutorProfile, weekDates(1), duration)?.ranges || []),
    ];
    return allRanges
      .filter((r) => r.end - r.start >= duration)
      .slice(0, 8)
      .map((r) => ({ date: r.date, start: r.start, end: r.start + duration }));
  }, [domain, tutorProfile, lesson]);

  const [notice, setNotice] = useState(null);
  const [hwOpen, setHwOpen] = useState(false);
  const [hwTargetId, setHwTargetId] = useState(null);
  const [hwAnswer, setHwAnswer] = useState('');

  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [pickedSlotIdx, setPickedSlotIdx] = useState(0);

  const [renewOpen, setRenewOpen] = useState(false);
  const [renewSessions, setRenewSessions] = useState(4);
  const [renewSlotIdx, setRenewSlotIdx] = useState(0);

  const [reviewOpen, setReviewOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  if (!lesson) {
    return (
      <CoralScreen header={<CoralHeader title="Chi tiết buổi học" onBack={goBack} showThemeToggle />}>
        <CoralEmptyState
          icon3d="empty_classes"
          title="Không tìm thấy buổi học"
          message="Buổi học không tồn tại hoặc không thuộc tài khoản của bạn."
          actionLabel="Quay lại"
          onAction={goBack}
        />
      </CoralScreen>
    );
  }

  const meta = STATUS_BADGE[lesson.status] || { tone: 'neutral', label: lesson.status };
  const canOperate = ['confirmed', 'upcoming', 'ongoing'].includes(lesson.status);
  const isCompleted = lesson.status === 'completed';
  const tutorName = lesson.tutorName || tutorProfile?.name || 'Gia sư 1-1';

  const handleSubmitHomework = () => {
    if (!hwAnswer.trim()) {
      setNotice({ tone: 'danger', msg: 'Vui lòng nhập nội dung bài làm trước khi nộp.' });
      return;
    }
    const b64 =
      typeof globalThis.btoa === 'function'
        ? globalThis.btoa(unescape(encodeURIComponent(hwAnswer.trim())))
        : 'dGV4dA==';
    const res = submitAssignmentHomework?.(lesson.id, hwTargetId, {
      name: `bai-nop-${hwTargetId || 'buoi-hoc'}.txt`,
      type: 'text/plain',
      dataUrl: `data:text/plain;base64,${b64}`,
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setHwOpen(false);
    setHwAnswer('');
    setNotice({ tone: 'success', msg: 'Đã nộp bài tập thành công cho gia sư.' });
  };

  const handleReview = () => {
    const res = submitLearnerReview?.(lesson.id, { rating, comment: reviewComment });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setReviewOpen(false);
    setNotice({ tone: 'success', msg: 'Cảm ơn bạn đã gửi đánh giá buổi học.' });
  };

  const handleConfirmReschedule = () => {
    const chosen = freeSlots[pickedSlotIdx];
    if (!chosen) {
      setNotice({ tone: 'warning', msg: 'Gia sư hiện chưa có khung giờ trống cùng thời lượng trong 2 tuần tới.' });
      return;
    }
    const res = rescheduleLesson?.(lesson.id, chosen);
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setRescheduleOpen(false);
    setNotice({ tone: 'success', msg: `Đã đổi buổi học sang ${proposalLabel(chosen)}.` });
  };

  const handleConfirmRenew = () => {
    const chosen = freeSlots[renewSlotIdx];
    if (!chosen) {
      setNotice({ tone: 'warning', msg: 'Vui lòng chọn ít nhất 1 khung giờ rảnh của gia sư để gia hạn.' });
      return;
    }
    const res = renewLesson?.(lesson.id, { sessionsCount: renewSessions, proposals: [chosen] });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setRenewOpen(false);
    setNotice({ tone: 'success', msg: `Đã gia hạn thêm ${renewSessions} buổi học cùng gia sư.` });
  };

  const handleCancel = () => {
    const res = cancelLessonWithPenalty?.(
      lesson.id,
      'learner',
      48,
      cancelReason.trim() || 'Thay đổi kế hoạch cá nhân',
    );
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setCancelOpen(false);
    setNotice({ tone: 'info', msg: 'Đã hủy buổi học và cập nhật hoàn/phạt ký quỹ theo quy định.' });
  };

  const homeworkList = lesson.homeworkList || [];

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Chi tiết buổi học"
          subtitle={lesson.subject || '1 kèm 1'}
          onBack={goBack}
          showThemeToggle
          rightSlot={
            canOperate ? (
              <CoralButton
                label="An toàn"
                variant="danger"
                size="sm"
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

      <CoralCard variant="coralTint" style={{ gap: spacing.sm }}>
        <View style={styles.heroRow}>
          <CoralIcon3D name={subjectToCoralIconName(lesson.subject)} size={48} pedestal tone="sun" />
          <View style={styles.heroCol}>
            <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
              {lesson.title || lesson.subject}
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Gia sư: {tutorName}
            </Text>
          </View>
          <CoralBadge tone={meta.tone} label={meta.label} />
        </View>

        <View style={styles.metaGrid}>
          <CoralBadge tone="sky" icon="calendar-days" label={`${lesson.date || ''} · ${timeLabel(lesson.start)}–${timeLabel(lesson.end)}`} />
          <CoralBadge tone="neutral" icon="map-pin" label={lesson.area || lesson.format || 'Tại nhà'} />
          <CoralBadge tone="coral" icon="wallet" label={formatVnd(lesson.sessionFee || lesson.feePerSessionMinor || 0)} />
        </View>
      </CoralCard>

      {/* Progress & Notes */}
      <CoralSectionHeader title="Ghi chú buổi học & Điểm danh" />
      <CoralCard style={{ gap: spacing.xs }}>
        <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
          {lesson.topic || `Nội dung trọng tâm ${lesson.subject || ''}`}
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          {lesson.progress || lesson.notes || 'Gia sư sẽ cập nhật nhận xét sau khi kết thúc buổi dạy.'}
        </Text>
        {lesson.checkInStatus ? (
          <CoralBadge tone="lime" icon="check-circle" label={`Check-in: ${lesson.checkInTime || 'Đã ghi nhận'}`} />
        ) : null}
      </CoralCard>

      {/* Homework List */}
      <CoralSectionHeader title={`Bài tập về nhà (${homeworkList.length})`} />
      {homeworkList.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa có bài tập được giao trong buổi này.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {homeworkList.map((hw) => (
            <CoralCard key={hw.id} style={{ gap: spacing.xs }}>
              <View style={styles.hwRow}>
                <View style={styles.heroCol}>
                  <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{hw.title}</Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {hw.description || 'Hoàn thành bài luyện tập trước buổi học kế tiếp.'}
                  </Text>
                </View>
                <CoralButton
                  label="Nộp bài"
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    setHwTargetId(hw.id);
                    setHwOpen(true);
                  }}
                />
              </View>
            </CoralCard>
          ))}
        </View>
      )}

      {/* Actions */}
      <CoralSectionHeader title="Thao tác buổi học" />
      <View style={styles.listGap}>
        {canOperate ? (
          <>
            <CoralButton
              label="Chọn lịch rảnh để đổi buổi"
              variant="primary"
              icon="repeat"
              onPress={() => setRescheduleOpen(true)}
            />
            <CoralButton label="Hủy buổi học" variant="danger" icon="x" onPress={() => setCancelOpen(true)} />
          </>
        ) : null}

        {isCompleted ? (
          <>
            <CoralButton label="Đánh giá gia sư (1–5 sao)" variant="sun" icon="star" onPress={() => setReviewOpen(true)} />
            <CoralButton label="Gia hạn khóa (4 / 8 / 12 buổi)" variant="secondary" icon="repeat" onPress={() => setRenewOpen(true)} />
          </>
        ) : null}

        <CoralButton
          label="Khiếu nại / Trợ giúp buổi học"
          variant="outline"
          icon="scale"
          onPress={() => navigate?.('UserAppeals')}
        />
      </View>

      {/* Reschedule Bottom Sheet */}
      <LucianBottomSheet
        visible={rescheduleOpen}
        onClose={() => setRescheduleOpen(false)}
        title="Đổi lịch từ khung rảnh gia sư"
        subtitle="Yêu cầu đổi lịch hợp lệ khi thực hiện trước giờ học >= 24 giờ"
        footer={<CoralButton label="Xác nhận đổi buổi" onPress={handleConfirmReschedule} />}
      >
        {freeSlots.length === 0 ? (
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Gia sư hiện chưa có khung giờ trống cùng thời lượng trong 2 tuần tới.
          </Text>
        ) : (
          <View style={styles.listGap}>
            {freeSlots.map((slot, idx) => {
              const active = pickedSlotIdx === idx;
              return (
                <Pressable
                  key={`${slot.date}-${slot.start}`}
                  onPress={() => setPickedSlotIdx(idx)}
                  style={[
                    styles.slotPickRow,
                    {
                      backgroundColor: active ? colors.brandTint : colors.surfaceSubtle,
                      borderColor: active ? colors.brand : colors.border,
                    },
                  ]}
                >
                  <Text style={[typography.bodyMedium, { color: active ? colors.brandText : colors.inkPrimary }]}>
                    {proposalLabel(slot)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </LucianBottomSheet>

      {/* Renew Bottom Sheet */}
      <LucianBottomSheet
        visible={renewOpen}
        onClose={() => setRenewOpen(false)}
        title="Gia hạn lộ trình học"
        footer={<CoralButton label={`Xác nhận gia hạn ${renewSessions} buổi`} onPress={handleConfirmRenew} />}
      >
        <View style={styles.starsRow}>
          {[4, 8, 12].map((cnt) => (
            <Pressable
              key={cnt}
              onPress={() => setRenewSessions(cnt)}
              style={[
                styles.starBtn,
                {
                  backgroundColor: renewSessions === cnt ? colors.brand : colors.surfaceSubtle,
                  borderColor: renewSessions === cnt ? colors.brand : colors.border,
                },
              ]}
            >
              <Text style={[typography.bodyMedium, { color: renewSessions === cnt ? colors.onBrand : colors.inkPrimary }]}>
                {cnt} buổi
              </Text>
            </Pressable>
          ))}
        </View>
        {freeSlots.length > 0 ? (
          <View style={styles.listGap}>
            {freeSlots.slice(0, 4).map((slot, idx) => {
              const active = renewSlotIdx === idx;
              return (
                <Pressable
                  key={`${slot.date}-${slot.start}`}
                  onPress={() => setRenewSlotIdx(idx)}
                  style={[
                    styles.slotPickRow,
                    {
                      backgroundColor: active ? colors.brandTint : colors.surfaceSubtle,
                      borderColor: active ? colors.brand : colors.border,
                    },
                  ]}
                >
                  <Text style={[typography.caption, { color: active ? colors.brandText : colors.inkPrimary }]}>
                    Buổi mở đầu: {proposalLabel(slot)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </LucianBottomSheet>

      {/* Homework Modal */}
      <LucianBottomSheet
        visible={hwOpen}
        onClose={() => setHwOpen(false)}
        title="Nộp bài tập"
        subtitle="Nhập tóm tắt bài giải hoặc ghi chú gửi gia sư"
        footer={<CoralButton label="Gửi bài nộp" onPress={handleSubmitHomework} />}
      >
        <CoralInput
          label="Nội dung bài làm"
          value={hwAnswer}
          onChangeText={setHwAnswer}
          placeholder="Ghi đáp án, câu hỏi khó hoặc link tài liệu..."
          multiline
          required
        />
      </LucianBottomSheet>

      {/* Review Modal */}
      <LucianBottomSheet
        visible={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Đánh giá chất lượng buổi học"
        footer={<CoralButton label="Gửi đánh giá" onPress={handleReview} />}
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
        <CoralInput
          label="Nhận xét chi tiết"
          value={reviewComment}
          onChangeText={setReviewComment}
          placeholder="Thái độ giảng dạy, mức độ dễ hiểu..."
          multiline
        />
      </LucianBottomSheet>

      {/* Cancel Modal */}
      <LucianBottomSheet
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Xác nhận hủy buổi học"
        subtitle="Hoàn tiền ký quỹ hoặc áp dụng mức phạt tùy mốc thời gian trước giờ học"
        footer={<CoralButton label="Xác nhận hủy" variant="danger" onPress={handleCancel} />}
      >
        <CoralInput
          label="Lý do hủy buổi"
          value={cancelReason}
          onChangeText={setCancelReason}
          placeholder="VD: Trùng lịch kiểm tra ở trường..."
        />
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
  hwRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  starsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  starBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radii.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotPickRow: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
});
