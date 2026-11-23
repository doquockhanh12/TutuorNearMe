import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  FilterChip,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function RegisterScreen({ onBack }) {
  const { colors } = useAppTheme();
  const { register } = useMobileAuth();
  const [role, setRole] = useState('learner');
  const [accountType, setAccountType] = useState('learner');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [subject, setSubject] = useState('Toán');
  const [area, setArea] = useState('Quận 3, TP.HCM');
  const [duration, setDuration] = useState('90');
  const [error, setError] = useState('');

  const handleSubmit = () => {
    setError('');
    if (fullName.trim().length < 2) {
      setError('Vui lòng nhập họ và tên tối thiểu 2 ký tự.');
      return;
    }
    if (!username.trim()) {
      setError('Vui lòng nhập tên đăng nhập.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Email chưa đúng định dạng.');
      return;
    }
    if (!/^0\d{9,10}$/.test(phone.replace(/\D/g, ''))) {
      setError('Số điện thoại cần bắt đầu bằng 0 và có 10–11 chữ số.');
      return;
    }
    if (password.length < 8) {
      setError('Mật khẩu cần tối thiểu 8 ký tự.');
      return;
    }

    const res = register(role, {
      fullName: fullName.trim(),
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      phone: phone.replace(/\D/g, ''),
      password,
      ...(role === 'learner'
        ? { accountType, address: area.trim() }
        : { subjects: [subject.trim() || 'Toán'], area: area.trim(), duration, fee: 220000 }),
    });
    if (res?.error) setError(res.error);
  };

  return (
    <ScreenShell
      keyboardAware
      header={<TopAppBar title="Đăng ký tài khoản" subtitle="TutorNearMe" onBack={onBack} />}
    >
      <SurfaceCard>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          Chọn vai trò sử dụng của bạn
        </Text>
        <View style={styles.chipRow}>
          <FilterChip
            label="Học viên / Phụ huynh"
            selected={role === 'learner'}
            onPress={() => setRole('learner')}
          />
          <FilterChip
            label="Gia sư giảng dạy"
            selected={role === 'tutor'}
            onPress={() => setRole('tutor')}
          />
        </View>

        {role === 'learner' ? (
          <View style={styles.subGroup}>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>Loại tài khoản</Text>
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
          </View>
        ) : null}

        <AppInput
          label="Họ và tên"
          value={fullName}
          onChangeText={setFullName}
          placeholder="Ví dụ: Nguyễn Minh Anh"
        />
        <AppInput
          label="Tên đăng nhập"
          value={username}
          onChangeText={setUsername}
          placeholder="Không dấu, viết liền (vd: minhanh_02)"
          autoCapitalize="none"
        />
        <AppInput
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="email@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <AppInput
          label="Số điện thoại"
          value={phone}
          onChangeText={setPhone}
          placeholder="0901234567"
          keyboardType="phone-pad"
        />
        <AppInput
          label="Mật khẩu"
          value={password}
          onChangeText={setPassword}
          placeholder="Tối thiểu 8 ký tự"
          secureTextEntry
          autoCapitalize="none"
        />
        <AppInput
          label={role === 'tutor' ? 'Khu vực dạy chính' : 'Địa chỉ học mặc định'}
          value={area}
          onChangeText={setArea}
          placeholder="Quận / Thành phố"
        />

        {role === 'tutor' ? (
          <>
            <AppInput
              label="Môn giảng dạy chính"
              value={subject}
              onChangeText={setSubject}
              placeholder="Ví dụ: Toán, Tiếng Anh IELTS"
            />
            <View style={styles.subGroup}>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                Thời lượng mặc định mỗi buổi
              </Text>
              <View style={styles.chipRow}>
                <FilterChip
                  label="45 phút"
                  selected={duration === '45'}
                  onPress={() => setDuration('45')}
                />
                <FilterChip
                  label="90 phút"
                  selected={duration === '90'}
                  onPress={() => setDuration('90')}
                />
              </View>
            </View>
          </>
        ) : null}

        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}

        <AppButton
          label={role === 'tutor' ? 'Tạo tài khoản Gia sư' : 'Tạo tài khoản Học viên'}
          onPress={handleSubmit}
        />
      </SurfaceCard>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  subGroup: {
    gap: spacing.xs,
  },
});
