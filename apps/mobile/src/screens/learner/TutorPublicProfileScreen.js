import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  availabilityLabels,
  canonicalTutorOfferings,
  detectSameSubjectOrUidConflict,
  detectSchoolConflict,
  rangesSummary,
  selectPublicTutorSchedule,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useSavedTutors } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M09 — Tutor Public Profile Screen (Verified badge truth + Conflict Guard + Weekly Availability).
 */
export default function TutorPublicProfileScreen({ routeParams = {}, navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const domain = useMobileDomain();
  const { profiles = [], tutorOfferings = [], users = [], toggleSavedTutor } = domain;
  const [savedIds = []] = useSavedTutors();

  const tutorId = routeParams?.tutorId;
  const profile = useMemo(
    () => (profiles || []).find((p) => p.id === tutorId) || null,
    [profiles, tutorId],
  );
  const tutorAccount = useMemo(
    () => (users || []).find((u) => u.id === profile?.accountId || u.tutorProfileId === tutorId) || null,
    [users, profile, tutorId],
  );

  const offerings = useMemo(() => {
    const merged = [...(canonicalTutorOfferings || []), ...(tutorOfferings || [])];
    const seen = new Set();
    return merged.filter((o) => {
      if (!o?.id || seen.has(o.id)) return false;
      seen.add(o.id);
      return o.tutorId === tutorId;
    });
  }, [tutorOfferings, tutorId]);

  const scheduleSummary = useMemo(() => {
    if (!profile) return '';
    try {
      const publicSched = selectPublicTutorSchedule(domain, profile);
      const ranges = publicSched?.ranges || [];
      return ranges.length ? `${availabilityLabels(ranges).join(' · ')} (${rangesSummary(ranges)})` : '';
    } catch {
      return '';
    }
  }, [domain, profile]);

  const [conflictAlert, setConflictAlert] = useState('');

  if (!profile) {
    return (
      <CoralScreen header={<CoralHeader title="Hồ sơ gia sư" onBack={goBack} showThemeToggle />}>
        <CoralEmptyState
          icon3d="empty_search"
          title="Không tìm thấy gia sư"
          message="Hồ sơ gia sư có thể đã tạm ẩn hoặc thay đổi."
          actionLabel="Quay lại"
          onAction={goBack}
        />
      </CoralScreen>
    );
  }

  const isVerified = Boolean(profile.verified || profile.identityVerificationStatus === 'verified');
  const isSaved = savedIds.includes(profile.id);

  const handleBookTutor = (offering = null) => {
    setConflictAlert('');
    const occProfile = profile.occupationProfile || tutorAccount?.occupationProfile || null;
    const tutorSchoolIds = occProfile?.schoolIds?.length
      ? occProfile.schoolIds
      : occProfile?.schoolId
        ? [occProfile.schoolId]
        : [];
    const schoolRes = detectSchoolConflict({
      tutorSchoolIds,
      studentSchoolId: user?.studentProfile?.schoolId || null,
    });
    if (schoolRes.conflict) {
      setConflictAlert(
        'Gia sư đang công tác tại cùng trường phổ thông với học viên. Theo chính sách phòng ngừa xung đột lợi ích, hệ thống không ghép lớp này.',
      );
      return;
    }
    const uidRes = detectSameSubjectOrUidConflict({
      learnerAuthUid: user?.id,
      tutorAuthUid: tutorAccount?.id || profile.accountId,
      learnerEkycSubjectHash: user?.ekycSubjectHash,
      tutorEkycSubjectHash: tutorAccount?.ekycSubjectHash,
    });
    if (uidRes.conflict) {
      setConflictAlert('Bạn không thể tự đặt lịch học với chính tài khoản/định danh của mình.');
      return;
    }
    navigate?.('LearnerNewRequest', {
      tutorId: profile.id,
      offeringId: offering?.id || routeParams?.offeringId || null,
    });
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Hồ sơ gia sư"
          subtitle={profile.name}
          onBack={goBack}
          showThemeToggle
          rightSlot={
            <CoralButton
              label={isSaved ? 'Đã lưu' : 'Lưu'}
              variant={isSaved ? 'secondary' : 'outline'}
              size="sm"
              icon="bookmark"
              onPress={() => toggleSavedTutor?.(profile.id)}
            />
          }
        />
      }
      footer={<CoralButton label="Đặt lịch học ngay" icon="calendar-days" onPress={() => handleBookTutor()} />}
    >
      {conflictAlert ? (
        <LucianInlineAlert tone="danger" title="Không thể đặt lịch" message={conflictAlert} onDismiss={() => setConflictAlert('')} />
      ) : null}

      <CoralCard variant="coralTint" style={{ gap: spacing.md }}>
        <View style={styles.heroRow}>
          <CoralIcon3D name="tutor_profile" size={56} pedestal tone="coral" />
          <View style={styles.heroCol}>
            <Text style={[typography.pageTitle, { color: colors.inkPrimary }]}>{profile.name}</Text>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              {profile.university || profile.occupationProfile?.workplaceDisplay || profile.location}
            </Text>
            <View style={styles.badgeRow}>
              {isVerified ? <CoralBadge tone="lime" icon="shield-check" label="Đã xác minh eKYC" /> : null}
              {profile.rating ? <CoralBadge tone="sun" icon="star" label={`${profile.rating} sao`} /> : null}
              <CoralBadge tone="sky" label={`${formatVnd(profile.price || 180000)}/buổi`} />
            </View>
          </View>
        </View>

        {isVerified ? (
          <View style={styles.verifiedStrip}>
            <CoralIcon3D name="id_verified" size={28} confirmed />
            <Text style={[typography.caption, { color: colors.limeText, flex: 1, minWidth: 0 }]}>
              Giấy tờ định danh và học vấn đã được đối chiếu hợp lệ.
            </Text>
          </View>
        ) : null}
      </CoralCard>

      <CoralSectionHeader title="Giới thiệu & chuyên môn" />
      <CoralCard style={{ gap: spacing.sm }}>
        <Text style={[typography.body, { color: colors.inkPrimary }]}>
          {profile.intro || 'Gia sư đồng hành 1 kèm 1 bám sát năng lực thực tế của từng học viên.'}
        </Text>
        <View style={styles.badgeRow}>
          {(profile.subjects || []).map((subj) => (
            <CoralBadge key={subj} tone="coral" label={subj} />
          ))}
          {(profile.levels || []).map((lvl) => (
            <CoralBadge key={lvl} tone="neutral" label={lvl} />
          ))}
        </View>
      </CoralCard>

      {scheduleSummary ? (
        <>
          <CoralSectionHeader title="Khung giờ rảnh tiêu chuẩn" />
          <CoralCard variant="subtle">
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>{scheduleSummary}</Text>
          </CoralCard>
        </>
      ) : null}

      <CoralSectionHeader title={`Lớp mở nhận học viên (${offerings.length})`} />
      {offerings.length === 0 ? (
        <CoralCard variant="subtle">
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>
            Gia sư nhận dạy linh hoạt theo yêu cầu đặt lịch riêng. Bấm nút bên dưới để gửi đề xuất.
          </Text>
        </CoralCard>
      ) : (
        <View style={styles.listGap}>
          {offerings.map((item) => {
            const fee = Number(item.price ?? item.feePerSessionMinor ?? item.fee ?? profile.price ?? 180000);
            return (
              <CoralCard key={item.id} style={{ gap: spacing.sm }}>
                <View style={styles.offeringRow}>
                  <CoralIcon3D name={subjectToCoralIconName(item.subject)} size={38} pedestal tone="sky" />
                  <View style={styles.heroCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {item.title || item.classTitle || item.subject}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {item.scheduleSummary || `${item.level || ''} · ${item.format || 'Tại nhà'}`}
                    </Text>
                  </View>
                </View>
                <View style={styles.offeringFoot}>
                  <CoralBadge tone="coral" label={`${formatVnd(fee)}/buổi`} />
                  <CoralButton label="Chọn lớp này" size="sm" variant="secondary" onPress={() => handleBookTutor(item)} />
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  heroCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  verifiedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  listGap: {
    gap: spacing.sm,
  },
  offeringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  offeringFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
