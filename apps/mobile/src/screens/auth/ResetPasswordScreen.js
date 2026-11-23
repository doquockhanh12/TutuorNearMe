import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function ResetPasswordScreen({ onBack }) {
  const { colors } = useAppTheme();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const handleSend = () => {
    setError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Vui lòng nhập email hợp lệ để nhận liên kết khôi phục.');
      return;
    }
    setSent(true);
  };

  return (
    <ScreenShell
      keyboardAware
      header={<TopAppBar title="Khôi phục mật khẩu" subtitle="Tài khoản" onBack={onBack} />}
    >
      <SurfaceCard>
        {sent ? (
          <View style={styles.doneBox}>
            <BadgePill label="Đã ghi nhận yêu cầu (Demo)" icon="check-circle" tone="success" />
            <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
              Kiểm tra hộp thư của bạn
            </Text>
            <Text style={[typography.body, { color: colors.inkSecondary }]}>
              Trong chế độ Demo Frontend, hệ thống không gửi email thật. Bạn có thể quay lại Đăng nhập và dùng mật khẩu demo1234.
            </Text>
            <AppButton label="Quay lại Đăng nhập" onPress={onBack} />
          </View>
        ) : (
          <>
            <Text style={[typography.body, { color: colors.inkSecondary }]}>
              Nhập email đã đăng ký tài khoản TutorNearMe để nhận hướng dẫn đặt lại mật khẩu.
            </Text>
            <AppInput
              label="Email tài khoản"
              value={email}
              onChangeText={setEmail}
              placeholder="name@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              error={error}
            />
            <AppButton label="Gửi liên kết đặt lại" onPress={handleSend} />
          </>
        )}
      </SurfaceCard>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  doneBox: {
    gap: spacing.md,
  },
});
