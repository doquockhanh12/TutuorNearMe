import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianBarChart } from '../../components/lucian/LucianBarChart';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { tutorIncomeTier } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import {
  formatVnd,
  resolveTutorBankInfo,
  sortLedgerDesc,
  useMobileDomain,
  useTutorIncome,
  useTutorProfile,
} from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const TUTOR_LEDGER_LABELS = {
  lesson_disbursed: 'Giải ngân học phí ròng (90%)',
  escrow_release: 'Giải ngân buổi dạy hoàn tất',
  penalty_compensation: 'Đền bù hủy buổi sát giờ',
  withdrawal: 'Rút tiền về tài khoản ngân hàng',
  reward_claim: 'Nhận thưởng Tutor Rewards V2.0',
  deposit: 'Nạp tiền vào ví',
};

function formatTutorLedgerTitle(tx, isComp) {
  if (tx?.description) {
    return String(tx.description)
      .replace(/\s*\bDEMO\b/gi, '')
      .replace(/\s*—\s*không chuyển tiền thật/gi, '')
      .trim();
  }
  if (tx?.note) return tx.note;
  if (tx?.label) return tx.label;
  if (isComp) return 'Khoản đền bù hủy buổi';
  return TUTOR_LEDGER_LABELS[String(tx?.type || '')] || 'Giải ngân thu nhập ròng';
}

/**
 * M26 — Tutor Wallet & Net 90% Monthly Income Screen.
 * Enforces Gate 8 Arithmetic Integrity:
 * - Net income computed via `useTutorIncome(new Date(), { afterPlatformFee: true })`
 * - Ledger balance matches `sum(ledger)` & separates net tuition vs compensation/penalty
 */
export default function TutorWalletScreen({ bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const { wallets = {}, escrowTransactions = [], payoutRequests = [], requestPayout } = useMobileDomain();

  const income = useTutorIncome(new Date(), { afterPlatformFee: true });
  const feePercent = income?.feePercent ?? 10;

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
        .filter((e) => (e.tutorId === user?.id || e.tutorId === tutorProfile?.id) && e.status === 'held')
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [escrowTransactions, user?.id, tutorProfile?.id],
  );

  const savedBank = useMemo(
    () => resolveTutorBankInfo({ wallets, payoutRequests, userId: user?.id }),
    [wallets, payoutRequests, user?.id],
  );

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [amountInput, setAmountInput] = useState('500000');
  const [bankName, setBankName] = useState(savedBank?.bankName || 'Vietcombank');
  const [accountNumber, setAccountNumber] = useState(savedBank?.accountNumber || '1019998888');
  const [accountHolder, setAccountHolder] = useState(savedBank?.accountHolder || user?.fullName || '');
  const [notice, setNotice] = useState(null);

  const chartBars = useMemo(
    () =>
      (income?.months || []).map((m) => {
        const tier = tutorIncomeTier(m.total || 0, { feePercent });
        const tierColor =
          tier === 'high' ? colors.chartHigh : tier === 'medium' ? colors.chartMedium : colors.chartLow;
        return {
          key: m.key,
          label: `T${m.month}`,
          value: m.total || 0,
          formattedValue: formatVnd(m.total || 0),
          tierColor,
          meta: `${m.lessonCount || 0} buổi · Ròng ${100 - feePercent}%`,
        };
      }),
    [income?.months, feePercent, colors],
  );

  const handleWithdraw = () => {
    setNotice(null);
    const val = Number(String(amountInput).replace(/[^\d]/g, ''));
    if (!Number.isFinite(val) || val < 50000) {
      setNotice({ tone: 'danger', msg: 'Số tiền rút tối thiểu 50.000 đ.' });
      return;
    }
    if (!bankName.trim() || !accountNumber.trim()) {
      setNotice({ tone: 'danger', msg: 'Vui lòng điền đủ tên ngân hàng và số tài khoản.' });
      return;
    }
    const res = requestPayout?.({
      amount: val,
      bankName: bankName.trim(),
      accountNumber: accountNumber.trim(),
      accountHolder: accountHolder.trim() || user?.fullName || 'Gia sư',
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setWithdrawOpen(false);
    setNotice({ tone: 'success', msg: `Đã gửi lệnh rút ${formatVnd(val)} về ${bankName.trim()}.` });
  };

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Ví & Thu nhập"
          subtitle={`Thu nhập ròng ${100 - feePercent}% · Phí sàn ${feePercent}%`}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="limeTint" style={{ gap: spacing.md }}>
        <View style={styles.balanceTop}>
          <CoralIcon3D name="earnings_wallet" size={52} pedestal tone="lime" />
          <View style={styles.balanceCol}>
            <Text style={[typography.meta, { color: colors.inkSecondary }]}>Số dư khả dụng rút ngay</Text>
            <Text style={[typography.figureLg, { color: colors.inkPrimary }]}>{formatVnd(displayBalance)}</Text>
            {savedBank ? (
              <Text style={[typography.meta, { color: colors.inkMuted }]}>
                {savedBank.bankName} · ••••{String(savedBank.accountNumber || '').slice(-4)}
              </Text>
            ) : null}
          </View>
        </View>
        <CoralButton label="Rút tiền về tài khoản ngân hàng" icon="wallet" onPress={() => setWithdrawOpen(true)} />
      </CoralCard>

      <CoralKpiGrid
        items={[
          {
            key: 'net-month',
            label: 'Thu nhập ròng tháng này',
            value: formatVnd(income?.currentMonth?.total || 0),
            meta: `${income?.currentMonth?.lessonCount || 0} buổi đã hoàn tất`,
            icon: 'trending-up',
            tone: 'coral',
          },
          {
            key: 'held',
            label: 'Đang chờ giải ngân',
            value: formatVnd(heldEscrow),
            meta: 'Ký quỹ các buổi sắp dạy',
            icon: 'clock',
            tone: 'sky',
          },
        ]}
      />

      <LucianBarChart
        title="Biểu đồ thu nhập ròng 6 tháng"
        headlineValue={formatVnd(income?.currentMonth?.total || 0)}
        headlineSubtitle={`Khấu trừ phí nền tảng ${feePercent}% · Chạm cột xem chi tiết`}
        bars={chartBars}
        legend={[
          { label: 'Cơ bản', color: colors.chartLow },
          { label: 'Khá', color: colors.chartMedium },
          { label: 'Cao', color: colors.chartHigh },
        ]}
      />

      <CoralSectionHeader title={`Sổ cái giao dịch (${sortedLedger.length})`} />
      {sortedLedger.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa có giao dịch giải ngân hay rút tiền nào.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {sortedLedger.slice(0, 15).map((tx) => {
            const positive = Number(tx.amount) >= 0;
            const isComp = String(tx.type || '').includes('penalty') || String(tx.type || '').includes('compensation');
            return (
              <CoralCard key={tx.id} variant="subtle">
                <View style={styles.txRow}>
                  <View style={styles.balanceCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {formatTutorLedgerTitle(tx, isComp)}
                    </Text>
                    <Text style={[typography.meta, { color: colors.inkMuted }]}>
                      {isComp ? 'Đền bù tách bạch · ' : ''}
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
        visible={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title="Yêu cầu rút thu nhập"
        subtitle={`Số dư tối đa: ${formatVnd(displayBalance)}`}
        footer={<CoralButton label="Gửi lệnh rút tiền" onPress={handleWithdraw} />}
      >
        <View style={styles.presetWrap}>
          {[200000, 500000, 1000000].map((v) => (
            <Pressable
              key={v}
              onPress={() => setAmountInput(String(v))}
              style={[
                styles.presetBtn,
                {
                  backgroundColor: Number(amountInput) === v ? colors.brandTint : colors.surfaceSubtle,
                  borderColor: Number(amountInput) === v ? colors.brand : colors.border,
                },
              ]}
            >
              <Text style={[typography.meta, { color: colors.inkPrimary }]}>{formatVnd(v)}</Text>
            </Pressable>
          ))}
        </View>
        <CoralInput label="Số tiền muốn rút (VNĐ)" value={amountInput} onChangeText={setAmountInput} keyboardType="numeric" required />
        <CoralInput label="Ngân hàng" value={bankName} onChangeText={setBankName} required />
        <CoralInput label="Số tài khoản" value={accountNumber} onChangeText={setAccountNumber} keyboardType="numeric" required />
        <CoralInput label="Chủ tài khoản" value={accountHolder} onChangeText={setAccountHolder} required />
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
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
});
