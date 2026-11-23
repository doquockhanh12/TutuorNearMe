import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  FilterChip,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function LearnerNewRequestScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { tutorOfferings = [], createRequest } = useMobileDomain();

  const offering = useMemo(() => {
    if (routeParams?.offeringId) {
      return tutorOfferings.find((o) => o.id === routeParams.offeringId) || tutorOfferings[0];
    }
    return tutorOfferings.find((o) => o.tutorId === routeParams?.tutorId) || tutorOfferings[0];
  }, [routeParams, tutorOfferings]);

  const weeklySlots = offering?.weeklySlots || [];
  const [bookingMode, setBookingMode] = useState('official'); // 'official' | 'trial'
  const [selectedSlotIdx, setSelectedSlotIdx] = useState(0);
  const [address, setAddress] = useState(user?.address || 'Quận 3, TP.HCM');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  if (!offering) {
    return (
      <ScreenShell header={<TopAppBar title="Đăng ký học" onBack={goBack} />}>
        <SurfaceCard>
          <Text style={[typography.body, { color: colors.inkSecondary }]}>
            Không tìm thấy thông tin lớp gia sư.
          </Text>
          <AppButton label="Quay lại" onPress={goBack} />
        </SurfaceCard>
      </ScreenShell>
    );
  }

  const fixedFee = Number(offering.feePerSessionMinor ?? offering.price ?? 200000);
  const sessionMinutes = bookingMode === 'trial' ? 45 : offering.sessionMinutes || 90;
  const sessionsCount = bookingMode === 'trial' ? 1 : offering.totalSessions || Math.max(1, weeklySlots.length) * 4;
  const chosenSlot = weeklySlots[selectedSlotIdx] || {
    dayLabel: 'Thứ 3',
    start: 1080,
    end: 1080 + sessionMinutes,
    timeRange: '18:00–19:30',
  };

  const handleSubmit = () => {
    setError('');
    if (!address.trim()) {
      setError('Vui lòng nhập địa điểm học hoặc ghi Online.');
      return;
    }
    const res = createRequest({
      tutorId: offering.tutorId,
      offeringId: offering.id,
      subject: offering.subject,
      grade: offering.level,
      bookingMode,
      sessionMinutes,
      fee: fixedFee,
      totalSessions: sessionsCount,
      format: offering.format,
      place: address.trim(),
      note: note.trim() || `Đăng ký gói ${offering.title}`,
      proposal: {
        day: chosenSlot.dayLabel || 'Thứ 3',
        start: chosenSlot.start || 1080,
        durationMinutes: sessionMinutes,
      },
      weeklySlots: bookingMode === 'trial' ? [chosenSlot] : weeklySlots,
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setDone(true);
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title="Đăng ký học gia sư"
          subtitle={`${offering.name} · ${offering.subject}`}
          onBack={goBack}
        />
      }
    >
      {/* Locked Creator Price & Schedule Guarantee */}
      <SurfaceCard accentRule>
        <BadgePill label="Học phí cố định theo lớp gia sư tạo" icon="lock" tone="accent" />
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
          {offering.title}
        </Text>
        <View style={styles.summaryRow}>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>Đơn giá cố định:</Text>
          <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
            {formatVnd(fixedFee)} / buổi
          </Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>Tổng dự kiến ({sessionsCount} buổi):</Text>
          <Text style={[typography.figureMd, { color: colors.inkPrimary }]}>
            {formatVnd(fixedFee * sessionsCount)}
          </Text>
        </View>
      </SurfaceCard>

      {done ? (
        <SurfaceCard accentRule>
          <BadgePill label="Đã gửi yêu cầu thành công" icon="check-circle" tone="success" />
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            Gia sư {offering.name} đã nhận yêu cầu của bạn
          </Text>
          <Text style={[typography.body, { color: colors.inkSecondary }]}>
            Khi gia sư đồng ý, lịch học {bookingMode === 'trial' ? 'học thử 45 phút' : 'khóa 4 tuần'} sẽ tự động đồng bộ vào Thời khóa biểu và Ví ký quỹ.
          </Text>
          <View style={styles.doneBtns}>
            <AppButton
              label="Theo dõi Yêu cầu"
              onPress={() => navigate('LearnerRequests', { initialTab: 'sent' })}
            />
            <AppButton label="Về Trang chủ" variant="secondary" onPress={() => navigate('LearnerDashboard')} />
          </View>
        </SurfaceCard>
      ) : (
        <SurfaceCard>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Hình thức đăng ký</Text>
          <View style={styles.chipWrap}>
            <FilterChip
              label={`Khóa 4 tuần (${sessionsCount} buổi)`}
              selected={bookingMode === 'official'}
              onPress={() => setBookingMode('official')}
            />
            <FilterChip
              label="Học thử 1 buổi (45 phút)"
              selected={bookingMode === 'trial'}
              onPress={() => setBookingMode('trial')}
            />
          </View>

          {weeklySlots.length > 0 ? (
            <View style={styles.slotPickBlock}>
              <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                {bookingMode === 'trial' ? 'Chọn 1 buổi học thử' : 'Khung lịch cố định hàng tuần'}
              </Text>
              <View style={styles.chipWrap}>
                {weeklySlots.map((slot, idx) => (
                  <FilterChip
                    key={`${slot.dayOfWeek}-${slot.start}`}
                    label={`${slot.dayLabel} (${slot.timeRange})`}
                    selected={bookingMode === 'official' || selectedSlotIdx === idx}
                    onPress={() => setSelectedSlotIdx(idx)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          <AppInput
            label="Địa điểm học / Ghi chú phòng Online"
            value={address}
            onChangeText={setAddress}
            placeholder="Ví dụ: Quận 3, TP.HCM hoặc Online"
          />

          <AppInput
            label="Mục tiêu học tập gửi gia sư"
            value={note}
            onChangeText={setNote}
            multiline
            placeholder="Ví dụ: Cần củng cố phần hình học không gian và ôn thi giữa kỳ..."
          />

          {error ? (
            <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
              {error}
            </Text>
          ) : null}

          <AppButton label="Gửi yêu cầu đăng ký học" onPress={handleSubmit} />
        </SurfaceCard>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  slotPickBlock: {
    gap: spacing.xs,
  },
  doneBtns: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
