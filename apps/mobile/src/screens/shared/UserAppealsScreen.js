import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SectionHeader,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import {
  appealLabels,
  appealReasons,
  appealTones,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function UserAppealsScreen({
  goBack,
  openSwitcher,
}) {
  const { colors } = useAppTheme();
  const { user, logout } = useMobileAuth();
  const domain = useMobileDomain();
  const { appeals = [], createAppeal, submitAppealEvidence } = domain;

  const [reasonCode, setReasonCode] = useState('misunderstanding');
  const [summary, setSummary] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');
  const [activeAppealId, setActiveAppealId] = useState(null);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  const myAppeals = useMemo(
    () => (appeals || []).filter((a) => a.accountId === user?.id || a.actorId === user?.id),
    [appeals, user?.id],
  );

  const handleSubmit = () => {
    setError('');
    setBanner('');
    if (summary.trim().length < 8) {
      setError('Vui lòng trình bày chi tiết nội dung kháng cáo ít nhất 8 ký tự.');
      return;
    }
    const res = createAppeal({
      reasonCode,
      reason: appealReasons[reasonCode] || reasonCode,
      summary: summary.trim(),
      evidenceSummary: evidenceNote.trim(),
    });
    if (res?.error) {
      setError(res.error);
      return;
    }
    setSummary('');
    setEvidenceNote('');
    setBanner('Đã gửi đơn khiếu nại / kháng cáo. Đội ngũ quản trị Web sẽ xem xét hồ sơ.');
  };

  const handleAddEvidence = (appealId) => {
    setError('');
    const res = submitAppealEvidence(appealId, {
      description: evidenceNote.trim() || 'Bổ sung ảnh chụp lịch sử trao đổi minh chứng.',
      fileName: `MinhChung_${Date.now()}.png`,
    });
    if (res?.error) setError(res.error);
    else {
      setActiveAppealId(null);
      setEvidenceNote('');
      setBanner('Đã bổ sung chứng cứ vào hồ sơ kháng cáo.');
    }
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title="Khiếu nại & Kháng cáo"
          subtitle={user?.appealOnly ? 'Tài khoản đang bị tạm khóa' : 'Bảo vệ quyền lợi công bằng'}
          onBack={user?.appealOnly ? undefined : goBack}
          onOpenSwitcher={openSwitcher}
        />
      }
    >
      {user?.appealOnly ? (
        <SurfaceCard accentRule ruleColor={colors.warning}>
          <BadgePill label="Chế độ Chỉ gửi Kháng cáo" icon="scale" tone="warning" />
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
            Tài khoản {user.fullName} ({user.username}) hiện đang bị tạm khóa
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Bạn chỉ có thể gửi đơn kháng cáo và bổ sung bằng chứng tại màn hình này, không thể đặt lớp hay giao dịch ví cho tới khi được mở khóa.
          </Text>
          <AppButton
            label="Đăng xuất / Chuyển tài khoản khác"
            variant="secondary"
            icon="log-out"
            onPress={logout}
          />
        </SurfaceCard>
      ) : null}

      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      <SurfaceCard>
        <SectionHeader title="Gửi yêu cầu xem xét mới" />
        <View style={styles.chipWrap}>
          {Object.entries(appealReasons || {}).map(([key, label]) => (
            <FilterChip
              key={key}
              label={label}
              selected={reasonCode === key}
              onPress={() => setReasonCode(key)}
            />
          ))}
        </View>
        <AppInput
          label="Tóm tắt sự việc & lý do kháng cáo"
          value={summary}
          onChangeText={setSummary}
          multiline
          placeholder="Trình bày rõ bối cảnh sự việc, thời gian buổi học và yêu cầu hỗ trợ..."
        />
        <AppInput
          label="Mô tả bằng chứng đính kèm (nếu có)"
          value={evidenceNote}
          onChangeText={setEvidenceNote}
          placeholder="Ví dụ: Ảnh chụp màn hình trao đổi giờ hẹn với phụ huynh..."
        />
        {error ? (
          <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
            {error}
          </Text>
        ) : null}
        <AppButton label="Nộp đơn kháng cáo" onPress={handleSubmit} />
      </SurfaceCard>

      <View style={styles.section}>
        <SectionHeader title={`Lịch sử đơn của bạn (${myAppeals.length})`} />
        {myAppeals.length === 0 ? (
          <EmptyStateBox
            icon="scale"
            title="Chưa có đơn kháng cáo nào"
            description="Nếu có bất kỳ nhầm lẫn nào về vi phạm hoặc khóa tài khoản, bạn có thể gửi hồ sơ xem xét tại đây."
          />
        ) : (
          <View style={styles.listGap}>
            {myAppeals.map((ap) => {
              const tone = appealTones?.[ap.status] || 'neutral';
              const label = appealLabels?.[ap.status] || ap.status;
              return (
                <SurfaceCard key={ap.id} accentRule>
                  <View style={styles.rowBetween}>
                    <BadgePill label={label} tone={tone === 'info' ? 'escrow' : tone} />
                    <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                      {ap.createdAt ? new Date(ap.createdAt).toLocaleDateString('vi-VN') : ''}
                    </Text>
                  </View>
                  <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                    {ap.reason || appealReasons?.[ap.reasonCode] || 'Kháng cáo'}
                  </Text>
                  <Text style={[typography.body, { color: colors.inkSecondary }]}>{ap.summary}</Text>
                  {['pending', 'in_review'].includes(ap.status) ? (
                    activeAppealId === ap.id ? (
                      <View style={styles.evidenceBox}>
                        <AppInput
                          label="Ghi chú chứng cứ bổ sung"
                          value={evidenceNote}
                          onChangeText={setEvidenceNote}
                        />
                        <AppButton
                          label="Gửi chứng cứ bổ sung"
                          onPress={() => handleAddEvidence(ap.id)}
                        />
                      </View>
                    ) : (
                      <AppButton
                        label="Bổ sung bằng chứng"
                        variant="secondary"
                        onPress={() => setActiveAppealId(ap.id)}
                      />
                    )
                  ) : null}
                </SurfaceCard>
              );
            })}
          </View>
        )}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  section: {
    gap: spacing.sm,
  },
  listGap: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  evidenceBox: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
});
