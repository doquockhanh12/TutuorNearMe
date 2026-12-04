import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianBarChart } from '../../components/lucian/LucianBarChart';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { learnerWalletMetrics, walletSpendTier } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, sortLedgerDesc, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const DEPOSIT_PRESETS = [200000, 500000, 1000000, 2000000];

const LEDGER_TYPE_LABELS = {
  deposit: 'Nạp tiền vào ví',
  deposit_vietqr: 'Nạp tiền qua VietQR',
  deposit_bank_card: 'Nạp tiền qua thẻ ngân hàng',
  escrow_hold: 'Tạm giữ ký quỹ lớp học',
  escrow_release: 'Thanh toán buổi học hoàn tất',
  escrow_refund: 'Hoàn tiền ký quỹ về ví',
  lesson_disbursed: 'Giải ngân học phí buổi học',
  penalty_compensation: 'Khoản bồi hoàn theo chính sách',
  withdrawal: 'Rút tiền về tài khoản',
};

function formatLedgerTitle(tx) {
  if (tx?.description) return tx.description;
  if (tx?.note) return tx.note;
  if (tx?.label) return tx.label;
  const rawType = String(tx?.type || '');
  return LEDGER_TYPE_LABELS[rawType] || 'Giao dịch ví học viên';
}

/**
 * M16 — Learner Wallet Screen (Arithmetic Ledger Parity + LucianBarChart + VietQR Deposit Sheet).
 */
export default function LearnerWalletScreen({ bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { wallets = {}, escrowTransactions = [], depositFunds } = useMobileDomain();

  const [depositOpen, setDepositOpen] = useState(false);
  const [amountInput, setAmountInput] = useState('500000');
  const [method, setMethod] = useState('vietqr');
  const [notice, setNotice] = useState(null);

  const myWallet = wallets?.[user?.id] || { availableBalance: 0, ledger: [] };
  const sortedLedger = useMemo(() => sortLedgerDesc(myWallet.ledger || []), [myWallet.ledger]);
  const computedBalance = useMemo(
    () => (myWallet.ledger || []).reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0),
    [myWallet.ledger],
  );
  const displayBalance = sortedLedger.length > 0 ? computedBalance : Number(myWallet.availableBalance || 0);

  const heldEscrow = useMemo(
    () =>
      (escrowTransactions || [])
        .filter((e) => e.learnerId === user?.id && e.status === 'held')
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [escrowTransactions, user?.id],
  );

  const metrics = useMemo(() => learnerWalletMetrics(myWallet.ledger || []), [myWallet.ledger]);
  const chartBars = useMemo(
    () =>
      (metrics.depositMonths || []).map((m, idx) => {
        const tier = walletSpendTier(m.amount);
        const tierColor =
          tier === 'high' ? colors.chartHigh : tier === 'medium' ? colors.chartMedium : colors.chartLow;
        const mNum = String(m.label || '').match(/\d+/)?.[0];
        return {
          key: `${idx}-${m.label}`,
          label: mNum ? `T${mNum}` : `T${idx + 1}`,
          value: m.amount,
          formattedValue: formatVnd(m.amount),
          tierColor,
          meta: `${m.label || ''} · Nạp ví học phí`,
        };
      }),
    [metrics.depositMonths, colors],
  );

  const handleDeposit = () => {
    setNotice(null);
    const val = Number(String(amountInput).replace(/[^\d]/g, ''));
    const res = depositFunds?.(user?.id, val, method);
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setDepositOpen(false);
    setNotice({ tone: 'success', msg: `Đã nạp thành công ${formatVnd(val)} vào ví học viên.` });
  };

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Ví học viên"
          subtitle="Ký quỹ minh bạch từng buổi học"
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="coralTint" style={{ gap: spacing.md }}>
        <View style={styles.balanceTop}>
          <CoralIcon3D name="wallet_balance" size={50} pedestal tone="sun" />
          <View style={styles.balanceCol}>
            <Text style={[typography.meta, { color: colors.inkSecondary }]}>Số dư khả dụng</Text>
            <Text style={[typography.figureLg, { color: colors.inkPrimary }]}>{formatVnd(displayBalance)}</Text>
          </View>
        </View>
        <CoralButton label="Nạp tiền qua VietQR / Ngân hàng" icon="plus" onPress={() => setDepositOpen(true)} />
      </CoralCard>

      <CoralKpiGrid
        items={[
          {
            key: 'held',
            label: 'Đang ký quỹ lớp',
            value: formatVnd(heldEscrow),
            meta: 'Giải ngân sau buổi học',
            icon: 'lock',
            tone: 'sky',
          },
          {
            key: 'month-held',
            label: 'Ký quỹ tháng này',
            value: formatVnd(metrics.monthHeld || 0),
            meta: 'Theo sổ cái ví',
            icon: 'credit-card',
            tone: 'purple',
          },
        ]}
      />

      <LucianBarChart
        title="Biến động nạp ví 6 tháng"
        headlineValue={formatVnd(displayBalance)}
        headlineSubtitle="Chạm vào cột để xem chi tiết từng tháng"
        bars={chartBars}
        legend={[
          { label: '< 3tr', color: colors.chartLow },
          { label: '3–5tr', color: colors.chartMedium },
          { label: '>= 5tr', color: colors.chartHigh },
        ]}
      />

      <CoralSectionHeader title={`Lịch sử giao dịch (${sortedLedger.length})`} />
      {sortedLedger.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa có phát sinh giao dịch nào trong ví.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {sortedLedger.slice(0, 15).map((tx) => {
            const positive = Number(tx.amount) >= 0;
            return (
              <CoralCard key={tx.id} variant="subtle">
                <View style={styles.txRow}>
                  <View style={styles.balanceCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {formatLedgerTitle(tx)}
                    </Text>
                    <Text style={[typography.meta, { color: colors.inkMuted }]}>
                      {String(tx.createdAt || '').slice(0, 16).replace('T', ' ')}
                    </Text>
                  </View>
                  <CoralBadge
                    tone={positive ? 'lime' : 'coral'}
                    label={`${positive ? '+' : ''}${formatVnd(tx.amount)}`}
                  />
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}

      <LucianBottomSheet
        visible={depositOpen}
        onClose={() => setDepositOpen(false)}
        title="Nạp tiền vào ví học viên"
        subtitle="Chuyển khoản nhanh VietQR hoặc thẻ liên kết"
        footer={<CoralButton label="Xác nhận nạp tiền" onPress={handleDeposit} />}
      >
        <View style={styles.presetWrap}>
          {DEPOSIT_PRESETS.map((val) => (
            <Pressable
              key={val}
              onPress={() => setAmountInput(String(val))}
              style={[
                styles.presetBtn,
                {
                  backgroundColor: Number(amountInput) === val ? colors.brandTint : colors.surfaceSubtle,
                  borderColor: Number(amountInput) === val ? colors.brand : colors.border,
                },
              ]}
            >
              <Text style={[typography.meta, { color: colors.inkPrimary }]}>{formatVnd(val)}</Text>
            </Pressable>
          ))}
        </View>
        <CoralInput
          label="Số tiền muốn nạp (VNĐ)"
          value={amountInput}
          onChangeText={setAmountInput}
          keyboardType="numeric"
          required
        />
        <View style={styles.presetWrap}>
          {[
            { id: 'vietqr', label: 'VietQR 24/7' },
            { id: 'bank_card', label: 'Thẻ ATM nội địa' },
          ].map((m) => (
            <Pressable
              key={m.id}
              onPress={() => setMethod(m.id)}
              style={[
                styles.presetBtn,
                {
                  backgroundColor: method === m.id ? colors.brand : colors.surfaceSubtle,
                  borderColor: method === m.id ? colors.brand : colors.border,
                },
              ]}
            >
              <Text style={[typography.meta, { color: method === m.id ? colors.onBrand : colors.inkPrimary }]}>
                {m.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  balanceTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  balanceCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  listGap: {
    gap: spacing.sm,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  presetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  presetBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
});
