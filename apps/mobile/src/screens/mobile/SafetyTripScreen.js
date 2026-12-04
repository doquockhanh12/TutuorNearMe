import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { CoralSosHoldButton } from '../../components/coral/CoralSosHoldButton';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M35 — Safety Trip & Emergency SOS Hold Screen (wired directly to SSOT `safetyLogs`).
 */
export default function SafetyTripScreen({ routeParams = {}, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const { lessons = [], safetyLogs = [], logSafety, triggerSOS } = useMobileDomain();

  const lesson = useMemo(
    () => (lessons || []).find((l) => l.id === routeParams?.lessonId) || null,
    [lessons, routeParams?.lessonId],
  );

  const [locationNote, setLocationNote] = useState(lesson?.area || lesson?.place || '');
  const [notice, setNotice] = useState(null);

  const myEvents = useMemo(
    () =>
      (safetyLogs || [])
        .filter((ev) => !routeParams?.lessonId || !ev.lessonId || ev.lessonId === routeParams.lessonId)
        .slice(0, 12),
    [safetyLogs, routeParams?.lessonId],
  );

  const handleCheckIn = () => {
    setNotice(null);
    const trimmed = locationNote.trim();
    if (!trimmed) {
      setNotice({ tone: 'danger', msg: 'Vui lòng nhập vị trí hiện tại trước khi check-in an toàn.' });
      return;
    }
    logSafety?.({
      lessonId: lesson?.id || null,
      tutorId: tutorProfile?.id || user?.id,
      action: 'checkin',
      location: trimmed,
      note: `Đã xác nhận an toàn tại ${trimmed}`,
    });
    setNotice({ tone: 'success', msg: `Đã ghi nhận mốc an toàn tại ${trimmed}.` });
  };

  const handleSosTrigger = () => {
    const loc = locationNote.trim() || lesson?.area || 'Vị trí buổi học';
    triggerSOS?.({
      lessonId: lesson?.id || null,
      tutorId: tutorProfile?.id || user?.id,
      note: `BÁO ĐỘNG SOS KHẨN CẤP tại ${loc}`,
      emergencyContact: 'Hotline 113',
    });
    setNotice({
      tone: 'danger',
      msg: 'Đã phát tín hiệu SOS khẩn cấp tới bộ phận hỗ trợ an toàn TutorNearMe.',
    });
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="An toàn buổi dạy" subtitle={lesson?.title || 'Theo dõi & SOS'} onBack={goBack} showThemeToggle />}
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="skyTint" style={styles.heroRow}>
        <CoralIcon3D name="safety_trip" size={52} pedestal tone="sky" />
        <View style={styles.heroCol}>
          <CoralBadge tone="sky" icon="shield-check" label="Bảo vệ trực tiếp 2 chiều" />
          <Text style={[typography.title, { color: colors.inkPrimary, marginTop: 4 }]}>
            Nhật ký di chuyển an toàn
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Xác nhận điểm đến hoặc nhấn giữ nút SOS 1,5 giây khi gặp sự cố.
          </Text>
        </View>
      </CoralCard>

      <CoralCard style={{ gap: spacing.md }}>
        <CoralInput
          label="Vị trí hiện tại / địa điểm dạy"
          value={locationNote}
          onChangeText={setLocationNote}
          placeholder="Số nhà, đường, quận..."
          required
        />
        <CoralButton label="Ghi nhận check-in an toàn" icon="map-pin" onPress={handleCheckIn} />
      </CoralCard>

      <CoralCard variant="subtle" style={styles.sosCard}>
        <Text style={[typography.bodyMedium, { color: colors.dangerText, textAlign: 'center' }]}>
          Kích hoạt cảnh báo khẩn cấp
        </Text>
        <CoralSosHoldButton onTrigger={handleSosTrigger} />
      </CoralCard>

      <CoralSectionHeader title={`Lịch sử sự kiện (${myEvents.length})`} />
      {myEvents.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa có bản ghi an toàn nào cho buổi học này.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {myEvents.map((ev, idx) => {
            const isSos = ev.action === 'sos';
            const timeText = String(ev.timestamp || '').slice(11, 16) || 'Vừa xong';
            return (
              <CoralCard key={ev.id || idx} variant="subtle">
                <View style={styles.evRow}>
                  <View style={styles.heroCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {isSos ? 'Cảnh báo SOS khẩn cấp' : 'Check-in an toàn'}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {ev.note || ev.location || 'Điểm hẹn'} · {timeText}
                    </Text>
                  </View>
                  <CoralBadge tone={isSos ? 'danger' : 'lime'} label={isSos ? 'SOS' : 'An toàn'} />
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
  sosCard: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  listGap: {
    gap: spacing.sm,
  },
  evRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
