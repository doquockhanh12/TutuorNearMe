import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { CoralWeeklyTimeline } from '../../components/coral/CoralWeeklyTimeline';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  canonicalTutorOfferings,
  detectSameSubjectOrUidConflict,
  detectSchoolConflict,
  evaluatePrimaryCurriculumGuard,
  localDateKey,
  normalizeSessionMinutes,
  selectPublicTutorSchedule,
  timeLabel,
  weekDates,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const GRADE_CHIPS = ['Lớp 3', 'Lớp 6', 'Lớp 9', 'Lớp 12', 'Kỹ năng / Năng khiếu'];

/**
 * M10 — Learner New Direct Request Screen (CoralWeeklyTimeline Slot Picker + Primary Guard).
 * Gate 12: Alerts appear ONLY when user submits invalid data / triggers primary curriculum restriction.
 */
export default function LearnerNewRequestScreen({ routeParams = {}, navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const domain = useMobileDomain();
  const { profiles = [], tutorOfferings = [], lessons = [], users = [], createRequest } = domain;

  const tutor = useMemo(
    () => (profiles || []).find((p) => p.id === routeParams?.tutorId) || profiles?.[0] || null,
    [profiles, routeParams?.tutorId],
  );
  const offering = useMemo(
    () =>
      [...(canonicalTutorOfferings || []), ...(tutorOfferings || [])].find(
        (o) => o.id === routeParams?.offeringId,
      ) || null,
    [tutorOfferings, routeParams?.offeringId],
  );

  const [subject, setSubject] = useState(offering?.subject || tutor?.subjects?.[0] || 'Toán');
  const [grade, setGrade] = useState(offering?.level || 'Lớp 9');
  const [format, setFormat] = useState(offering?.format || 'Tại nhà');
  const [area, setArea] = useState(user?.address || tutor?.location || 'Quận 10, TP.HCM');
  const [note, setNote] = useState('');
  const [selectedSlots, setSelectedSlots] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');

  const sessionMinutes = normalizeSessionMinutes(offering?.sessionMinutes || 90);
  const fee = Number(offering?.price ?? offering?.feePerSessionMinor ?? tutor?.price ?? 180000);

  const weekKeyList = useMemo(() => weekDates(0).map(localDateKey), []);
  const weekKeySet = useMemo(() => new Set(weekKeyList), [weekKeyList]);
  const tutorBusyBlocks = useMemo(() => {
    if (!tutor?.id) return [];
    return (lessons || [])
      .filter((l) => l.tutorId === tutor.id && weekKeySet.has(String(l.date || '').slice(0, 10)))
      .map((l) => {
        const dKey = String(l.date || '').slice(0, 10);
        const dow = new Date(`${dKey}T12:00:00`).getDay();
        return {
          ...l,
          weekday: dow === 0 ? 7 : dow,
          kind: 'busy',
        };
      });
  }, [lessons, tutor?.id, weekKeySet]);

  const handleSubmit = () => {
    setErrorMsg('');
    if (!subject.trim()) {
      setErrorMsg('Vui lòng nhập môn học cần tìm gia sư.');
      return;
    }
    const tutorAcc = (users || []).find((u) => u.id === tutor?.accountId || u.tutorProfileId === tutor?.id);
    const occProfile = tutor?.occupationProfile || tutorAcc?.occupationProfile || null;
    const tutorSchoolIds = occProfile?.schoolIds?.length
      ? occProfile.schoolIds
      : occProfile?.schoolId
        ? [occProfile.schoolId]
        : [];
    if (
      detectSchoolConflict({
        tutorSchoolIds,
        studentSchoolId: user?.studentProfile?.schoolId || null,
      }).conflict
    ) {
      setErrorMsg('Gia sư đang công tác tại cùng trường với học viên, hệ thống không hỗ trợ ghép lớp này.');
      return;
    }
    if (
      detectSameSubjectOrUidConflict({
        learnerAuthUid: user?.id,
        tutorAuthUid: tutorAcc?.id || tutor?.accountId,
        learnerEkycSubjectHash: user?.ekycSubjectHash,
        tutorEkycSubjectHash: tutorAcc?.ekycSubjectHash,
      }).conflict
    ) {
      setErrorMsg('Không thể tự gửi yêu cầu học tới tài khoản hoặc định danh của chính bạn.');
      return;
    }
    const guard = evaluatePrimaryCurriculumGuard({
      subjectName: subject.trim(),
      grades: [grade],
    });
    if (guard.blocked) {
      setErrorMsg(
        'Hệ thống không hỗ trợ mở lớp dạy thêm các môn văn hóa chương trình phổ thông cho bậc Tiểu học (Lớp 1–5). Vui lòng chọn môn Năng khiếu/Kỹ năng hoặc cấp THCS/THPT.',
      );
      return;
    }
    let proposalSlot = null;
    if (selectedSlots[0]) {
      const targetDow = selectedSlots[0].weekday === 7 ? 0 : selectedSlots[0].weekday || 1;
      const targetDate = weekKeyList.find((d) => new Date(`${d}T12:00:00`).getDay() === targetDow) || weekKeyList[0];
      proposalSlot = { date: targetDate, start: selectedSlots[0].start, end: selectedSlots[0].end };
    } else if (tutor) {
      const sched = selectPublicTutorSchedule(domain, tutor, weekDates(0));
      const freeRange = (sched?.ranges || [])[0];
      if (freeRange) {
        const dur = sched.sessionMinutes || sessionMinutes;
        proposalSlot = { date: freeRange.date, start: freeRange.start, end: Math.min(freeRange.end, freeRange.start + dur) };
      }
    }
    if (!proposalSlot) {
      setErrorMsg('Vui lòng chạm chọn một khung giờ còn trống trên lịch bên dưới.');
      return;
    }

    const res = createRequest?.({
      tutorId: tutor?.id,
      tutorName: tutor?.name,
      subject: subject.trim(),
      subjects: [subject.trim()],
      levels: [grade],
      formats: [format],
      areas: [area.trim() || 'TP.HCM'],
      goal: note.trim() || `Học kèm 1-1 môn ${subject.trim()} (${grade})`,
      sessionFee: fee,
      feePerSessionMinor: String(fee),
      durationMinutes: sessionMinutes,
      proposals: [proposalSlot],
    });
    if (res?.error) {
      setErrorMsg(res.error);
      return;
    }
    navigate?.('LearnerRequests', { tab: 'direct' });
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Đặt lịch học trực tiếp" subtitle={tutor?.name || 'Gia sư'} onBack={goBack} showThemeToggle />}
      footer={<CoralButton label={`Gửi yêu cầu · ${formatVnd(fee)}/buổi`} icon="check-circle" onPress={handleSubmit} />}
    >
      {errorMsg ? (
        <LucianInlineAlert tone="danger" title="Không thể gửi yêu cầu" message={errorMsg} onDismiss={() => setErrorMsg('')} />
      ) : null}

      <CoralCard style={{ gap: spacing.md }}>
        <CoralInput label="Môn học" value={subject} onChangeText={setSubject} required />

        <View style={{ gap: 6 }}>
          <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
            Khối lớp / Mục tiêu
          </Text>
          <View style={styles.chipWrap}>
            {GRADE_CHIPS.map((g) => {
              const active = grade === g;
              return (
                <Pressable
                  key={g}
                  onPress={() => setGrade(g)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.brandTint : colors.surfaceSubtle,
                      borderColor: active ? colors.brand : colors.border,
                    },
                  ]}
                >
                  <Text style={[typography.meta, { color: active ? colors.brandText : colors.inkPrimary }]}>
                    {g}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.formatRow}>
          {['Tại nhà', 'Online'].map((fmt) => {
            const active = format === fmt;
            return (
              <Pressable
                key={fmt}
                onPress={() => setFormat(fmt)}
                style={[
                  styles.formatBtn,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>
                  {fmt}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <CoralInput label="Khu vực học" value={area} onChangeText={setArea} required />
        <CoralInput
          label="Ghi chú cho gia sư"
          value={note}
          onChangeText={setNote}
          placeholder="Trình độ hiện tại, mục tiêu ôn tập..."
          multiline
        />
      </CoralCard>

      <CoralSectionHeader
        title="Chọn khung giờ dự kiến"
        subtitle={
          selectedSlots[0]
            ? `Đã chọn: ${timeLabel(selectedSlots[0].start)}–${timeLabel(selectedSlots[0].end)}`
            : 'Chạm vào lịch bên dưới để chọn khung giờ trống'
        }
      />

      <CoralWeeklyTimeline
        mode="picker"
        blocks={tutorBusyBlocks}
        selectedSlots={selectedSlots}
        onChangeSlots={setSelectedSlots}
        sessionMinutes={sessionMinutes}
        embeddedHeight={340}
      />

      {selectedSlots.length > 0 ? (
        <CoralBadge
          tone="lime"
          icon="clock"
          label={`Khung giờ: ${timeLabel(selectedSlots[0].start)}–${timeLabel(selectedSlots[0].end)} (${sessionMinutes} phút)`}
        />
      ) : null}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  formatRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  formatBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
