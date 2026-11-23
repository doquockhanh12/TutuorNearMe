import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  ScreenShell,
  SectionHeader,
  StatCard,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

function friendlyShortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 3) return parts.slice(-2).join(' ');
  return parts.join(' ') || 'bạn';
}

function deriveInitials(name) {
  return String(name || 'HV')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function LearnerDashboardScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    wallets = {},
    lessons = [],
    requests = [],
    proposals = [],
    classPosts = [],
    tutorOfferings = [],
    notifications = [],
    fourWeekCourses = [],
  } = useMobileDomain();

  const wallet = wallets[user?.id] || { availableBalance: 0, escrowBalance: 0 };
  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;

  const myLessons = lessons.filter((l) => l.learnerId === user?.id);
  const nextLesson = myLessons
    .filter((l) => ['confirmed', 'upcoming', 'checked_in', 'trial'].includes(l.status))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))[0];

  const myPosts = classPosts.filter((p) => p.learnerId === user?.id);
  const myPostIds = new Set(myPosts.map((p) => p.id));
  const pendingProposals = proposals.filter(
    (p) => myPostIds.has(p.classPostId) && p.status === 'pending',
  );
  const mySentRequests = requests.filter((r) => r.learnerId === user?.id && r.status === 'pending');

  const featuredOfferings = (tutorOfferings || [])
    .filter((o) => !o.paused && o.moderationStatus !== 'rejected')
    .slice(0, 3);

  return (
    <ScreenShell
      header={
        <TopAppBar
          title={`Chào ${friendlyShortName(user?.fullName)}`}
          subtitle={user?.accountType === 'parent' ? 'Phụ huynh · Học tập' : 'Học viên · Lộ trình 4 tuần'}
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('LearnerProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      {/* Focused Upcoming Session Card */}
      {nextLesson ? (
        <SurfaceCard
          accentRule
          onPress={() => navigate('LearnerClassDetail', { lessonId: nextLesson.id })}
          accessibilityLabel={`Mở chi tiết buổi học sắp tới ${nextLesson.subject}`}
        >
          <View style={styles.focusTop}>
            <BadgePill
              label={nextLesson.status === 'checked_in' ? 'Đang diễn ra' : 'Buổi học sắp tới'}
              icon="clock"
              tone={nextLesson.status === 'checked_in' ? 'warning' : 'accent'}
            />
            <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
              {nextLesson.date}
            </Text>
          </View>
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            {nextLesson.title || nextLesson.subject}
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {nextLesson.place || nextLesson.format || 'Theo lịch cố định 4 tuần'}
          </Text>
          <View style={styles.focusFoot}>
            <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
              Xem chi tiết buổi học & tài liệu
            </Text>
            <AppIcon name="chevron-right" size={16} color={colors.accentInk} />
          </View>
        </SurfaceCard>
      ) : (
        <SurfaceCard accentRule>
          <BadgePill label="Sẵn sàng bắt đầu" icon="book-open" tone="accent" />
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            Chưa có buổi học nào sắp diễn ra
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Khám phá lớp gia sư phù hợp gần khu vực của bạn hoặc đăng tin tìm gia sư theo học phí mong muốn.
          </Text>
          <AppButton
            label="Tìm gia sư ngay"
            icon="search"
            onPress={() => navigate('LearnerSearch')}
          />
        </SurfaceCard>
      )}

      {/* Balanced 2x2 KPI Summary (Sibling Parity) */}
      <View style={styles.kpiRow}>
        <StatCard
          label="Khóa 4 tuần"
          value={`${fourWeekCourses.length}`}
          icon="book-open"
          tone="accent"
          sub={`${myLessons.length} buổi học`}
        />
        <StatCard
          label="Hồ sơ & Yêu cầu"
          value={`${pendingProposals.length + mySentRequests.length}`}
          icon="file-text"
          tone="escrow"
          sub={`${pendingProposals.length} gia sư ứng tuyển`}
        />
      </View>

      {/* Wallet Escrow Strip */}
      <SurfaceCard raised>
        <View style={styles.walletRow}>
          <View style={styles.walletTextCol}>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Số dư ví khả dụng
            </Text>
            <Text style={[typography.figureLg, { color: colors.inkPrimary }]}>
              {formatVnd(wallet.availableBalance)}
            </Text>
            <Text style={[typography.meta, typography.tabular, { color: colors.escrow }]}>
              Đang ký quỹ an toàn: {formatVnd(wallet.escrowBalance)}
            </Text>
          </View>
          <AppButton
            label="Mở Ví"
            variant="secondary"
            icon="wallet"
            fullWidth={false}
            onPress={() => navigate('LearnerWallet')}
          />
        </View>
      </SurfaceCard>

      {/* Quick Shortcuts */}
      <View style={styles.sectionBlock}>
        <SectionHeader title="Thao tác nhanh" />
        <View style={styles.shortcutGrid}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigate('LearnerPostClass')}
            style={[styles.shortcutBtn, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: colors.accentSubtle }]}>
              <AppIcon name="plus" size={18} color={colors.accent} />
            </View>
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '600' }]}>
              Đăng tin tìm lớp
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => navigate('LearnerRequests')}
            style={[styles.shortcutBtn, { backgroundColor: colors.surface, borderColor: colors.hairline }]}
          >
            <View style={[styles.shortcutIcon, { backgroundColor: colors.escrowBg }]}>
              <AppIcon name="bell" size={18} color={colors.escrow} />
            </View>
            <Text style={[typography.meta, { color: colors.inkPrimary, fontWeight: '600' }]}>
              Đề xuất ({pendingProposals.length})
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Featured Offerings Preview (strictly keyed by offeringId) */}
      <View style={styles.sectionBlock}>
        <SectionHeader
          title="Lớp gia sư nổi bật"
          actionLabel="Xem tất cả"
          onAction={() => navigate('LearnerSearch')}
        />
        {featuredOfferings.length === 0 ? (
          <EmptyStateBox
            icon="search"
            title="Chưa có lớp gợi ý"
            description="Thử tìm kiếm theo môn học hoặc đăng tin tìm gia sư riêng."
          />
        ) : (
          <View style={styles.listGap}>
            {featuredOfferings.map((offering) => (
              <SurfaceCard
                key={offering.id}
                onPress={() =>
                  navigate('TutorPublicProfile', {
                    offeringId: offering.id,
                    tutorId: offering.tutorId,
                  })
                }
              >
                <View style={styles.offerHead}>
                  <BadgePill label={`${offering.subject} · ${offering.level}`} tone="accent" />
                  <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                    {formatVnd(offering.feePerSessionMinor ?? offering.price)}/buổi
                  </Text>
                </View>
                <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                  {offering.title}
                </Text>
                <View style={styles.offerMetaRow}>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {offering.name} · {offering.university}
                  </Text>
                </View>
                <Text style={[typography.meta, { color: colors.inkMuted }]}>
                  {offering.scheduleSummary || `${offering.sessionMinutes} phút/buổi`} · {offering.format}
                </Text>
              </SurfaceCard>
            ))}
          </View>
        )}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  focusTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  focusFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  walletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  walletTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  shortcutGrid: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  shortcutBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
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
  listGap: {
    gap: spacing.md,
  },
  offerHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  offerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
