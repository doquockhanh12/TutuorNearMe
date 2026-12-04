import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralButton } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LineIcon } from '../../components/coral/LineIcon';
import { CHARITY_FUND_NAME, canonicalPublicContent } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

function cleanHelpCopy(text = '') {
  return String(text || '')
    .replace(/\bprototype\b/gi, 'ứng dụng')
    .replace(/\bAdmin\b/g, 'bộ phận hỗ trợ')
    .replace(/\s*(?:trong bản|vào dữ liệu|ở bản)\s+demo\b/gi, '')
    .replace(/\b(?:ứng dụng|cảnh báo)\s+demo\b/gi, (m) => m.replace(/\s*demo/gi, ''))
    .trim();
}

/**
 * M32 — Help Center & Support Screen (SSOT from canonicalPublicContent.helpArticles).
 */
export default function HelpCenterScreen({ goBack, navigate }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [openKey, setOpenKey] = useState('escrow-0');

  const articles = useMemo(() => {
    const raw = canonicalPublicContent?.helpArticles || [];
    if (raw.length > 0) return raw;
    return [
      {
        id: 'escrow',
        title: 'Ký quỹ & Thanh toán',
        items: [
          {
            q: 'Học phí được bảo vệ như thế nào trước khi buổi học kết thúc?',
            a: 'Học phí được giữ an toàn trong ví ký quỹ và chỉ giải ngân sau khi buổi học hoàn thành hợp lệ.',
          },
        ],
      },
    ];
  }, []);

  return (
    <CoralScreen
      header={<CoralHeader title="Trung tâm Trợ giúp" subtitle="Giải đáp & hỗ trợ an toàn" onBack={goBack} showThemeToggle />}
    >
      <CoralCard variant="limeTint" style={styles.heroRow}>
        <CoralIcon3D name="trusted_support" size={50} pedestal tone="lime" />
        <View style={styles.heroCol}>
          <Text style={[typography.title, { color: colors.inkPrimary }]}>Hỗ trợ TutorNearMe</Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Tra cứu nhanh quy trình lớp học, ký quỹ ví tiền và chính sách bảo vệ hai chiều.
          </Text>
        </View>
      </CoralCard>

      {articles.map((section) => (
        <View key={section.id} style={styles.listGap}>
          <CoralSectionHeader title={section.title} />
          {(section.items || []).map((item, idx) => {
            const key = `${section.id}-${idx}`;
            const open = openKey === key;
            return (
              <CoralCard key={key} style={{ gap: spacing.xs }}>
                <Pressable onPress={() => setOpenKey(open ? '' : key)} style={styles.faqHead}>
                  <Text style={[typography.bodyMedium, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                    {cleanHelpCopy(item.q)}
                  </Text>
                  <LineIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.inkMuted} />
                </Pressable>
                {open ? (
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {cleanHelpCopy(item.a)}
                  </Text>
                ) : null}
              </CoralCard>
            );
          })}
        </View>
      ))}

      <View style={styles.listGap}>
        <CoralButton label="Chính sách & Điều khoản" variant="outline" icon="file-text" onPress={() => navigate?.('LegalPolicies')} />
        <CoralButton label={CHARITY_FUND_NAME} variant="outline" icon="star" onPress={() => navigate?.('CharityFund')} />
        {user ? (
          <CoralButton label="Khiếu nại & Tranh chấp" variant="secondary" icon="scale" onPress={() => navigate?.('UserAppeals')} />
        ) : (
          <CoralButton label="Đăng nhập tài khoản" variant="primary" icon="arrow-right" onPress={() => navigate?.('Login')} />
        )}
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
  faqHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 48,
  },
});
