import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { accountHistory, appealLabels, appealReasons, issueTargetId } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * M31 — User Appeals & Enforcement History Screen.
 * Enforces Gate 5 Role Isolation: when `user.appealOnly` is true, displays dedicated
 * suspended appeal-only chrome (no bottom tabs, warning/issue appeal creation, single explicit Logout).
 */
export default function UserAppealsScreen({ goBack, navigate }) {
  const { colors } = useAppTheme();
  const { user, logout } = useMobileAuth();
  const domain = useMobileDomain();
  const { appeals = [], issues = [], createAppeal, submitAppealEvidence } = domain;

  const history = useMemo(() => accountHistory(domain, user?.id), [domain, user?.id]);
  const warnings = history?.warnings || [];
  const myAppeals = useMemo(
    () => (appeals || []).filter((a) => a.accountId === user?.id),
    [appeals, user?.id],
  );
  const myIssues = useMemo(
    () =>
      (issues || []).filter(
        (i) =>
          issueTargetId(domain, i) === user?.id ||
          i.targetUserId === user?.id ||
          i.relatedUserId === user?.id,
      ),
    [domain, issues, user?.id],
  );

  const canCreateAppeal = Boolean(myIssues.length > 0 || warnings.length > 0 || user?.appealOnly);

  const [appealSheetOpen, setAppealSheetOpen] = useState(false);
  const [selectedIssueId, setSelectedIssueId] = useState(myIssues[0]?.id || warnings[0]?.id || '');
  const [reasonKey, setReasonKey] = useState('wrongful');
  const [content, setContent] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceDesc, setEvidenceDesc] = useState('');
  const [truthful, setTruthful] = useState(true);
  const [sheetError, setSheetError] = useState('');
  const [notice, setNotice] = useState(null);

  const handleSubmitAppeal = () => {
    setSheetError('');
    setNotice(null);
    const targetIssueId = selectedIssueId || myIssues[0]?.id || warnings[0]?.id || 'suspension-review';
    const trimmedUrl = evidenceUrl.trim();
    const evidencePayload = trimmedUrl
      ? [
          {
            kind: 'link',
            url: trimmedUrl,
            description: evidenceDesc.trim() || 'Tài liệu đối chiếu kèm theo',
          },
        ]
      : [];

    if (myIssues.length > 0 && !trimmedUrl) {
      setSheetError('Vui lòng nhập liên kết bằng chứng (https://...) để gửi khiếu nại sự cố.');
      return;
    }

    const res = createAppeal?.({
      issueId: targetIssueId,
      warningId: warnings[0]?.id,
      reason: reasonKey,
      content: content.trim(),
      truthful,
      evidence: evidencePayload,
    });
    if (res?.error) {
      setSheetError(res.error);
      return;
    }
    setAppealSheetOpen(false);
    setContent('');
    setEvidenceUrl('');
    setEvidenceDesc('');
    setNotice({ tone: 'success', msg: 'Đã gửi hồ sơ khiếu nại thành công. Bộ phận rà soát sẽ phản hồi sớm.' });
  };

  const handleAddEvidence = (appealId) => {
    const res = submitAppealEvidence?.(appealId, {
      content: 'Bổ sung tài liệu giải trình chi tiết và mốc thời gian đối chiếu.',
      truthful: true,
      evidence: [],
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'success', msg: 'Đã bổ sung bằng chứng vào hồ sơ khiếu nại.' });
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Khiếu nại & Rà soát"
          subtitle={user?.appealOnly ? 'Phiên khiếu nại giới hạn' : user?.fullName || 'Hồ sơ tài khoản'}
          onBack={user?.appealOnly ? undefined : goBack}
          showThemeToggle
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant={user?.appealOnly ? 'sunTint' : 'coralTint'} style={styles.heroRow}>
        <CoralIcon3D name={user?.appealOnly ? 'account_locked' : 'user_appeal'} size={52} pedestal tone="sun" />
        <View style={styles.heroCol}>
          <CoralBadge
            tone={user?.appealOnly ? 'danger' : 'coral'}
            icon="scale"
            label={user?.appealOnly ? 'Tài khoản tạm đình chỉ' : `Cảnh báo ghi nhận: ${history.warningCount || 0}`}
          />
          <Text style={[typography.title, { color: colors.inkPrimary, marginTop: 4 }]}>
            Kênh gửi giải trình minh bạch
          </Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            {user?.appealOnly
              ? 'Các tính năng đặt lớp và ví đang tạm khóa. Bạn có thể gửi khiếu nại hoặc xem chính sách hỗ trợ.'
              : 'Theo dõi lịch sử cảnh báo và nộp bằng chứng đối chiếu nếu có nhầm lẫn.'}
          </Text>
        </View>
      </CoralCard>

      {canCreateAppeal ? (
        <CoralButton
          label="Tạo hồ sơ khiếu nại mới"
          variant="primary"
          icon="file-text"
          onPress={() => {
            setSelectedIssueId(myIssues[0]?.id || warnings[0]?.id || 'suspension-review');
            setSheetError('');
            setAppealSheetOpen(true);
          }}
        />
      ) : null}

      {warnings.length > 0 ? (
        <View style={styles.listGap}>
          <CoralSectionHeader title={`Lịch sử cảnh báo (${warnings.length})`} />
          {warnings.slice(0, 4).map((w) => (
            <CoralCard key={w.id} variant="subtle" style={{ gap: 2 }}>
              <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>{w.reason}</Text>
              <Text style={[typography.meta, { color: colors.inkMuted }]}>
                {w.warnedBy || 'Quản trị viên'} · {String(w.warnedAt || '').slice(0, 10)}
              </Text>
            </CoralCard>
          ))}
        </View>
      ) : null}

      <CoralSectionHeader title={`Hồ sơ khiếu nại (${myAppeals.length})`} />
      {myAppeals.length === 0 ? (
        <CoralEmptyState
          icon3d="user_appeal"
          title="Chưa có hồ sơ khiếu nại nào"
          message={
            canCreateAppeal
              ? 'Bấm nút "Tạo hồ sơ khiếu nại mới" ở trên để gửi giải trình.'
              : 'Tài khoản hiện không có khiếu nại đang xử lý.'
          }
        />
      ) : (
        <View style={styles.listGap}>
          {myAppeals.map((ap) => {
            const tone = ap.status === 'accepted' ? 'lime' : ap.status === 'rejected' ? 'danger' : 'sun';
            return (
              <CoralCard key={ap.id} style={{ gap: spacing.xs }}>
                <View style={styles.rowBetween}>
                  <Text style={[typography.bodyMedium, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                    {appealReasons[ap.reason] || ap.reason}
                  </Text>
                  <CoralBadge tone={tone} label={appealLabels[ap.status] || ap.status} />
                </View>
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>{ap.content}</Text>
                {myIssues.some((i) => i.id === ap.issueId) && ['pending', 'in_review'].includes(ap.status) ? (
                  <CoralButton
                    label="Bổ sung bằng chứng"
                    variant="outline"
                    onPress={() => handleAddEvidence(ap.id)}
                    style={{ marginTop: spacing.xs }}
                  />
                ) : null}
              </CoralCard>
            );
          })}
        </View>
      )}

      <View style={styles.listGap}>
        <CoralButton
          label="Trung tâm Trợ giúp"
          variant="outline"
          icon="help-circle"
          onPress={() => navigate?.('HelpCenter')}
        />
        <CoralButton
          label="Chính sách & Điều khoản"
          variant="outline"
          icon="file-text"
          onPress={() => navigate?.('LegalPolicies')}
        />
        {user?.appealOnly ? (
          <CoralButton label="Đăng xuất tài khoản" variant="danger" icon="log-out" onPress={logout} />
        ) : null}
      </View>

      <LucianBottomSheet
        visible={appealSheetOpen}
        onClose={() => setAppealSheetOpen(false)}
        title="Gửi đơn khiếu nại"
        subtitle="Cung cấp lý do, giải trình (>= 20 ký tự) và liên kết tài liệu (nếu có)"
        footer={<CoralButton label="Gửi khiếu nại" onPress={handleSubmitAppeal} />}
      >
        {sheetError ? (
          <LucianInlineAlert tone="danger" message={sheetError} onDismiss={() => setSheetError('')} />
        ) : null}

        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>Lý do khiếu nại</Text>
        <View style={styles.chipWrap}>
          {Object.entries(appealReasons || {}).map(([key, label]) => {
            const active = reasonKey === key;
            return (
              <Pressable
                key={key}
                onPress={() => setReasonKey(key)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        <CoralInput
          label="Nội dung giải trình chi tiết"
          value={content}
          onChangeText={setContent}
          placeholder="Trình bày rõ thời gian, sự việc và căn cứ đề nghị xem xét..."
          multiline
          required
        />
        <CoralInput
          label="Liên kết bằng chứng (https://...)"
          value={evidenceUrl}
          onChangeText={setEvidenceUrl}
          placeholder="https://... (để trống nếu không đính kèm liên kết)"
        />
        <CoralInput
          label="Mô tả bằng chứng"
          value={evidenceDesc}
          onChangeText={setEvidenceDesc}
          placeholder="Mô tả ngắn gọn tài liệu đính kèm"
        />
        <Pressable onPress={() => setTruthful((v) => !v)} style={styles.checkRow}>
          <CoralBadge tone={truthful ? 'lime' : 'neutral'} icon="check-circle" label={truthful ? 'Đã cam kết' : 'Chưa cam kết'} />
          <Text style={[typography.caption, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
            Tôi cam kết nội dung giải trình và bằng chứng cung cấp là trung thực.
          </Text>
        </Pressable>
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  heroCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    alignItems: 'flex-start',
  },
  listGap: {
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
  },
});
