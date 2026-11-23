import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  ScreenShell,
  SegmentTabs,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { requestLabel, requestTone } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function TutorRequestsScreen({
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    requests = [],
    proposals = [],
    classPosts = [],
    tutorId,
    decide,
    withdrawProposal,
  } = useMobileDomain();

  const [activeTab, setActiveTab] = useState('incoming');
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const incomingRequests = useMemo(
    () => requests.filter((r) => r.tutorId === tutorId),
    [requests, tutorId],
  );

  const postMap = useMemo(
    () => Object.fromEntries(classPosts.map((p) => [p.id, p])),
    [classPosts],
  );

  const myProposals = useMemo(
    () => proposals.filter((p) => p.tutorId === user?.id || p.tutorId === tutorId),
    [proposals, user?.id, tutorId],
  );

  const handleDecide = (reqId, status) => {
    setError('');
    setBanner('');
    const errMsg = decide(reqId, status);
    if (errMsg) {
      setError(errMsg);
      return;
    }
    setBanner(
      status === 'accepted'
        ? 'Đã chấp nhận yêu cầu và đồng bộ lịch dạy vào Thời khóa biểu.'
        : 'Đã từ chối yêu cầu học.',
    );
  };

  const handleWithdraw = (propId) => {
    setError('');
    const res = withdrawProposal(propId);
    if (res?.error) {
      setError(res.error);
      return;
    }
    setBanner('Đã thu hồi hồ sơ ứng tuyển.');
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Yêu cầu & Ứng tuyển"
          subtitle="Quản lý lớp nhận dạy"
          onBack={goBack}
        />
      }
    >
      <SegmentTabs
        tabs={[
          { key: 'incoming', label: 'Học viên đặt lịch', count: incomingRequests.length },
          { key: 'proposals', label: 'Hồ sơ đã ứng tuyển', count: myProposals.length },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      {error ? (
        <SurfaceCard>
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        </SurfaceCard>
      ) : null}

      {activeTab === 'incoming' ? (
        incomingRequests.length === 0 ? (
          <EmptyStateBox
            icon="bell"
            title="Chưa có yêu cầu đặt lịch trực tiếp"
            description="Khi học viên đăng ký gói mở lớp của bạn, yêu cầu sẽ hiển thị tại đây để bạn xác nhận."
          />
        ) : (
          <View style={styles.listGap}>
            {incomingRequests.map((req) => {
              const lbl = requestLabel ? requestLabel(req, 'tutor') : req.status;
              const tone = requestTone ? requestTone(req) : 'neutral';
              const isPending = req.status === 'pending';
              const feeAmt = Number(req.sessionFee ?? req.feePerSessionMinor ?? req.fee ?? 0);
              return (
                <SurfaceCard key={req.id} accentRule={isPending}>
                  <View style={styles.rowBetween}>
                    <BadgePill label={lbl} tone={tone === 'info' ? 'escrow' : tone} />
                    <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                      {formatVnd(feeAmt)}/buổi
                    </Text>
                  </View>
                  <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                    {req.subject} {req.grade ? `· ${req.grade}` : ''}
                  </Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {req.learner || req.learnerName || 'Học viên'} ·{' '}
                    {req.bookingMode === 'trial' ? 'Học thử 45p' : 'Khóa 4 tuần'} · {req.schedule || req.place || 'Theo lịch gói'}
                  </Text>
                  {req.note ? (
                    <Text style={[typography.caption, { color: colors.inkMuted }]}>{req.note}</Text>
                  ) : null}
                  {isPending ? (
                    <View style={styles.twoBtns}>
                      <AppButton
                        label="Từ chối"
                        variant="secondary"
                        onPress={() => handleDecide(req.id, 'declined')}
                        style={styles.halfBtn}
                      />
                      <AppButton
                        label="Nhận lớp"
                        onPress={() => handleDecide(req.id, 'accepted')}
                        style={styles.halfBtn}
                      />
                    </View>
                  ) : null}
                </SurfaceCard>
              );
            })}
          </View>
        )
      ) : myProposals.length === 0 ? (
        <EmptyStateBox
          icon="file-text"
          title="Chưa nộp hồ sơ ứng tuyển nào"
          description="Khám phá danh sách lớp học viên đang tìm gia sư và gửi hồ sơ phù hợp."
          action={
            <AppButton
              label="Tìm lớp học viên"
              icon="search"
              onPress={() => navigate('TutorFindStudents')}
            />
          }
        />
      ) : (
        <View style={styles.listGap}>
          {myProposals.map((p) => {
            const post = postMap[p.classPostId];
            const statusTone =
              p.status === 'selected'
                ? 'success'
                : p.status === 'withdrawn'
                  ? 'neutral'
                  : 'accent';
            const statusLabel =
              p.status === 'selected'
                ? 'Đã được chọn'
                : p.status === 'withdrawn'
                  ? 'Đã thu hồi'
                  : 'Chờ học viên chọn';
            return (
              <SurfaceCard key={p.id} accentRule={p.status === 'selected'}>
                <View style={styles.rowBetween}>
                  <BadgePill label={statusLabel} tone={statusTone} />
                  <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                    {formatVnd(p.proposedFee)}/buổi
                  </Text>
                </View>
                <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                  {post ? `${post.subject} · ${post.grade}` : 'Tin lớp học viên'}
                </Text>
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                  {post?.districtLabel || post?.location || ''} · {post?.scheduleDesc || ''}
                </Text>
                {p.status === 'pending' ? (
                  <AppButton
                    label="Thu hồi hồ sơ"
                    variant="secondary"
                    onPress={() => handleWithdraw(p.id)}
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
  twoBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
    minWidth: 0,
  },
});
