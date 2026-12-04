import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralKpiGrid } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LineIcon } from '../../components/coral/LineIcon';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import {
  canonicalCategoryPills,
  canonicalPublicContent,
  canonicalTutorOfferings,
  summarizeCharityFundPool,
} from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';

/**
 * M01 — Public Coral Bloom Portal (unified with Web BookPortalPage / Home):
 * - Coral Bloom Hero + Warm Sunlight primary CTA ("Tìm gia sư ngay" / "Trở thành gia sư")
 * - Interactive Subject Category Filter + Verified Public Offerings & Open Class Posts
 * - Live Charity Fund Pool preview & Legal Policies entry
 * - Zero Demo Switcher clutter on Header (only Brand Mark + Day/Night Toggle + Đăng nhập pill)
 */
export default function LandingHomeScreen({
  onGoLogin,
  onGoRegister,
  onGoCharity,
  onGoPolicies,
  onGoHelp,
}) {
  const { colors, isDark } = useAppTheme();
  const { classPosts = [], profiles = [], charityFundPool = null } = useMobileDomain();
  const [selectedCategory, setSelectedCategory] = useState('all');

  const categoryItems = useMemo(() => {
    const raw = canonicalCategoryPills || [];
    return raw.slice(0, 8).map((cat, idx) => {
      const label = typeof cat === 'string' ? cat : cat?.label || cat?.name || String(cat?.id || '');
      const isAll = idx === 0 || label.toLowerCase().includes('tất cả');
      return {
        key: isAll ? 'all' : label,
        label: isAll ? 'Tất cả môn' : label,
        icon3d: isAll ? 'graduation_books' : subjectToCoralIconName(label),
      };
    });
  }, []);

  const openPosts = useMemo(
    () => (classPosts || []).filter((p) => p.status === 'open').slice(0, 6),
    [classPosts],
  );

  const visibleOfferings = useMemo(() => {
    const base = canonicalTutorOfferings || [];
    const filtered =
      selectedCategory === 'all'
        ? base
        : base.filter((o) =>
            String(o.subject || '')
              .toLowerCase()
              .includes(selectedCategory.toLowerCase()),
          );
    return filtered.slice(0, 4);
  }, [selectedCategory]);

  const charitySummary = useMemo(
    () => summarizeCharityFundPool(charityFundPool || null),
    [charityFundPool],
  );

  const verifiedCount = useMemo(
    () => (profiles || []).filter((p) => p.verified).length,
    [profiles],
  );

  const portalHighlights = canonicalPublicContent?.portalHighlights || [];

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="TutorNearMe"
          subtitle="Gia sư gần bạn · Đặt lịch chuẩn"
          showThemeToggle
          rightSlot={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đăng nhập"
              hitSlop={8}
              onPress={onGoLogin}
              style={({ pressed }) => [
                styles.loginPill,
                {
                  backgroundColor: colors.brandTint,
                  borderColor: colors.borderCoral,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text style={[typography.meta, { color: colors.brandText, fontWeight: '700' }]}>
                Đăng nhập
              </Text>
            </Pressable>
          }
        />
      }
    >
      {/* Hero Coral Bloom Banner */}
      <CoralCard variant="coralTint" style={styles.heroCard}>
        <View style={styles.heroTop}>
          <View style={styles.heroBadgeCol}>
            <CoralBadge tone="coral" icon="shield-check" label="Minh bạch 1-1 · Định danh eKYC" />
            <Text style={[typography.display, { color: colors.inkPrimary, marginTop: spacing.xs }]}>
              Tìm gia sư chuẩn khu vực, học đúng lịch
            </Text>
          </View>
          <CoralIcon3D name="book-portal" size={64} pedestal tone="sun" />
        </View>

        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          Kết nối phụ huynh, học viên với gia sư đã xác minh trường lớp và không trùng lịch dạy trên thời khóa biểu.
        </Text>

        <View style={styles.heroCtas}>
          <CoralButton
            label="Tìm gia sư ngay"
            variant="primary"
            icon="search"
            onPress={() => onGoRegister?.('learner')}
          />
          <CoralButton
            label="Đăng ký dạy học"
            variant="sun"
            icon="award"
            onPress={() => onGoRegister?.('tutor')}
          />
        </View>
      </CoralCard>

      {/* Balanced 2x2 KPI Summary (Gate 6 & 7: zero orphan cells, 1 icon/card) */}
      <CoralKpiGrid
        items={[
          {
            key: 'tutors',
            label: 'Gia sư xác minh',
            value: `${verifiedCount}`,
            meta: 'Hồ sơ đối chiếu chuẩn',
            icon: 'shield-check',
            tone: 'lime',
          },
          {
            key: 'open-classes',
            label: 'Lớp đang mở',
            value: `${openPosts.length}`,
            meta: 'Nhận đề xuất trực tiếp',
            icon: 'book-open',
            tone: 'sky',
          },
          {
            key: 'charity',
            label: 'Quỹ Khuyến Học',
            value: formatVnd(charitySummary?.totalAllocatedMinor || 0),
            meta: 'Từ chu kỳ thưởng gia sư',
            icon: 'star',
            tone: 'purple',
          },
          {
            key: 'safety',
            label: 'An toàn buổi dạy',
            value: 'SOS + Check-in',
            meta: 'Bảo vệ người học & gia sư',
            icon: 'navigation',
            tone: 'sun',
          },
        ]}
      />

      {/* Category Filter Bar (Lucian #242) */}
      <View style={styles.sectionBlock}>
        <CoralSectionHeader
          title="Khám phá theo môn học"
          subtitle="Chọn môn để xem nhanh lớp gia sư mở nhận học viên"
        />
        <LucianCategoryBar
          items={categoryItems}
          activeKey={selectedCategory}
          onSelect={setSelectedCategory}
        />

        <View style={styles.listGap}>
          {visibleOfferings.length > 0 ? (
            visibleOfferings.map((item) => {
              const tutor = (profiles || []).find((p) => p.id === item.tutorId);
              return (
                <CoralCard key={item.id} onPress={onGoLogin} accessibilityLabel={`Xem lớp ${item.title}`}>
                  <View style={styles.offeringRow}>
                    <CoralIcon3D
                      name={subjectToCoralIconName(item.subject)}
                      size={40}
                      pedestal
                      tone="coral"
                    />
                    <View style={styles.offeringText}>
                      <Text
                        numberOfLines={2}
                        style={[typography.bodyMedium, { color: colors.inkPrimary }]}
                      >
                        {item.title || item.classTitle || `${item.subject} · ${item.level || '1 kèm 1'}`}
                      </Text>
                      <View style={styles.offeringTitleRow}>
                        <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary, flex: 1, minWidth: 0 }]}>
                          {item.name || tutor?.name || 'Gia sư đối tác'} · {item.location || item.area || tutor?.location || 'TP.HCM'}
                        </Text>
                        <CoralBadge tone="coral" label={formatVnd(item.price ?? Number(item.feePerSessionMinor) ?? item.fee ?? 0)} />
                      </View>
                    </View>
                  </View>
                </CoralCard>
              );
            })
          ) : (
            <CoralCard variant="subtle">
              <Text style={[typography.caption, { color: colors.inkMuted }]}>
                Chưa có lớp gợi ý khớp môn "{selectedCategory}". Đăng nhập hoặc đăng bài tìm gia sư theo yêu cầu riêng của bạn.
              </Text>
            </CoralCard>
          )}
        </View>
      </View>

      {/* Open Class Requests Showcase */}
      {openPosts.length > 0 ? (
        <View style={styles.sectionBlock}>
          <CoralSectionHeader
            title="Lớp tìm gia sư mới đăng"
            subtitle="Phụ huynh & học viên đang chờ gia sư phù hợp"
            actionLabel="Ứng tuyển"
            onAction={onGoLogin}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            {openPosts.map((post) => {
              const postFee = Number(
                post.fee ?? post.budget ?? post.budgetAmount ?? post.maxBudget ?? post.feePerSessionMinor ?? 0,
              );
              const postArea = post.area || post.districtLabel || post.location || 'Khu vực linh hoạt';
              return (
                <CoralCard
                  key={post.id}
                  onPress={onGoLogin}
                  style={[styles.postChipCard, platformShadow('sm', isDark)]}
                >
                  <CoralBadge tone="sky" label={post.subject || 'Môn học'} />
                  <Text numberOfLines={2} style={[typography.bodyMedium, { color: colors.inkPrimary, marginTop: spacing.xs }]}>
                    {post.title || `${post.subject} ${post.grade || post.level || ''}`.trim()}
                  </Text>
                  <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary }]}>
                    {postArea} · {formatVnd(postFee)}/buổi
                  </Text>
                </CoralCard>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {/* Platform Pillars from canonicalPublicContent */}
      {portalHighlights.length > 0 ? (
        <View style={styles.sectionBlock}>
          <CoralSectionHeader title="Cam kết chất lượng dịch vụ" />
          <View style={styles.listGap}>
            {portalHighlights.slice(0, 3).map((hl, idx) => (
              <CoralCard key={hl.id || idx} variant="subtle">
                <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{hl.title}</Text>
                <Text style={[typography.caption, { color: colors.inkSecondary, marginTop: 2 }]}>
                  {hl.description || hl.body}
                </Text>
              </CoralCard>
            ))}
          </View>
        </View>
      ) : null}

      {/* Quick Portals: Charity Fund, Legal Policies, Help Center */}
      <View style={styles.portalRow}>
        <Pressable
          accessibilityRole="button"
          onPress={onGoCharity}
          style={[styles.portalTile, { backgroundColor: colors.purpleBg, borderColor: colors.purpleBorder }]}
        >
          <CoralIcon3D name="heart-care" size={34} />
          <Text style={[typography.caption, { color: colors.purpleText, fontWeight: '700', marginTop: 6 }]}>
            Quỹ Từ Thiện
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onGoPolicies}
          style={[styles.portalTile, { backgroundColor: colors.skyBg, borderColor: colors.skyBorder }]}
        >
          <CoralIcon3D name="policy" size={34} />
          <Text style={[typography.caption, { color: colors.skyText, fontWeight: '700', marginTop: 6 }]}>
            Chính sách
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={onGoHelp}
          style={[styles.portalTile, { backgroundColor: colors.limeBg, borderColor: colors.limeBorder }]}
        >
          <CoralIcon3D name="support-chat" size={34} />
          <Text style={[typography.caption, { color: colors.limeText, fontWeight: '700', marginTop: 6 }]}>
            Trợ giúp
          </Text>
        </Pressable>
      </View>

      {/* Bottom Login Prompt */}
      <CoralCard variant="subtle" style={styles.bottomLoginBox}>
        <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
          Đã có tài khoản TutorNearMe?
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Đăng nhập để quản lý lớp học, lịch dạy, ví tiền và chứng nhận thành tích.
        </Text>
        <CoralButton label="Đăng nhập tài khoản" variant="outline" icon="arrow-right" onPress={onGoLogin} />
      </CoralCard>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  loginPill: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    gap: spacing.md,
    padding: spacing.lg,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  heroBadgeCol: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  heroCtas: {
    gap: spacing.sm,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  listGap: {
    gap: spacing.sm,
  },
  offeringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  offeringText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  offeringTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  hScroll: {
    gap: spacing.sm,
    paddingRight: spacing.xs,
  },
  postChipCard: {
    width: 230,
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  portalRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  portalTile: {
    flex: 1,
    minHeight: 88,
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomLoginBox: {
    gap: spacing.sm,
  },
});
