// Lucian UX/UI Prompt #036 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#036
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { evaluatePasswordStrength } from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from '../coral/LineIcon';

/**
 * Ported from Lucian #036: Password input with visibility toggle,
 * 4-segment color strength meter, and animated checklist rules.
 */
export function LucianPasswordInput({
  label = 'Mật khẩu',
  value = '',
  onChangeText,
  placeholder = 'Nhập mật khẩu',
  minLength = 8,
  showStrength = true,
  error,
  required = false,
  accessibilityLabel,
}) {
  const { colors } = useAppTheme();
  const [visible, setVisible] = useState(false);

  const strength = evaluatePasswordStrength(value, minLength);
  const resolvedLevelColor =
    strength.level === 4
      ? colors.limeText
      : strength.level === 3
        ? colors.sunText
        : strength.level === 2
          ? colors.brandCoral
          : strength.level === 1
            ? colors.danger
            : colors.borderStrong;

  return (
    <View style={styles.root}>
      {label ? (
        <Text style={[typography.caption, styles.label, { color: colors.inkSecondary }]}>
          {label}
          {required ? <Text style={{ color: colors.brand }}> *</Text> : null}
        </Text>
      ) : null}

      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : value ? resolvedLevelColor : colors.borderStrong,
          },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={accessibilityLabel || label}
          style={[typography.body, styles.input, { color: colors.inkPrimary }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          accessibilityState={{ checked: visible }}
          hitSlop={10}
          onPress={() => setVisible((v) => !v)}
          style={[styles.eyeBtn, { backgroundColor: visible ? colors.brandTint : 'transparent' }]}
        >
          <LineIcon
            name="eye"
            size={18}
            color={visible ? colors.brand : colors.inkMuted}
          />
          {!visible ? (
            <View
              pointerEvents="none"
              style={[styles.eyeSlash, { backgroundColor: colors.inkMuted }]}
            />
          ) : null}
        </Pressable>
      </View>

      {error ? <Text style={[typography.meta, { color: colors.danger }]}>{error}</Text> : null}

      {showStrength ? (
        <>
          <View style={styles.meterRow}>
            {[0, 1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[
                  styles.meterSeg,
                  {
                    backgroundColor:
                      idx < strength.level ? resolvedLevelColor : colors.surfaceRaised,
                  },
                ]}
              />
            ))}
          </View>
          <View style={styles.strengthMeta}>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>Độ mạnh mật khẩu</Text>
            <Text style={[typography.meta, { color: resolvedLevelColor }]}>{strength.label}</Text>
          </View>
          <View
            style={[
              styles.rulesCard,
              { backgroundColor: colors.surfaceSubtle, borderColor: colors.border },
            ]}
          >
            {strength.rules.map((rule) => (
              <View key={rule.key} style={styles.ruleItem}>
                <View
                  style={[
                    styles.ruleCircle,
                    {
                      backgroundColor: rule.ok ? colors.lime : 'transparent',
                      borderColor: rule.ok ? colors.lime : colors.borderStrong,
                    },
                  ]}
                >
                  {rule.ok ? (
                    <LineIcon name="check-circle" size={12} color="#FFFFFF" />
                  ) : null}
                </View>
                <Text
                  style={[
                    typography.caption,
                    {
                      color: rule.ok ? colors.inkPrimary : colors.inkMuted,
                      fontWeight: rule.ok ? '600' : '400',
                      flex: 1,
                      minWidth: 0,
                    },
                  ]}
                >
                  {rule.label}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 6,
  },
  label: {
    fontWeight: '700',
  },
  inputBox: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : {}),
  },
  eyeBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  eyeSlash: {
    position: 'absolute',
    width: 20,
    height: 2,
    borderRadius: 2,
    transform: [{ rotate: '-40deg' }],
  },
  meterRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 4,
  },
  meterSeg: {
    flex: 1,
    height: 6,
    borderRadius: 4,
  },
  strengthMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rulesCard: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  ruleItem: {
    flexBasis: '46%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ruleCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
