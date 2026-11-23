import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SegmentTabs,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { requestLabel, requestTone } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useLearnerRequests, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const TIER_LABELS = {
  top_rated: 'Chuẩn Vàng',
  trusted: 'Uy tín',
  standard: 'Chuẩn',
};

export default function LearnerRequestsScreen({
  routeParams,
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    classPosts = [],
    proposals = [],
    tutorOfferings = [],
    selectProposal,
    updateLearnerRequests,
  } = useMobileDomain();
  const [sentRequests] = useLearnerRequests();

  const [activeTab, setActiveTab] = useState(routeParams?.initialTab || 'proposals');
  const [filterPostId, setFilterPostId] = useState(routeParams?.classPostId || 'all');
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const myPosts = useMemo(
    () => classPosts.filter((p) => p.learnerId === user?.id),
    [classPosts, user?.id],
  );
  const postMap = useMemo(
    () => Object.fromEntries(myPosts.map((p) => [p.id, p])),
    [myPosts],
  );

  const incomingProposals = useMemo(
    () =>
      proposals.filter(
        (p) =>
          postMap[p.classPostId] &&
          p.status !== 'withdrawn' &&
          (filterPostId === 'all' || p.classPostId === filterPostId),
      ),
    [proposals, postMap, filterPostId],
  );

  const handleChooseTutor = (proposal) => {
    setError('');
    setBanner('');
    const res = selectProposal(proposal.id);
    if (res?.error) {
      setError(res.error);
      return;
    }
    setBanner(
      `Đã chọn gia sư ${proposal.tutorName || 'ứng viên'}. Khóa học đang chuyển sang trạng thái chờ xác nhận/ký quỹ.`,
    );
  };

  const handleCancelSentRequest = (reqId) => {
    updateLearnerRequests(
      sentRequests.map((r) => (r.id === reqId ? { ...r, status: 'cancelled' } : r)),
    );
    setBanner('Đã hủy yêu cầu gửi gia sư.');
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Đề xuất & Yêu cầu"
          subtitle="Chọn gia sư phù hợp"
          onBack={goBack}
        />
      }
    >
      <SegmentTabs
        tabs={[
          { key: 'proposals', label: 'Hồ sơ ứng tuyển', count: incomingProposals.length },
          { key: 'sent', label: 'Yêu cầu đã gửi', count: sentRequests.length },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
          <View style={styles.rowBtns}>
            <AppButton
              label="Xem Ví & Ký quỹ"
              variant="secondary"
              onPress={() => navigate('LearnerWallet')}
              style={styles.halfBtn}
            />
            <AppButton
              label="Lớp học của tôi"
              onPress={() => navigate('LearnerMyClasses')}
              style={styles.halfBtn}
            />
          </View>
        </SurfaceCard>
      ) : null}

      {error ? (
        <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
          {error}
        </Text>
      ) : null}

      {activeTab === 'proposals' ? (
        <>
          {myPosts.length > 0 ? (
            <View style={styles.chipWrap}>
              <FilterChip
                label="Tất cả tin đăng"
                selected={filterPostId === 'all'}
                onPress={() => setFilterPostId('all')}
              />
              {myPosts.map((cp) => (
                <FilterChip
                  key={cp.id}
                  label={`${cp.subject} · ${cp.grade}`}
                  selected={filterPostId === cp.id}
                  onPress={() => setFilterPostId(cp.id)}
                />
              ))}
            </View>
          ) : null}

          {incomingProposals.length === 0 ? (
            <EmptyStateBox
              icon="file-text"
              title="Chưa có hồ sơ gia sư ứng tuyển"
              description="Khi bạn đăng tin tìm lớp, các gia sư phù hợp sẽ gửi đề xuất ứng tuyển tại đây."
              action={
                <AppButton
                  label="Đăng tin tìm gia sư"
                  icon="plus"
                  onPress={() => navigate('LearnerPostClass')}
                />
              }
            />
          ) : (
            <View style={styles.listGap}>
              {incomingProposals.map((p) => {
                const post = postMap[p.classPostId];
                const matchingOffering = tutorOfferings.find(
                  (o) => o.tutorId === p.tutorId || o.accountId === p.tutorId,
                );
                const selected = p.status === 'selected';
                return (
                  <SurfaceCard key={p.id} accentRule={selected}>
                    <View style={styles.topRow}>
                      <BadgePill
                        label={
                          selected
                            ? 'Đã chọn gia sư'
                            : TIER_LABELS[p.tutorTier || p.tier] || 'Gia sư'
                        }
                        tone={selected ? 'success' : 'accent'}
                      />
                      <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                        {formatVnd(p.proposedFee)}/buổi
                      </Text>
                    </View>

                    <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                      {p.tutorName || 'Gia sư TutorNearMe'}
                    </Text>

                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {p.tutorUniversity ? `${p.tutorUniversity} · ` : ''}
                      {p.tutorRating ? `${p.tutorRating} ★ · ` : ''}
                      Tin: {post?.subject} ({post?.grade})
                    </Text>

                    {p.coverNote ? (
                      <Text style={[typography.body, { color: colors.inkSecondary }]}>
                        {p.coverNote}
                      </Text>
                    ) : (
                      <Text style={[typography.caption, { color: colors.inkMuted }]}>
                        Gia sư sẵn sàng nhận lớp đúng khung giờ và học phí bạn đã đặt.
                      </Text>
                    )}

                    <View style={styles.rowBtns}>
                      {matchingOffering ? (
                        <AppButton
                          label="Xem hồ sơ"
                          variant="secondary"
                          onPress={() =>
                            navigate('TutorPublicProfile', {
                              offeringId: matchingOffering.id,
                              tutorId: matchingOffering.tutorId,
                            })
                          }
                          style={styles.halfBtn}
                        />
                      ) : null}
                      {!selected && post?.status === 'open' ? (
                        <AppButton
                          label="Chọn gia sư này"
                          variant="primary"
                          onPress={() => handleChooseTutor(p)}
                          style={styles.halfBtn}
                        />
                      ) : null}
                    </View>
                  </SurfaceCard>
                );
              })}
            </View>
          )}
        </>
      ) : sentRequests.length === 0 ? (
        <EmptyStateBox
          icon="clock"
          title="Chưa gửi yêu cầu trực tiếp nào"
          description="Khi bạn đăng ký một lớp gia sư mở sẵn, trạng thái phản hồi sẽ hiển thị tại đây."
          action={
            <AppButton
              label="Khám phá lớp gia sư"
              icon="search"
              onPress={() => navigate('LearnerSearch')}
            />
          }
        />
      ) : (
        <View style={styles.listGap}>
          {sentRequests.map((req) => {
            const label = requestLabel ? requestLabel(req, 'learner') : req.status;
            const tone = requestTone ? requestTone(req) : 'neutral';
            const feeAmt = Number(req.sessionFee ?? req.feePerSessionMinor ?? req.fee ?? 0);
            return (
              <SurfaceCard key={req.id}>
                <View style={styles.topRow}>
                  <BadgePill label={label} tone={tone === 'info' ? 'escrow' : tone} />
                  <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                    {formatVnd(feeAmt)}/buổi
                  </Text>
                </View>
                <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                  {req.subject} {req.grade ? `· ${req.grade}` : ''}
                </Text>
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                  {req.bookingMode === 'trial' ? 'Học thử 1 buổi (45 phút)' : 'Khóa 4 tuần chuẩn'} · {req.schedule || req.place || 'Theo lịch đã chọn'}
                </Text>
                {req.note ? (
                  <Text style={[typography.caption, { color: colors.inkMuted }]}>{req.note}</Text>
                ) : null}
                {req.status === 'pending' ? (
                  <AppButton
                    label="Hủy yêu cầu"
                    variant="secondary"
                    onPress={() => handleCancelSentRequest(req.id)}
                  />
                ) : null}
              </SurfaceCard>
            );
          })}
        </View>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  listGap: {
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
    minWidth: 0,
  },
});
