import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianOtpInput } from '../../components/lucian/LucianOtpInput';
import { LucianPasswordInput } from '../../components/lucian/LucianPasswordInput';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { evaluatePasswordStrength } from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M04 — Reset Password Screen (3-step flow: Identity -> Lucian #026 OTP -> Lucian #036 New Password).
 * Gate 12 compliant: zero pre-rendered alerts before submit.
 */
export default function ResetPasswordScreen({ onBack }) {
  const { colors } = useAppTheme();
  const [step, setStep] = useState(1); // 1: target, 2: otp, 3: new password, 4: done
  const [target, setTarget] = useState('');
  const [otp, setOtp] = useState('');
  const [nextPass, setNextPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [notice, setNotice] = useState(null);

  const handleSendOtp = () => {
    if (!target.trim() || (!target.includes('@') && target.trim().length < 9)) {
      setNotice({ tone: 'danger', msg: 'Vui lòng nhập đúng email hoặc số điện thoại đã đăng ký.' });
      return;
    }
    setNotice(null);
    setStep(2);
  };

  const handleVerifyOtp = (code) => {
    if ((code || otp).length < 6) {
      setNotice({ tone: 'danger', msg: 'Mã OTP gồm 6 chữ số.' });
      return;
    }
    setNotice(null);
    setStep(3);
  };

  const handleSavePassword = () => {
    const strength = evaluatePasswordStrength(nextPass, 8);
    if (!strength.ok) {
      setNotice({ tone: 'danger', msg: 'Mật khẩu mới cần tối thiểu 8 ký tự và đáp ứng độ mạnh.' });
      return;
    }
    if (nextPass !== confirmPass) {
      setNotice({ tone: 'danger', msg: 'Mật khẩu nhập lại chưa trùng khớp.' });
      return;
    }
    setNotice(null);
    setStep(4);
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Khôi phục mật khẩu" subtitle={`Bước ${Math.min(step, 3)} / 3`} onBack={onBack} showThemeToggle />}
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      {step === 1 ? (
        <CoralCard style={{ gap: spacing.md }}>
          <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <CoralIcon3D name="privacy-shield" size={56} pedestal tone="sky" />
            <Text style={[typography.title, { color: colors.inkPrimary, textAlign: 'center' }]}>
              Nhập email hoặc số điện thoại
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary, textAlign: 'center' }]}>
              Chúng tôi sẽ gửi mã xác minh 6 chữ số để đặt lại mật khẩu an toàn.
            </Text>
          </View>
          <CoralInput
            label="Email hoặc số điện thoại"
            value={target}
            onChangeText={setTarget}
            placeholder="name@example.com hoặc 090..."
            required
          />
          <CoralButton label="Gửi mã xác minh" onPress={handleSendOtp} />
        </CoralCard>
      ) : null}

      {step === 2 ? (
        <CoralCard style={{ gap: spacing.md }}>
          <Text style={[typography.title, { color: colors.inkPrimary }]}>Nhập mã OTP 6 chữ số</Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Mã đã được gửi tới {target}.
          </Text>
          <LucianOtpInput
            value={otp}
            onChange={setOtp}
            onComplete={handleVerifyOtp}
            status="idle"
          />
          <CoralButton label="Xác nhận mã" onPress={() => handleVerifyOtp(otp)} />
          <CoralButton label="Đổi địa chỉ nhận mã" variant="ghost" onPress={() => setStep(1)} />
        </CoralCard>
      ) : null}

      {step === 3 ? (
        <CoralCard style={{ gap: spacing.md }}>
          <Text style={[typography.title, { color: colors.inkPrimary }]}>Tạo mật khẩu mới</Text>
          <LucianPasswordInput
            label="Mật khẩu mới"
            value={nextPass}
            onChangeText={setNextPass}
            required
          />
          <LucianPasswordInput
            label="Nhập lại mật khẩu mới"
            value={confirmPass}
            onChangeText={setConfirmPass}
            showStrength={false}
            required
          />
          <CoralButton label="Lưu mật khẩu mới" onPress={handleSavePassword} />
        </CoralCard>
      ) : null}

      {step === 4 ? (
        <CoralCard variant="limeTint" style={{ gap: spacing.md, alignItems: 'center' }}>
          <CoralIcon3D name="verified-badge" size={56} confirmed pedestal tone="lime" />
          <Text style={[typography.title, { color: colors.inkPrimary, textAlign: 'center' }]}>
            Đặt lại mật khẩu thành công
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary, textAlign: 'center' }]}>
            Bạn có thể quay lại màn hình đăng nhập để sử dụng mật khẩu mới.
          </Text>
          <CoralButton label="Quay lại đăng nhập" onPress={onBack} style={{ alignSelf: 'stretch' }} />
        </CoralCard>
      ) : null}
    </CoralScreen>
  );
}
