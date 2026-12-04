import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M34 — Mobile Attendance Check-in Proof Screen.
 * Enforces owner scope & non-empty location validation, persisting both checkInLessonProof and safetyLogs.
 */
export default function MobileAttendanceCaptureScreen({ routeParams = {}, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const { lessons = [], checkInLessonProof, logSafety } = useMobileDomain();

  const lesson = useMemo(
    () => (lessons || []).find((l) => l.id === routeParams?.lessonId && l.tutorId === tutorProfile?.id) || null,
    [lessons, routeParams?.lessonId, tutorProfile?.id],
  );

  const [locationText, setLocationText] = useState(lesson?.area || lesson?.place || '');
  const [noteText, setNoteText] = useState('');
  const [notice, setNotice] = useState(null);

  if (!lesson) {
    return (
      <CoralScreen header={<CoralHeader title="Điểm danh buổi dạy" onBack={goBack} showThemeToggle />}>
        <CoralEmptyState
          icon3d="attendance_checkin"
          title="Chưa chọn buổi dạy"
          message="Vui lòng mở chi tiết một buổi dạy đang diễn ra để điểm danh."
          actionLabel="Quay lại"
          onAction={goBack}
        />
      </CoralScreen>
    );
  }

  const handleCaptureProof = () => {
    setNotice(null);
    const trimmedLoc = locationText.trim();
    if (!trimmedLoc) {
      setNotice({ tone: 'danger', msg: 'Vui lòng nhập địa điểm điểm danh trước khi xác nhận.' });
      return;
    }
    const res = checkInLessonProof?.(lesson.id, {
      name: `checkin-${lesson.id}.png`,
      type: 'image/png',
      location: trimmedLoc,
      note: noteText.trim(),
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    logSafety?.({
      lessonId: lesson.id,
      tutorId: tutorProfile?.id || user?.id,
      action: 'checkin',
      location: trimmedLoc,
      note: noteText.trim() || `Điểm danh tại ${trimmedLoc}`,
    });
    setNotice({ tone: 'success', msg: `Đã ghi nhận điểm danh tại ${trimmedLoc} và thông báo cho học viên.` });
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Điểm danh buổi dạy" subtitle={lesson.subject || '1 kèm 1'} onBack={goBack} showThemeToggle />}
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="sunTint" style={styles.heroRow}>
        <CoralIcon3D name="attendance_checkin" size={52} pedestal tone="sun" />
        <View style={styles.heroCol}>
          <CoralBadge
            tone={lesson.checkInStatus ? 'lime' : 'sun'}
            icon="camera"
            label={lesson.checkInStatus ? 'Đã check-in' : 'Chưa điểm danh'}
          />
          <Text style={[typography.title, { color: colors.inkPrimary, marginTop: 4 }]}>
            {lesson.title || lesson.subject}
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
          </Text>
        </View>
      </CoralCard>

      <CoralCard style={{ gap: spacing.md }}>
        <CoralInput
          label="Xác nhận địa điểm điểm danh"
          value={locationText}
          onChangeText={setLocationText}
          placeholder="Số nhà, tên đường, quận/huyện..."
          required
        />
        <CoralInput
          label="Ghi chú khi đến lớp (tùy chọn)"
          value={noteText}
          onChangeText={setNoteText}
          placeholder="VD: Đã gặp phụ huynh tại sảnh"
        />
        <CoralButton
          label={lesson.checkInStatus ? 'Cập nhật check-in điểm danh' : 'Xác nhận đã đến điểm dạy'}
          icon="check-circle"
          onPress={handleCaptureProof}
        />
      </CoralCard>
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
    alignItems: 'flex-start',
  },
});
