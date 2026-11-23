import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  BadgePill,
  BarChartNative,
  ScreenShell,
  SectionHeader,
  StatCard,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { timeLabel, tutorIncomeTier } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorIncome, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

function friendlyShortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 3) return parts.slice(-2).join(' ');
  return parts.join(' ') || 'Gia sư';
}

function deriveInitials(name) {
  return String(name || 'GS')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function TutorDashboardScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    lessons = [],
    requests = [],
    proposals = [],
    wallets = {},
    notifications = [],
    tutorId,
  } = useMobileDomain();
  const [tutorProfile] = useTutorProfile();
  const grossIncome = useTutorIncome(new Date());
  const netIncome = useTutorIncome(new Date(), { afterPlatformFee: true });

  const [selectedMonth, setSelectedMonth] = useState(null);

  const wallet = wallets[user?.id] || { availableBalance: 0, escrowBalance: 0, ledger: [] };
  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;

  const myLessons = useMemo(
    () => lessons.filter((l) => l.tutorId === tutorId),
    [lessons, tutorId],
  );
  const nextLesson = useMemo(
    () =>
      myLessons
        .filter((l) => ['checked_in', 'confirmed', 'upcoming', 'trial'].includes(l.status))
        .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0],
    [myLessons],
  );

  const pendingRequests = requests.filter((r) => r.tutorId === tutorId && r.status === 'pending');
  const activeProposals = proposals.filter(
    (p) => (p.tutorId === user?.id || p.tutorId === tutorId) && p.status === 'pending',
  );

  // Separate Cancellation Compensation from Net Teaching Tuition (Gate 8)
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
    key: m.key || `m-${idx}`,
    label: `T${m.month}`,
    amount: m.total || 0,
    compactValue: m.total > 0 ? `${Math.round(m.total / 1000)}k` : '0',
    formattedValue: formatVnd(m.total || 0),
    tier: tutorIncomeTier(m.total || 0),
  }));

  const isEkycVerified =
    tutorProfile?.identityVerificationStatus === 'verified' || tutorProfile?.verified;

  return (
    <ScreenShell
      header={
        <TopAppBar
          title={`Chào ${friendlyShortName(user?.fullName)}`}
          subtitle="Gia sư · Lộ trình 4 tuần"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('TutorProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      {/* eKYC Verification Reminder if unverified */}
      {!isEkycVerified ? (
        <SurfaceCard accentRule ruleColor={colors.warning}>
          <BadgePill label="Chưa hoàn tất định danh eKYC" icon="scan-line" tone="warning" />
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
            Hoàn tất quét CCCD, NFC & khuôn mặt để mở huy hiệu Đã xác thực
          </Text>
          <AppButton
            label="Định danh eKYC ngay"
            variant="secondary"
            icon="shield-check"
            onPress={() => navigate('NativeEkyc')}
          />
        </SurfaceCard>
      ) : null}

      {/* Next Class Card */}
      {nextLesson ? (
        <SurfaceCard
          accentRule
          onPress={() => navigate('TutorClassDetail', { lessonId: nextLesson.id })}
        >
          <View style={styles.rowBetween}>
            <BadgePill
              label={nextLesson.status === 'checked_in' ? 'Đang điểm danh dạy' : 'Buổi dạy sắp tới'}
              icon="clock"
              tone={nextLesson.status === 'checked_in' ? 'warning' : 'accent'}
            />
            <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
              {nextLesson.date} · {timeLabel(nextLesson.start)}
            </Text>
          </View>
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            {nextLesson.title || nextLesson.subject}
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Học viên: {nextLesson.learner} · {nextLesson.place || nextLesson.format}
          </Text>
          <View style={styles.rowBetween}>
            <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
              Điểm danh, giao bài & hoàn thành buổi →
            </Text>
          </View>
        </SurfaceCard>
      ) : null}

      {/* Gross vs Net 90% KPIs + Wallet Balance (Gate 8 Parity) */}
      <View style={styles.kpiRow}>
        <StatCard
          label="Thu nhập ròng (90%)"
          value={formatVnd(netIncome?.currentMonth?.total || 0)}
          icon="trending-up"
          tone="accent"
          sub={`Gốc: ${formatVnd(grossIncome?.currentMonth?.total || 0)} (-${netIncome?.feePercent || 10}%)`}
        />
        <StatCard
          label="Ví rút khả dụng"
          value={formatVnd(wallet.availableBalance)}
          icon="wallet"
          tone="positive"
          sub={`Đền bù hủy lớp: ${formatVnd(compensationTotal)}`}
        />
      </View>

      {/* Income Chart */}
      <SurfaceCard>
        <SectionHeader
          title="Thu nhập ròng 6 tháng (sau phí sàn)"
          kicker="Học phí dạy thực nhận · tách riêng đền bù"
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

      {/* Tutor Core Shortcuts */}
      <View style={styles.sectionBlock}>
        <SectionHeader title="Quản lý lớp & Học viên" />
        <View style={styles.shortcutGrid}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigate('TutorPostClass')}
            style={[styles.shortcutBtn, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: colors.accentSubtle }]}>
              <AppIcon name="plus" size={18} color={colors.accent} />
            </View>
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '600', flex: 1 }]}>
              Tạo gói mở lớp
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => navigate('TutorOfferingsManage')}
            style={[styles.shortcutBtn, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: colors.escrowBg }]}>
              <AppIcon name="book-open" size={18} color={colors.escrow} />
            </View>
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '600', flex: 1 }]}>
              Gói môn đang mở
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => navigate('TutorRequests')}
            style={[styles.shortcutBtn, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: colors.warningBg }]}>
              <AppIcon name="file-text" size={18} color={colors.warning} />
            </View>
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '600', flex: 1 }]}>
              Yêu cầu ({pendingRequests.length})
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => navigate('NativeEkyc')}
            style={[styles.shortcutBtn, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: colors.positiveBg }]}>
              <AppIcon name="scan-line" size={18} color={colors.positive} />
            </View>
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '600', flex: 1 }]}>
              Định danh eKYC
            </Text>
          </Pressable>
        </View>
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  shortcutGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  shortcutBtn: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 140,
    minHeight: 58,
    borderRadius: radii.card,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  shortcutIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
