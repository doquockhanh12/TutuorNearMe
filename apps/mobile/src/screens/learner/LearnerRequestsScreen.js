import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { requestLabel, requestTone, timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useLearnerRequests, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const POST_STATUS_META = {
  open: { tone: 'sky', label: 'Đang mở' },
  awaiting_deposit: { tone: 'sun', label: 'Chờ ký quỹ' },
  matched: { tone: 'lime', label: 'Đã ghép lớp' },
  closed: { tone: 'neutral', label: 'Đã đóng' },
  cancelled: { tone: 'danger', label: 'Đã hủy' },
};

const PROPOSAL_STATUS_LABEL = {
  pending: 'Chờ chọn',
  selected: 'Đã chọn',
  rejected: 'Chưa phù hợp',
  withdrawn: 'Đã rút',
};

/**
 * M13 — Learner Requests & Class Posts Proposals Screen.
 * Supports approving/selecting a Tutor Proposal to form a live 4-week matched class.
 */
export default function LearnerRequestsScreen({ routeParams = {}, navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { classPosts = [], proposals = [], selectProposal } = useMobileDomain();
  const [myRequests = [], updateLearnerRequests] = useLearnerRequests();

  const [tab, setTab] = useState(routeParams?.tab === 'direct' ? 'direct' : 'posts');
  const [notice, setNotice] = useState(null);

  const myPosts = useMemo(
    () => (classPosts || []).filter((p) => p.learnerId === user?.id),
    [classPosts, user?.id],
  );

  const handleSelectProposal = (proposalId) => {
    setNotice(null);
    const res = selectProposal?.(proposalId);
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({
      tone: 'success',
      msg: 'Đã chọn gia sư và kích hoạt lớp học! Bạn có thể kiểm tra ngay trong Lớp học.',
    });
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Yêu cầu & Bài đăng"
          subtitle="Theo dõi phản hồi & đề xuất gia sư"
          onBack={goBack}
          showThemeToggle
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <LucianCategoryBar
        items={[
          { key: 'posts', label: `Bài đăng tìm gia sư (${myPosts.length})` },
          { key: 'direct', label: `Đặt lịch trực tiếp (${myRequests.length})` },
        ]}
        activeKey={tab}
        onSelect={setTab}
      />

      {tab === 'posts' ? (
        myPosts.length === 0 ? (
          <CoralEmptyState
            icon3d="learner_class_post"
            title="Bạn chưa đăng bài tìm gia sư"
            message="Đăng nhu cầu học tập để các gia sư phù hợp gửi hồ sơ ứng tuyển."
            actionLabel="Đăng bài ngay"
            onAction={() => navigate?.('LearnerPostClass')}
          />
        ) : (
          <View style={styles.listGap}>
            {myPosts.map((post) => {
              const postProposals = (proposals || []).filter((pr) => pr.classPostId === post.id);
              const postFee = Number(
                post.fee ?? post.budget ?? post.budgetAmount ?? post.maxBudget ?? post.feePerSessionMinor ?? 0,
              );
              const postArea = post.area || post.districtLabel || post.location || post.address || 'TP.HCM';
              const statusMeta = POST_STATUS_META[post.status] || { tone: 'neutral', label: post.status };
              return (
                <CoralCard key={post.id} style={{ gap: spacing.sm }}>
                  <View style={styles.rowTop}>
                    <CoralIcon3D name={subjectToCoralIconName(post.subject)} size={40} pedestal tone="coral" />
                    <View style={styles.rowCol}>
                      <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                        {post.title || `${post.subject} ${post.grade || post.level || ''}`.trim()}
                      </Text>
                      <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                        {postArea} · {formatVnd(postFee)}/buổi
                      </Text>
                    </View>
                    <CoralBadge tone={statusMeta.tone} label={statusMeta.label} />
                  </View>

                  {postProposals.length > 0 ? (
                    <View style={[styles.proposalsWrap, { borderTopColor: colors.border }]}>
                      <Text style={[typography.meta, { color: colors.inkMuted }]}>
                        {postProposals.length} gia sư đã ứng tuyển:
                      </Text>
                      {postProposals.map((pr) => (
                        <View
                          key={pr.id}
                          style={[styles.proposalBox, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}
                        >
                          <View style={styles.rowCol}>
                            <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                              {pr.tutorName || 'Gia sư'}
                            </Text>
                            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                              Đề xuất: {formatVnd(pr.proposedFee ?? pr.fee ?? postFee)}/buổi
                            </Text>
                            {pr.message ? (
                              <Text style={[typography.meta, { color: colors.inkMuted }]}>{pr.message}</Text>
                            ) : null}
                          </View>
                          {pr.status === 'selected' ? (
                            <CoralBadge tone="lime" icon="check-circle" label="Đã chọn" />
                          ) : pr.status === 'pending' && post.status === 'open' ? (
                            <CoralButton
                              label="Chọn gia sư"
                              size="sm"
                              onPress={() => handleSelectProposal(pr.id)}
                            />
                          ) : (
                            <CoralBadge
                              tone="neutral"
                              label={PROPOSAL_STATUS_LABEL[pr.status] || 'Đã xử lý'}
                            />
                          )}
                        </View>
                      ))}
                    </View>
                  ) : post.status === 'open' ? (
                    <Text style={[typography.caption, { color: colors.inkMuted }]}>
                      Đang chờ gia sư phù hợp gửi đề xuất.
                    </Text>
                  ) : null}
                </CoralCard>
              );
            })}
          </View>
        )
      ) : myRequests.length === 0 ? (
        <CoralEmptyState
          icon3d="direct_tutor_request"
          title="Chưa có yêu cầu đặt lịch trực tiếp"
          message="Tìm gia sư ưng ý và chọn khung giờ phù hợp."
          actionLabel="Tìm gia sư"
          onAction={() => navigate?.('LearnerSearch')}
        />
      ) : (
        <View style={styles.listGap}>
          {myRequests.map((req) => {
            const tone = requestTone(req);
            const badgeTone =
              tone === 'success' ? 'lime' : tone === 'warning' ? 'sun' : tone === 'danger' ? 'danger' : 'sky';
            return (
              <CoralCard key={req.id} style={{ gap: spacing.xs }}>
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(req.subject)} size={38} pedestal tone="sky" />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {req.subject} · {req.tutorName || 'Gia sư'}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {req.date || ''} {req.start != null ? `(${timeLabel(req.start)}–${timeLabel(req.end)})` : ''}
                    </Text>
                  </View>
                  <CoralBadge tone={badgeTone} label={requestLabel(req, 'learner')} />
                </View>
                {req.status === 'pending' ? (
                  <View style={styles.cancelRow}>
                    <CoralButton
                      label="Hủy yêu cầu"
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        updateLearnerRequests?.([{ id: req.id, status: 'cancelled' }]);
                        setNotice({ tone: 'info', msg: 'Đã hủy yêu cầu đặt lịch.' });
                      }}
                    />
                  </View>
                ) : null}
              </CoralCard>
            );
          })}
        </View>
      )}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  listGap: {
    gap: spacing.sm,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  proposalsWrap: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  proposalBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cancelRow: {
    alignItems: 'flex-end',
  },
});
