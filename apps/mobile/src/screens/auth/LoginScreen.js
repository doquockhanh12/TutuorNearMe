import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LineIcon } from '../../components/coral/LineIcon';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianOtpInput } from '../../components/lucian/LucianOtpInput';
import { LucianPasswordInput } from '../../components/lucian/LucianPasswordInput';
import { LucianSignInButton, LucianSignInCard } from '../../components/lucian/LucianSignInCard';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * M02 — Login Screen (Lucian #062 Sign-In Card + Lucian #026 OTP + Lucian #336 Bottom Sheet):
 * - Email / Username / Phone + Password with horizontal error shake & stateful spinner CTA
 * - Provider sign-in: Phone OTP, Google, Apple
 * - Suspended account banner routes cleanly to Appeal-only session
 * - Quick account selector lives ONLY inside a collapsed secondary action sheet (zero TopAppBar clutter)
 */
export default function LoginScreen({ onBack, onGoRegister, onGoForgot }) {
  const { colors } = useAppTheme();
  const { login, loginProvider, loginForAppeal, quickDemoLogin, allDemoAccounts = [] } =
    useMobileAuth();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [phase, setPhase] = useState('idle');
  const [shakeCount, setShakeCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [suspendedAccount, setSuspendedAccount] = useState(null);

  const [phoneSheetOpen, setPhoneSheetOpen] = useState(false);
  const [phoneInput, setPhoneInput] = useState('0901000001');
  const [otpDigits, setOtpDigits] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpError, setOtpError] = useState('');

  const [quickDrawerOpen, setQuickDrawerOpen] = useState(false);

  const quickProfiles = useMemo(
    () =>
      (allDemoAccounts || []).filter((acc) => !['admin', 'super_admin'].includes(acc.role)),
    [allDemoAccounts],
  );

  const handleSubmit = () => {
    setErrorMsg('');
    setSuspendedAccount(null);
    if (!identifier.trim() || !password) {
      setErrorMsg('Vui lòng nhập đầy đủ tên đăng nhập/email và mật khẩu.');
      setShakeCount((c) => c + 1);
      return;
    }
    setPhase('busy');
    setTimeout(() => {
      const res = login(identifier.trim(), password);
      if (res?.error) {
        setPhase('idle');
        setErrorMsg(res.error);
        setSuspendedAccount(res.suspendedAccount || null);
        setShakeCount((c) => c + 1);
        return;
      }
      setPhase('ok');
    }, 180);
  };

  const handleProvider = (provider) => {
    setErrorMsg('');
    setSuspendedAccount(null);
    if (provider === 'phone') {
      setPhoneSheetOpen(true);
      return;
    }
    const res = loginProvider(provider);
    if (res?.error) {
      setErrorMsg(res.error);
      setSuspendedAccount(res.suspendedAccount || null);
      setShakeCount((c) => c + 1);
      return;
    }
    if (res?.registration) {
      onGoRegister?.('learner', { prefill: res.payload, provider });
    }
  };

  const handlePhoneOtpComplete = (code) => {
    setOtpError('');
    if (code.length < 6) {
      setOtpError('Vui lòng nhập đủ 6 chữ số OTP.');
      return;
    }
    const res = loginProvider('phone', phoneInput);
    if (res?.error) {
      setOtpError(res.error);
      return;
    }
    setPhoneSheetOpen(false);
    if (res?.registration) {
      onGoRegister?.('learner', { prefill: { phone: phoneInput }, provider: 'phone' });
    }
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Đăng nhập" subtitle="Chào mừng bạn quay lại" onBack={onBack} showThemeToggle />}
    >
      <View style={styles.heroRow}>
        <CoralIcon3D name="graduation" size={52} pedestal tone="coral" />
        <View style={styles.heroCopy}>
          <Text style={[typography.title, { color: colors.inkPrimary }]}>
            Tiếp tục hành trình học tập
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Đăng nhập bằng email, số điện thoại hoặc tài khoản liên kết.
          </Text>
        </View>
      </View>

      {errorMsg ? (
        <LucianInlineAlert
          tone="danger"
          title="Không thể đăng nhập"
          message={errorMsg}
          onDismiss={() => setErrorMsg('')}
        />
      ) : null}

      {suspendedAccount ? (
        <CoralCard variant="sunTint" style={styles.appealCard}>
          <Text style={[typography.bodyMedium, { color: colors.sunText }]}>
            Tài khoản đang tạm khóa
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Bạn có thể truy cập kênh khiếu nại chuyên biệt để gửi bằng chứng rà soát lại.
          </Text>
          <CoralButton
            label="Mở hồ sơ khiếu nại"
            variant="sun"
            size="sm"
            onPress={() =>
              password
                ? loginForAppeal(suspendedAccount.username, password)
                : quickDemoLogin(suspendedAccount.id)
            }
          />
        </CoralCard>
      ) : null}

      <LucianSignInCard shakeTrigger={shakeCount}>
        <CoralInput
          label="Email, tên đăng nhập hoặc số điện thoại"
          value={identifier}
          onChangeText={(t) => {
            setIdentifier(t);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="nhi.learner@tutornearme.vn hoặc 090..."
          required
        />

        <LucianPasswordInput
          label="Mật khẩu"
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="Nhập mật khẩu của bạn"
          showStrength={false}
          required
        />

        <View style={styles.forgotRow}>
          <Pressable accessibilityRole="button" onPress={onGoForgot} hitSlop={8}>
            <Text style={[typography.caption, { color: colors.brandText, fontWeight: '700' }]}>
              Quên mật khẩu?
            </Text>
          </Pressable>
        </View>

        <LucianSignInButton label="Đăng nhập" phase={phase} onPress={handleSubmit} />

        <View style={styles.dividerRow}>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          <Text style={[typography.meta, { color: colors.inkMuted }]}>Hoặc tiếp tục với</Text>
          <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        </View>

        <View style={styles.providerRow}>
          <CoralButton
            label="SĐT OTP"
            variant="outline"
            size="sm"
            icon="phone"
            onPress={() => handleProvider('phone')}
            style={styles.providerBtn}
          />
          <CoralButton
            label="Google"
            variant="outline"
            size="sm"
            onPress={() => handleProvider('google')}
            style={styles.providerBtn}
          />
          <CoralButton
            label="Apple"
            variant="outline"
            size="sm"
            onPress={() => handleProvider('apple')}
            style={styles.providerBtn}
          />
        </View>
      </LucianSignInCard>

      <CoralCard variant="subtle" style={styles.registerPrompt}>
        <View style={styles.registerRow}>
          <View style={styles.registerText}>
            <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
              Người dùng mới?
            </Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Tạo tài khoản Học viên, Phụ huynh hoặc Gia sư.
            </Text>
          </View>
          <CoralButton label="Đăng ký" variant="secondary" size="sm" onPress={() => onGoRegister?.()} />
        </View>
      </CoralCard>

      <Pressable
        accessibilityRole="button"
        onPress={() => setQuickDrawerOpen(true)}
        style={({ pressed }) => [
          styles.quickLink,
          { borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <LineIcon name="users" size={16} color={colors.inkSecondary} />
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Chọn nhanh tài khoản theo vai trò
        </Text>
        <LineIcon name="chevron-right" size={16} color={colors.inkMuted} />
      </Pressable>

      {/* Phone OTP Bottom Sheet */}
      <LucianBottomSheet
        visible={phoneSheetOpen}
        onClose={() => setPhoneSheetOpen(false)}
        title="Đăng nhập bằng số điện thoại"
        subtitle="Nhận mã xác minh 6 chữ số qua SMS"
      >
        <CoralInput
          label="Số điện thoại"
          value={phoneInput}
          onChangeText={setPhoneInput}
          keyboardType="phone-pad"
          placeholder="0901000001"
        />
        {!otpSent ? (
          <CoralButton
            label="Gửi mã OTP"
            onPress={() => {
              setOtpError('');
              setOtpSent(true);
            }}
          />
        ) : (
          <View style={{ gap: spacing.md }}>
            <LucianOtpInput
              value={otpDigits}
              onChange={setOtpDigits}
              onComplete={handlePhoneOtpComplete}
              status={otpError ? 'bad' : 'idle'}
              statusMessage={otpError}
            />
            <CoralButton
              label="Xác nhận & Đăng nhập"
              onPress={() => handlePhoneOtpComplete(otpDigits)}
            />
          </View>
        )}
      </LucianBottomSheet>

      {/* Quick Role Picker Bottom Sheet (only in Login screen, never TopAppBar) */}
      <LucianBottomSheet
        visible={quickDrawerOpen}
        onClose={() => setQuickDrawerOpen(false)}
        title="Chọn nhanh tài khoản"
        subtitle="Đăng nhập nhanh theo đúng vai trò học viên hoặc gia sư"
      >
        <View style={{ gap: spacing.sm }}>
          {quickProfiles.map((acc) => {
            const isSuspended = acc.status === 'suspended';
            const roleTitle =
              acc.role === 'tutor'
                ? 'Gia sư'
                : acc.accountType === 'parent'
                  ? 'Phụ huynh'
                  : 'Học viên';
            return (
              <CoralCard
                key={acc.id}
                onPress={() => {
                  setQuickDrawerOpen(false);
                  quickDemoLogin(acc.id);
                }}
              >
                <View style={styles.quickRow}>
                  <View style={styles.quickText}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {acc.fullName}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary }]}>
                      {acc.email}
                    </Text>
                  </View>
                  <CoralBadge
                    tone={isSuspended ? 'danger' : acc.role === 'tutor' ? 'sun' : 'coral'}
                    label={isSuspended ? 'Tạm khóa (Khiếu nại)' : roleTitle}
                  />
                </View>
              </CoralCard>
            );
          })}
        </View>
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  appealCard: {
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  forgotRow: {
    alignItems: 'flex-end',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginVertical: spacing.xs,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  providerRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  providerBtn: {
    flex: 1,
  },
  registerPrompt: {
    padding: spacing.md,
  },
  registerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  registerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  quickLink: {
    minHeight: 44,
    borderRadius: radii.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  quickText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
});
