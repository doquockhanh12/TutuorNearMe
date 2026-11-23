import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import WeeklyTimelineNative from '../../components/scheduling/WeeklyTimelineNative';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  AppInput,
  BadgePill,
  FilterChip,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import {
  canonicalPostClassCatalog,
  normalizeSessionMinutes,
  timeLabel,
} from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const LEVEL_OPTIONS = ['Tiểu học', 'THCS · Lớp 8', 'THCS · Lớp 9', 'THPT · Lớp 10', 'THPT · Lớp 12', 'IELTS · Nâng cao'];
const DURATION_OPTIONS = [45, 90, 120];
const AREA_OPTIONS = ['Quận 1, TP.HCM', 'Quận 3, TP.HCM', 'Bình Thạnh, TP.HCM', 'TP. Thủ Đức', 'Online'];

export default function TutorPostClassScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { tutorOfferings = [], createOffering, updateOffering } = useMobileDomain();
  const [tutorProfile] = useTutorProfile();

  const editingOffering = useMemo(() => {
    if (routeParams?.offering) return routeParams.offering;
    if (routeParams?.offeringId) {
      return tutorOfferings.find((o) => o.id === routeParams.offeringId) || null;
    }
    return null;
  }, [routeParams, tutorOfferings]);

  const subjectChoices = useMemo(
    () => (canonicalPostClassCatalog?.academicSubjects || ['Toán học', 'Vật lý', 'Tiếng Anh']).slice(0, 8),
    [],
  );

  const [subject, setSubject] = useState(editingOffering?.subject || subjectChoices[0]);
  const [title, setTitle] = useState(editingOffering?.title || '');
  const [level, setLevel] = useState(editingOffering?.level || 'THCS · Lớp 9');
  const [format, setFormat] = useState(editingOffering?.format || 'Tại nhà');
  const [area, setArea] = useState(editingOffering?.location || tutorProfile?.area || 'Quận 3, TP.HCM');
  const [feeText, setFeeText] = useState(
    String(editingOffering?.feePerSessionMinor ?? editingOffering?.price ?? 220000),
  );
  const [sessionMinutes, setSessionMinutes] = useState(
    normalizeSessionMinutes(editingOffering?.sessionMinutes || tutorProfile?.sessionMinutes || 90),
  );
  const [weeklySlots, setWeeklySlots] = useState(
    editingOffering?.weeklySlots?.length
      ? editingOffering.weeklySlots
      : [
          {
            weekday: 2,
            dayOfWeek: 2,
            dayLabel: 'Thứ 3',
            start: 1110,
            end: 1200,
            startsAt: '18:30',
            endsAt: '20:00',
            timeRange: '18:30–20:00',
          },
          {
            weekday: 4,
            dayOfWeek: 4,
            dayLabel: 'Thứ 5',
            start: 1110,
            end: 1200,
            startsAt: '18:30',
            endsAt: '20:00',
            timeRange: '18:30–20:00',
          },
        ],
  );
  const [intro, setIntro] = useState(editingOffering?.intro || '');
  const [error, setError] = useState('');

  const handleSave = () => {
    setError('');
    const fee = Number(feeText.replace(/\D/g, ''));
    if (!Number.isFinite(fee) || fee <= 0) {
      setError('Học phí mỗi buổi phải là số nguyên dương hợp lệ (ví dụ: 220000).');
      return;
    }
    if (weeklySlots.length === 0) {
      setError('Vui lòng chọn ít nhất 1 khung giờ mở lớp cố định trong tuần.');
      return;
    }
    const mins = normalizeSessionMinutes(sessionMinutes);
    const normalizedSlots = weeklySlots.map((s) => ({
      ...s,
      end: s.start + mins,
      endsAt: timeLabel(s.start + mins),
      timeRange: `${timeLabel(s.start)}–${timeLabel(s.start + mins)}`,
    }));
    const scheduleSummary = `${normalizedSlots
      .map((s) => `${s.dayLabel} (${s.timeRange})`)
      .join(' · ')} · ${mins} phút/buổi`;

    const payload = {
      title: title.trim() || `${subject} (${level}) · Lộ trình 4 tuần`,
      classTitle: title.trim() || `${subject} (${level}) · Lộ trình 4 tuần`,
      subject,
      subjects: [subject],
      level,
      levels: [level],
      format,
      formats: [format],
      location: format === 'Online' ? 'Online · Google Meet' : area,
      price: fee,
      feePerSessionMinor: String(fee),
      sessionMinutes: mins,
      weeklySlots: normalizedSlots,
      sessionsPerWeek: normalizedSlots.length,
      totalSessions: normalizedSlots.length * 4,
      scheduleSummary,
      schedule: { slots: normalizedSlots },
      intro: intro.trim() || 'Giảng dạy sát chương trình, kèm bài tập luyện tập sau mỗi buổi.',
      description: intro.trim() || 'Giảng dạy sát chương trình, kèm bài tập luyện tập sau mỗi buổi.',
    };

    const res = editingOffering
      ? updateOffering(editingOffering.id, payload)
      : createOffering(payload);

    if (res?.error || !res?.ok) {
      setError(res?.error || 'Không thể lưu gói mở lớp.');
      return;
    }
    navigate('TutorOfferingsManage');
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title={editingOffering ? 'Chỉnh sửa gói mở lớp' : 'Tạo gói mở lớp 4 tuần'}
          subtitle="Học phí do bạn ấn định cố định"
          onBack={goBack}
        />
      }
    >
      <SurfaceCard accentRule>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>1. Thông tin môn & Tiêu đề</Text>
        <View style={styles.chipWrap}>
          {subjectChoices.map((sub) => (
            <FilterChip
              key={sub}
              label={sub}
              selected={subject === sub}
              onPress={() => setSubject(sub)}
            />
          ))}
        </View>
        <AppInput
          label="Tiêu đề lớp mở"
          value={title}
          onChangeText={setTitle}
          placeholder="Ví dụ: Toán 9 Luyện Thi Vào 10 – Chuyên Đề Hàm Số"
        />
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>Cấp độ phù hợp</Text>
        <View style={styles.chipWrap}>
          {LEVEL_OPTIONS.map((lvl) => (
            <FilterChip
              key={lvl}
              label={lvl}
              selected={level === lvl}
              onPress={() => setLevel(lvl)}
            />
          ))}
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          2. Hình thức, Học phí & Thời lượng
        </Text>
        <View style={styles.chipWrap}>
          {['Tại nhà', 'Online'].map((fmt) => (
            <FilterChip
              key={fmt}
              label={fmt}
              icon={fmt === 'Online' ? 'video' : 'map-pin'}
              selected={format === fmt}
              onPress={() => setFormat(fmt)}
            />
          ))}
        </View>
        {format === 'Tại nhà' ? (
          <View style={styles.chipWrap}>
            {AREA_OPTIONS.filter((a) => a !== 'Online').map((a) => (
              <FilterChip
                key={a}
                label={a}
                selected={area === a}
                onPress={() => setArea(a)}
              />
            ))}
          </View>
        ) : null}

        <AppInput
          label="Học phí mỗi buổi (VNĐ)"
          value={feeText}
          onChangeText={setFeeText}
          keyboardType="numeric"
          hint={`Thực nhận ước tính (90% sau 10% phí sàn): ${formatVnd(
            Math.round(Number(feeText.replace(/\D/g, '') || 0) * 0.9),
          )}/buổi`}
        />

        <Text style={[typography.caption, { color: colors.inkSecondary }]}>Thời lượng mỗi buổi</Text>
        <View style={styles.chipWrap}>
          {DURATION_OPTIONS.map((mins) => (
            <FilterChip
              key={mins}
              label={`${mins} phút`}
              selected={sessionMinutes === mins}
              onPress={() => setSessionMinutes(mins)}
            />
          ))}
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          3. Lịch giảng dạy cố định ({weeklySlots.length} buổi/tuần · {weeklySlots.length * 4} buổi/4 tuần)
        </Text>
        {weeklySlots.length > 0 ? (
          <View style={styles.chipWrap}>
            {weeklySlots.map((slot, idx) => (
              <Pressable
                key={`${slot.weekday}-${slot.start}-${idx}`}
                onPress={() => setWeeklySlots((prev) => prev.filter((_, i) => i !== idx))}
                style={[
                  styles.slotPill,
                  { backgroundColor: colors.accentSubtle, borderColor: colors.accent },
                ]}
              >
                <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
                  {slot.dayLabel} · {timeLabel(slot.start)}
                </Text>
                <AppIcon name="x" size={12} color={colors.accentInk} />
              </Pressable>
            ))}
          </View>
        ) : (
          <BadgePill label="Chưa chọn khung giờ" tone="warning" />
        )}

        <WeeklyTimelineNative
          mode="picker"
          selectedSlots={weeklySlots}
          onChangeSlots={setWeeklySlots}
          sessionMinutes={sessionMinutes}
          embeddedHeight={360}
        />
      </SurfaceCard>

      <SurfaceCard>
        <AppInput
          label="Mô tả giáo án & Phương pháp kèm cặp"
          value={intro}
          onChangeText={setIntro}
          multiline
          placeholder="Chia sẻ kinh nghiệm, tài liệu và cách bạn theo dõi tiến độ học viên..."
        />
        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <AppButton
          label={editingOffering ? 'Lưu thay đổi gói mở lớp' : 'Xuất bản gói mở lớp ngay'}
          onPress={handleSave}
        />
      </SurfaceCard>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  slotPill: {
    minHeight: 32,
    paddingHorizontal: spacing.sm,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
