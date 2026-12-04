import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from './LineIcon';

const HOLD_MS = 1500;
const USE_NATIVE = Platform.OS !== 'web';

/**
 * Tactile 1.5s Press-and-Hold SOS Emergency Button with progress fill and
 * instant-trigger accessibility fallback.
 */
export function CoralSosHoldButton({ onTrigger, disabled = false }) {
  const { colors } = useAppTheme();
  const [holding, setHolding] = useState(false);
  const timerRef = useRef(null);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const cancelHold = () => {
    setHolding(false);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.timing(progress, {
      toValue: 0,
      duration: 150,
      useNativeDriver: false,
    }).start();
  };

  const startHold = () => {
    if (disabled) return;
    setHolding(true);
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: HOLD_MS,
      useNativeDriver: false,
    }).start();
    timerRef.current = setTimeout(() => {
      setHolding(false);
      onTrigger?.();
    }, HOLD_MS);
  };

  const barWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Giữ 1,5 giây để phát tín hiệu SOS khẩn cấp"
        disabled={disabled}
        onPressIn={startHold}
        onPressOut={cancelHold}
        style={[
          styles.btn,
          {
            backgroundColor: colors.danger,
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.fill,
            { width: barWidth, backgroundColor: 'rgba(255, 255, 255, 0.25)' },
          ]}
        />
        <LineIcon name="siren" size={20} color="#FFFFFF" />
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          textBreakStrategy="simple"
          style={[typography.bodyMedium, { color: '#FFFFFF', fontWeight: '800', flexShrink: 1 }]}
        >
          {holding ? 'Đang kích hoạt SOS...' : 'Giữ 1,5 giây để phát SOS khẩn cấp'}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Kích hoạt SOS nhanh"
        disabled={disabled}
        onPress={onTrigger}
        style={styles.a11yFallback}
      >
        <Text style={[typography.meta, { color: colors.dangerText }]}>
          Kích hoạt SOS ngay (hỗ trợ tiếp cận)
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.xs,
    alignItems: 'center',
  },
  btn: {
    width: '100%',
    minHeight: 54,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.lg,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    position: 'relative',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  a11yFallback: {
    minHeight: 48,
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
});
