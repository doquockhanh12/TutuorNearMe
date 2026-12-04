import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { canonicalPostClassCatalog, evaluatePrimaryCurriculumGuard } from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const FORMATS = ['Tại nhà', 'Online'];
const GRADES = ['Lớp 4', 'Lớp 6', 'Lớp 8', 'Lớp 9', 'Lớp 10', 'Lớp 12', 'Năng khiếu'];

/**
 * M11 — Learner Post Class Request Screen (Public class listing waiting for Tutor Proposals).
 */
export default function LearnerPostClassScreen({ navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { postClass } = useMobileDomain();

  const subjectChoices = useMemo(() => {
    const raw = canonicalPostClassCatalog?.subjects || ['Toán', 'Tiếng Anh', 'Vật lý', 'Hóa học', 'Ngữ văn', 'Piano'];
    return raw.map((s) => (typeof s === 'string' ? s : s?.name || s?.label || '')).filter(Boolean);
  }, []);

  const [subject, setSubject] = useState(subjectChoices[0] || 'Toán');
  const [grade, setGrade] = useState('Lớp 9');
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState('Tại nhà');
  const [area, setArea] = useState(user?.address || 'Quận 10, TP.HCM');
  const [feeInput, setFeeInput] = useState('220000');
  const [scheduleText, setScheduleText] = useState('Thứ 2, Thứ 4 (18:30–20:00)');
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handlePublish = () => {
    setErrorMsg('');
    const feeVal = Number(String(feeInput).replace(/[^\d]/g, ''));
    if (!subject.trim()) {
      setErrorMsg('Vui lòng chọn môn học.');
      return;
    }
    if (!Number.isFinite(feeVal) || feeVal < 50000) {
      setErrorMsg('Học phí đề xuất mỗi buổi tối thiểu 50.000 đ.');
      return;
    }
    const guard = evaluatePrimaryCurriculumGuard({
      subjectName: subject.trim(),
      grades: [grade],
    });
    if (guard.blocked) {
      setErrorMsg(
        'Không thể đăng tìm dạy thêm các môn phổ thông cho học sinh Tiểu học (Lớp 1–5). Vui lòng chọn khối THCS/THPT hoặc môn Năng khiếu.',
      );
      return;
    }

    const res = postClass?.({
      subject: subject.trim(),
      grade,
      format: format === 'Online' ? 'online' : 'offline',
      location: area.trim() || 'TP.HCM',
      districtLabel: area.trim() || 'TP.HCM',
      address: area.trim() || 'TP.HCM',
      budgetMode: 'fixed',
      budgetAmount: feeVal,
      feePerSessionMinor: String(feeVal),
      scheduleDesc: scheduleText.trim() || 'Thương lượng',
      learningGoal: description.trim() || (title.trim() ? title.trim() : `Tìm gia sư ${subject.trim()} ${grade}`),
    });
    if (res?.error) {
      setErrorMsg(res.error);
      return;
    }
    navigate?.('LearnerRequests', { tab: 'posts' });
  };

  return (
    <CoralScreen
      keyboardAware
      header={<CoralHeader title="Đăng tìm gia sư" subtitle="Gia sư phù hợp sẽ gửi đề xuất" onBack={goBack} showThemeToggle />}
      footer={<CoralButton label="Đăng bài tìm gia sư" icon="plus" onPress={handlePublish} />}
    >
      {errorMsg ? (
        <LucianInlineAlert tone="danger" title="Kiểm tra lại bài đăng" message={errorMsg} onDismiss={() => setErrorMsg('')} />
      ) : null}

      <CoralCard style={{ gap: spacing.md }}>
        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Chọn môn học
        </Text>
        <View style={styles.chipWrap}>
          {subjectChoices.slice(0, 8).map((s) => {
            const active = subject === s;
            return (
              <Pressable
                key={s}
                onPress={() => setSubject(s)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>
                  {s}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Khối lớp
        </Text>
        <View style={styles.chipWrap}>
          {GRADES.map((g) => {
            const active = grade === g;
            return (
              <Pressable
                key={g}
                onPress={() => setGrade(g)}
                style={[
                  styles.chip,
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

        <CoralInput
          label="Tiêu đề lớp (tuỳ chọn)"
          value={title}
          onChangeText={setTitle}
          placeholder={`VD: Tìm gia sư ${subject} ${grade} ôn thi`}
        />

        <View style={styles.formatRow}>
          {FORMATS.map((fmt) => {
            const active = format === fmt;
            return (
              <Pressable
                key={fmt}
                onPress={() => setFormat(fmt)}
                style={[
                  styles.formatBtn,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>
                  {fmt}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <CoralInput label="Học phí dự kiến mỗi buổi (VNĐ)" value={feeInput} onChangeText={setFeeInput} keyboardType="numeric" required />
        <CoralInput label="Khu vực học" value={area} onChangeText={setArea} required />
        <CoralInput label="Lịch học mong muốn" value={scheduleText} onChangeText={setScheduleText} required />
        <CoralInput
          label="Yêu cầu thêm cho gia sư"
          value={description}
          onChangeText={setDescription}
          placeholder="Mục tiêu điểm số, phong cách giảng dạy..."
          multiline
        />
      </CoralCard>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
  formatRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  formatBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
