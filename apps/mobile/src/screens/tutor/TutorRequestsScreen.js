import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { requestLabel, requestTone, timeLabel } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const PROPOSAL_STATUS_LABELS = {
  pending: 'Đang chờ',
  selected: 'Đã trúng tuyển',
  matched: 'Đã nhận lớp',
  withdrawn: 'Đã rút',
  rejected: 'Không phù hợp',
};

/**
 * M22 — Tutor Incoming Direct Requests & Sent Class Proposals Screen.
 */
export default function TutorRequestsScreen({ goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const { requests = [], proposals = [], classPosts = [], decide, withdrawProposal } = useMobileDomain();

  const [tab, setTab] = useState('incoming');
  const [notice, setNotice] = useState(null);

  const incoming = useMemo(
    () =>
      (requests || []).filter(
        (r) => r.tutorId === tutorProfile?.id || r.tutorId === user?.id || r.tutorAccountId === user?.id,
      ),
    [requests, tutorProfile?.id, user?.id],
  );

  const myProposals = useMemo(
    () =>
      (proposals || []).filter(
        (pr) =>
          pr.tutorId === user?.id ||
          pr.tutorId === tutorProfile?.id ||
          pr.tutorProfileId === tutorProfile?.id,
      ),
    [proposals, user?.id, tutorProfile?.id],
  );

  const handleDecision = (reqId, status) => {
    setNotice(null);
    const res = decide?.(reqId, status);
    if (typeof res === 'string' && res.trim()) {
      setNotice({ tone: 'danger', msg: res });
      return;
    }
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({
      tone: status === 'accepted' ? 'success' : 'info',
      msg: status === 'accepted' ? 'Đã chấp nhận yêu cầu và lên lịch buổi học.' : 'Đã từ chối yêu cầu học.',
    });
  };

  const handleWithdraw = (propId) => {
    setNotice(null);
    const res = withdrawProposal?.(propId);
    if (typeof res === 'string' && res.trim()) {
      setNotice({ tone: 'danger', msg: res });
      return;
    }
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'info', msg: 'Đã rút hồ sơ ứng tuyển lớp.' });
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Yêu cầu & Ứng tuyển"
          subtitle="Phản hồi học viên đúng hạn"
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
          { key: 'incoming', label: 'Lời mời trực tiếp', count: incoming.length },
          { key: 'proposals', label: 'Đã ứng tuyển', count: myProposals.length },
        ]}
        activeKey={tab}
        onSelect={setTab}
      />

      {tab === 'incoming' ? (
        incoming.length === 0 ? (
          <CoralEmptyState
            icon3d="review_request"
            title="Chưa có yêu cầu đặt lịch mới"
            message="Khi học viên đặt lịch từ hồ sơ hoặc gói lớp của bạn, yêu cầu sẽ hiện tại đây."
          />
        ) : (
          <View style={styles.listGap}>
            {incoming.map((req) => {
              const tone = requestTone(req);
              const badgeTone =
                tone === 'success' ? 'lime' : tone === 'warning' ? 'sun' : tone === 'danger' ? 'danger' : 'sky';
              const learnerDisplay = req.learner || req.learnerName || 'Học viên';
              const schedLine =
                req.schedule ||
                (req.start != null
                  ? `${req.date || ''} (${timeLabel(req.start)}–${timeLabel(req.end)})`.trim()
                  : req.area || req.format);
              const feeVal = req.sessionFee ?? req.fee ?? 0;
              const metaLine = [schedLine, feeVal > 0 ? `${formatVnd(feeVal)}/buổi` : null]
                .filter(Boolean)
                .join(' · ');

              return (
                <CoralCard key={req.id} style={{ gap: spacing.sm }}>
                  <View style={styles.rowTop}>
                    <CoralIcon3D name={subjectToCoralIconName(req.subject)} size={40} pedestal tone="coral" />
                    <View style={styles.rowCol}>
                      <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                        {req.subject || 'Môn học'} · {learnerDisplay}
                      </Text>
                      {metaLine ? (
                        <Text style={[typography.caption, { color: colors.inkSecondary }]}>{metaLine}</Text>
                      ) : null}
                      {req.note || req.goal ? (
                        <Text style={[typography.meta, { color: colors.inkMuted }]}>{req.note || req.goal}</Text>
                      ) : null}
                    </View>
                    <CoralBadge tone={badgeTone} label={requestLabel(req, 'tutor')} />
                  </View>

                  {req.status === 'pending' ? (
                    <View style={styles.btnRow}>
                      <CoralButton
                        label="Chấp nhận"
                        icon="check-circle"
                        onPress={() => handleDecision(req.id, 'accepted')}
                        style={{ flex: 1 }}
                      />
                      <CoralButton
                        label="Từ chối"
                        variant="outline"
                        onPress={() => handleDecision(req.id, 'rejected')}
                        style={{ flex: 1 }}
                      />
                    </View>
                  ) : null}
                </CoralCard>
              );
            })}
          </View>
        )
      ) : myProposals.length === 0 ? (
        <CoralEmptyState
          icon3d="application_submit"
          title="Chưa có hồ sơ ứng tuyển"
          message="Vào mục Tìm lớp để gửi đề xuất cho các lớp đang mở."
        />
      ) : (
        <View style={styles.listGap}>
          {myProposals.map((pr) => {
            const post = (classPosts || []).find((p) => p.id === pr.classPostId);
            const statusText = PROPOSAL_STATUS_LABELS[pr.status] || 'Đang xử lý';
            const badgeTone =
              pr.status === 'selected' || pr.status === 'matched'
                ? 'lime'
                : pr.status === 'pending'
                  ? 'sun'
                  : pr.status === 'rejected'
                    ? 'danger'
                    : 'neutral';
            return (
              <CoralCard key={pr.id} style={{ gap: spacing.xs }}>
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(post?.subject)} size={38} pedestal tone="sun" />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {post?.title || post?.subject || 'Lớp tìm gia sư'}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      Đề xuất: {formatVnd(pr.proposedFee ?? pr.fee ?? post?.fee ?? 0)}/buổi
                    </Text>
                  </View>
                  <CoralBadge tone={badgeTone} label={statusText} />
                </View>

                {pr.status === 'pending' ? (
                  <View style={{ alignItems: 'flex-end' }}>
                    <CoralButton label="Rút ứng tuyển" variant="ghost" onPress={() => handleWithdraw(pr.id)} />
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
  btnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
