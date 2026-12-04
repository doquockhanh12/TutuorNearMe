// Lucian UX/UI Prompt #062 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#062
import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from '../coral/LineIcon';

const USE_NATIVE = Platform.OS !== 'web';

/**
 * Ported from Lucian #062: Sign-in card container & stateful submit button.
 * Shakes horizontally ([-9, 8, -6, 4, -2, 0]) on invalid credentials and
 * animates submit button between idle -> busy spinner -> verified checkmark.
 */
export function LucianSignInCard({ shakeTrigger = 0, children, style }) {
  const { colors, isDark, reducedMotion } = useAppTheme();
  const shakeX = useRef(new Animated.Value(0)).current;
  const lastTrigger = useRef(shakeTrigger);

  useEffect(() => {
    if (shakeTrigger === lastTrigger.current) return;
    lastTrigger.current = shakeTrigger;
    if (reducedMotion) return;
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -9, duration: 75, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
      Animated.timing(shakeX, { toValue: 8, duration: 75, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
      Animated.timing(shakeX, { toValue: -6, duration: 70, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
      Animated.timing(shakeX, { toValue: 4, duration: 65, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
      Animated.timing(shakeX, { toValue: -2, duration: 60, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
      Animated.timing(shakeX, { toValue: 0, duration: 55, easing: Easing.linear, useNativeDriver: USE_NATIVE }),
    ]).start();
  }, [shakeTrigger, reducedMotion, shakeX]);

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          transform: [{ translateX: shakeX }],
        },
        platformShadow('md', isDark),
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

export function LucianSignInButton({
  label = 'Đăng nhập',
  phase = 'idle', // 'idle' | 'busy' | 'ok'
  onPress,
  disabled = false,
}) {
  const { colors, isDark } = useAppTheme();
  const isBusy = phase === 'busy';
  const isOk = phase === 'ok';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={isBusy ? 'Đang kiểm tra đăng nhập' : isOk ? 'Đăng nhập thành công' : label}
      accessibilityState={{ disabled: disabled || isBusy, busy: isBusy }}
      disabled={disabled || isBusy || isOk}
      onPress={onPress}
      style={({ pressed }) => [
        styles.goBtn,
        {
          backgroundColor: isOk ? colors.lime : colors.brand,
          borderRadius: isBusy || isOk ? 27 : radii.md,
          width: isBusy || isOk ? 56 : '100%',
          opacity: disabled ? 0.5 : pressed ? 0.92 : 1,
        },
        platformShadow(isOk ? 'sm' : 'coral', isDark),
      ]}
    >
      {isBusy ? (
        <ActivityIndicator size="small" color={colors.onBrand} />
      ) : isOk ? (
        <LineIcon name="check-circle" size={22} color="#FFFFFF" />
      ) : (
        <Text style={[typography.bodyMedium, { color: colors.onBrand, fontWeight: '700' }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  goBtn: {
    height: 50,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
});
