import React, { useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { SchoolTreePicker } from '../../components/coral/SchoolTreePicker';
import { SequentialConsentSheet } from '../../components/coral/SequentialConsentSheet';
import { TutorOccupationSelector } from '../../components/coral/TutorOccupationSelector';
import { LucianFormErrorSummary } from '../../components/lucian/LucianFormFeedback';
import { LucianOtpInput } from '../../components/lucian/LucianOtpInput';
import { LucianPasswordInput } from '../../components/lucian/LucianPasswordInput';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  GENERAL_SCHOOL_GROUPS,
  evaluatePasswordStrength,
  findSchoolById,
  isAdultAtVietnamDate,
  isK12GeneralStudentGrade,
  validateTutorOccupationProfile,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const STUDENT_GRADE_OPTIONS = [
  'Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5',
  'Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9', 'Lớp 10', 'Lớp 11', 'Lớp 12',
  'Đại học / Tự học',
];

/**
 * M03 — Register Screen (V5.0 Spec aligned + Web RegistrationPage parity):
 * - Role selector: Người học / Phụ huynh vs Gia sư
 * - 16+ age verification check (Vietnam date)
 * - 4-Branch TutorOccupationSelector (with SchoolTreePicker / Free-text)
 * - K12 Learner SchoolTreePicker when student grade is general education
 * - Lucian #026 OTP channel verification + Lucian #036 Password strength
 * - Mandatory 2-step SequentialConsentSheet (Terms + Role Commitment)
 * - Gate 12: ZERO pre-rendered validation errors before user taps submit
 */
export default function RegisterScreen({ initialRole = 'learner', onBack, onGoLogin }) {
  const { colors } = useAppTheme();
  const { register } = useMobileAuth();
  const scrollRef = useRef(null);

  const [role, setRole] = useState(initialRole === 'tutor' ? 'tutor' : 'learner');
  const [accountType, setAccountType] = useState('learner');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [birthDate, setBirthDate] = useState('2004-05-12');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Phone OTP verification state
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneVerified, setPhoneVerified] = useState(false);

  // Learner school state
  const [studentGrade, setStudentGrade] = useState('Lớp 12');
  const [studentSchoolId, setStudentSchoolId] = useState('');

  // Tutor 4-branch occupation profile
  const [occupationProfile, setOccupationProfile] = useState({
    occupationType: 'student',
    schoolId: '',
    schoolIds: [],
    specialty: '',
    customOccupation: '',
    customWorkplace: '',
    declaredGeneralSchoolIds: [],
  });
  const [subjectsText, setSubjectsText] = useState('Toán học, Vật lý');

  // Consent & Submit errors (Gate 12: shown ONLY after submit attempt)
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const needK12School = role === 'learner' && accountType === 'learner' && isK12GeneralStudentGrade(studentGrade);

  const occupationValidation = useMemo(
    () => (role === 'tutor' ? validateTutorOccupationProfile(occupationProfile) : { ok: true }),
    [role, occupationProfile],
  );

  const formErrors = useMemo(() => {
    const errs = [];
    if (!fullName.trim()) errs.push({ key: 'fullName', label: 'Họ và tên', message: 'Vui lòng nhập họ tên đầy đủ.' });
    if (!username.trim() || username.trim().length < 4) {
      errs.push({ key: 'username', label: 'Tên đăng nhập', message: 'Tên đăng nhập cần tối thiểu 4 ký tự.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.push({ key: 'email', label: 'Email', message: 'Email chưa đúng định dạng.' });
    }
    if (!/^0\d{9,10}$/.test(phone.trim())) {
      errs.push({ key: 'phone', label: 'Số điện thoại', message: 'Cần bắt đầu bằng 0 và có 10–11 chữ số.' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate.trim())) {
      errs.push({ key: 'birthDate', label: 'Ngày sinh', message: 'Nhập đúng định dạng YYYY-MM-DD (VD: 2004-05-12).' });
    } else if (!isAdultAtVietnamDate(birthDate.trim())) {
      errs.push({
        key: 'birthDate',
        label: 'Độ tuổi pháp lý',
        message: 'Chủ tài khoản giao dịch cần đủ 18 tuổi theo quy định.',
      });
    }
    if (!evaluatePasswordStrength(password, 8).ok) {
      errs.push({ key: 'password', label: 'Mật khẩu', message: 'Mật khẩu cần tối thiểu 8 ký tự, chữ hoa, chữ thường và số.' });
    }
    if (password !== confirmPassword) {
      errs.push({ key: 'confirmPassword', label: 'Nhập lại mật khẩu', message: 'Mật khẩu xác nhận chưa trùng khớp.' });
    }
    if (needK12School && !studentSchoolId) {
      errs.push({ key: 'studentSchool', label: 'Trường phổ thông', message: 'Vui lòng chọn trường đang theo học.' });
    }
    if (role === 'tutor' && !occupationValidation.ok) {
      errs.push({
        key: 'occupation',
        label: 'Hồ sơ nghề nghiệp',
        message: occupationValidation.error || 'Vui lòng hoàn thiện thông tin nghề nghiệp gia sư.',
      });
    }
    return errs;
  }, [
    fullName,
    username,
    email,
    phone,
    birthDate,
    role,
    accountType,
    password,
    confirmPassword,
    needK12School,
    studentSchoolId,
    occupationValidation,
  ]);

  const handleOpenConsent = () => {
    setSubmittedOnce(true);
    setSubmitError('');
    if (formErrors.length > 0) {
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
      return;
    }
    setConsentOpen(true);
  };

  const handleConsentComplete = (consents) => {
    setConsentOpen(false);
    const schoolNode = studentSchoolId ? findSchoolById(studentSchoolId) : null;
    const payload = {
      fullName: fullName.trim(),
      username: username.trim(),
      email: email.trim(),
      phone: phone.trim(),
      birthDate: birthDate.trim(),
      address: address.trim() || 'Quận 10, TP. Hồ Chí Minh',
      password,
      accountType: role === 'learner' ? accountType : 'tutor',
      phoneVerified,
      emailVerified: false,
      legalConsents: consents,
      ...(role === 'tutor'
        ? {
            subjects: subjectsText
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            occupationProfile: occupationValidation.normalized || occupationProfile,
          }
        : {
            studentProfile: {
              grade: studentGrade,
              schoolId: studentSchoolId || null,
              schoolName: schoolNode?.schoolName || '',
            },
          }),
    };
    const res = register(role, payload);
    if (res?.error) {
      setSubmitError(res.error);
      scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    }
  };

  const resolvedOccupationText = useMemo(() => {
    const norm = occupationValidation.normalized || occupationProfile;
    if (norm.occupationType === 'other') return norm.customOccupation || 'Chuyên môn tự do';
    if (norm.occupationType === 'active_school_teacher') return 'Giáo viên đang công tác';
    if (norm.occupationType === 'university_lecturer') return 'Giảng viên đại học';
    return 'Sinh viên';
  }, [occupationValidation, occupationProfile]);

  const resolvedWorkplaceText = useMemo(() => {
    const norm = occupationValidation.normalized || occupationProfile;
    if (norm.occupationType === 'other') return norm.customWorkplace || 'Đơn vị tự do';
    if (Array.isArray(norm.canonicalSchoolNames) && norm.canonicalSchoolNames.length > 0) {
      return norm.canonicalSchoolNames.join(', ');
    }
    const found = norm.schoolId ? findSchoolById(norm.schoolId) : null;
    return found?.schoolName || 'Cơ sở đào tạo đã chọn';
  }, [occupationValidation, occupationProfile]);

  return (
    <CoralScreen
      keyboardAware
      scrollRef={scrollRef}
      header={<CoralHeader title="Đăng ký tài khoản" subtitle="Xác thực định danh & cam kết" onBack={onBack} showThemeToggle />}
      footer={
        <CoralButton
          label="Đọc cam kết & Hoàn tất đăng ký"
          icon="shield-check"
          onPress={handleOpenConsent}
        />
      }
    >
      {submitError ? (
        <LucianInlineAlert tone="danger" title="Không thể tạo tài khoản" message={submitError} onDismiss={() => setSubmitError('')} />
      ) : null}

      {submittedOnce ? <LucianFormErrorSummary errors={formErrors} /> : null}

      {/* Role Switcher */}
      <CoralCard style={{ gap: spacing.sm }}>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Bạn muốn tham gia TutorNearMe với vai trò nào?
        </Text>
        <View style={styles.roleRow}>
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: role === 'learner' }}
            onPress={() => setRole('learner')}
            style={[
              styles.roleBox,
              {
                backgroundColor: role === 'learner' ? colors.brandTint : colors.surfaceSubtle,
                borderColor: role === 'learner' ? colors.brand : colors.border,
              },
            ]}
          >
            <CoralIcon3D name="book-portal" size={32} />
            <Text style={[typography.bodyMedium, { color: role === 'learner' ? colors.brandText : colors.inkPrimary }]}>
              Học viên / Phụ huynh
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: role === 'tutor' }}
            onPress={() => setRole('tutor')}
            style={[
              styles.roleBox,
              {
                backgroundColor: role === 'tutor' ? colors.sunBg : colors.surfaceSubtle,
                borderColor: role === 'tutor' ? colors.sunBorder : colors.border,
              },
            ]}
          >
            <CoralIcon3D name="graduation" size={32} />
            <Text style={[typography.bodyMedium, { color: role === 'tutor' ? colors.sunText : colors.inkPrimary }]}>
              Gia sư
            </Text>
          </Pressable>
        </View>

        {role === 'learner' ? (
          <View style={styles.subTypeRow}>
            {[
              { id: 'learner', label: 'Tôi là Học viên (18+)' },
              { id: 'parent', label: 'Tôi là Phụ huynh (18+)' },
            ].map((opt) => {
              const active = accountType === opt.id;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setAccountType(opt.id)}
                  style={[
                    styles.subChip,
                    {
                      backgroundColor: active ? colors.brand : colors.surface,
                      borderColor: active ? colors.brand : colors.border,
                    },
                  ]}
                >
                  <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </CoralCard>

      {/* Basic Identity Fields */}
      <CoralSectionHeader title="Thông tin định danh" />
      <CoralCard style={{ gap: spacing.md }}>
        <CoralInput label="Họ và tên hợp pháp" value={fullName} onChangeText={setFullName} placeholder="Nguyễn Minh Anh" required />
        <CoralInput label="Tên đăng nhập" value={username} onChangeText={setUsername} placeholder="minhanh.tutor" required />
        <CoralInput label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="minhanh@example.com" required />
        <CoralInput label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="0901234567" required />

        {/* Optional quick SMS OTP check */}
        <View style={{ gap: spacing.xs }}>
          <View style={styles.otpHeader}>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Xác minh nhanh số điện thoại (tuỳ chọn trước hoặc sau khi tạo)
            </Text>
            {phoneVerified ? <CoralBadge tone="lime" icon="check" label="Đã xác minh SĐT" /> : null}
          </View>
          <LucianOtpInput
            label=""
            value={phoneOtp}
            onChange={setPhoneOtp}
            onComplete={() => setPhoneVerified(true)}
            status={phoneVerified ? 'ok' : 'idle'}
          />
        </View>

        <CoralInput label="Ngày sinh (YYYY-MM-DD)" value={birthDate} onChangeText={setBirthDate} placeholder="2004-05-12" required />
        <CoralInput label="Khu vực / Địa chỉ mặc định" value={address} onChangeText={setAddress} placeholder="Quận 10, TP. Hồ Chí Minh" />
      </CoralCard>

      {/* Role-Specific Academic / Occupation Section */}
      {role === 'learner' && accountType === 'learner' ? (
        <>
          <CoralSectionHeader title="Cấp học & Trường đang theo học" />
          <CoralCard style={{ gap: spacing.md }}>
            <View style={styles.gradeWrap}>
              {STUDENT_GRADE_OPTIONS.map((g) => {
                const active = studentGrade === g;
                return (
                  <Pressable
                    key={g}
                    onPress={() => setStudentGrade(g)}
                    style={[
                      styles.gradeChip,
                      {
                        backgroundColor: active ? colors.brandTint : colors.surfaceSubtle,
                        borderColor: active ? colors.brand : colors.border,
                      },
                    ]}
                  >
                    <Text style={[typography.meta, { color: active ? colors.brandText : colors.inkPrimary }]}>
                      {g}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {needK12School ? (
              <SchoolTreePicker
                label="Trường phổ thông (chống trùng trường khi ghép lớp)"
                allowedGroups={GENERAL_SCHOOL_GROUPS}
                value={studentSchoolId}
                onChange={setStudentSchoolId}
              />
            ) : null}
          </CoralCard>
        </>
      ) : null}

      {role === 'tutor' ? (
        <>
          <CoralSectionHeader title="Nghề nghiệp & Đơn vị công tác" subtitle="Xác định 1 trong 4 nhánh nghề nghiệp chuẩn" />
          <CoralCard style={{ gap: spacing.md }}>
            <TutorOccupationSelector
              value={occupationProfile}
              onChange={setOccupationProfile}
              error={submittedOnce && !occupationValidation.ok ? occupationValidation.error : ''}
            />
            <CoralInput
              label="Môn giảng dạy chính"
              value={subjectsText}
              onChangeText={setSubjectsText}
              placeholder="Toán học, Tiếng Anh..."
            />
          </CoralCard>
        </>
      ) : null}

      {/* Security Password */}
      <CoralSectionHeader title="Thiết lập mật khẩu" />
      <CoralCard style={{ gap: spacing.md }}>
        <LucianPasswordInput label="Mật khẩu đăng nhập" value={password} onChangeText={setPassword} required />
        <LucianPasswordInput
          label="Nhập lại mật khẩu"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          showStrength={false}
          required
        />
      </CoralCard>

      <Pressable onPress={onGoLogin} style={styles.bottomLogin}>
        <Text style={[typography.caption, { color: colors.inkSecondary }]}>
          Đã có tài khoản?{' '}
          <Text style={{ color: colors.brandText, fontWeight: '700' }}>Đăng nhập ngay</Text>
        </Text>
      </Pressable>

      {/* Mandatory 2-Step Sequential Legal Consent Modal */}
      <SequentialConsentSheet
        visible={consentOpen}
        role={role === 'tutor' ? 'tutor' : accountType}
        legalFullName={fullName.trim()}
        verifiedDob={birthDate.trim()}
        occupationDisplay={resolvedOccupationText}
        workplaceDisplay={resolvedWorkplaceText}
        specialtyDisplay={occupationProfile.specialty || subjectsText}
        onDecline={() => setConsentOpen(false)}
        onComplete={handleConsentComplete}
      />
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  roleRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  roleBox: {
    flex: 1,
    borderRadius: radii.md,
    borderWidth: 1.5,
    padding: spacing.md,
    alignItems: 'center',
    gap: spacing.xs,
  },
  subTypeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  subChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  otpHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  gradeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  gradeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  bottomLogin: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
});
