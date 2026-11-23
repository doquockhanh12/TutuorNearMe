import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import WeeklyTimelineNative from '../../components/scheduling/WeeklyTimelineNative';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  ScreenShell,
  SectionHeader,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { formatVnd, useMobileDomain, useSavedTutors } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

export default function TutorPublicProfileScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const {
    tutorOfferings = [],
    profiles = [],
    lessons = [],
    twoWayReviews = [],
  } = useMobileDomain();
  const [savedIds, setSavedIds] = useSavedTutors();

  // Strictly resolve by offeringId first to avoid multi-offering collision (Gate 1)
  const offering = useMemo(() => {
    if (routeParams?.offeringId) {
      const exact = tutorOfferings.find((o) => o.id === routeParams.offeringId);
      if (exact) return exact;
    }
    if (routeParams?.tutorId) {
      return tutorOfferings.find(
        (o) => o.tutorId === routeParams.tutorId || o.accountId === routeParams.tutorId,
      );
    }
    return tutorOfferings[0] || null;
  }, [routeParams?.offeringId, routeParams?.tutorId, tutorOfferings]);

  const tutorProfile = useMemo(() => {
    const targetId = offering?.tutorId || routeParams?.tutorId;
    return profiles.find((p) => p.id === targetId || p.accountId === targetId) || null;
  }, [offering?.tutorId, routeParams?.tutorId, profiles]);

  const timelineBlocks = useMemo(() => {
    if (!offering) return [];
    const slotBlocks = (offering.weeklySlots || []).map((slot, idx) => ({
      id: `slot-${offering.id}-${idx}`,
      dayOfWeek: slot.dayOfWeek,
      weekday: slot.weekday,
      start: slot.start,
      end: slot.end,
      title: offering.subject,
      subtitle: `${slot.timeRange || ''} · Gói mở lớp`,
      kind: 'slot',
    }));
    const tutorLessons = lessons
      .filter(
        (l) =>
          (l.tutorId === offering.tutorId || l.tutorId === tutorProfile?.id) &&
          !['cancelled', 'completed'].includes(l.status),
      )
      .slice(0, 6)
      .map((l, idx) => {
        const d = l.date ? new Date(`${l.date}T12:00:00`) : null;
        const dow = d && !Number.isNaN(d.getTime()) ? d.getDay() : 1;
        return {
          id: `busy-${l.id || idx}`,
          dayOfWeek: dow,
          start: l.start,
          end: l.end,
          title: 'Đã có lịch',
          subtitle: l.subject,
          kind: 'busy',
        };
      });
    return [...slotBlocks, ...tutorLessons];
  }, [offering, lessons, tutorProfile?.id]);

  const tutorReviews = useMemo(() => {
    const tId = offering?.tutorId || tutorProfile?.id;
    return (twoWayReviews || [])
      .filter((r) => (r.tutorId === tId || r.targetId === tId) && r.moderationStatus !== 'hidden')
      .slice(0, 5);
  }, [twoWayReviews, offering?.tutorId, tutorProfile?.id]);

  if (!offering) {
    return (
      <ScreenShell header={<TopAppBar title="Hồ sơ lớp học" onBack={goBack} />}>
        <EmptyStateBox
          icon="alert-circle"
          title="Không tìm thấy gói lớp gia sư"
          description="Lớp học này có thể đã tạm ẩn hoặc bị xóa."
          action={<AppButton label="Quay lại tìm lớp" onPress={goBack} />}
        />
      </ScreenShell>
    );
  }

  const isPreview = Boolean(routeParams?.previewOnly);
  const isSaved = savedIds.includes(offering.id);
  const fee = offering.feePerSessionMinor ?? offering.price;
  const sessionMinutes = offering.sessionMinutes || 90;
  const sessionsPerWeek = offering.sessionsPerWeek || (offering.weeklySlots || []).length || 2;
  const totalSessions = offering.totalSessions || sessionsPerWeek * 4;

  return (
    <ScreenShell
      header={
        <TopAppBar
          title={offering.name || tutorProfile?.name || 'Gia sư'}
          subtitle={`${offering.subject} · ${offering.level || ''}`}
          onBack={goBack}
          rightSlot={
            isPreview ? (
              <BadgePill label="Xem trước" tone="neutral" />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isSaved ? 'Bỏ lưu lớp' : 'Lưu lớp này'}
                onPress={() =>
                  setSavedIds((prev) =>
                    prev.includes(offering.id)
                      ? prev.filter((id) => id !== offering.id)
                      : [...prev, offering.id],
                  )
                }
                style={[
                  styles.bookmarkHeaderBtn,
                  { backgroundColor: colors.surfaceRaised, borderColor: colors.hairline },
                ]}
              >
                <AppIcon
                  name="bookmark"
                  size={18}
                  color={isSaved ? colors.accent : colors.inkPrimary}
                />
              </Pressable>
            )
          }
        />
      }
      footer={
        isPreview ? undefined : (
          <View style={styles.footerBar}>
            <View style={styles.footerPrice}>
              <Text style={[typography.meta, { color: colors.inkMuted }]}>Học phí cố định</Text>
              <Text style={[typography.figureMd, { color: colors.accentInk }]}>
                {formatVnd(fee)}/buổi
              </Text>
            </View>
            <AppButton
              label="Đăng ký lớp này"
              fullWidth={false}
              onPress={() =>
                navigate('LearnerNewRequest', {
                  offeringId: offering.id,
                  tutorId: offering.tutorId,
                })
              }
            />
          </View>
        )
      }
    >
      {/* Hero Profile Card */}
      <SurfaceCard accentRule>
        <View style={styles.heroHead}>
          <View style={[styles.avatarBox, { backgroundColor: colors.accentSubtle }]}>
            <Text style={[typography.sectionTitle, { color: colors.accentInk }]}>
              {offering.initials || 'GS'}
            </Text>
          </View>
          <View style={styles.heroMeta}>
            <View style={styles.nameRow}>
              <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                {offering.name}
              </Text>
              {offering.verified || tutorProfile?.verified ? (
                <BadgePill label="Đã eKYC" icon="shield-check" tone="success" />
              ) : null}
            </View>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              {offering.university || tutorProfile?.university}
            </Text>
            <View style={styles.ratingLine}>
              <AppIcon name="star" size={14} color={colors.warning} />
              <Text style={[typography.meta, typography.tabular, { color: colors.inkPrimary }]}>
                {offering.rating || tutorProfile?.rating || 'Mới'} ({offering.reviews || tutorProfile?.reviews || 0} đánh giá)
              </Text>
            </View>
          </View>
        </View>

        <Text style={[typography.pageTitle, { color: colors.inkPrimary, marginTop: spacing.xs }]}>
          {offering.title}
        </Text>
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          {offering.intro || offering.description || tutorProfile?.intro}
        </Text>

        <View style={styles.specsGrid}>
          <View style={[styles.specBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline }]}>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>Khóa chuẩn</Text>
            <Text style={[typography.cardTitle, typography.tabular, { color: colors.inkPrimary }]}>
              4 tuần · {totalSessions} buổi
            </Text>
          </View>
          <View style={[styles.specBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.hairline }]}>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>Thời lượng</Text>
            <Text style={[typography.cardTitle, typography.tabular, { color: colors.inkPrimary }]}>
              {sessionMinutes} phút · {offering.format}
            </Text>
          </View>
        </View>
      </SurfaceCard>

      {/* Strictly Read-Only 7-Day Timeline for this offering */}
      <View style={styles.sectionBlock}>
        <SectionHeader
          title="Lịch học cố định của gói lớp"
          kicker={offering.scheduleSummary || `${sessionsPerWeek} buổi/tuần`}
        />
        <WeeklyTimelineNative
          mode="readonly"
          blocks={timelineBlocks}
          sessionMinutes={sessionMinutes}
          embeddedHeight={380}
          initialDay={(offering.weeklySlots?.[0]?.dayOfWeek || 1) === 0 ? 7 : offering.weeklySlots?.[0]?.dayOfWeek || 1}
        />
      </View>

      {/* Reviews Section */}
      <View style={styles.sectionBlock}>
        <SectionHeader title="Đánh giá từ học viên" />
        {tutorReviews.length === 0 ? (
          <SurfaceCard raised>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Gia sư hiện chưa có nhận xét chi tiết cho gói môn này. Học thử 1 buổi (45 phút) để trải nghiệm trực tiếp trước khi chốt 4 tuần.
            </Text>
          </SurfaceCard>
        ) : (
          <View style={styles.reviewsGap}>
            {tutorReviews.map((rev) => (
              <SurfaceCard key={rev.id}>
                <View style={styles.reviewHead}>
                  <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                    {rev.authorName || rev.learnerName || 'Học viên'}
                  </Text>
                  <BadgePill label={`${rev.rating || 5}/5 ★`} tone="warning" />
                </View>
                <Text style={[typography.body, { color: colors.inkSecondary }]}>
                  {rev.comment || rev.note}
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
  bookmarkHeaderBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatarBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMeta: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  ratingLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  specsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  specBox: {
    flex: 1,
    minWidth: 0,
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: 2,
  },
  sectionBlock: {
    gap: spacing.sm,
  },
  reviewsGap: {
    gap: spacing.sm,
  },
  reviewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  footerPrice: {
    flex: 1,
    minWidth: 0,
  },
});
