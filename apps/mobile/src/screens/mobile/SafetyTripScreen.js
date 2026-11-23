import React, { useMemo, useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import SosHoldButtonNative from '../../components/safety/SosHoldButtonNative';
import {
  AppButton,
  BadgePill,
  ScreenShell,
  SectionHeader,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function SafetyTripScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    lessons = [],
    safetyLogs = [],
    logSafety,
    triggerSOS,
  } = useMobileDomain();

  const lesson = useMemo(() => {
    if (routeParams?.lessonId) {
      const exact = lessons.find((l) => l.id === routeParams.lessonId);
      if (exact) return exact;
    }
    return (
      lessons.find(
        (l) => l.learnerId === user?.id || l.tutorId === user?.id || l.status !== 'completed',
      ) || lessons[0]
    );
  }, [routeParams?.lessonId, lessons, user?.id]);

  const [sosTriggered, setSosTriggered] = useState(false);
  const [banner, setBanner] = useState('');

  const tripLogs = useMemo(() => {
    const filtered = lesson
      ? (safetyLogs || []).filter((log) => log.lessonId === lesson.id)
      : safetyLogs || [];
    return [...filtered].reverse();
  }, [safetyLogs, lesson]);

  const handleShareTrip = async () => {
    const shareText = lesson
      ? `[TutorNearMe An toàn] ${user?.fullName} đang tham gia buổi học ${lesson.subject} (${lesson.date} · ${timeLabel(lesson.start)}–${timeLabel(lesson.end)}) tại ${lesson.place || lesson.format}.`
      : `[TutorNearMe An toàn] ${user?.fullName} đã chia sẻ trạng thái di chuyển an toàn.`;
    try {
      await Share.share({ message: shareText });
      if (lesson) {
        logSafety({
          lessonId: lesson.id,
          actorId: user?.id,
          type: 'trip_shared',
          note: 'Đã chia sẻ lộ trình qua ứng dụng nhắn tin hệ thống',
        });
      }
      setBanner('Đã mở hộp thoại chia sẻ lộ trình an toàn.');
    } catch {
      setBanner('Không thể mở hộp thoại chia sẻ lúc này.');
    }
  };

  const handleTriggerSos = () => {
    setSosTriggered(true);
    triggerSOS({
      lessonId: lesson?.id || 'general-safety',
      actorId: user?.id,
      actorRole: user?.role || 'learner',
      note: `SOS khẩn cấp phát từ màn hình An toàn (${lesson?.place || 'Ngoài hiện trường'})`,
    });
    setBanner('Đã phát tín hiệu SOS khẩn cấp và ghi nhận thời gian vào nhật ký bảo vệ.');
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="An toàn & Chia sẻ chuyến đi"
          subtitle="Bảo vệ gia sư & học viên"
          onBack={goBack}
        />
      }
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.accentInk }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      <SurfaceCard accentRule>
        <BadgePill label="Giám sát buổi học trực tiếp" icon="shield-check" tone="accent" />
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
          {lesson ? `${lesson.subject} · ${lesson.title || ''}` : 'Chế độ bảo vệ an toàn chủ động'}
        </Text>
        {lesson ? (
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {lesson.date} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)} ·{' '}
            {lesson.place || lesson.format}
          </Text>
        ) : null}

        <View style={styles.actions}>
          <AppButton
            label="Chia sẻ thông tin chuyến đi cho người thân"
            icon="share-2"
            onPress={handleShareTrip}
          />
          {user?.role === 'tutor' && lesson ? (
            <AppButton
              label="Điểm danh ảnh & GPS tại điểm hẹn"
              variant="secondary"
              icon="camera"
              onPress={() => navigate('MobileAttendanceCapture', { lessonId: lesson.id })}
            />
          ) : null}
          <SosHoldButtonNative triggered={sosTriggered} onTrigger={handleTriggerSos} />
        </View>
      </SurfaceCard>

      <View style={styles.section}>
        <SectionHeader title={`Nhật ký an toàn (${tripLogs.length})`} />
        {tripLogs.length === 0 ? (
          <SurfaceCard raised>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Chưa có sự kiện an toàn nào được ghi nhận cho buổi học này.
            </Text>
          </SurfaceCard>
        ) : (
          <View style={styles.logsGap}>
            {tripLogs.map((log, idx) => (
              <SurfaceCard key={log.id || `log-${idx}`}>
                <View style={styles.rowBetween}>
                  <BadgePill
                    label={log.type === 'sos' ? 'Cảnh báo SOS' : log.type || 'Sự kiện'}
                    tone={log.type === 'sos' ? 'danger' : 'accent'}
                  />
                  <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                    {log.createdAt ? new Date(log.createdAt).toLocaleString('vi-VN') : ''}
                  </Text>
                </View>
                <Text style={[typography.body, { color: colors.inkPrimary }]}>{log.note}</Text>
              </SurfaceCard>
            ))}
          </View>
        )}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  section: {
    gap: spacing.sm,
  },
  logsGap: {
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
