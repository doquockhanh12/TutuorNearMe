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
import { tutorIncomeTier } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import {
  formatVnd,
  resolveTutorBankInfo,
  sortLedgerDesc,
  useMobileDomain,
  useTutorIncome,
} from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const BANKS = ['Vietcombank', 'Techcombank', 'MB Bank', 'ACB', 'VPBank'];

function deriveInitials(name) {
  return String(name || 'GS')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function TutorWalletScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    wallets = {},
    payoutRequests = [],
    notifications = [],
    requestPayout,
  } = useMobileDomain();
  const grossIncome = useTutorIncome(new Date());
  const netIncome = useTutorIncome(new Date(), { afterPlatformFee: true });

  const wallet = wallets[user?.id] || { availableBalance: 0, escrowBalance: 0, ledger: [] };
  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;
  const savedBank = resolveTutorBankInfo({ wallets, payoutRequests, userId: user?.id });

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawText, setWithdrawText] = useState('500000');
  const [bankName, setBankName] = useState(savedBank?.bankName || 'Vietcombank');
  const [accountNumber, setAccountNumber] = useState(savedBank?.accountNumber || '0071001234567');
  const [accountHolder, setAccountHolder] = useState(
    savedBank?.accountHolder || String(user?.fullName || 'GIA SƯ').toUpperCase(),
  );
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const sortedLedger = useMemo(() => sortLedgerDesc(wallet.ledger || []), [wallet.ledger]);
  const ledgerSum = useMemo(
    () => (wallet.ledger || []).reduce((sum, tx) => sum + Number(tx?.amount || 0), 0),
    [wallet.ledger],
  );

  // Separate Cancellation Compensation from Teaching Net Tuition
  const compensationTotal = useMemo(
    () =>
      (wallet.ledger || [])
        .filter(
          (tx) =>
            Number(tx?.amount || 0) > 0 &&
            (String(tx.type || '').includes('compensation') ||
              String(tx.description || '').toLowerCase().includes('đền bù')),
        )
        .reduce((sum, tx) => sum + Number(tx.amount || 0), 0),
    [wallet.ledger],
  );

  const chartMonths = netIncome?.months || [];
  const maxMonthVal = Math.max(1, ...chartMonths.map((m) => m.total || 0));
  const chartItems = chartMonths.map((m, idx) => ({
    key: m.key || `tm-${idx}`,
    label: `T${m.month}`,
    amount: m.total || 0,
    compactValue: m.total > 0 ? `${Math.round(m.total / 1000)}k` : '0',
    formattedValue: formatVnd(m.total || 0),
    tier: tutorIncomeTier(m.total || 0),
  }));

  const handleWithdraw = () => {
    setError('');
    setBanner('');
    const amt = Number(withdrawText.replace(/\D/g, ''));
    if (!Number.isSafeInteger(amt) || amt <= 0) {
      setError('Vui lòng nhập số tiền rút hợp lệ.');
      return;
    }
    if (amt > wallet.availableBalance) {
      setError('Số tiền rút vượt quá số dư ví khả dụng.');
      return;
    }
    if (!accountNumber.trim() || !accountHolder.trim()) {
      setError('Vui lòng nhập đầy đủ số tài khoản và tên chủ tài khoản.');
      return;
    }
    const res = requestPayout({
      amount: amt,
      bankName,
      accountNumber: accountNumber.trim(),
      accountHolder: accountHolder.trim().toUpperCase(),
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setWithdrawOpen(false);
    setBanner(`Đã gửi yêu cầu rút ${formatVnd(amt)} về ${bankName} (${accountNumber}).`);
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Ví & Thu nhập ròng"
          subtitle="Học phí dạy 90% · Rút tiền minh bạch"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('TutorProfile')}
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

      {/* Separated Ví rút tiền vs Thu nhập ròng (90%) */}
      <View style={styles.kpiRow}>
        <StatCard
          label="Ví rút khả dụng"
          value={formatVnd(wallet.availableBalance)}
          icon="wallet"
          tone="positive"
          sub={`Đối soát sổ cái: ${formatVnd(ledgerSum)}`}
        />
        <StatCard
          label="Thu nhập ròng tháng (90%)"
          value={formatVnd(netIncome?.currentMonth?.total || 0)}
          icon="trending-up"
          tone="accent"
          sub={`Gốc: ${formatVnd(grossIncome?.currentMonth?.total || 0)}`}
        />
      </View>

      <SurfaceCard raised>
        <View style={styles.bankRow}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Tài khoản nhận tiền liên kết
            </Text>
            <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
              {savedBank
                ? `${savedBank.bankName} · ${savedBank.accountNumber}`
                : 'Chưa liên kết ngân hàng'}
            </Text>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>
              Đền bù hủy lớp đã cộng ví: {formatVnd(compensationTotal)}
            </Text>
          </View>
          <AppButton
            label="Rút tiền"
            icon="credit-card"
            fullWidth={false}
            onPress={() => {
              setError('');
              setWithdrawOpen(true);
            }}
          />
        </View>
      </SurfaceCard>

      <SurfaceCard>
        <SectionHeader
          title="Biểu đồ thu nhập ròng 6 tháng"
          kicker={`Đã trừ ${netIncome?.feePercent || 10}% phí nền tảng`}
        />
        <BarChartNative
          items={chartItems}
          maxAmount={maxMonthVal}
          selectedKey={selectedMonth}
          onSelect={(item) => setSelectedMonth((prev) => (prev === item.key ? null : item.key))}
          legend={[
            { label: 'Mức khởi đầu', color: colors.chartLow },
            { label: 'Tăng trưởng', color: colors.chartMedium },
            { label: 'Mục tiêu cao', color: colors.chartHigh },
          ]}
        />
      </SurfaceCard>

      <View style={styles.sectionBlock}>
        <SectionHeader title={`Sổ cái giao dịch (${sortedLedger.length})`} />
        {sortedLedger.length === 0 ? (
          <EmptyStateBox
            icon="wallet"
            title="Chưa có giao dịch phát sinh"
            description="Thù lao buổi dạy sau giải ngân 90%, đền bù hủy lớp và lệnh rút tiền sẽ hiển thị tại đây."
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

      {/* Withdraw Sheet */}
      <BottomSheetModal
        visible={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title="Yêu cầu rút tiền về ngân hàng"
        subtitle={`Khả dụng: ${formatVnd(wallet.availableBalance)}`}
      >
        <View style={styles.chipWrap}>
          {BANKS.map((b) => (
            <FilterChip
              key={b}
              label={b}
              selected={bankName === b}
              onPress={() => setBankName(b)}
            />
          ))}
        </View>
        <AppInput
          label="Số tài khoản ngân hàng"
          value={accountNumber}
          onChangeText={setAccountNumber}
          keyboardType="numeric"
        />
        <AppInput
          label="Chủ tài khoản (IN HOA KHÔNG DẤU)"
          value={accountHolder}
          onChangeText={setAccountHolder}
          autoCapitalize="characters"
        />
        <AppInput
          label="Số tiền muốn rút (VNĐ)"
          value={withdrawText}
          onChangeText={setWithdrawText}
          keyboardType="numeric"
        />
        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <AppButton label="Xác nhận rút tiền" onPress={handleWithdraw} />
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  bankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
