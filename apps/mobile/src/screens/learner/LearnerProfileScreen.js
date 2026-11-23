import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  BottomSheetModal,
  FilterChip,
  ScreenShell,
  SectionHeader,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useSavedTutors } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function LearnerProfileScreen({
  navigate,
  goBack,
  openSwitcher,
}) {
  const { colors } = useAppTheme();
  const { user, updateProfile, logout } = useMobileAuth();
  const { tutorOfferings = [] } = useMobileDomain();
  const [savedIds] = useSavedTutors();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [address, setAddress] = useState(user?.address || 'Quận 3, TP.HCM');
  const [accountType, setAccountType] = useState(user?.accountType || 'learner');
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  // OTP Modal for fixing emailVerified/phoneVerified state cleanly
  const [otpOpen, setOtpOpen] = useState(false);
  const [otpTarget, setOtpTarget] = useState('both'); // 'email' | 'phone' | 'both'
  const [otpCode, setOtpCode] = useState('123456');

  const savedOfferings = useMemo(
    () => tutorOfferings.filter((o) => savedIds.includes(o.id)),
    [tutorOfferings, savedIds],
  );

  const handleSave = () => {
    setError('');
    setBanner('');
    const emailChanged = email.trim().toLowerCase() !== (user?.email || '').toLowerCase();
    const phoneChanged = phone.replace(/\D/g, '') !== String(user?.phone || '').replace(/\D/g, '');
    if (emailChanged || phoneChanged) {
      setOtpTarget(emailChanged && phoneChanged ? 'both' : emailChanged ? 'email' : 'phone');
      setOtpOpen(true);
      return;
    }
    const res = updateProfile({
      fullName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      address: address.trim(),
      accountType,
      emailVerified: Boolean(user?.verified?.email),
      phoneVerified: Boolean(user?.verified?.phone),
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setBanner('Đã lưu thông tin hồ sơ cá nhân.');
  };

  const handleConfirmOtp = () => {
    setError('');
    if (otpCode.trim().length < 4) {
      setError('Vui lòng nhập mã OTP hợp lệ (mặc định demo: 123456).');
      return;
    }
    const res = updateProfile({
      fullName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      address: address.trim(),
      accountType,
      emailVerified: otpTarget === 'email' || otpTarget === 'both' ? true : Boolean(user?.verified?.email),
      phoneVerified: otpTarget === 'phone' || otpTarget === 'both' ? true : Boolean(user?.verified?.phone),
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setOtpOpen(false);
    setBanner('Đã xác thực OTP và cập nhật trạng thái xác minh Email / SĐT.');
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title="Hồ sơ cá nhân"
          subtitle="Tài khoản Học viên & Phụ huynh"
          onBack={goBack}
          onOpenSwitcher={openSwitcher}
        />
      }
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      <SurfaceCard accentRule>
        <View style={styles.verifyHeader}>
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            {user?.fullName}
          </Text>
          <View style={styles.badgeWrap}>
            <BadgePill
              label={user?.verified?.email ? 'Email đã xác thực' : 'Email chưa xác thực'}
              icon={user?.verified?.email ? 'check-circle' : 'alert-circle'}
              tone={user?.verified?.email ? 'success' : 'warning'}
            />
            <BadgePill
              label={user?.verified?.phone ? 'SĐT đã xác thực' : 'SĐT chưa xác thực'}
              icon={user?.verified?.phone ? 'check-circle' : 'alert-circle'}
              tone={user?.verified?.phone ? 'success' : 'warning'}
            />
          </View>
        </View>
        {(!user?.verified?.email || !user?.verified?.phone) ? (
          <AppButton
            label="Xác thực OTP Email & Số điện thoại"
            variant="secondary"
            icon="shield-check"
            onPress={() => {
              setOtpTarget('both');
              setOtpOpen(true);
            }}
          />
        ) : null}
      </SurfaceCard>

      <SurfaceCard>
        <SectionHeader title="Chỉnh sửa thông tin" />
        <View style={styles.chipRow}>
          <FilterChip
            label="Người học"
            selected={accountType === 'learner'}
            onPress={() => setAccountType('learner')}
          />
          <FilterChip
            label="Phụ huynh"
            selected={accountType === 'parent'}
            onPress={() => setAccountType('parent')}
          />
        </View>
        <AppInput label="Họ và tên" value={fullName} onChangeText={setFullName} />
        <AppInput label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" />
        <AppInput label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
        <AppInput label="Địa chỉ học mặc định" value={address} onChangeText={setAddress} />
        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <AppButton label="Lưu thay đổi hồ sơ" onPress={handleSave} />
      </SurfaceCard>

      {/* Saved Tutor Offerings */}
      <SurfaceCard>
        <SectionHeader
          title={`Lớp gia sư đã lưu (${savedOfferings.length})`}
          actionLabel="Tìm thêm"
          onAction={() => navigate('LearnerSearch')}
        />
        {savedOfferings.length === 0 ? (
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa có lớp gia sư nào được đánh dấu lưu.
          </Text>
        ) : (
          <View style={styles.savedList}>
            {savedOfferings.map((o) => (
              <AppButton
                key={o.id}
                label={`${o.title} (${formatVnd(o.feePerSessionMinor ?? o.price)})`}
                variant="secondary"
                onPress={() =>
                  navigate('TutorPublicProfile', {
                    offeringId: o.id,
                    tutorId: o.tutorId,
                  })
                }
              />
            ))}
          </View>
        )}
      </SurfaceCard>

      {/* Governance & Quick Switch */}
      <SurfaceCard>
        <SectionHeader title="Hỗ trợ & Tài khoản" />
        <View style={styles.savedList}>
          <AppButton
            label="Quản lý Đề xuất & Yêu cầu"
            variant="secondary"
            onPress={() => navigate('LearnerRequests')}
          />
          <AppButton
            label="Gửi khiếu nại / Kháng cáo"
            variant="secondary"
            icon="scale"
            onPress={() => navigate('UserAppeals')}
          />
          <AppButton
            label="Trung tâm Trợ giúp & Chính sách"
            variant="secondary"
            icon="help-circle"
            onPress={() => navigate('HelpCenter')}
          />
          <AppButton
            label="Chuyển tài khoản / Giao diện Sáng–Tối"
            variant="secondary"
            icon="repeat"
            onPress={openSwitcher}
          />
          <AppButton label="Đăng xuất" variant="danger" icon="log-out" onPress={logout} />
        </View>
      </SurfaceCard>

      {/* OTP Confirmation Modal */}
      <BottomSheetModal
        visible={otpOpen}
        onClose={() => setOtpOpen(false)}
        title="Xác thực mã OTP"
        subtitle="Bảo mật thay đổi liên hệ"
      >
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          Nhập mã OTP gồm 6 chữ số để xác nhận thay đổi và kích hoạt trạng thái đã xác thực (mã Demo: 123456).
        </Text>
        <AppInput
          label="Mã xác thực OTP"
          value={otpCode}
          onChangeText={setOtpCode}
          keyboardType="numeric"
        />
        <AppButton label="Xác thực & Lưu hồ sơ" onPress={handleConfirmOtp} />
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  verifyHeader: {
    gap: spacing.sm,
  },
  badgeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  savedList: {
    gap: spacing.sm,
  },
});
