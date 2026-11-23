import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  BottomSheetModal,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { selectTutorTier } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

function deriveInitials(name) {
  return String(name || 'GS')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export default function TutorFindStudentsScreen({
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const domain = useMobileDomain();
  const {
    classPosts = [],
    proposals = [],
    notifications = [],
    tutorId,
    submitProposal,
  } = domain;

  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('Tất cả');
  const [selectedPost, setSelectedPost] = useState(null);
  const [proposedFeeText, setProposedFeeText] = useState('');
  const [coverNote, setCoverNote] = useState('');
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;
  const tier = selectTutorTier(domain, tutorId);
  const feePercent = Number.isFinite(tier?.feePercent) ? tier.feePercent : 10;

  const subjectChips = useMemo(
    () => [
      'Tất cả',
      ...Array.from(new Set(classPosts.map((p) => p.subject).filter(Boolean))),
    ],
    [classPosts],
  );

  const openPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return classPosts.filter((p) => {
      if (p.status !== 'open' || p.moderationStatus === 'rejected') return false;
      if (subjectFilter !== 'Tất cả' && p.subject !== subjectFilter) return false;
      if (!q) return true;
      return [p.subject, p.grade, p.location, p.districtLabel, p.learningGoal]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [classPosts, query, subjectFilter]);

  const appliedPostIds = useMemo(
    () =>
      new Set(
        proposals
          .filter(
            (p) =>
              (p.tutorId === user?.id || p.tutorId === tutorId) &&
              p.status !== 'withdrawn',
          )
          .map((p) => p.classPostId),
      ),
    [proposals, user?.id, tutorId],
  );

  const openApplySheet = (post) => {
    setError('');
    setSelectedPost(post);
    const fixed = Number(post.budgetAmount || post.maxBudget || 220000);
    setProposedFeeText(String(fixed));
    setCoverNote('');
  };

  const handleApply = () => {
    setError('');
    const isFixedByCreator = selectedPost?.budgetMode === 'fixed' && Number(selectedPost?.budgetAmount) > 0;
    const fee = isFixedByCreator
      ? Number(selectedPost.budgetAmount)
      : Number(proposedFeeText.replace(/\D/g, ''));
    if (!Number.isFinite(fee) || fee <= 0) {
      setError('Vui lòng nhập mức học phí đề xuất hợp lệ.');
      return;
    }
    const res = submitProposal({
      classPostId: selectedPost.id,
      proposedFee: fee,
      coverNote:
        coverNote.trim() ||
        `Mình đã xem kỹ lộ trình ${selectedPost.subject} (${selectedPost.grade}) và sẵn sàng nhận lịch cố định 4 tuần.`,
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setSelectedPost(null);
    setBanner('Đã gửi hồ sơ ứng tuyển lớp thành công.');
  };

  const activeFeeNum = Number(
    (selectedPost?.budgetMode === 'fixed' && Number(selectedPost?.budgetAmount) > 0
      ? selectedPost.budgetAmount
      : proposedFeeText.replace(/\D/g, '')) || 0,
  );
  const netEst = Math.round((activeFeeNum * (100 - feePercent)) / 100);

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Tìm lớp học viên"
          subtitle="Nhu cầu học thực tế đang mở"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('TutorProfile')}
          initials={deriveInitials(user?.fullName)}
        />
      }
      bottomTabs={bottomTabs}
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      <AppInput
        value={query}
        onChangeText={setQuery}
        placeholder="Tìm môn, lớp, khu vực Bình Thạnh, Quận 3..."
      />

      <View style={styles.chipRow}>
        {subjectChips.map((s) => (
          <FilterChip
            key={s}
            label={s}
            selected={subjectFilter === s}
            onPress={() => setSubjectFilter(s)}
          />
        ))}
      </View>

      {openPosts.length === 0 ? (
        <EmptyStateBox
          icon="search"
          title="Hiện chưa có tin tìm gia sư phù hợp"
          description="Thử chuyển bộ lọc môn học hoặc tạo gói mở lớp sẵn để học viên chủ động đăng ký."
        />
      ) : (
        <View style={styles.listGap}>
          {openPosts.map((post) => {
            const alreadyApplied = appliedPostIds.has(post.id);
            const fixedCreator = post.budgetMode === 'fixed' && Number(post.budgetAmount) > 0;
            return (
              <SurfaceCard key={post.id} accentRule={!alreadyApplied}>
                <View style={styles.rowBetween}>
                  <BadgePill label={`${post.subject} · ${post.grade}`} tone="accent" />
                  <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                    {fixedCreator ? `${formatVnd(post.budgetAmount)}/buổi` : 'Thỏa thuận'}
                  </Text>
                </View>

                <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                  Học viên {post.learnerInitials || 'HV'} · {post.districtLabel || post.location}
                </Text>

                <Text style={[typography.body, { color: colors.inkSecondary }]}>
                  {post.learningGoal}
                </Text>

                <Text style={[typography.caption, { color: colors.inkMuted }]}>
                  {post.scheduleDesc} · {post.format === 'online' ? 'Online' : 'Tại nhà'} ·{' '}
                  {post.proposalCount || 0} ứng viên
                </Text>

                {alreadyApplied ? (
                  <BadgePill label="Bạn đã nộp hồ sơ lớp này" icon="check-circle" tone="success" />
                ) : (
                  <AppButton label="Ứng tuyển nhận lớp" onPress={() => openApplySheet(post)} />
                )}
              </SurfaceCard>
            );
          })}
        </View>
      )}

      {/* Apply Proposal Bottom Sheet */}
      <BottomSheetModal
        visible={Boolean(selectedPost)}
        onClose={() => setSelectedPost(null)}
        title="Ứng tuyển lớp học viên"
        subtitle={selectedPost ? `${selectedPost.subject} · ${selectedPost.grade}` : ''}
        footer={<AppButton label="Gửi hồ sơ ứng tuyển" onPress={handleApply} />}
      >
        {selectedPost?.budgetMode === 'fixed' && Number(selectedPost?.budgetAmount) > 0 ? (
          <SurfaceCard raised>
            <BadgePill label="Học phí cố định do Học viên đặt" icon="lock" tone="accent" />
            <Text style={[typography.figureMd, { color: colors.inkPrimary }]}>
              {formatVnd(selectedPost.budgetAmount)} / buổi
            </Text>
            <Text style={[typography.caption, { color: colors.positive }]}>
              Thực nhận của bạn (sau {feePercent}% phí sàn): {formatVnd(netEst)} / buổi
            </Text>
          </SurfaceCard>
        ) : (
          <AppInput
            label="Mức học phí đề xuất (VNĐ/buổi)"
            value={proposedFeeText}
            onChangeText={setProposedFeeText}
            keyboardType="numeric"
            hint={`Thực nhận ước tính (${100 - feePercent}%): ${formatVnd(netEst)}/buổi`}
          />
        )}

        <AppInput
          label="Lời giới thiệu gửi phụ huynh / học viên"
          value={coverNote}
          onChangeText={setCoverNote}
          multiline
          placeholder="Nêu kinh nghiệm giảng dạy môn này và cam kết lộ trình 4 tuần..."
        />

        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  listGap: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
});
