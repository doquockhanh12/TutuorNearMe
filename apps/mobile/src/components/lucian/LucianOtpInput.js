// Lucian UX/UI Prompt #026 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#026
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { sanitizeOtpDigits } from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const USE_NATIVE = Platform.OS !== 'web';

/**
 * Ported from Lucian #026: 6-digit OTP verification input with 3-3 divider,
 * digit spring-in animation, checking wave, green verified state, and error shake.
 */
export function LucianOtpInput({
  value = '',
  onChange,
  onComplete,
  status = 'idle', // 'idle' | 'checking' | 'ok' | 'bad'
  statusMessage = '',
  disabled = false,
  label = 'Mã xác minh 6 chữ số',
}) {
  const { colors, reducedMotion } = useAppTheme();
  const inputRef = useRef(null);
  const [focused, setFocused] = useState(false);

  const normalized = sanitizeOtpDigits(value, 6);
  const prevLenRef = useRef(normalized.length);
  const shakeX = useRef(new Animated.Value(0)).current;
  const cellScale = useRef([0, 1, 2, 3, 4, 5].map(() => new Animated.Value(1))).current;

  useEffect(() => {
    if (reducedMotion) return;
    const prev = prevLenRef.current;
    if (normalized.length > prev && normalized.length <= 6) {
      const idx = normalized.length - 1;
      cellScale[idx].setValue(0.72);
      Animated.spring(cellScale[idx], {
        toValue: 1,
        tension: 190,
        friction: 11,
        useNativeDriver: USE_NATIVE,
      }).start();
    }
    prevLenRef.current = normalized.length;
  }, [normalized, reducedMotion, cellScale]);

  useEffect(() => {
    if (status === 'bad' && !reducedMotion) {
      Animated.sequence([
        Animated.timing(shakeX, { toValue: -8, duration: 70, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
        Animated.timing(shakeX, { toValue: 7, duration: 70, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
        Animated.timing(shakeX, { toValue: -4, duration: 60, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
        Animated.timing(shakeX, { toValue: 2, duration: 60, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
        Animated.timing(shakeX, { toValue: 0, duration: 60, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
      ]).start();
    }
  }, [status, reducedMotion, shakeX]);

  const handleTextChange = (raw) => {
    const clean = sanitizeOtpDigits(raw, 6);
    const prevLen = normalized.length;
    onChange?.(clean);
    if (clean.length === 6 && prevLen < 6) {
      onComplete?.(clean);
    }
  };

  const activeIdx = Math.min(normalized.length, 5);

  return (
    <View style={styles.root}>
      {label ? (
        <Text style={[typography.caption, styles.label, { color: colors.inkSecondary }]}>
          {label}
        </Text>
      ) : null}

      <Pressable
        onPress={() => !disabled && inputRef.current?.focus()}
        accessibilityRole="none"
      >
        <Animated.View style={[styles.row, { transform: [{ translateX: shakeX }] }]}>
          {[0, 1, 2, 3, 4, 5].map((idx) => {
            const ch = normalized[idx] || '';
            const isCur = focused && !disabled && idx === activeIdx;
            const borderColor =
              status === 'ok'
                ? colors.lime
                : status === 'bad'
                  ? colors.danger
                  : isCur
                    ? colors.brand
                    : ch
                      ? colors.borderStrong
                      : colors.border;
            const bgColor =
              status === 'ok'
                ? colors.limeBg
                : status === 'bad'
                  ? colors.dangerBg
                  : colors.surface;
            const textColor =
              status === 'ok'
                ? colors.limeText
                : status === 'bad'
                  ? colors.dangerText
                  : colors.inkPrimary;

            return (
              <React.Fragment key={idx}>
                {idx === 3 ? (
                  <View style={[styles.sep, { backgroundColor: colors.borderStrong }]} />
                ) : null}
                <Animated.View
                  style={[
                    styles.cell,
                    {
                      borderColor,
                      backgroundColor: bgColor,
                      borderWidth: isCur || status !== 'idle' ? 2 : 1.5,
                      transform: [{ scale: cellScale[idx] }],
                    },
                  ]}
                >
                  <Text style={[typography.figureLg, { color: textColor }]}>
                    {ch || (isCur ? '|' : '')}
                  </Text>
                </Animated.View>
              </React.Fragment>
            );
          })}

          <TextInput
            ref={inputRef}
            value={normalized}
            onChangeText={handleTextChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            keyboardType="number-pad"
            maxLength={6}
            editable={!disabled}
            textContentType="oneTimeCode"
            autoComplete="sms-otp"
            accessibilityLabel={label}
            style={styles.hiddenInput}
          />
        </Animated.View>
      </Pressable>

      {statusMessage ? (
        <Text
          style={[
            typography.meta,
            styles.statusMsg,
            {
              color:
                status === 'ok'
                  ? colors.limeText
                  : status === 'bad'
                    ? colors.dangerText
                    : colors.inkMuted,
            },
          ]}
        >
          {statusMessage}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.xs,
  },
  label: {
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    position: 'relative',
  },
  sep: {
    width: 8,
    height: 2,
    borderRadius: 2,
  },
  cell: {
    flex: 1,
    maxWidth: 46,
    height: 54,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hiddenInput: {
    ...StyleSheet.absoluteFillObject,
    opacity: 0.02,
    color: 'transparent',
    fontSize: 16,
  },
  statusMsg: {
    textAlign: 'center',
    marginTop: 4,
  },
});
