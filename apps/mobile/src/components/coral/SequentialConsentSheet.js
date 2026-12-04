import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DATA_COLLECTION_NOTICE,
  POLICY_VERSIONS,
  TERMS_CHECKBOX_LABEL,
  TERMS_OF_SERVICE_ARTICLES,
  buildLearnerCommitmentDocument,
  buildTutorCommitmentDocument,
} from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { CoralBadge, CoralButton } from './CoralControls';
import { LineIcon } from './LineIcon';

/**
 * Mandatory 2-Step Sequential Legal Consent Modal matching Web's SequentialConsentModal.jsx:
 * - Step 1: Data Collection Notice + 10 Terms of Service Articles -> scroll-to-end unlocks unchecked checkbox.
 * - Step 2: Role Commitment Document with real user fields -> scroll-to-end unlocks unchecked checkbox.
 * - Returns version, contentHash, and timestamp on acceptance.
 */
export function SequentialConsentSheet({
  visible,
  role = 'learner',
  legalFullName = '',
  verifiedDob = '',
  accountId = 'Đang cấp phát',
  occupationDisplay = '',
  workplaceDisplay = '',
  specialtyDisplay = '',
  onDecline,
  onComplete,
}) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef(null);

  const [step, setStep] = useState(1);
  const [termsReadEnd, setTermsReadEnd] = useState(false);
  const [termsChecked, setTermsChecked] = useState(false);
  const [commitReadEnd, setCommitReadEnd] = useState(false);
  const [commitChecked, setCommitChecked] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setStep(1);
    setTermsReadEnd(false);
    setTermsChecked(false);
    setCommitReadEnd(false);
    setCommitChecked(false);
  }, [visible, role]);

  useEffect(() => {
    if (!visible) return;
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [visible, step]);

  const nowDisplay = useMemo(
    () => new Date().toLocaleString('vi-VN', { hour12: false }),
    [visible],
  );

  const commitDoc = useMemo(() => {
    if (role === 'tutor') {
      return buildTutorCommitmentDocument({
        legalFullName: legalFullName || 'Chủ tài khoản Gia sư',
        verifiedDob: verifiedDob || 'Đủ 18 tuổi',
        accountId,
        occupationDisplay: occupationDisplay || 'Nghề nghiệp đã khai',
        workplaceDisplay: workplaceDisplay || 'Đơn vị công tác đã khai',
        specialtyDisplay: specialtyDisplay || 'Chuyên môn giảng dạy',
        timestampLabel: nowDisplay,
      });
    }
    return buildLearnerCommitmentDocument({
      legalFullName: legalFullName || 'Chủ tài khoản Người học',
      accountId,
      timestampLabel: nowDisplay,
    });
  }, [role, legalFullName, verifiedDob, accountId, occupationDisplay, workplaceDisplay, specialtyDisplay, nowDisplay]);

  const isCurrentScrolled = step === 1 ? termsReadEnd : commitReadEnd;
  const isCurrentChecked = step === 1 ? termsChecked : commitChecked;

  const handleScroll = (e) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 32) {
      if (step === 1) setTermsReadEnd(true);
      else setCommitReadEnd(true);
    }
  };

  const handleJumpBottom = () => {
    scrollRef.current?.scrollToEnd({ animated: Platform.OS !== 'web' });
    if (step === 1) setTermsReadEnd(true);
    else setCommitReadEnd(true);
  };

  const handleConfirmStep = () => {
    if (step === 1) {
      if (!termsReadEnd || !termsChecked) return;
      setStep(2);
      return;
    }
    if (!commitReadEnd || !commitChecked) return;
    onComplete?.({
      acceptedAt: new Date().toISOString(),
      termsVersion: POLICY_VERSIONS.terms.version,
      termsHash: POLICY_VERSIONS.terms.contentHash,
      commitmentVersion:
        role === 'tutor'
          ? POLICY_VERSIONS.tutorCommitment.version
          : POLICY_VERSIONS.learnerCommitment.version,
      commitmentHash:
        role === 'tutor'
          ? POLICY_VERSIONS.tutorCommitment.contentHash
          : POLICY_VERSIONS.learnerCommitment.contentHash,
    });
  };

  return (
    <Modal visible={Boolean(visible)} animationType="slide" onRequestClose={onDecline}>
      <View
        style={[
          styles.safeWrap,
          {
            backgroundColor: colors.canvas,
            paddingTop: Math.max(spacing.base, insets.top),
            paddingBottom: Math.max(spacing.base, insets.bottom),
          },
        ]}
      >
        <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <View style={styles.headText}>
            <CoralBadge
              tone="coral"
              label={`Bước ${step}/2 · Chấp thuận bắt buộc`}
              icon="shield-check"
            />
            <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
              {step === 1 ? 'Điều khoản sử dụng & Xử lý dữ liệu' : commitDoc.title}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Từ chối và đóng"
            onPress={onDecline}
            style={[
              styles.closeBtn,
              { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            ]}
          >
            <LineIcon name="x" size={18} color={colors.inkPrimary} />
          </Pressable>
        </View>

        <ScrollView
          ref={scrollRef}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          style={styles.scroll}
          contentContainerStyle={styles.scrollInner}
        >
          {step === 1 ? (
            <>
              <View
                style={[
                  styles.noticeBox,
                  { backgroundColor: colors.skyBg, borderColor: colors.skyBorder },
                ]}
              >
                <Text style={[typography.cardTitle, { color: colors.skyText }]}>
                  {DATA_COLLECTION_NOTICE.title}
                </Text>
                <Text style={[typography.meta, { color: colors.inkSecondary }]}>
                  {DATA_COLLECTION_NOTICE.lawRef}
                </Text>
                {DATA_COLLECTION_NOTICE.points.map((pt) => (
                  <Text key={pt} style={[typography.caption, { color: colors.inkPrimary }]}>
                    • {pt}
                  </Text>
                ))}
              </View>

              {TERMS_OF_SERVICE_ARTICLES.map((art) => (
                <View
                  key={art.number}
                  style={[
                    styles.articleCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[typography.bodyMedium, { color: colors.brandText }]}>
                    {art.number}. {art.title}
                  </Text>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {art.body}
                  </Text>
                </View>
              ))}
            </>
          ) : (
            <View
              style={[
                styles.articleCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              {commitDoc.headerLine1 ? (
                <Text style={[typography.meta, { color: colors.inkMuted, textAlign: 'center' }]}>
                  {commitDoc.headerLine1} · {commitDoc.headerLine2}
                </Text>
              ) : null}
              <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                {commitDoc.title}
              </Text>
              {(commitDoc.fields || []).map((f) => (
                <View key={f.label} style={styles.fieldRow}>
                  <Text style={[typography.caption, { color: colors.inkMuted, fontWeight: '600' }]}>
                    {f.label}:
                  </Text>
                  <Text style={[typography.caption, { color: colors.inkPrimary, fontWeight: '700' }]}>
                    {f.value}
                  </Text>
                </View>
              ))}
              {commitDoc.body ? (
                <Text style={[typography.body, { color: colors.inkPrimary }]}>{commitDoc.body}</Text>
              ) : null}
              {(commitDoc.clauses || []).map((c) => (
                <Text key={c} style={[typography.caption, { color: colors.inkPrimary }]}>
                  {c}
                </Text>
              ))}
              <Text style={[typography.meta, { color: colors.inkMuted }]}>
                {commitDoc.disclaimer}
              </Text>
            </View>
          )}
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          {!isCurrentScrolled ? (
            <CoralButton
              label="Cuộn nhanh xuống cuối văn bản để mở khóa ô xác nhận"
              variant="secondary"
              size="sm"
              icon="chevron-down"
              onPress={handleJumpBottom}
            />
          ) : null}

          <Pressable
            disabled={!isCurrentScrolled}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isCurrentChecked, disabled: !isCurrentScrolled }}
            onPress={() => {
              if (!isCurrentScrolled) return;
              if (step === 1) setTermsChecked((v) => !v);
              else setCommitChecked((v) => !v);
            }}
            style={[
              styles.checkRow,
              {
                opacity: isCurrentScrolled ? 1 : 0.55,
              },
            ]}
          >
            <View
              style={[
                styles.checkbox,
                {
                  borderColor: isCurrentChecked ? colors.brand : colors.borderStrong,
                  backgroundColor: isCurrentChecked ? colors.brand : colors.surface,
                },
              ]}
            >
              {isCurrentChecked ? <LineIcon name="check-circle" size={14} color="#FFFFFF" /> : null}
            </View>
            <Text style={[typography.caption, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
              {step === 1 ? TERMS_CHECKBOX_LABEL : commitDoc.checkboxLabel}
            </Text>
          </Pressable>

          <View style={styles.btnRow}>
            <CoralButton
              label={step === 2 ? 'Quay lại Bước 1' : 'Từ chối'}
              variant="outline"
              onPress={() => (step === 2 ? setStep(1) : onDecline?.())}
              style={styles.halfBtn}
            />
            <CoralButton
              label={step === 1 ? 'Tiếp tục Bước 2' : 'Đồng ý & Hoàn tất'}
              disabled={!isCurrentScrolled || !isCurrentChecked}
              onPress={handleConfirmStep}
              style={styles.halfBtn}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeWrap: {
    flex: 1,
  },
  header: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headText: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollInner: {
    padding: spacing.base,
    gap: spacing.md,
  },
  noticeBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: 6,
  },
  articleCard: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: 8,
  },
  fieldRow: {
    gap: 2,
    paddingVertical: 2,
  },
  footer: {
    borderTopWidth: 1,
    padding: spacing.base,
    gap: spacing.sm,
  },
  checkRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  btnRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
    minWidth: 0,
  },
});
