import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  BadgePill,
  BottomSheetModal,
  FilterChip,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import {
  STATUS,
  STEPS,
  VERIFICATION_MESSAGES,
  createFlow,
  mayStart,
  maySubmit,
  setFlowResult,
  stepMessage,
} from '../../domain/kyc';
import { useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const STAGE_COPY = [
  {
    key: 'front',
    title: '1. Chụp mặt trước CCCD gắn chip',
    desc: 'Quét quang học OCR ảnh toàn vẹn mặt trước, không lóa sáng.',
  },
  {
    key: 'back',
    title: '2. Chụp mặt sau & Hoàn tất quang học',
    desc: 'Đối chiếu mã MRZ/QR mặt sau trước khi đọc chip NFC.',
  },
  {
    key: 'nfc',
    title: '3. Đọc chip NFC (ICAO Passive Auth)',
    desc: 'Chạm CCCD vào ăng-ten NFC để đọc chứng thư gốc từ chip.',
  },
  {
    key: 'face',
    title: '4. Liveness & Khớp khuôn mặt 1:1',
    desc: 'Yêu cầu xác nhận đồng ý sinh trắc học rõ ràng từ người dùng.',
  },
  {
    key: 'finish',
    title: '5. Nộp hồ sơ lên máy chủ xác thực',
    desc: 'Chỉ backend sau đối chiếu độc lập mới xác nhận trạng thái hợp lệ.',
  },
];

export default function NativeEkycScreen({
  goBack,
}) {
  const { colors } = useAppTheme();
  const [tutorProfile] = useTutorProfile();
  const { saveTutorVerificationDocuments } = useMobileDomain();

  const [flow, setFlow] = useState(() => createFlow());
  const [consentChecked, setConsentChecked] = useState(false);
  const [busyStep, setBusyStep] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [DiagnosticsComp, setDiagnosticsComp] = useState(null);

  const hasBackendUrl = Boolean(
    process.env.EXPO_PUBLIC_API_URL && process.env.EXPO_PUBLIC_SUPABASE_URL,
  );

  const runLiveOrPreviewStep = async (stepKey) => {
    setStatusMessage('');
    if (!mayStart(flow, stepKey)) {
      setStatusMessage('Vui lòng hoàn thành bước trước đó trước khi tiếp tục.');
      return;
    }
    if (stepKey === 'face' && !consentChecked) {
      setStatusMessage(VERIFICATION_MESSAGES.FACE_CONSENT_REQUIRED || 'Cần đồng ý xử lý sinh trắc học khuôn mặt.');
      return;
    }

    if (hasBackendUrl) {
      setBusyStep(stepKey);
      try {
        const provider = await import('../../services/provider');
        if (stepKey === 'front') await provider.inspectDocumentPhoto({ side: 'front' });
        if (stepKey === 'back') await provider.inspectDocumentPhoto({ side: 'back' });
        if (stepKey === 'nfc') await provider.readAndAuthenticateNfc();
        if (stepKey === 'face') await provider.checkLivenessAndMatch({ consentAcknowledged: true });
        if (stepKey === 'finish') {
          const submitted = await provider.submitToBackend();
          setFlow((prev) => ({ ...prev, status: submitted?.status || STATUS.PENDING }));
          setStatusMessage('Đã nộp bằng chứng thô lên máy chủ chờ thẩm định.');
          setBusyStep('');
          return;
        }
        setFlow((prev) => setFlowResult(prev, stepKey, { captured: true, backendVerified: false }));
        setStatusMessage(`Đã thu thập bước "${stepKey}" từ SDK gốc.`);
      } catch (err) {
        setStatusMessage(
          stepMessage(err?.code || 'KYC_UNAVAILABLE') ||
            'Chưa thể kết nối máy chủ eKYC hoặc chưa có cầu nối SDK trên môi trường này.',
        );
      } finally {
        setBusyStep('');
      }
      return;
    }

    // Honest Demo Sandbox walkthrough: advances step capture state locally WITHOUT faking backend verified flag!
    if (stepKey === 'finish') {
      saveTutorVerificationDocuments([
        ...(tutorProfile.verificationDocuments || []),
        {
          id: `ekyc-sandbox-${Date.now()}`,
          title: 'Hồ sơ mô phỏng 5 bước eKYC (Chờ backend xác thực)',
          status: 'pending_review',
          uploadedAt: new Date().toISOString(),
        },
      ]);
      setFlow((prev) => ({
        ...prev,
        steps: { ...prev.steps, finish: { completed: true } },
        status: STATUS.PENDING,
      }));
      setStatusMessage(
        'Đã hoàn tất mô phỏng quy trình 5 bước eKYC (trạng thái: Chờ máy chủ xác thực). Không tự gán cờ verified giả trên thiết bị.',
      );
      return;
    }

    setFlow((prev) => setFlowResult(prev, stepKey, { sandboxCaptured: true, verified: false }));
    setStatusMessage(`Đã ghi nhận dữ liệu mẫu cho bước "${stepKey}" (Sandbox).`);
  };

  const handleRestart = () => {
    setFlow(createFlow());
    setConsentChecked(false);
    setStatusMessage('Đã làm mới toàn bộ phiên eKYC 5 bước.');
  };

  const openDiagnostics = async () => {
    if (!DiagnosticsComp) {
      try {
        const mod = await import('../RegulaDiagnostics');
        setDiagnosticsComp(() => mod.default);
      } catch {
        setStatusMessage('Không thể nạp bảng chẩn đoán Regula SDK.');
        return;
      }
    }
    setDiagnosticsOpen(true);
  };

  const doneCount = useMemo(
    () => STEPS.filter((k) => Boolean(flow.steps?.[k]?.completed)).length,
    [flow],
  );

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Định danh eKYC 5 bước"
          subtitle="Regula CCCD · NFC · Khuôn mặt"
          onBack={goBack}
        />
      }
    >
      {/* Environment Truth Banner */}
      <SurfaceCard accentRule ruleColor={hasBackendUrl ? colors.accent : colors.escrow}>
        <View style={styles.rowBetween}>
          <BadgePill
            label={hasBackendUrl ? 'Kết nối SDK & Backend' : 'Chế độ Mô phỏng trên Máy thật'}
            icon="shield-check"
            tone={hasBackendUrl ? 'success' : 'escrow'}
          />
          <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
            {doneCount}/{STEPS.length} bước
          </Text>
        </View>
        <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
          {Platform.OS === 'android' ? 'Android Native SDK sẵn sàng cầu nối' : 'iOS Demo Sandbox'}
        </Text>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          {hasBackendUrl
            ? 'Mọi bằng chứng thô (ảnh CCCD, dữ liệu NFC ký số, phiên khuôn mặt) sẽ được máy chủ đối chiếu độc lập.'
            : 'Trong môi trường Demo không cấu hình Backend URL, bạn có thể đi qua đầy đủ 5 bước nghiệp vụ eKYC. Huy hiệu "Đã xác thực" chỉ được cấp khi Backend thật xác nhận.'}
        </Text>
      </SurfaceCard>

      {statusMessage ? (
        <SurfaceCard>
          <Text style={[typography.caption, { color: colors.accentInk }]}>{statusMessage}</Text>
        </SurfaceCard>
      ) : null}

      {/* 5-Stage Accordion Cards */}
      <View style={styles.listGap}>
        {STAGE_COPY.map((stage) => {
          const isCompleted = Boolean(flow.steps?.[stage.key]?.completed);
          const unlocked = mayStart(flow, stage.key);
          const canDoSubmit = stage.key === 'finish' ? maySubmit(flow) : unlocked;
          return (
            <SurfaceCard key={stage.key} accentRule={isCompleted}>
              <View style={styles.rowBetween}>
                <Text style={[typography.cardTitle, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                  {stage.title}
                </Text>
                <BadgePill
                  label={isCompleted ? 'Đã thu thập' : canDoSubmit ? 'Sẵn sàng' : 'Khóa'}
                  tone={isCompleted ? 'success' : canDoSubmit ? 'accent' : 'neutral'}
                />
              </View>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>{stage.desc}</Text>

              {stage.key === 'face' ? (
                <FilterChip
                  label="Tôi đồng ý cho phép quét sinh trắc học khuôn mặt"
                  icon={consentChecked ? 'check-circle' : 'lock'}
                  selected={consentChecked}
                  onPress={() => setConsentChecked((prev) => !prev)}
                />
              ) : null}

              <AppButton
                label={
                  busyStep === stage.key
                    ? 'Đang xử lý...'
                    : isCompleted
                      ? 'Thực hiện lại bước này'
                      : stage.key === 'finish'
                        ? 'Nộp hồ sơ eKYC'
                        : 'Thực hiện bước này'
                }
                variant={isCompleted ? 'secondary' : 'primary'}
                disabled={!canDoSubmit || Boolean(busyStep)}
                onPress={() => runLiveOrPreviewStep(stage.key)}
              />
            </SurfaceCard>
          );
        })}
      </View>

      <View style={styles.bottomActions}>
        <AppButton
          label="Khởi động lại phiên eKYC"
          variant="secondary"
          icon="repeat"
          onPress={handleRestart}
        />
        <AppButton
          label="Bảng chẩn đoán Regula SDK"
          variant="ghost"
          icon="sliders-horizontal"
          onPress={openDiagnostics}
        />
      </View>

      <BottomSheetModal
        visible={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        title="Chẩn đoán Regula Native SDK"
        subtitle="Kiểm tra license & native bridge"
      >
        {DiagnosticsComp ? (
          <View style={styles.diagWrap}>
            <DiagnosticsComp />
          </View>
        ) : (
          <View style={styles.emptyDiag}>
            <AppIcon name="alert-circle" size={20} color={colors.inkMuted} />
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Không có dữ liệu chẩn đoán.
            </Text>
          </View>
        )}
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  listGap: {
    gap: spacing.md,
  },
  bottomActions: {
    gap: spacing.sm,
  },
  diagWrap: {
    minHeight: 280,
  },
  emptyDiag: {
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
  },
});
