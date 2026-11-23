import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  AppInput,
  BadgePill,
  FilterChip,
  ScreenShell,
  SectionHeader,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const DURATION_CHOICES = [45, 90, 120];
const LEVEL_CHOICES = ['Tiểu học', 'THCS', 'THPT', 'IELTS / Giao tiếp'];

export default function TutorProfileScreen({
  navigate,
  goBack,
  openSwitcher,
}) {
  const { colors } = useAppTheme();
  const { user, logout } = useMobileAuth();
  const { tutorOfferings = [], tutorId, saveTutorVerificationDocuments } = useMobileDomain();
  const [tutorProfile, saveTutorProfile] = useTutorProfile();

  const [name, setName] = useState(tutorProfile.name || user?.fullName || '');
  const [subjects, setSubjects] = useState(tutorProfile.subjects || 'Toán, Tiếng Anh');
  const [levels, setLevels] = useState(tutorProfile.levels || ['THCS', 'THPT']);
  const [area, setArea] = useState(tutorProfile.area || 'Quận 3, TP.HCM');
  const [fee, setFee] = useState(String(tutorProfile.fee || '220000'));
  const [sessionMinutes, setSessionMinutes] = useState(tutorProfile.sessionMinutes || 90);
  const [bio, setBio] = useState(tutorProfile.bio || '');
  const [banner, setBanner] = useState('');

  const myOfferings = useMemo(
    () =>
      tutorOfferings.filter(
        (o) => o.tutorId === tutorId || o.accountId === user?.id,
      ),
    [tutorOfferings, tutorId, user?.id],
  );

  const isEkycVerified =
    tutorProfile.identityVerificationStatus === 'verified' || tutorProfile.verified;

  const toggleLevel = (lvl) => {
    setLevels((prev) =>
      prev.includes(lvl) ? prev.filter((item) => item !== lvl) : [...prev, lvl],
    );
  };

  const handleSave = () => {
    saveTutorProfile({
      name: name.trim(),
      subjects,
      levels,
      area,
      fee: Number(fee.replace(/\D/g, '') || 200000),
      sessionMinutes,
      bio,
    });
    setBanner('Đã lưu hồ sơ giảng dạy Gia sư.');
  };

  const handleUploadSampleDoc = () => {
    const res = saveTutorVerificationDocuments([
      ...(tutorProfile.verificationDocuments || []),
      {
        id: `doc-${Date.now()}`,
        title: 'Thẻ Sinh viên / Bằng Tốt nghiệp ĐH',
        status: 'submitted',
        uploadedAt: new Date().toISOString(),
      },
    ]);
    if (!res?.error) {
      setBanner('Đã cập nhật chứng chỉ giảng dạy lên hồ sơ gia sư.');
    }
  };

  return (
    <ScreenShell
      keyboardAware
      header={
        <TopAppBar
          title="Hồ sơ Gia sư"
          subtitle="Định danh, chứng chỉ & xem trước"
          onBack={goBack}
          onOpenSwitcher={openSwitcher}
        />
      }
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      {/* Verification & Native eKYC Status */}
      <SurfaceCard accentRule ruleColor={isEkycVerified ? colors.accent : colors.warning}>
        <View style={styles.rowBetween}>
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
            {tutorProfile.name || user?.fullName}
          </Text>
          <BadgePill
            label={isEkycVerified ? 'Đã eKYC hợp lệ' : 'Chưa eKYC'}
            icon={isEkycVerified ? 'shield-check' : 'scan-line'}
            tone={isEkycVerified ? 'success' : 'warning'}
          />
        </View>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Hồ sơ minh bạch với quy trình 5 bước quét CCCD, chip NFC và khuôn mặt trên di động.
        </Text>
        <AppButton
          label={isEkycVerified ? 'Kiểm tra / Chẩn đoán eKYC' : 'Thực hiện eKYC ngay'}
          variant={isEkycVerified ? 'secondary' : 'primary'}
          icon="scan-line"
          onPress={() => navigate('NativeEkyc')}
        />
      </SurfaceCard>

      {/* Public Page Preview by exact offeringId */}
      <SurfaceCard>
        <SectionHeader title={`Xem trước trang công khai (${myOfferings.length} lớp)`} />
        {myOfferings.length === 0 ? (
          <AppButton
            label="Tạo gói lớp mở đầu tiên"
            icon="plus"
            onPress={() => navigate('TutorPostClass')}
          />
        ) : (
          <View style={styles.stackGap}>
            {myOfferings.map((o) => (
              <AppButton
                key={o.id}
                label={`Xem trước: ${o.title} (${formatVnd(o.feePerSessionMinor ?? o.price)})`}
                variant="secondary"
                icon="eye"
                onPress={() =>
                  navigate('TutorPublicProfile', {
                    offeringId: o.id,
                    tutorId: o.tutorId,
                    previewOnly: true,
                  })
                }
              />
            ))}
          </View>
        )}
      </SurfaceCard>

      {/* Profile Editor */}
      <SurfaceCard>
        <SectionHeader title="Chỉnh sửa thông tin gia sư" />
        <AppInput label="Họ và tên hiển thị" value={name} onChangeText={setName} />
        <AppInput label="Môn giảng dạy" value={subjects} onChangeText={setSubjects} />
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>Cấp lớp phụ trách</Text>
        <View style={styles.chipWrap}>
          {LEVEL_CHOICES.map((lvl) => (
            <FilterChip
              key={lvl}
              label={lvl}
              selected={levels.includes(lvl)}
              onPress={() => toggleLevel(lvl)}
            />
          ))}
        </View>
        <AppInput label="Khu vực giảng dạy" value={area} onChangeText={setArea} />
        <AppInput label="Học phí tham khảo (VNĐ/buổi)" value={fee} onChangeText={setFee} keyboardType="numeric" />
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>Thời lượng chuẩn mỗi buổi</Text>
        <View style={styles.chipWrap}>
          {DURATION_CHOICES.map((m) => (
            <FilterChip
              key={m}
              label={`${m} phút`}
              selected={sessionMinutes === m}
              onPress={() => setSessionMinutes(m)}
            />
          ))}
        </View>
        <AppInput
          label="Giới thiệu & Phương pháp dạy"
          value={bio}
          onChangeText={setBio}
          multiline
        />
        <AppButton label="Lưu hồ sơ giảng dạy" onPress={handleSave} />
      </SurfaceCard>

      {/* Teaching Documents */}
      <SurfaceCard>
        <SectionHeader title={`Chứng chỉ & Thẻ sinh viên (${(tutorProfile.verificationDocuments || []).length})`} />
        <AppButton
          label="Nộp bổ sung Thẻ Sinh viên / Bằng ĐH"
          variant="secondary"
          icon="upload"
          onPress={handleUploadSampleDoc}
        />
      </SurfaceCard>

      {/* Governance & Switcher */}
      <SurfaceCard>
        <View style={styles.stackGap}>
          <AppButton
            label="Khiếu nại & Kháng cáo"
            variant="secondary"
            icon="scale"
            onPress={() => navigate('UserAppeals')}
          />
          <AppButton
            label="Trung tâm Trợ giúp & Chính sách"
            variant="secondary"
            icon="help-circle"
            onPress={() => navigate('HelpCenter')}
          />
          <AppButton
            label="Chuyển tài khoản / Giao diện"
            variant="secondary"
            icon="repeat"
            onPress={openSwitcher}
          />
          <AppButton label="Đăng xuất" variant="danger" icon="log-out" onPress={logout} />
        </View>
      </SurfaceCard>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  stackGap: {
    gap: spacing.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
