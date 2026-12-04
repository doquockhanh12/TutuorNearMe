import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { TutorOccupationSelector } from '../../components/coral/TutorOccupationSelector';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  SCHOOL_CATALOG_NODES,
  normalizeSessionMinutes,
  validateTutorOccupationProfile,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

function resolveDefaultOccupation(user, tutorProfile) {
  if (user?.occupationProfile?.occupationType) {
    return user.occupationProfile;
  }
  const uniText = String(tutorProfile?.university || '').toLowerCase();
  const matchedNode = (SCHOOL_CATALOG_NODES || []).find((node) => {
    const label = String(node.schoolName || node.name || '').toLowerCase();
    const aliases = (node.aliases || []).map((a) => String(a).toLowerCase());
    return (
      (uniText.includes('ngoại thương') && (label.includes('ngoại thương') || aliases.includes('ftu'))) ||
      (uniText && label && label.includes(uniText))
    );
  });
  if (matchedNode) {
    return {
      occupationType: 'student',
      schoolId: matchedNode.schoolId || matchedNode.id,
      schoolIds: [matchedNode.schoolId || matchedNode.id],
      specialty: tutorProfile?.subjects || 'Gia sư 1 kèm 1',
      customOccupation: '',
      customWorkplace: '',
      declaredGeneralSchoolIds: [],
    };
  }
  return {
    occupationType: 'other',
    schoolId: '',
    schoolIds: [],
    specialty: tutorProfile?.subjects || '',
    customOccupation: 'Gia sư 1 kèm 1',
    customWorkplace: tutorProfile?.university || tutorProfile?.area || 'TP.HCM',
    declaredGeneralSchoolIds: [],
  };
}

/**
 * M28 — Tutor Profile & 4-Branch Occupation Settings Screen.
 */
export default function TutorProfileScreen({ navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user, updateProfile, logout } = useMobileAuth();
  const [tutorProfile, saveTutorProfile] = useTutorProfile();

  const [name, setName] = useState(tutorProfile?.name || user?.fullName || '');
  const [subjects, setSubjects] = useState(tutorProfile?.subjects || '');
  const [levels, setLevels] = useState(
    Array.isArray(tutorProfile?.levels) ? tutorProfile.levels.join(', ') : tutorProfile?.levels || 'THCS, THPT',
  );
  const [area, setArea] = useState(tutorProfile?.area || tutorProfile?.location || user?.address || '');
  const [fee, setFee] = useState(String(tutorProfile?.price ?? tutorProfile?.fee ?? '200000'));
  const [sessionMinutes, setSessionMinutes] = useState(normalizeSessionMinutes(tutorProfile?.sessionMinutes || 90));
  const [bio, setBio] = useState(tutorProfile?.bio || '');
  const [occupationProfile, setOccupationProfile] = useState(() => resolveDefaultOccupation(user, tutorProfile));
  const [notice, setNotice] = useState(null);

  const occValidation = useMemo(
    () => validateTutorOccupationProfile(occupationProfile),
    [occupationProfile],
  );

  const handleSave = () => {
    setNotice(null);
    if (!name.trim() || !subjects.trim() || !area.trim()) {
      setNotice({ tone: 'danger', msg: 'Vui lòng điền đầy đủ Họ tên, Môn dạy và Khu vực.' });
      return;
    }
    const feeVal = Number(String(fee).replace(/[^\d]/g, ''));
    if (!Number.isFinite(feeVal) || feeVal < 50000) {
      setNotice({ tone: 'danger', msg: 'Học phí tham chiếu tối thiểu 50.000 đ/buổi.' });
      return;
    }
    if (!occValidation.ok) {
      setNotice({ tone: 'danger', msg: occValidation.error || 'Vui lòng hoàn thiện thông tin nghề nghiệp gia sư.' });
      return;
    }
    const norm = occValidation.normalized || occupationProfile;
    const parsedLevels = String(levels || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    saveTutorProfile?.({
      name: name.trim(),
      subjects: subjects.trim(),
      levels: parsedLevels.length ? parsedLevels : ['THCS', 'THPT'],
      area: area.trim(),
      location: area.trim(),
      price: feeVal,
      fee: feeVal,
      sessionMinutes,
      bio: bio.trim(),
    });
    updateProfile?.({
      fullName: name.trim(),
      address: area.trim(),
      occupationProfile: norm,
    });
    setNotice({ tone: 'success', msg: 'Đã cập nhật hồ sơ gia sư và thông tin nghề nghiệp chuẩn.' });
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Hồ sơ gia sư" subtitle={tutorProfile?.name || user?.fullName} onBack={goBack} showThemeToggle />}
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="sunTint" style={styles.heroRow}>
        <CoralIcon3D name="tutor_profile" size={54} pedestal tone="sun" />
        <View style={styles.heroCol}>
          <Text style={[typography.title, { color: colors.inkPrimary }]}>{tutorProfile?.name || user?.fullName}</Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>{user?.email}</Text>
          <CoralBadge
            tone={tutorProfile?.verified ? 'lime' : 'sun'}
            icon="shield-check"
            label={tutorProfile?.verified ? 'Đã xác minh eKYC' : 'Chưa xác minh eKYC'}
          />
        </View>
      </CoralCard>

      <CoralButton
        label={tutorProfile?.verified ? 'Xem trạng thái eKYC CCCD & Khuôn mặt' : 'Xác minh eKYC ngay'}
        variant={tutorProfile?.verified ? 'outline' : 'sun'}
        icon="scan-line"
        onPress={() => navigate?.('NativeEkyc')}
      />

      <CoralSectionHeader title="Thông tin giảng dạy" />
      <CoralCard style={{ gap: spacing.md }}>
        <CoralInput label="Họ và tên hiển thị" value={name} onChangeText={setName} required />
        <CoralInput label="Môn giảng dạy (cách nhau dấu phẩy)" value={subjects} onChangeText={setSubjects} required />
        <CoralInput label="Khối lớp nhận dạy" value={levels} onChangeText={setLevels} placeholder="VD: THCS, THPT, IELTS" />
        <CoralInput label="Khu vực giảng dạy" value={area} onChangeText={setArea} required />
        <CoralInput label="Học phí tham chiếu / buổi (VNĐ)" value={fee} onChangeText={setFee} keyboardType="numeric" required />

        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Thời lượng chuẩn mỗi buổi
        </Text>
        <View style={styles.durationRow}>
          {[45, 60, 90, 120].map((mins) => {
            const active = sessionMinutes === mins;
            return (
              <Pressable
                key={mins}
                onPress={() => setSessionMinutes(mins)}
                style={[
                  styles.durationBtn,
                  {
                    backgroundColor: active ? colors.sunBg : colors.surfaceSubtle,
                    borderColor: active ? colors.sunBorder : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.sunText : colors.inkPrimary }]}>{mins}p</Text>
              </Pressable>
            );
          })}
        </View>

        <CoralInput label="Giới thiệu kinh nghiệm" value={bio} onChangeText={setBio} multiline />
      </CoralCard>

      <CoralSectionHeader title="Nghề nghiệp & Cơ sở đào tạo / công tác" />
      <CoralCard style={{ gap: spacing.md }}>
        <TutorOccupationSelector value={occupationProfile} onChange={setOccupationProfile} />
        <CoralButton label="Lưu thay đổi hồ sơ" icon="check-circle" onPress={handleSave} />
      </CoralCard>

      <CoralSectionHeader title="Tài khoản & Chính sách" />
      <View style={{ gap: spacing.sm }}>
        <CoralButton label="Tutor Rewards V2.0" variant="outline" icon="award" onPress={() => navigate?.('TutorRewards')} />
        <CoralButton label="Bảo mật tài khoản" variant="outline" icon="shield-check" onPress={() => navigate?.('AccountSecurity')} />
        <CoralButton label="Quỹ Từ Thiện" variant="outline" icon="star" onPress={() => navigate?.('CharityFund')} />
        <CoralButton label="Chính sách & Điều khoản" variant="outline" icon="file-text" onPress={() => navigate?.('LegalPolicies')} />
        <CoralButton label="Khiếu nại & Trợ giúp" variant="outline" icon="help-circle" onPress={() => navigate?.('UserAppeals')} />
        <CoralButton label="Đăng xuất" variant="danger" icon="log-out" onPress={logout} />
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
    gap: 4,
    alignItems: 'flex-start',
  },
  durationRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  durationBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
