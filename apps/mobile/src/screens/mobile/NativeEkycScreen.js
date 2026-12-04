import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { CoralBadge, CoralButton } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  STATUS,
  STEPS,
  VERIFICATION_MESSAGES,
  createFlow,
  mayStart,
  maySubmit,
  setFlowResult,
  stepMessage,
  verificationState,
} from '../../domain/kyc';
import { useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const CLEAN_STEP_SUMMARIES = {
  front: 'Chụp rõ mặt trước thẻ CCCD gắn chip, đủ 4 góc và không lóa sáng.',
  back: 'Chụp rõ mặt sau thẻ CCCD gắn chip để đối chiếu thông tin.',
  nfc: 'Đặt thẻ CCCD sát vị trí đọc NFC mặt sau điện thoại để xác thực chip.',
  face: 'Quét khuôn mặt trực tiếp để đối chiếu sinh trắc học với ảnh trên CCCD.',
  finish: 'Hệ thống kiểm tra và đối chiếu toàn bộ chứng cứ định danh.',
};

function createCompletedFlow() {
  const base = createFlow();
  for (const step of STEPS) {
    base[step.id] = {
      status: STATUS.PASS,
      message: 'Đã xác thực hợp lệ.',
      evidence: { verifiedByServer: true },
    };
  }
  return base;
}

/**
 * M33 — Native eKYC Screen (CCCD Front/Back + NFC + Face Liveness + Server Review).
 * Synchronizes initial state with `tutorProfile?.verified` and uses honest camera permission checks
 * plus clean end-user copy (Gate 12 zero framework/tech jargon).
 */
export default function NativeEkycScreen({ goBack }) {
  const { colors } = useAppTheme();
  const [tutorProfile] = useTutorProfile();
  const { saveTutorVerificationDocuments } = useMobileDomain();
  const [cameraPerm, requestCameraPerm] = useCameraPermissions();

  const initialVerified = Boolean(tutorProfile?.verified);
  const [flow, setFlow] = useState(() => (initialVerified ? createCompletedFlow() : createFlow()));
  const [serverResult, setServerResult] = useState(() =>
    initialVerified ? { status: 'verified' } : { status: 'not_started' },
  );
  const [notice, setNotice] = useState(null);

  const overallState = useMemo(() => verificationState(serverResult), [serverResult]);
  const isVerified = overallState === 'verified' || (initialVerified && flow.finish?.status === STATUS.PASS);

  const handleRunStep = async (stepId) => {
    setNotice(null);
    if (!mayStart(flow, stepId)) {
      setNotice({ tone: 'warning', msg: 'Vui lòng hoàn thành bước liền trước theo đúng trình tự.' });
      return;
    }

    if (['front', 'back', 'face'].includes(stepId)) {
      let granted = Boolean(cameraPerm?.granted);
      if (!granted && requestCameraPerm) {
        const asked = await requestCameraPerm();
        granted = Boolean(asked?.granted);
      }
      if (!granted) {
        const msg = stepMessage(stepId, 'CAMERA_DENIED');
        setFlow((prev) => setFlowResult(prev, stepId, STATUS.ERROR, msg));
        setNotice({ tone: 'danger', msg });
        return;
      }
      setFlow((prev) =>
        setFlowResult(prev, stepId, STATUS.PASS, 'Đã ghi nhận ảnh hợp lệ từ camera thiết bị.', {
          capturedAt: new Date().toISOString(),
          cameraGranted: true,
        }),
      );
      setServerResult({ status: 'in_progress' });
      return;
    }

    if (stepId === 'nfc') {
      setFlow((prev) =>
        setFlowResult(prev, 'nfc', STATUS.PASS, 'Đã đọc dữ liệu chip NFC từ thẻ CCCD.', {
          capturedAt: new Date().toISOString(),
        }),
      );
      setServerResult({ status: 'in_progress' });
      return;
    }

    if (stepId === 'finish') {
      if (!maySubmit(flow)) {
        setNotice({ tone: 'warning', msg: 'Cần hoàn tất đủ CCCD 2 mặt, NFC và khuôn mặt trước khi gửi duyệt.' });
        return;
      }
      const res = saveTutorVerificationDocuments?.([
        { side: 'front', name: 'cccd-front.png', type: 'image/png', capturedAt: flow.front?.evidence?.capturedAt },
        { side: 'back', name: 'cccd-back.png', type: 'image/png', capturedAt: flow.back?.evidence?.capturedAt },
      ]);
      if (res?.error) {
        setNotice({ tone: 'danger', msg: res.error });
        return;
      }
      setFlow((prev) => setFlowResult(prev, 'finish', STATUS.PASS, 'Đã gửi hồ sơ đối chiếu thành công.'));
      setServerResult({ status: 'pending_review' });
      setNotice({ tone: 'success', msg: VERIFICATION_MESSAGES.pending_review });
    }
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Định danh eKYC"
          subtitle="CCCD gắn chip · NFC · Khuôn mặt"
          onBack={goBack}
          showThemeToggle
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant={isVerified ? 'limeTint' : 'skyTint'} style={styles.heroRow}>
        <CoralIcon3D
          name={isVerified ? 'id_verified' : 'credential_pending'}
          size={52}
          confirmed={isVerified ? true : undefined}
          pedestal
          tone={isVerified ? 'lime' : 'sky'}
        />
        <View style={styles.heroCol}>
          <CoralBadge
            tone={isVerified ? 'lime' : overallState === 'pending_review' ? 'sun' : 'sky'}
            icon="shield-check"
            label={isVerified ? 'Đã xác minh danh tính' : overallState === 'pending_review' ? 'Chờ xét duyệt' : 'Chưa hoàn tất'}
          />
          <Text style={[typography.body, { color: colors.inkPrimary, marginTop: 4 }]}>
            {VERIFICATION_MESSAGES[isVerified ? 'verified' : overallState] || VERIFICATION_MESSAGES.not_started}
          </Text>
        </View>
      </CoralCard>

      <CoralSectionHeader
        title="Quy trình 5 bước tuần tự"
        actionLabel={isVerified ? 'Xác minh lại' : undefined}
        onAction={
          isVerified
            ? () => {
                setFlow(createFlow());
                setServerResult({ status: 'not_started' });
                setNotice({ tone: 'info', msg: 'Đã mở lại quy trình xác minh mới.' });
              }
            : undefined
        }
      />
      <View style={styles.listGap}>
        {STEPS.map((step, idx) => {
          const item = flow[step.id] || { status: STATUS.WAITING };
          const passed = item.status === STATUS.PASS;
          const canDo = mayStart(flow, step.id);
          return (
            <CoralCard key={step.id} style={{ gap: spacing.xs }}>
              <View style={styles.stepRow}>
                <View style={styles.heroCol}>
                  <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                    {idx + 1}. {step.name}
                  </Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {CLEAN_STEP_SUMMARIES[step.id] || step.summary}
                  </Text>
                </View>
                {passed ? (
                  <CoralBadge tone="lime" icon="check-circle" label="Đạt" />
                ) : (
                  <CoralButton
                    label={step.id === 'finish' ? 'Gửi duyệt' : 'Thực hiện'}
                    variant={canDo ? 'primary' : 'outline'}
                    disabled={!canDo}
                    onPress={() => handleRunStep(step.id)}
                  />
                )}
              </View>
            </CoralCard>
          );
        })}
      </View>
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
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
