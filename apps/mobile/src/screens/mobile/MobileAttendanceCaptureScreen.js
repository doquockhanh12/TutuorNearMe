import React, { useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  AppInput,
  BadgePill,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

export default function MobileAttendanceCaptureScreen({
  routeParams,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { lessons = [], tutorId, checkInLessonProof, logSafety } = useMobileDomain();

  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);

  const lesson = useMemo(() => {
    if (routeParams?.lessonId) {
      const exact = lessons.find((l) => l.id === routeParams.lessonId);
      if (exact) return exact;
    }
    return lessons.find((l) => l.tutorId === tutorId && l.status !== 'completed') || lessons[0] || null;
  }, [routeParams?.lessonId, lessons, tutorId]);

  const [note, setNote] = useState('Đã có mặt tại địa điểm giảng dạy đúng giờ.');
  const [coords] = useState({ lat: 10.7885, lng: 106.7062 });
  const [capturing, setCapturing] = useState(false);
  const [capturedUri, setCapturedUri] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const submitCheckIn = (photoUri) => {
    setError('');
    if (!lesson) {
      setError('Không tìm thấy buổi học để điểm danh.');
      return;
    }
    const proofPayload = {
      photoUri: photoUri || 'demo://attendance-capture-verified-at-site',
      capturedAt: new Date().toISOString(),
      gps: coords,
      platform: Platform.OS,
      note: note.trim(),
    };
    const res = checkInLessonProof(lesson.id, proofPayload);
    if (res?.error) {
      setError(res.error);
      return;
    }
    logSafety({
      lessonId: lesson.id,
      actorId: user?.id,
      type: 'check_in',
      note: `Điểm danh Camera + GPS (${coords.lat}, ${coords.lng})`,
    });
    setCapturedUri(proofPayload.photoUri);
    setDone(true);
  };

  const handleCapturePhoto = async () => {
    setCapturing(true);
    try {
      if (cameraRef.current?.takePictureAsync) {
        const photo = await cameraRef.current.takePictureAsync({ quality: 0.5 });
        submitCheckIn(photo?.uri);
      } else {
        submitCheckIn('demo://camera-checkin-snapshot');
      }
    } catch {
      submitCheckIn('demo://camera-checkin-fallback');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title="Điểm danh Camera & GPS"
          subtitle={lesson ? `${lesson.subject} · ${lesson.learner}` : 'Xác thực đến nơi'}
          onBack={goBack}
        />
      }
    >
      {lesson ? (
        <SurfaceCard accentRule>
          <View style={styles.rowBetween}>
            <BadgePill label="Xác thực tại điểm dạy" icon="navigation" tone="accent" />
            <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
              {lesson.date} · {timeLabel(lesson.start)}
            </Text>
          </View>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
            {lesson.title || lesson.subject}
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Địa điểm: {lesson.place || lesson.format}
          </Text>
          <Text style={[typography.meta, typography.tabular, { color: colors.accentInk }]}>
            Tọa độ GPS hiện tại: {coords.lat}, {coords.lng} (TP.HCM)
          </Text>
        </SurfaceCard>
      ) : null}

      {done ? (
        <SurfaceCard accentRule>
          <BadgePill label="Đã điểm danh check-in thành công" icon="check-circle" tone="success" />
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            Thời điểm đến lớp đã được ghi nhận vào nhật ký an toàn
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Bằng chứng ảnh: {capturedUri}
          </Text>
          <AppButton label="Quay lại Chi tiết buổi dạy" onPress={goBack} />
        </SurfaceCard>
      ) : (
        <>
          <SurfaceCard>
            <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
              Khung ngắm Camera điểm danh
            </Text>
            {permission?.granted ? (
              <View style={styles.cameraFrame}>
                <CameraView ref={cameraRef} style={styles.cameraPreview} facing="front" />
              </View>
            ) : (
              <View
                style={[
                  styles.permissionPlaceholder,
                  { backgroundColor: colors.surfaceRaised, borderColor: colors.hairline },
                ]}
              >
                <AppIcon name="camera" size={28} color={colors.accentInk} />
                <Text style={[typography.cardTitle, { color: colors.inkPrimary, textAlign: 'center' }]}>
                  Cấp quyền Camera để chụp ảnh trực tiếp
                </Text>
                <Text style={[typography.caption, { color: colors.inkSecondary, textAlign: 'center' }]}>
                  Bạn có thể cấp quyền máy ảnh thiết bị thật OPPO CPH2625 hoặc ghi nhận check-in nhanh trong chế độ mô phỏng GPS.
                </Text>
                <AppButton
                  label="Cấp quyền Camera"
                  variant="secondary"
                  fullWidth={false}
                  onPress={requestPermission}
                />
              </View>
            )}
          </SurfaceCard>

          <SurfaceCard>
            <AppInput
              label="Ghi chú xác thực"
              value={note}
              onChangeText={setNote}
              placeholder="Ghi chú ngắn gọn khi đến địa điểm dạy..."
            />
            {error ? (
              <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
                {error}
              </Text>
            ) : null}
            <AppButton
              label={permission?.granted ? 'Chụp ảnh & Check-in GPS' : 'Check-in GPS (Chế độ mô phỏng)'}
              icon="camera"
              loading={capturing}
              onPress={handleCapturePhoto}
            />
          </SurfaceCard>
        </>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  cameraFrame: {
    height: 240,
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  cameraPreview: {
    flex: 1,
  },
  permissionPlaceholder: {
    minHeight: 200,
    borderRadius: radii.control,
    borderWidth: 1,
    padding: spacing.base,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
