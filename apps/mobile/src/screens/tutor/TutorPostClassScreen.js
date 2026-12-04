import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralCard, CoralHeader, CoralScreen, CoralSectionHeader } from '../../components/coral/CoralLayout';
import { CoralWeeklyTimeline } from '../../components/coral/CoralWeeklyTimeline';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import {
  canonicalPostClassCatalog,
  evaluatePrimaryCurriculumGuard,
  normalizeSessionMinutes,
  timeLabel,
} from '../../shared/webSsotBridge';
import { useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const FORMATS = ['Tại nhà', 'Online'];
const DAY_LABELS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

/**
 * M20 — Tutor Create / Edit Class Offering Screen.
 * Enforces Primary Curriculum Guard, SSOT catalog choices, canonical online format token,
 * and structured weekly slots -> 4-week schedule summary.
 */
export default function TutorPostClassScreen({ routeParams = {}, navigate, goBack }) {
  const { colors } = useAppTheme();
  const [tutorProfile] = useTutorProfile();
  const { tutorOfferings = [], createOffering, updateOffering } = useMobileDomain();

  const editing = useMemo(
    () => (tutorOfferings || []).find((o) => o.id === routeParams?.offeringId) || null,
    [tutorOfferings, routeParams?.offeringId],
  );

  const subjectChoices = useMemo(() => {
    const academic = canonicalPostClassCatalog?.academicSubjects || [];
    const talent = canonicalPostClassCatalog?.talentSubjects || [];
    const merged = [...academic, ...talent];
    const source = merged.length
      ? merged
      : canonicalPostClassCatalog?.quickSubjectChips || ['Toán học', 'Tiếng Anh', 'Vật lý', 'Hóa học', 'Ngữ văn'];
    return source.map((s) => (typeof s === 'string' ? s : s?.name || s?.label || '')).filter(Boolean);
  }, []);

  const levelChoices = useMemo(() => {
    const grades = (canonicalPostClassCatalog?.academicGrades || []).filter((g) => g !== 'Mầm non');
    const talentLevels = canonicalPostClassCatalog?.talentLevels || [];
    const merged = [...grades, ...talentLevels];
    return merged.length
      ? merged
      : ['Lớp 4', 'Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9', 'Lớp 10', 'Lớp 11', 'Lớp 12', 'Đại học năm 1', 'Sơ cấp'];
  }, []);

  const [subject, setSubject] = useState(editing?.subject || subjectChoices[0] || 'Toán học');
  const [level, setLevel] = useState(editing?.level || 'Lớp 9');
  const [title, setTitle] = useState(editing?.title || editing?.classTitle || '');
  const [format, setFormat] = useState(
    /online/i.test(String(editing?.format || '')) ? 'Online' : 'Tại nhà',
  );
  const [area, setArea] = useState(editing?.location || editing?.area || tutorProfile?.area || 'Bình Thạnh, TP.HCM');
  const [feeInput, setFeeInput] = useState(String(editing?.price ?? editing?.feePerSessionMinor ?? 200000));
  const [sessionMinutes, setSessionMinutes] = useState(normalizeSessionMinutes(editing?.sessionMinutes || 90));
  const [selectedSlots, setSelectedSlots] = useState(editing?.weeklySlots || []);
  const [description, setDescription] = useState(editing?.intro || editing?.description || '');
  const [errorMsg, setErrorMsg] = useState('');

  const primaryHint = useMemo(
    () =>
      evaluatePrimaryCurriculumGuard({
        subjectName: subject.trim(),
        grades: [level],
      }).blocked,
    [subject, level],
  );

  const handleSave = () => {
    setErrorMsg('');
    const fee = Number(String(feeInput).replace(/[^\d]/g, ''));
    if (!subject.trim()) {
      setErrorMsg('Vui lòng chọn môn giảng dạy.');
      return;
    }
    if (!Number.isFinite(fee) || fee <= 0) {
      setErrorMsg('Học phí mỗi buổi phải là số dương.');
      return;
    }
    if (!area.trim()) {
      setErrorMsg('Vui lòng nhập khu vực giảng dạy.');
      return;
    }
    if (!selectedSlots.length) {
      setErrorMsg('Vui lòng chọn ít nhất 1 khung giờ dạy cố định hàng tuần.');
      return;
    }
    const guard = evaluatePrimaryCurriculumGuard({
      subjectName: subject.trim(),
      grades: [level],
    });
    if (guard.blocked) {
      setErrorMsg(
        'Không thể mở lớp dạy thêm các môn phổ thông cho học sinh Tiểu học (Lớp 1–5). Vui lòng chọn khối THCS/THPT hoặc môn Năng khiếu.',
      );
      return;
    }

    const formatToken = format === 'Online' ? 'online' : 'in_person';
    const payload = {
      title: title.trim() || `${subject.trim()} · ${level} – Chuyên sâu 1 kèm 1`,
      classTitle: title.trim() || `${subject.trim()} · ${level} – Chuyên sâu 1 kèm 1`,
      subjectName: subject.trim(),
      subject: subject.trim(),
      subjects: [subject.trim()],
      level,
      levels: [level],
      format,
      formats: [format],
      teachingFormats: [formatToken],
      area: area.trim(),
      location: area.trim(),
      price: fee,
      feePerSessionMinor: String(fee),
      sessionMinutes,
      intro: description.trim() || 'Giảng dạy bám sát lộ trình cá nhân hóa 4 tuần.',
      description: description.trim() || 'Giảng dạy bám sát lộ trình cá nhân hóa 4 tuần.',
      weeklySlots: selectedSlots,
      schedule: { slots: selectedSlots },
    };

    const res = editing ? updateOffering?.(editing.id, payload) : createOffering?.(payload);
    if (res?.error) {
      setErrorMsg(res.error);
      return;
    }
    navigate?.('TutorOfferingsManage');
  };

  return (
    <CoralScreen
      keyboardAware
      header={
        <CoralHeader
          title={editing ? 'Chỉnh sửa gói lớp' : 'Mở lớp nhận học viên'}
          subtitle="Hiển thị trên mục Tìm gia sư"
          onBack={goBack}
          showThemeToggle
        />
      }
      footer={<CoralButton label={editing ? 'Lưu thay đổi' : 'Đăng gói lớp mới'} icon="check-circle" onPress={handleSave} />}
    >
      {errorMsg ? (
        <LucianInlineAlert tone="danger" message={errorMsg} onDismiss={() => setErrorMsg('')} />
      ) : null}

      <CoralCard style={{ gap: spacing.md }}>
        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Môn giảng dạy
        </Text>
        <View style={styles.chipWrap}>
          {subjectChoices.map((s) => {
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
                <Text
                  numberOfLines={1}
                  textBreakStrategy="simple"
                  style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}
                >
                  {s}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Khối lớp mục tiêu
        </Text>
        <View style={styles.chipWrap}>
          {levelChoices.map((lvl) => {
            const active = level === lvl;
            return (
              <Pressable
                key={lvl}
                onPress={() => setLevel(lvl)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.brandTint : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  textBreakStrategy="simple"
                  style={[typography.meta, { color: active ? colors.brandText : colors.inkPrimary }]}
                >
                  {lvl}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {primaryHint ? (
          <Text style={[typography.meta, { color: colors.sunText }]}>
            Lưu ý: Chỉ mở môn kỹ năng/năng khiếu cho học sinh Tiểu học (Lớp 1–5).
          </Text>
        ) : null}

        <CoralInput label="Tên khóa học / gói lớp" value={title} onChangeText={setTitle} placeholder="VD: Toán 9 Luyện Thi Vào 10" />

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
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>{fmt}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.formatRow}>
          {[45, 60, 90, 120].map((mins) => {
            const active = sessionMinutes === mins;
            return (
              <Pressable
                key={mins}
                onPress={() => setSessionMinutes(mins)}
                style={[
                  styles.formatBtn,
                  {
                    backgroundColor: active ? colors.sunBg : colors.surfaceSubtle,
                    borderColor: active ? colors.sunBorder : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.sunText : colors.inkPrimary }]}>{mins} phút</Text>
              </Pressable>
            );
          })}
        </View>

        <CoralInput label="Học phí / buổi (VNĐ)" value={feeInput} onChangeText={setFeeInput} keyboardType="numeric" required />
        <CoralInput label="Khu vực giảng dạy" value={area} onChangeText={setArea} required />
        <CoralInput label="Mô tả phương pháp & lộ trình" value={description} onChangeText={setDescription} multiline />
      </CoralCard>

      <CoralSectionHeader
        title="Chọn khung giờ dạy hàng tuần"
        subtitle={
          selectedSlots.length
            ? `Đã chọn ${selectedSlots.length} khung giờ`
            : 'Chạm vào lịch để thêm buổi cố định hàng tuần'
        }
      />

      <CoralWeeklyTimeline
        mode="picker"
        selectedSlots={selectedSlots}
        onChangeSlots={setSelectedSlots}
        sessionMinutes={sessionMinutes}
        embeddedHeight={320}
      />

      {selectedSlots.length > 0 ? (
        <View style={styles.chipWrap}>
          {selectedSlots.map((slot, idx) => {
            const dow = Number.isInteger(slot.dayOfWeek)
              ? slot.dayOfWeek
              : slot.weekday === 7
                ? 0
                : slot.weekday ?? 1;
            const dayName = slot.dayLabel || DAY_LABELS[dow] || 'Thứ 2';
            return (
              <CoralBadge
                key={idx}
                tone="lime"
                label={`${dayName} ${timeLabel(slot.start)}–${timeLabel(slot.end)}`}
              />
            );
          })}
        </View>
      ) : null}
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
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  formatRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  formatBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
