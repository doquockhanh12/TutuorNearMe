import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { TUTOR_OCCUPATION_TYPES } from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { CoralInput } from './CoralControls';
import { LineIcon } from './LineIcon';
import { SchoolTreePicker } from './SchoolTreePicker';

/**
 * 4-Branch Tutor Occupation Fieldset matching Web's TutorOccupationFieldset.jsx:
 * 1. Sinh viên (University/College from tree)
 * 2. Giảng viên đại học (University from tree)
 * 3. Giáo viên còn đang công tác (1+ general schools from tree)
 * 4. Khác (Custom occupation + custom workplace free-text, NO school picker required)
 * Preserves declaredGeneralSchoolIds across two-way branch transitions.
 */
export function TutorOccupationSelector({
  value = {},
  onChange,
  error,
}) {
  const { colors } = useAppTheme();
  const occupationType = value.occupationType || 'student';
  const currentMeta =
    TUTOR_OCCUPATION_TYPES.find((item) => item.id === occupationType) || TUTOR_OCCUPATION_TYPES[0];

  const preservedGeneralIds = Array.isArray(value.declaredGeneralSchoolIds)
    ? value.declaredGeneralSchoolIds.filter(Boolean)
    : [];

  const handleSelectBranch = (nextType) => {
    if (nextType === occupationType) return;
    const prevGeneral = new Set(preservedGeneralIds);
    if (occupationType === 'active_school_teacher' && Array.isArray(value.schoolIds)) {
      value.schoolIds.forEach((id) => id && prevGeneral.add(id));
    }
    onChange?.({
      ...value,
      occupationType: nextType,
      schoolId: '',
      schoolIds: [],
      customOccupation: nextType === 'other' ? value.customOccupation || '' : '',
      customWorkplace: nextType === 'other' ? value.customWorkplace || '' : '',
      specialty: '',
      declaredGeneralSchoolIds: [...prevGeneral],
    });
  };

  const handlePatch = (patch) => {
    const next = { ...value, occupationType, ...patch };
    if (occupationType === 'active_school_teacher' && Array.isArray(patch.schoolIds)) {
      const merged = new Set([...preservedGeneralIds, ...patch.schoolIds.filter(Boolean)]);
      next.declaredGeneralSchoolIds = [...merged];
    }
    onChange?.(next);
  };

  return (
    <View style={styles.root}>
      <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
        Nhóm chức vụ / nghề nghiệp giảng dạy <Text style={{ color: colors.brand }}>*</Text>
      </Text>

      <View style={styles.branchList} accessibilityRole="radiogroup">
        {TUTOR_OCCUPATION_TYPES.map((branch) => {
          const active = occupationType === branch.id;
          return (
            <Pressable
              key={branch.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => handleSelectBranch(branch.id)}
              style={({ pressed }) => [
                styles.branchCard,
                {
                  backgroundColor: active ? colors.brandTint : colors.surface,
                  borderColor: active ? colors.brand : colors.border,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <View style={styles.branchHead}>
                <Text style={[typography.bodyMedium, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                  {branch.label}
                </Text>
                {active ? <LineIcon name="check-circle" size={18} color={colors.brand} /> : null}
              </View>
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                {branch.shortDesc}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={[
          styles.panel,
          { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
        ]}
      >
        {occupationType === 'other' ? (
          <>
            <Text style={[typography.caption, { color: colors.inkSecondary }]}>
              Nhập nghề nghiệp và đơn vị công tác hiện tại để hiển thị minh bạch trên hồ sơ gia sư.
            </Text>
            <CoralInput
              label="Nghề nghiệp"
              required
              value={value.customOccupation || ''}
              onChangeText={(txt) => handlePatch({ customOccupation: txt })}
              placeholder="VD: Kỹ sư phần mềm, Gia sư tự do..."
            />
            <CoralInput
              label="Đơn vị đang công tác"
              required
              value={value.customWorkplace || ''}
              onChangeText={(txt) => handlePatch({ customWorkplace: txt })}
              placeholder="VD: Công ty ABC, ĐH XYZ, Kinh doanh tại nhà..."
            />
            <CoralInput
              label={`${currentMeta.specialtyLabel} (tuỳ chọn)`}
              value={value.specialty || ''}
              onChangeText={(txt) => handlePatch({ specialty: txt })}
              placeholder={currentMeta.specialtyPlaceholder}
            />
          </>
        ) : (
          <>
            <SchoolTreePicker
              label={
                occupationType === 'student'
                  ? 'Trường Đại học / Cao đẳng đang học'
                  : occupationType === 'university_lecturer'
                    ? 'Cơ sở Giáo dục Đại học đang giảng dạy'
                    : 'Trường phổ thông đang công tác (chọn 1 hoặc nhiều)'
              }
              allowedGroups={currentMeta.allowedGroups}
              multiple={currentMeta.multiSchool}
              value={value.schoolId || ''}
              values={Array.isArray(value.schoolIds) ? value.schoolIds : []}
              onChange={(selected) => {
                if (currentMeta.multiSchool) {
                  handlePatch({ schoolIds: selected, schoolId: selected[0] || '' });
                } else {
                  handlePatch({ schoolId: selected, schoolIds: selected ? [selected] : [] });
                }
              }}
            />
            <CoralInput
              label={currentMeta.specialtyLabel}
              required
              value={value.specialty || ''}
              onChangeText={(txt) => handlePatch({ specialty: txt })}
              placeholder={currentMeta.specialtyPlaceholder}
            />
          </>
        )}
      </View>

      {error ? <Text style={[typography.meta, { color: colors.danger }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.sm,
  },
  branchList: {
    gap: spacing.sm,
  },
  branchCard: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    padding: spacing.md,
    gap: 4,
  },
  branchHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  panel: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.md,
  },
});
