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
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const GRADE_OPTIONS = ['Tiểu học', 'Lớp 8', 'Lớp 9', 'Lớp 10', 'Lớp 11', 'Lớp 12', 'IELTS / Giao tiếp'];
const DISTRICT_OPTIONS = ['Quận 1, TP.HCM', 'Quận 3, TP.HCM', 'Bình Thạnh, TP.HCM', 'TP. Thủ Đức', 'Online'];
const DURATION_OPTIONS = [45, 90, 120];

export default function LearnerPostClassScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { postClass } = useMobileDomain();

  const subjectChoices = useMemo(
    () => (canonicalPostClassCatalog?.academicSubjects || ['Toán', 'Vật lý', 'Hóa học', 'Tiếng Anh']).slice(0, 8),
    [],
  );

  const [subject, setSubject] = useState(routeParams?.subject || subjectChoices[0] || 'Toán học');
  const [grade, setGrade] = useState('Lớp 9');
  const [format, setFormat] = useState('offline'); // 'offline' | 'online'
  const [district, setDistrict] = useState(user?.address || 'Quận 3, TP.HCM');
  const [addressDetail, setAddressDetail] = useState(user?.address || 'Quận 3, TP.HCM');
  const [feeText, setFeeText] = useState('220000');
  const [sessionMinutes, setSessionMinutes] = useState(90);
  const [weeklySlots, setWeeklySlots] = useState([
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
  ]);
  const [trialRequested, setTrialRequested] = useState(true);
  const [learningGoal, setLearningGoal] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = () => {
    setError('');
    const fee = Number(feeText.replace(/\D/g, ''));
    if (!subject.trim()) {
      setError('Vui lòng chọn hoặc nhập môn học.');
      return;
    }
    if (!Number.isFinite(fee) || fee < 50000) {
      setError('Vui lòng nhập mức học phí cố định từ 50.000 đ/buổi trở lên.');
      return;
    }
    if (weeklySlots.length === 0) {
      setError('Vui lòng chọn ít nhất 1 khung giờ rảnh trong tuần cho khóa 4 tuần.');
      return;
    }
    if (format === 'offline' && !addressDetail.trim()) {
      setError('Vui lòng nhập địa chỉ cụ thể khi học tại nhà.');
      return;
    }

    const mins = normalizeSessionMinutes(sessionMinutes);
    const normalizedSlots = weeklySlots.map((s) => ({
      ...s,
      end: s.start + mins,
      endsAt: timeLabel(s.start + mins),
      timeRange: `${timeLabel(s.start)}–${timeLabel(s.start + mins)}`,
    }));

    const scheduleDesc = normalizedSlots
      .map((s) => `${s.dayLabel} (${s.timeRange})`)
      .join(', ');

    const res = postClass({
      subject: subject.trim(),
      grade,
      format,
      location: format === 'online' ? 'Online · Google Meet' : district,
      districtLabel: format === 'online' ? 'Online' : district,
      address: format === 'online' ? 'Online' : addressDetail.trim(),
      budgetMode: 'fixed',
      budgetAmount: fee,
      sessionMinutes: mins,
      weeklySlots: normalizedSlots,
      scheduleDesc,
      trialLessonRequested: trialRequested,
      learningGoal: learningGoal.trim() || `Cần gia sư ${subject} (${grade}) theo lịch cố định 4 tuần`,
    });

    if (res?.error) {
      setError(res.error);
      return;
    }
    navigate('LearnerSearch', { initialTab: 'my_posts' });
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title="Đăng tin tìm gia sư"
          subtitle="Khóa 4 tuần · Học phí bạn đặt"
          onBack={goBack}
        />
      }
    >
      <SurfaceCard accentRule>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>1. Môn học & Cấp độ</Text>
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
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>Trình độ / Lớp học</Text>
        <View style={styles.chipWrap}>
          {GRADE_OPTIONS.map((g) => (
            <FilterChip key={g} label={g} selected={grade === g} onPress={() => setGrade(g)} />
          ))}
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>2. Hình thức & Học phí cố định</Text>
        <View style={styles.chipWrap}>
          <FilterChip
            label="Tại nhà (Offline)"
            icon="map-pin"
            selected={format === 'offline'}
            onPress={() => setFormat('offline')}
          />
          <FilterChip
            label="Học Online"
            icon="video"
            selected={format === 'online'}
            onPress={() => setFormat('online')}
          />
        </View>

        {format === 'offline' ? (
          <>
            <View style={styles.chipWrap}>
              {DISTRICT_OPTIONS.filter((d) => d !== 'Online').map((d) => (
                <FilterChip
                  key={d}
                  label={d}
                  selected={district === d}
                  onPress={() => {
                    setDistrict(d);
                    setAddressDetail(d);
                  }}
                />
              ))}
            </View>
            <AppInput
              label="Địa chỉ cụ thể"
              value={addressDetail}
              onChangeText={setAddressDetail}
              placeholder="Ví dụ: 123 Điện Biên Phủ, Bình Thạnh"
            />
          </>
        ) : null}

        <AppInput
          label="Học phí mỗi buổi (VNĐ)"
          value={feeText}
          onChangeText={setFeeText}
          keyboardType="numeric"
          placeholder="Ví dụ: 220000"
          hint={`Hiển thị: ${formatVnd(Number(feeText.replace(/\D/g, '') || 0))}/buổi (cố định khi gia sư nhận lớp)`}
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

        <FilterChip
          label="Ưu tiên học thử 1 buổi 45 phút trước khi chốt"
          icon="check-circle"
          selected={trialRequested}
          onPress={() => setTrialRequested((prev) => !prev)}
        />
      </SurfaceCard>

      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          3. Khung lịch rảnh hàng tuần ({weeklySlots.length} buổi/tuần)
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Chạm vào khung giờ 06:00–24:00 trên lưới dưới để thêm hoặc bỏ buổi học cố định trong 4 tuần.
        </Text>

        {weeklySlots.length > 0 ? (
          <View style={styles.selectedSlotsRow}>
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
          label="Mục tiêu & ghi chú thêm cho gia sư"
          value={learningGoal}
          onChangeText={setLearningGoal}
          multiline
          placeholder="Ví dụ: Cần củng cố hình học và làm đề luyện thi vào 10..."
        />

        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}

        <AppButton label="Đăng tin tìm gia sư ngay" onPress={handleSubmit} />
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
  selectedSlotsRow: {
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
