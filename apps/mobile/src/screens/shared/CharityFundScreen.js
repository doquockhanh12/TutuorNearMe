import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import {
  CHARITY_FUND_NAME,
  REWARD_CAP_MINOR,
  summarizeCharityFundPool,
} from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M29 — Charity Fund Screen (synced live with Web's CharityFundPage & summarizeCharityFundPool).
 */
export default function CharityFundScreen({ goBack, navigate }) {
  const { colors } = useAppTheme();
  const { charityFundPool = null } = useMobileDomain();

  const summary = useMemo(
    () => summarizeCharityFundPool(charityFundPool || null),
    [charityFundPool],
  );
  const allocatedMinor = summary?.totalAllocatedMinor ?? 0;
  const participantCount = summary?.entryCount ?? 0;

  return (
    <CoralScreen
      header={<CoralHeader title="Quỹ Từ Thiện" subtitle={CHARITY_FUND_NAME} onBack={goBack} showThemeToggle />}
    >
      <CoralCard variant="purpleTint" style={{ gap: spacing.md }}>
        <View style={styles.heroRow}>
          <CoralIcon3D name="heart-care" size={56} pedestal tone="purple" />
          <View style={styles.heroCol}>
            <CoralBadge tone="purple" icon="heart" label="Minh bạch cộng đồng" />
            <Text style={[typography.title, { color: colors.inkPrimary, marginTop: 4 }]}>
              {CHARITY_FUND_NAME}
            </Text>
          </View>
        </View>
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          Các đóng góp từ chu kỳ thành tích gia sư và quỹ đối ứng nền tảng được chuyển trực tiếp cho học bổng trẻ em vùng khó khăn.
        </Text>
      </CoralCard>

      <CoralKpiGrid
        items={[
          {
            key: 'charity-total',
            label: 'Quỹ đã tiếp nhận',
            value: formatVnd(allocatedMinor),
            meta: 'Tổng hợp theo chu kỳ mở',
            icon: 'award',
            tone: 'purple',
          },
          {
            key: 'tutors-joined',
            label: 'Gia sư đồng hành',
            value: `${participantCount}`,
            meta: `Định mức ${formatVnd(REWARD_CAP_MINOR)}/chu kỳ`,
            icon: 'star',
            tone: 'sun',
          },
        ]}
      />

      <CoralSectionHeader title="Nguyên tắc phân bổ minh bạch" />
      <View style={styles.listGap}>
        <CoralCard variant="subtle">
          <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
            1. Tách bạch khỏi số dư ví cá nhân
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary, marginTop: 4 }]}>
            Phần trích quỹ khuyến học được hạch toán riêng biệt, không ảnh hưởng tới thu nhập bài giảng ròng của gia sư.
          </Text>
        </CoralCard>
        <CoralCard variant="subtle">
          <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
            2. Trao học bổng theo năm học
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary, marginTop: 4 }]}>
            Tập trung hỗ trợ sách giáo khoa, học phí kèm 1-1 miễn phí cho học sinh hoàn cảnh khó khăn trên toàn quốc.
          </Text>
        </CoralCard>
      </View>

      <CoralButton
        label="Xem thể lệ & quy chế công khai"
        variant="outline"
        icon="file-text"
        onPress={() => navigate?.('LegalPolicies')}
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
    alignItems: 'flex-start',
  },
  listGap: {
    gap: spacing.sm,
  },
});
