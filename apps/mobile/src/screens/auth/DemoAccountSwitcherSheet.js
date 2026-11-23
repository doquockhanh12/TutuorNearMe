import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  BadgePill,
  BottomSheetModal,
  FilterChip,
  SurfaceCard,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const DEMO_SWITCH_LIST = [
  { id: 'demo-learner', label: 'Minh Anh', sub: 'Học viên chính (minhanh)' },
  { id: 'user-learner-active-2', label: 'Hoàng Nam', sub: 'Học viên 2 (hoangnam)' },
  { id: 'demo-tutor', label: 'Gia Bảo', sub: 'Gia sư chính (giabao)' },
  { id: 'user-tutor-active-2', label: 'Mai Anh', sub: 'Gia sư 2 (maianh)' },
];

export default function DemoAccountSwitcherSheet({ visible, onClose, onAfterSwitch }) {
  const { colors, isDark, setThemeMode } = useAppTheme();
  const { user, quickDemoLogin, logout } = useMobileAuth();
  const { resetDemoState, runLegacyMigrationQa } = useMobileDomain();
  const [notice, setNotice] = useState('');

  const handleSelectAccount = (accountId) => {
    setNotice('');
    const res = quickDemoLogin(accountId);
    if (res?.user) {
      onClose();
      onAfterSwitch?.(res.user);
    }
  };

  const handleResetStore = () => {
    resetDemoState();
    setNotice('Đã khôi phục toàn bộ dữ liệu SSOT về trạng thái gốc.');
  };

  const handleLegacyMigration = () => {
    const migrated = runLegacyMigrationQa();
    const tutorWallet = migrated?.wallets?.['demo-tutor'];
    setNotice(
      `Đã chạy di cư Legacy v1 -> v2: Ví Gia Bảo có ${tutorWallet?.ledger?.length || 0} giao dịch, số dư ${(tutorWallet?.availableBalance || 0).toLocaleString('vi-VN')} đ.`,
    );
  };

  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      title="Chuyển tài khoản & Giao diện"
      subtitle="Đồng bộ 1 nguồn dữ liệu với Web"
      footer={
        <AppButton
          label="Đăng xuất khỏi tài khoản hiện tại"
          variant="danger"
          icon="log-out"
          onPress={() => {
            onClose();
            logout();
          }}
        />
      }
    >
      <View style={styles.section}>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Chế độ hiển thị</Text>
        <View style={styles.rowWrap}>
          <FilterChip
            label="Giao diện Sáng (Paper)"
            icon="sun"
            selected={!isDark}
            onPress={() => setThemeMode('light')}
          />
          <FilterChip
            label="Giao diện Tối (Night Ink)"
            icon="moon"
            selected={isDark}
            onPress={() => setThemeMode('dark')}
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          Chuyển nhanh vai trò (giữ nguyên dữ liệu vừa thao tác)
        </Text>
        <View style={styles.accountGrid}>
          {DEMO_SWITCH_LIST.map((item) => {
            const active = user?.id === item.id;
            return (
              <SurfaceCard
                key={item.id}
                accentRule={active}
                style={styles.accountCard}
                onPress={() => handleSelectAccount(item.id)}
              >
                <View style={styles.accountCol}>
                  <Text style={[typography.cardTitle, { color: colors.inkPrimary }]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  <Text style={[typography.meta, { color: colors.inkSecondary }]} numberOfLines={1}>
                    {item.sub}
                  </Text>
                  <View style={styles.activeTag}>
                    <BadgePill
                      label={active ? 'Đang dùng' : 'Chạm để chọn'}
                      tone={active ? 'accent' : 'neutral'}
                    />
                  </View>
                </View>
              </SurfaceCard>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          Kiểm thử lưu trữ & Khôi phục
        </Text>
        {notice ? (
          <Text style={[typography.caption, { color: colors.positive }]}>{notice}</Text>
        ) : null}
        <View style={styles.qaRow}>
          <AppButton
            label="Legacy (v1→v2)"
            variant="secondary"
            onPress={handleLegacyMigration}
            style={styles.qaBtn}
          />
          <AppButton
            label="Khôi phục gốc"
            variant="secondary"
            onPress={handleResetStore}
            style={styles.qaBtn}
          />
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: spacing.sm,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  accountGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  accountCard: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 140,
    padding: spacing.md,
  },
  accountCol: {
    gap: 3,
  },
  activeTag: {
    marginTop: spacing.xs,
    alignSelf: 'flex-start',
  },
  qaRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  qaBtn: {
    flex: 1,
    minWidth: 0,
  },
});
