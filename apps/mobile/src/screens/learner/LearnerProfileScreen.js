import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { SchoolTreePicker } from '../../components/coral/SchoolTreePicker';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  GENERAL_SCHOOL_GROUPS,
  findSchoolById,
  isK12GeneralStudentGrade,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const GRADES = [
  'Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5',
  'Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9', 'Lớp 10', 'Lớp 11', 'Lớp 12',
  'Đại học / Tự học',
];

/**
 * M17 — Learner / Parent Profile Screen (Editable Identity + K12 SchoolTreePicker + Quick Links).
 */
export default function LearnerProfileScreen({ navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user, updateProfile, logout } = useMobileAuth();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [address, setAddress] = useState(user?.address || '');
  const [accountType, setAccountType] = useState(user?.accountType === 'parent' ? 'parent' : 'learner');
  const [grade, setGrade] = useState(user?.studentProfile?.grade || 'Lớp 9');
  const [schoolId, setSchoolId] = useState(user?.studentProfile?.schoolId || '');
  const [notice, setNotice] = useState(null);

  const needSchool = accountType === 'learner' && isK12GeneralStudentGrade(grade);
  const resolvedSchool = useMemo(() => (schoolId ? findSchoolById(schoolId) : null), [schoolId]);

  const handleSave = () => {
    setNotice(null);
    if (needSchool && !schoolId) {
      setNotice({ tone: 'danger', msg: 'Vui lòng chọn trường phổ thông đang theo học.' });
      return;
    }
    const res = updateProfile?.({
      fullName,
      phone,
      address,
      accountType,
      studentProfile: {
        grade,
        schoolId: needSchool ? schoolId : null,
        schoolName: needSchool ? resolvedSchool?.schoolName || '' : '',
      },
    });
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'success', msg: 'Đã cập nhật hồ sơ cá nhân thành công.' });
  };

  return (
    <CoralScreen
      keyboardAware
      header={
        <CoralHeader
          title="Hồ sơ học viên"
          subtitle={accountType === 'parent' ? 'Tài khoản Phụ huynh' : 'Tài khoản Người học'}
          onBack={goBack}
          showThemeToggle
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      <CoralCard variant="coralTint" style={styles.heroRow}>
        <CoralIcon3D
          name={accountType === 'parent' ? 'parent_guardian' : 'learner_profile'}
          size={54}
          pedestal
          tone="coral"
        />
        <View style={styles.heroCol}>
          <Text style={[typography.title, { color: colors.inkPrimary }]}>{user?.fullName || 'Học viên'}</Text>
          <Text style={[typography.caption, { color: colors.inkSecondary }]}>{user?.email}</Text>
          <CoralBadge
            tone={user?.verified?.phone ? 'lime' : 'sun'}
            icon="shield-check"
            label={user?.verified?.phone ? 'Đã xác minh SĐT' : 'Chưa xác minh SĐT'}
          />
        </View>
      </CoralCard>

      <CoralSectionHeader title="Thông tin cơ bản" />
      <CoralCard style={{ gap: spacing.md }}>
        <View style={styles.typeRow}>
          {[
            { id: 'learner', label: 'Học viên (18+)' },
            { id: 'parent', label: 'Phụ huynh (18+)' },
          ].map((opt) => {
            const active = accountType === opt.id;
            return (
              <Pressable
                key={opt.id}
                onPress={() => setAccountType(opt.id)}
                style={[
                  styles.typeBtn,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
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

        <CoralInput label="Họ và tên" value={fullName} onChangeText={setFullName} required />
        <CoralInput label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" required />
        <CoralInput label="Địa chỉ / Khu vực mặc định" value={address} onChangeText={setAddress} required />

        {accountType === 'learner' ? (
          <>
            <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
              Khối lớp đang học
            </Text>
            <View style={styles.gradeWrap}>
              {GRADES.map((g) => {
                const active = grade === g;
                return (
                  <Pressable
                    key={g}
                    onPress={() => setGrade(g)}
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
            {needSchool ? (
              <SchoolTreePicker
                label="Trường phổ thông (chống trùng trường gia sư)"
                allowedGroups={GENERAL_SCHOOL_GROUPS}
                value={schoolId}
                onChange={setSchoolId}
              />
            ) : null}
          </>
        ) : null}

        <CoralButton label="Lưu thay đổi hồ sơ" icon="check-circle" onPress={handleSave} />
      </CoralCard>

      <CoralSectionHeader title="Tiện ích & Hỗ trợ" />
      <View style={{ gap: spacing.sm }}>
        <CoralButton label="Bảo mật tài khoản" variant="outline" icon="shield-check" onPress={() => navigate?.('AccountSecurity')} />
        <CoralButton label="Quỹ Khuyến Học" variant="outline" icon="star" onPress={() => navigate?.('CharityFund')} />
        <CoralButton label="Chính sách & Điều khoản" variant="outline" icon="file-text" onPress={() => navigate?.('LegalPolicies')} />
        <CoralButton label="Khiếu nại & Trung tâm trợ giúp" variant="outline" icon="help-circle" onPress={() => navigate?.('UserAppeals')} />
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
  typeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  typeBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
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
});
