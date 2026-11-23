import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { AppIcon } from '../../components/ui/AppIcon';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const QUICK_ACCOUNTS = [
  { id: 'demo-learner', label: 'Minh Anh', role: 'Học viên', tone: 'accent' },
  { id: 'user-learner-active-2', label: 'Hoàng Nam', role: 'Học viên 2', tone: 'neutral' },
  { id: 'demo-tutor', label: 'Gia Bảo', role: 'Gia sư', tone: 'info' },
  { id: 'user-tutor-active-2', label: 'Mai Anh', role: 'Gia sư 2', tone: 'neutral' },
];

export default function LoginScreen({ onBack, onGoRegister, onGoForgot }) {
  const { colors } = useAppTheme();
  const { login, quickDemoLogin, loginForAppeal } = useMobileAuth();
  const [identity, setIdentity] = useState('minhanh');
  const [password, setPassword] = useState('demo1234');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [suspendedCandidate, setSuspendedCandidate] = useState(null);

  const handleSubmit = () => {
    setError('');
    setSuspendedCandidate(null);
    if (!identity.trim() || !password) {
      setError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
      return;
    }
    const res = login(identity, password);
    if (res?.error) {
      setError(res.error);
      if (res.suspendedAccount) {
        setSuspendedCandidate(res.suspendedAccount);
      }
    }
  };

  const handleAppealLogin = () => {
    const res = loginForAppeal(identity, password);
    if (res?.error) setError(res.error);
  };

  return (
    <ScreenShell
      keyboardAware
      header={<TopAppBar title="Đăng nhập" subtitle="TutorNearMe" onBack={onBack} />}
    >
      <SurfaceCard>
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
          Truy cập tài khoản học tập hoặc giảng dạy
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Nhập tên đăng nhập, email hoặc số điện thoại đã đăng ký trong hệ thống demo dùng chung với bản Web.
        </Text>

        <AppInput
          label="Tên đăng nhập / Email / SĐT"
          value={identity}
          onChangeText={setIdentity}
          placeholder="Ví dụ: minhanh hoặc giabao"
          autoCapitalize="none"
        />
        <AppInput
          label="Mật khẩu"
          value={password}
          onChangeText={setPassword}
          placeholder="Nhập mật khẩu (mặc định: demo1234)"
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          rightAction={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              hitSlop={8}
              onPress={() => setShowPassword((prev) => !prev)}
              style={{ padding: spacing.xs }}
            >
              <AppIcon
                name="eye"
                size={18}
                color={showPassword ? colors.accentInk : colors.inkMuted}
              />
            </Pressable>
          }
        />

        {error ? (
          <View
            role="alert"
            style={[styles.errorBox, { backgroundColor: colors.dangerBg, borderColor: colors.danger }]}
          >
            <AppIcon name="alert-circle" size={18} color={colors.danger} />
            <View style={{ flex: 1, minWidth: 0, gap: spacing.sm }}>
              <Text style={[typography.caption, { color: colors.danger }]}>{error}</Text>
              {suspendedCandidate ? (
                <AppButton
                  label="Gửi kháng cáo mở khóa tài khoản"
                  variant="secondary"
                  icon="scale"
                  onPress={handleAppealLogin}
                />
              ) : null}
            </View>
          </View>
        ) : null}

        <AppButton label="Đăng nhập" onPress={handleSubmit} />

        <View style={styles.linksRow}>
          <Pressable hitSlop={10} onPress={onGoForgot} style={styles.textLinkBtn}>
            <Text style={[typography.caption, { color: colors.accentInk, fontWeight: '500' }]}>
              Quên mật khẩu
            </Text>
          </Pressable>
          <Pressable hitSlop={10} onPress={onGoRegister} style={styles.textLinkBtn}>
            <Text style={[typography.caption, { color: colors.accentInk, fontWeight: '600' }]}>
              Đăng ký tài khoản mới
            </Text>
          </Pressable>
        </View>
      </SurfaceCard>

      {/* Quick Demo Switchers (Parity grid 2x2) */}
      <View style={styles.demoSection}>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          Vào nhanh bằng tài khoản Demo
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Chạm một chạm để kiểm thử luồng dữ liệu hai chiều giữa Học viên và Gia sư.
        </Text>
        <View style={styles.quickGrid}>
          {QUICK_ACCOUNTS.map((acc) => (
            <SurfaceCard
              key={acc.id}
              onPress={() => {
                setError('');
                quickDemoLogin(acc.id);
              }}
              style={styles.quickCard}
            >
              <BadgePill label={acc.role} tone={acc.tone} />
              <Text style={[typography.cardTitle, { color: colors.inkPrimary, marginTop: spacing.xs }]}>
                {acc.label}
              </Text>
              <Text style={[typography.meta, { color: colors.inkMuted }]}>Chạm để vào</Text>
            </SurfaceCard>
          ))}
        </View>

        <Pressable
          onPress={() => {
            setError('');
            quickDemoLogin('user-learner-suspended');
          }}
          style={[styles.suspendedRow, { borderColor: colors.hairline, backgroundColor: colors.surface }]}
        >
          <AppIcon name="scale" size={16} color={colors.warning} />
          <Text style={[typography.caption, { color: colors.inkSecondary, flex: 1, minWidth: 0 }]}>
            Kiểm thử tài khoản bị tạm khóa (Quốc Huy → Cổng Kháng cáo)
          </Text>
          <AppIcon name="chevron-right" size={16} color={colors.inkMuted} />
        </Pressable>
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  errorBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  linksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  textLinkBtn: {
    minHeight: 40,
    justifyContent: 'center',
  },
  demoSection: {
    gap: spacing.sm,
  },
  quickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  quickCard: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 140,
  },
  suspendedRow: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
