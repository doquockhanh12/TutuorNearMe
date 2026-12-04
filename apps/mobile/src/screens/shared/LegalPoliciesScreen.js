import React, { useMemo, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import {
  DATA_COLLECTION_NOTICE,
  EDUCATION_LAW_REFS,
  OFFICIAL_LEGAL_DOCUMENTS,
  PLATFORM_POLICY_SECTIONS,
  REWARDS_V2_ARTICLES,
  TERMS_OF_SERVICE_ARTICLES,
} from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const SECTIONS = [
  { key: 'terms', label: 'Điều khoản sử dụng' },
  { key: 'platform', label: 'Quy định vận hành' },
  { key: 'rewards', label: 'Thể lệ Rewards V2' },
  { key: 'law', label: 'Pháp luật giáo dục' },
  { key: 'official', label: 'Văn bản liên quan' },
];

/**
 * M30 — Legal Policies & Terms Center (matches Web LegalPoliciesPage.jsx).
 * Gate 12: Strictly clean end-user copy (zero internal audit codes / spec markers).
 */
export default function LegalPoliciesScreen({ goBack }) {
  const { colors } = useAppTheme();
  const [tab, setTab] = useState('terms');

  const items = useMemo(() => {
    switch (tab) {
      case 'platform':
        return PLATFORM_POLICY_SECTIONS || [];
      case 'rewards':
        return REWARDS_V2_ARTICLES || [];
      case 'law':
        return EDUCATION_LAW_REFS || [];
      case 'official':
        return OFFICIAL_LEGAL_DOCUMENTS || [];
      case 'terms':
      default:
        return TERMS_OF_SERVICE_ARTICLES || [];
    }
  }, [tab]);

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Chính sách & Điều khoản"
          subtitle="Trung tâm quy chuẩn hoạt động"
          onBack={goBack}
          showThemeToggle
        />
      }
    >
      <CoralCard variant="skyTint" style={styles.heroRow}>
        <CoralIcon3D name="policy" size={44} pedestal tone="sky" />
        <View style={styles.heroCol}>
          <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
            Minh bạch quyền lợi & nghĩa vụ
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {DATA_COLLECTION_NOTICE?.summary ||
              'Dữ liệu định danh chỉ phục vụ xác minh hồ sơ giảng dạy và bảo vệ an toàn buổi học.'}
          </Text>
        </View>
      </CoralCard>

      <LucianCategoryBar items={SECTIONS} activeKey={tab} onSelect={setTab} />

      <View style={styles.listGap}>
        {items.map((item, idx) => {
          const title = item.title || item.heading || item.name || item.code || `Văn bản ${idx + 1}`;
          const bodyText = item.body || item.content || item.summary || item.description || item.scope || '';
          const subItems = Array.isArray(item.items) ? item.items : [];
          const bullets = Array.isArray(item.points)
            ? item.points
            : Array.isArray(item.clauses)
              ? item.clauses
              : [];

          return (
            <CoralCard key={item.id || `${tab}-${idx}`} style={{ gap: spacing.xs }}>
              <View style={styles.cardTop}>
                <Text style={[typography.bodyMedium, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                  {item.number ? `${item.number} · ${title}` : title}
                </Text>
                {item.effectiveDate || (item.code && item.code !== title && tab !== 'platform') ? (
                  <CoralBadge tone="neutral" label={item.effectiveDate || item.code} />
                ) : null}
              </View>
              {bodyText ? (
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>{bodyText}</Text>
              ) : null}
              {subItems.map((sub, sIdx) => (
                <View key={sIdx} style={{ marginTop: spacing.xs, gap: 2 }}>
                  {sub.heading ? (
                    <Text style={[typography.caption, { color: colors.inkPrimary, fontWeight: '700' }]}>
                      {sub.heading}
                    </Text>
                  ) : null}
                  {sub.body ? (
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>{sub.body}</Text>
                  ) : null}
                </View>
              ))}
              {bullets.map((line, bIdx) => (
                <Text key={bIdx} style={[typography.caption, { color: colors.inkSecondary }]}>
                  • {typeof line === 'string' ? line : line?.text || ''}
                </Text>
              ))}
              {item.url ? (
                <CoralButton
                  label="Mở văn bản tham chiếu"
                  variant="outline"
                  size="sm"
                  icon="file-text"
                  onPress={() => Linking.openURL(item.url)}
                  style={{ marginTop: spacing.xs }}
                />
              ) : null}
            </CoralCard>
          );
        })}
      </View>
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
  },
  listGap: {
    gap: spacing.sm,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
