import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianOtpInput } from '../../components/lucian/LucianOtpInput';
import { LucianPasswordInput } from '../../components/lucian/LucianPasswordInput';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { evaluatePasswordStrength } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M05 — Account Security Screen (matches Web AccountSecurityPage.jsx):
 * - Email / Phone verification state + inline OTP verification modal
 * - Linked sign-in providers overview
 * - Change password form using LucianPasswordInput
 * - Link to Legal Policies & Sign-out control
 */
export default function AccountSecurityScreen({ goBack, navigate }) {
  const { colors } = useAppTheme();
  const { user, changePassword, updateProfile, logout } = useMobileAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [feedback, setFeedback] = useState(null);

  const [verifyChannel, setVerifyChannel] = useState(null); // 'email' | 'phone' | null
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');

  const handlePasswordSubmit = () => {
    setFeedback(null);
    if (!nextPassword || !evaluatePasswordStrength(nextPassword, 8).ok) {
      setFeedback({
        tone: 'danger',
        msg: 'Mật khẩu mới cần tối thiểu 8 ký tự gồm chữ hoa, chữ thường và số.',
      });
      return;
    }
    if (nextPassword !== confirmPassword) {
      setFeedback({ tone: 'danger', msg: 'Xác nhận mật khẩu chưa khớp.' });
      return;
    }
    const res = changePassword(currentPassword, nextPassword);
    if (res?.error) {
      setFeedback({ tone: 'danger', msg: res.error });
      return;
    }
    setCurrentPassword('');
    setNextPassword('');
    setConfirmPassword('');
    setFeedback({ tone: 'success', msg: 'Đã cập nhật mật khẩu đăng nhập thành công.' });
  };

  const handleConfirmVerify = (code) => {
    if ((code || otp).length < 6) {
      setOtpError('Vui lòng nhập đủ 6 chữ số OTP.');
      return;
    }
    if (verifyChannel === 'email') {
      updateProfile({ emailVerified: true });
    } else if (verifyChannel === 'phone') {
      updateProfile({ phoneVerified: true });
    }
    setVerifyChannel(null);
    setOtp('');
    setOtpError('');
    setFeedback({ tone: 'success', msg: 'Đã hoàn tất xác minh kênh liên hệ an toàn.' });
  };

  const linked = user?.linkedProviders || [];

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Bảo mật tài khoản" subtitle="Xác minh & mật khẩu" onBack={goBack} showThemeToggle />}
    >
      {feedback ? (
        <LucianInlineAlert
          tone={feedback.tone}
          message={feedback.msg}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      <CoralCard variant="skyTint" style={styles.heroCard}>
        <CoralIcon3D name="privacy-shield" size={48} pedestal tone="sky" />
        <View style={styles.heroText}>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
            {user?.fullName || 'Tài khoản'}
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {user?.email || user?.phone}
          </Text>
        </View>
      </CoralCard>

      {/* Verification Channels */}
      <CoralSectionHeader title="Xác minh liên hệ" subtitle="Bảo vệ khôi phục tài khoản & nhận thông báo giao dịch" />
      <View style={styles.listGap}>
        <CoralCard>
          <View style={styles.channelRow}>
            <View style={styles.channelText}>
              <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>Email đăng nhập</Text>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                {user?.email || 'Chưa cập nhật'}
              </Text>
            </View>
            {user?.verified?.email ? (
              <CoralBadge tone="lime" icon="check" label="Đã xác minh" />
            ) : (
              <CoralButton
                label="Xác minh"
                variant="secondary"
                size="sm"
                onPress={() => {
                  setVerifyChannel('email');
                  setOtp('');
                  setOtpError('');
                }}
              />
            )}
          </View>
        </CoralCard>

        <CoralCard>
          <View style={styles.channelRow}>
            <View style={styles.channelText}>
              <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>Số điện thoại</Text>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                {user?.phone || 'Chưa cập nhật'}
              </Text>
            </View>
            {user?.verified?.phone ? (
              <CoralBadge tone="lime" icon="check" label="Đã xác minh" />
            ) : (
              <CoralButton
                label="Xác minh"
                variant="secondary"
                size="sm"
                onPress={() => {
                  setVerifyChannel('phone');
                  setOtp('');
                  setOtpError('');
                }}
              />
            )}
          </View>
        </CoralCard>
      </View>

      {/* Linked Providers */}
      <CoralSectionHeader title="Phương thức đăng nhập liên kết" />
      <CoralCard>
        <View style={styles.badgeWrap}>
          <CoralBadge tone="coral" icon="lock" label="Mật khẩu tài khoản" />
          {linked.includes('google') ? <CoralBadge tone="sky" icon="check" label="Google" /> : null}
          {linked.includes('apple') ? <CoralBadge tone="neutral" icon="check" label="Apple" /> : null}
          {linked.includes('phone') ? <CoralBadge tone="lime" icon="phone" label="SMS OTP" /> : null}
        </View>
      </CoralCard>

      {/* Change Password */}
      <CoralSectionHeader title="Đổi mật khẩu" />
      <CoralCard style={{ gap: spacing.md }}>
        <LucianPasswordInput
          label="Mật khẩu hiện tại"
          value={currentPassword}
          onChangeText={setCurrentPassword}
          showStrength={false}
        />
        <LucianPasswordInput
          label="Mật khẩu mới"
          value={nextPassword}
          onChangeText={setNextPassword}
          required
        />
        <LucianPasswordInput
          label="Xác nhận mật khẩu mới"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          showStrength={false}
          required
        />
        <CoralButton label="Cập nhật mật khẩu" onPress={handlePasswordSubmit} />
      </CoralCard>

      <View style={styles.footerActions}>
        <CoralButton
          label="Chính sách & Điều khoản"
          variant="outline"
          icon="file-text"
          onPress={() => navigate?.('LegalPolicies')}
        />
        <CoralButton label="Đăng xuất khỏi thiết bị" variant="danger" onPress={logout} />
      </View>

      <LucianBottomSheet
        visible={Boolean(verifyChannel)}
        onClose={() => setVerifyChannel(null)}
        title={verifyChannel === 'email' ? 'Xác minh Email' : 'Xác minh Số điện thoại'}
        subtitle="Nhập mã 6 chữ số vừa được cấp để hoàn tất"
      >
        <LucianOtpInput
          value={otp}
          onChange={setOtp}
          onComplete={handleConfirmVerify}
          status={otpError ? 'bad' : 'idle'}
          statusMessage={otpError}
        />
        <CoralButton label="Xác nhận mã OTP" onPress={() => handleConfirmVerify(otp)} />
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  listGap: {
    gap: spacing.sm,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  channelText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  badgeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  footerActions: {
    gap: spacing.sm,
  },
});
