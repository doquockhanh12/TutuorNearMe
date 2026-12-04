import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  CHARITY_FUND_NAME,
  LOCKED_REWARD_MESSAGE,
  RANK_META,
  RANK_PROGRESSION_STEPS,
  REQUIRED_QUALIFIED_WEEKS,
  REWARD_CAP_MINOR,
  computeRewardPoolSummary,
  getTutorRewardPool,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

function rankAssetName(code) {
  if (code === 'tutor_of_the_year') return 'rank_tutor_of_the_year';
  if (code === 'inspiring') return 'rank_inspiring';
  if (code === 'elite') return 'rank_elite';
  return 'trophy_reward';
}

/**
 * M27 — Tutor Rewards V2.0 Screen (matches Web TutorRewardsPage).
 * Gate 12 strict compliance: ZERO `bps`, `API x.y`, `CSPRNG`, or raw cycle IDs in visible UI.
 */
export default function TutorRewardsScreen({ navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const domain = useMobileDomain();
  const { claimRewardCycle } = domain;

  const [notice, setNotice] = useState(null);

  const pool = useMemo(
    () => getTutorRewardPool(domain, tutorProfile?.id, user?.id),
    [domain, tutorProfile?.id, user?.id],
  );
  const summary = useMemo(() => computeRewardPoolSummary(pool, new Date()), [pool]);
  const currentRank = RANK_META[pool?.rankCode] || RANK_META.standard;
  const isTopRank = pool?.rankCode === 'tutor_of_the_year';

  const qualifiedWeeks = summary?.unconsumedQualifiedWeeks ?? summary?.totalQualifiedWeeks ?? 0;
  const eligibleFeeMinor = useMemo(
    () =>
      summary?.activeSnapshot?.eligiblePlatformFeeMinor ??
      (summary?.qualifiedPeriods || []).reduce((sum, p) => sum + (Number(p.platformFeeMinor) || 0), 0),
    [summary],
  );

  const handleClaim = (cycleId) => {
    setNotice(null);
    const res = claimRewardCycle?.(cycleId);
    if (res?.error) {
      setNotice({ tone: 'warning', msg: res.error });
      return;
    }
    const payout = res?.rewardAmountMinor ?? res?.cycle?.rewardAmountMinor ?? 0;
    setNotice({
      tone: 'success',
      msg: `Chúc mừng! Đã quyết toán phần thưởng ${formatVnd(payout)} vào thu nhập của bạn.`,
    });
  };

  const cycles = pool?.cycles || [];

  return (
    <CoralScreen
      header={<CoralHeader title="Tutor Rewards V2.0" subtitle="Thăng hạng & Tích lũy thành tích" onBack={goBack} showThemeToggle />}
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="purpleTint" style={{ gap: spacing.md }}>
        <View style={styles.heroRow}>
          <CoralIcon3D name={rankAssetName(pool?.rankCode)} size={56} pedestal tone="purple" />
          <View style={styles.heroCol}>
            <CoralBadge tone="purple" icon="award" label="Danh hiệu hiện tại" />
            <Text style={[typography.title, { color: colors.inkPrimary, marginTop: 4 }]}>
              {currentRank?.label || 'Gia sư Tiêu chuẩn'}
            </Text>
          </View>
        </View>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Hoàn tất đủ {REQUIRED_QUALIFIED_WEEKS} tuần giảng dạy chuẩn để mở khóa chi thưởng chu kỳ Gia sư của Năm (trần {formatVnd(REWARD_CAP_MINOR)}/chu kỳ) và đồng hành cùng {CHARITY_FUND_NAME}.
        </Text>
      </CoralCard>

      <CoralKpiGrid
        items={[
          {
            key: 'weeks',
            label: 'Tuần đạt chuẩn',
            value: `${qualifiedWeeks}/${REQUIRED_QUALIFIED_WEEKS}`,
            meta: 'Cộng dồn chu kỳ hiện tại',
            icon: 'calendar-days',
            tone: 'sky',
          },
          {
            key: 'fee-pool',
            label: 'Phí nền tảng đủ điều kiện',
            value: formatVnd(eligibleFeeMinor),
            meta: 'Cơ sở tính mức thưởng',
            icon: 'trending-up',
            tone: 'lime',
          },
        ]}
      />

      <CoralSectionHeader title="Lộ trình danh hiệu" />
      <View style={styles.listGap}>
        {(RANK_PROGRESSION_STEPS || []).map((step) => {
          const unlocked =
            pool?.rankCode === step.code ||
            step.code === 'standard' ||
            (isTopRank && ['elite', 'inspiring', 'tutor_of_the_year'].includes(step.code)) ||
            (pool?.rankCode === 'inspiring' && ['elite', 'inspiring'].includes(step.code));
          const stepDesc =
            step.requiredCumulativeWeeks > 0
              ? `Tích lũy tối thiểu ${step.requiredCumulativeWeeks} tuần giảng dạy chuẩn (+${step.stepWeeks} tuần so với bậc trước).`
              : 'Danh hiệu nền tảng ban đầu khi kích hoạt hồ sơ gia sư đạt chuẩn.';
          return (
            <CoralCard key={step.code} variant={unlocked ? 'sunTint' : 'subtle'}>
              <View style={styles.heroRow}>
                <CoralIcon3D name={rankAssetName(step.code)} size={40} pedestal tone={unlocked ? 'sun' : 'neutral'} />
                <View style={styles.heroCol}>
                  <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{step.label}</Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>{stepDesc}</Text>
                </View>
                <CoralBadge tone={unlocked ? 'lime' : 'neutral'} label={unlocked ? 'Đạt hạng' : 'Đang phấn đấu'} />
              </View>
            </CoralCard>
          );
        })}
      </View>

      <CoralSectionHeader title="Chu kỳ nhận thưởng" />
      {!isTopRank ? (
        <CoralCard variant="subtle" style={{ gap: spacing.xs }}>
          <CoralBadge tone="sun" icon="lock" label="Chưa mở khóa chi thưởng" />
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>{LOCKED_REWARD_MESSAGE}</Text>
        </CoralCard>
      ) : cycles.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkMuted }]}>
            Chưa phát sinh chu kỳ xét thưởng mới trong giai đoạn này.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {cycles.map((c, idx) => {
            const claimed = Boolean(
              c.claimedAt || c.receiptId || c.status === 'paid' || c.status === 'claimed' || c.consumed,
            );
            const cycleYear = String(c.qualifiedAt || '').slice(0, 4) || '2026';
            return (
              <CoralCard key={c.id} style={{ gap: spacing.xs }}>
                <View style={styles.heroRow}>
                  <View style={styles.heroCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {c.label || `Chu kỳ xét thưởng #${idx + 1} · ${cycleYear}`}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      Cơ sở tính: {formatVnd(c.eligiblePlatformFeeMinor || 0)}
                    </Text>
                  </View>
                  {claimed ? (
                    <CoralBadge tone="lime" icon="check-circle" label={`Đã nhận ${formatVnd(c.rewardAmountMinor || 0)}`} />
                  ) : (
                    <CoralButton label="Nhận thưởng" variant="sun" onPress={() => handleClaim(c.id)} />
                  )}
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}

      <CoralButton
        label={`Xem ${CHARITY_FUND_NAME}`}
        variant="outline"
        icon="star"
        onPress={() => navigate?.('CharityFund')}
      />
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    alignItems: 'flex-start',
  },
  listGap: {
    gap: spacing.sm,
  },
});
