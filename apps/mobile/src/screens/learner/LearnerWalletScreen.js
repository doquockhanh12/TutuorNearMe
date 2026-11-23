import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  BarChartNative,
  BottomSheetModal,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SectionHeader,
  StatCard,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { learnerWalletMetrics, walletSpendTier } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, sortLedgerDesc, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const PRESET_AMOUNTS = [200000, 500000, 1000000, 2000000];
const DEPOSIT_METHODS = [
  { key: 'vietqr', label: 'VietQR (Chuyển khoản)' },
  { key: 'momo', label: 'Ví MoMo' },
  { key: 'zalopay', label: 'ZaloPay' },
];

function deriveInitials(name) {
  return String(name || 'HV')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function LearnerWalletScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    wallets = {},
    escrowTransactions = [],
    notifications = [],
    depositFunds,
    refundEscrow,
  } = useMobileDomain();

  const wallet = wallets[user?.id] || { availableBalance: 0, escrowBalance: 0, ledger: [] };
  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;

  const [depositOpen, setDepositOpen] = useState(false);
  const [depositText, setDepositText] = useState('500000');
  const [depositMethod, setDepositMethod] = useState('vietqr');
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const sortedLedger = useMemo(() => sortLedgerDesc(wallet.ledger || []), [wallet.ledger]);
  const ledgerSum = useMemo(
    () => (wallet.ledger || []).reduce((acc, tx) => acc + Number(tx?.amount || 0), 0),
    [wallet.ledger],
  );
  const metrics = useMemo(
    () => learnerWalletMetrics(wallet.ledger || [], new Date()),
    [wallet.ledger],
  );

  const chartItems = useMemo(
    () =>
      (metrics.depositMonths || []).map((m, idx) => ({
        key: `${m.label}-${idx}`,
        label: m.label.replace(/^thg\s*/i, 'T').replace(/,\s*\d+$/, ''),
        amount: m.amount,
        formattedValue: m.amount > 0 ? `${Math.round(m.amount / 1000)}k` : '0',
        tier: walletSpendTier(m.amount),
      })),
    [metrics.depositMonths],
  );

  const heldEscrows = useMemo(
    () =>
      (escrowTransactions || []).filter(
        (e) => e.learnerId === user?.id && e.status === 'held',
      ),
    [escrowTransactions, user?.id],
  );

  const handleDeposit = () => {
    setError('');
    setBanner('');
    const val = Number(depositText.replace(/\D/g, ''));
    const res = depositFunds(user?.id, val, depositMethod);
    if (res?.error) {
      setError(res.error);
      return;
    }
    setDepositOpen(false);
    setBanner(`Đã nạp thành công ${formatVnd(val)} vào ví khả dụng.`);
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Ví & Ký quỹ"
          subtitle="Minh bạch từng giao dịch"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('LearnerProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      <View style={styles.kpiRow}>
        <StatCard
          label="Số dư khả dụng"
          value={formatVnd(wallet.availableBalance)}
          icon="wallet"
          tone="accent"
          sub={`Đối soát sổ cái: ${formatVnd(ledgerSum)}`}
        />
        <StatCard
          label="Đang ký quỹ an toàn"
          value={formatVnd(wallet.escrowBalance)}
          icon="lock"
          tone="escrow"
          sub={`${heldEscrows.length} khoản đang giữ`}
        />
      </View>

      <AppButton
        label="Nạp tiền vào Ví (VietQR / MoMo / ZaloPay)"
        icon="plus"
        onPress={() => {
          setError('');
          setDepositOpen(true);
        }}
      />

      {/* Deposit History Chart (aligned grid & tier legend parity) */}
      <SurfaceCard>
        <SectionHeader
          title="Biểu đồ nạp tiền 6 tháng"
          kicker={`Ký quỹ tháng này: ${formatVnd(metrics.monthHeld)}`}
        />
        <BarChartNative
          items={chartItems}
          maxAmount={metrics.maximumDeposit}
          selectedKey={selectedMonth}
          onSelect={(item) => setSelectedMonth((prev) => (prev === item.key ? null : item.key))}
          legend={[
            { label: 'Dưới 3tr', color: colors.chartLow },
            { label: '3tr–5tr', color: colors.chartMedium },
            { label: 'Từ 5tr', color: colors.chartHigh },
          ]}
        />
      </SurfaceCard>

      {/* Active Held Escrows */}
      {heldEscrows.length > 0 ? (
        <View style={styles.sectionBlock}>
          <SectionHeader title="Khoản ký quỹ đang bảo vệ" />
          <View style={styles.listGap}>
            {heldEscrows.map((esc) => (
              <SurfaceCard key={esc.id} accentRule ruleColor={colors.escrow}>
                <View style={styles.txRow}>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                      Ký quỹ lớp học ({esc.lessonId || esc.id})
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      Giữ an toàn đến khi buổi học hoàn thành
                    </Text>
                  </View>
                  <Text style={[typography.figureMd, { color: colors.escrow }]}>
                    {formatVnd(esc.amount)}
                  </Text>
                </View>
                <AppButton
                  label="Yêu cầu hoàn ký quỹ (Hủy trước 24h)"
                  variant="secondary"
                  onPress={() => {
                    const res = refundEscrow(esc.id, esc.amount, 'Yêu cầu hoàn từ Ví');
                    if (res?.error) setBanner(res.error);
                    else setBanner(`Đã hoàn ${formatVnd(esc.amount)} về số dư khả dụng.`);
                  }}
                />
              </SurfaceCard>
            ))}
          </View>
        </View>
      ) : null}

      {/* Sorted Descending Ledger */}
      <View style={styles.sectionBlock}>
        <SectionHeader title={`Lịch sử giao dịch (${sortedLedger.length})`} />
        {sortedLedger.length === 0 ? (
          <EmptyStateBox
            icon="wallet"
            title="Chưa có giao dịch phát sinh"
            description="Lịch sử nạp tiền, thanh toán ký quỹ và hoàn tiền sẽ được ghi nhận theo thứ tự mới nhất."
          />
        ) : (
          <View style={styles.listGap}>
            {sortedLedger.map((tx) => {
              const positive = Number(tx.amount || 0) >= 0;
              return (
                <SurfaceCard key={tx.id}>
                  <View style={styles.txRow}>
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                        {tx.description || tx.type}
                      </Text>
                      <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                        {tx.createdAt ? new Date(tx.createdAt).toLocaleString('vi-VN') : ''}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 3 }}>
                      <Text
                        style={[
                          typography.figureMd,
                          { color: positive ? colors.positive : colors.inkPrimary },
                        ]}
                      >
                        {positive ? `+${formatVnd(tx.amount)}` : formatVnd(tx.amount)}
                      </Text>
                      <BadgePill
                        label={tx.status === 'pending' ? 'Đang xử lý' : 'Hoàn tất'}
                        tone={tx.status === 'pending' ? 'warning' : 'success'}
                      />
                    </View>
                  </View>
                </SurfaceCard>
              );
            })}
          </View>
        )}
      </View>

      {/* Deposit Sheet */}
      <BottomSheetModal
        visible={depositOpen}
        onClose={() => setDepositOpen(false)}
        title="Nạp tiền vào Ví Học viên"
        subtitle="Cộng ngay lập tức để ký quỹ giữ lớp"
      >
        <View style={styles.chipWrap}>
          {PRESET_AMOUNTS.map((amt) => (
            <FilterChip
              key={amt}
              label={formatVnd(amt)}
              selected={depositText === String(amt)}
              onPress={() => setDepositText(String(amt))}
            />
          ))}
        </View>
        <AppInput
          label="Hoặc nhập số tiền (VNĐ)"
          value={depositText}
          onChangeText={setDepositText}
          keyboardType="numeric"
        />
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Phương thức nạp</Text>
        <View style={styles.chipWrap}>
          {DEPOSIT_METHODS.map((m) => (
            <FilterChip
              key={m.key}
              label={m.label}
              selected={depositMethod === m.key}
              onPress={() => setDepositMethod(m.key)}
            />
          ))}
        </View>
        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <AppButton label="Xác nhận nạp tiền" onPress={handleDeposit} />
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  listGap: {
    gap: spacing.sm,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
