import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton, BadgePill, ScreenShell, SurfaceCard } from '../../components/ui/Primitives';
import { AppIcon } from '../../components/ui/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

export default function WelcomeScreen({ onGoLogin, onGoRegister, onQuickDemo, onGoHelp }) {
  const { colors, isDark, toggleTheme } = useAppTheme();

  return (
    <ScreenShell>
      {/* Clean top bar without clutter */}
      <View style={styles.brandBar}>
        <View style={styles.brandLeft}>
          <View style={[styles.logoMark, { backgroundColor: colors.accent }]}>
            <Text style={[styles.logoLetters, { color: colors.onAccent }]}>TN</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>TutorNearMe</Text>
            <Text style={[typography.caption, { color: colors.inkMuted }]}>
              Kết nối gia sư theo lộ trình 4 tuần
            </Text>
          </View>
        </View>
      </View>

      {/* Hero Editorial Card */}
      <View style={styles.heroBlock}>
        <View style={styles.heroBadgeRow}>
          <BadgePill label="Lộ trình 4 tuần · Ký quỹ an toàn" icon="shield-check" tone="accent" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            hitSlop={8}
            onPress={toggleTheme}
            style={[
              styles.themePillBtn,
              { backgroundColor: colors.surface, borderColor: colors.hairline },
            ]}
          >
            <AppIcon name={isDark ? 'sun' : 'moon'} size={15} color={colors.inkPrimary} />
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '500' }]}>
              {isDark ? 'Sáng' : 'Tối'}
            </Text>
          </Pressable>
        </View>
        <Text style={[typography.display, { color: colors.inkPrimary, marginTop: spacing.md }]}>
          Tìm đúng gia sư, theo dõi lịch và học phí minh bạch
        </Text>
        <Text style={[typography.body, { color: colors.inkSecondary, marginTop: spacing.sm }]}>
          Học thử rõ ràng, khóa 4 tuần cố định học phí do người tạo đặt, ký quỹ an toàn và định danh gia sư ngay trên di động.
        </Text>
      </View>

      {/* Two role entry cards with Notebook Margin Rule */}
      <View style={styles.roleList}>
        <SurfaceCard
          accentRule
          onPress={() => onQuickDemo('demo-learner')}
          accessibilityLabel="Trải nghiệm nhanh vai trò Học viên Minh Anh"
        >
          <View style={styles.roleCardHead}>
            <View style={[styles.roleIconBox, { backgroundColor: colors.accentSubtle }]}>
              <AppIcon name="book-open" size={20} color={colors.accent} />
            </View>
            <View style={styles.roleTextCol}>
              <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                Dành cho Người học & Phụ huynh
              </Text>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                Tìm gia sư, đăng tin tìm lớp, nộp bài tập, xem thời khóa biểu và quản lý ví ký quỹ
              </Text>
            </View>
            <AppIcon name="chevron-right" size={18} color={colors.inkMuted} />
          </View>
        </SurfaceCard>

        <SurfaceCard
          accentRule
          ruleColor={colors.escrow}
          onPress={() => onQuickDemo('demo-tutor')}
          accessibilityLabel="Trải nghiệm nhanh vai trò Gia sư Gia Bảo"
        >
          <View style={styles.roleCardHead}>
            <View style={[styles.roleIconBox, { backgroundColor: colors.escrowBg }]}>
              <AppIcon name="award" size={20} color={colors.escrow} />
            </View>
            <View style={styles.roleTextCol}>
              <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                Dành cho Gia sư giảng dạy
              </Text>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                Mở gói môn 4 tuần, tìm lớp phù hợp, điểm danh an toàn và theo dõi thu nhập ròng 90%
              </Text>
            </View>
            <AppIcon name="chevron-right" size={18} color={colors.inkMuted} />
          </View>
        </SurfaceCard>
      </View>

      {/* Key product trust strip */}
      <SurfaceCard raised style={styles.trustCard}>
        <View style={styles.trustRow}>
          <AppIcon name="calendar-days" size={18} color={colors.accentInk} />
          <Text style={[typography.caption, { color: colors.inkSecondary, flex: 1, minWidth: 0 }]}>
            Lịch 7 ngày từ 06:00 đến 24:00, tự động chống trùng lịch dạy và khóa chồng chéo
          </Text>
        </View>
        <View style={styles.trustRow}>
          <AppIcon name="scan-line" size={18} color={colors.accentInk} />
          <Text style={[typography.caption, { color: colors.inkSecondary, flex: 1, minWidth: 0 }]}>
            Quy trình eKYC quét CCCD, chip NFC và khuôn mặt trên thiết bị di động hỗ trợ
          </Text>
        </View>
      </SurfaceCard>

      {/* Actions */}
      <View style={styles.actionsBlock}>
        <AppButton label="Đăng nhập tài khoản" onPress={onGoLogin} />
        <AppButton label="Tạo tài khoản mới" variant="secondary" onPress={onGoRegister} />
        <AppButton label="Trung tâm Trợ giúp & Hướng dẫn" variant="ghost" icon="help-circle" onPress={onGoHelp} />
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  brandBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
    minWidth: 0,
  },
  logoMark: {
    width: 44,
    height: 44,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLetters: {
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  themePillBtn: {
    minHeight: 34,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroBlock: {
    marginTop: spacing.sm,
  },
  roleList: {
    gap: spacing.md,
  },
  roleCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  roleIconBox: {
    width: 42,
    height: 42,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roleTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  trustCard: {
    gap: spacing.md,
  },
  trustRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  actionsBlock: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
