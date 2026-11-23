import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { AppIcon } from '../ui/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

/**
 * Shared 3-second hold SOS button with interval haptic feedback.
 * Prevents accidental single-tap SOS triggers while giving clear countdown progress.
 */
export default function SosHoldButtonNative({
  onTrigger,
  triggered = false,
  holdSeconds = 3,
}) {
  const { colors } = useAppTheme();
  const [holding, setHolding] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const timerRef = useRef(null);
  const firedRef = useRef(false);

  const totalMs = holdSeconds * 1000;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const stopHold = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
    setElapsedMs(0);
  };

  const startHold = () => {
    if (triggered || holding) return;
    firedRef.current = false;
    setHolding(true);
    setElapsedMs(0);
    const startedAt = Date.now();
    try {
      Vibration.vibrate(40);
    } catch {
      // Ignore vibration errors on headless environments
    }

    timerRef.current = setInterval(() => {
      const diff = Date.now() - startedAt;
      setElapsedMs(Math.min(totalMs, diff));
      if (diff >= totalMs && !firedRef.current) {
        firedRef.current = true;
        stopHold();
        try {
          Vibration.vibrate([0, 120, 80, 180]);
        } catch {
          // Ignore
        }
        onTrigger?.();
      }
    }, 80);
  };

  const progressPct = Math.min(100, Math.round((elapsedMs / totalMs) * 100));
  const remainingSec = Math.max(1, Math.ceil((totalMs - elapsedMs) / 1000));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Giữ 3 giây để phát cảnh báo khẩn cấp SOS"
      onPressIn={startHold}
      onPressOut={stopHold}
      disabled={triggered}
      style={[
        styles.btn,
        {
          backgroundColor: triggered
            ? colors.dangerBg
            : holding
              ? colors.danger
              : colors.surface,
          borderColor: colors.danger,
        },
      ]}
    >
      <View
        style={[
          styles.fillBar,
          {
            width: triggered ? '100%' : `${progressPct}%`,
            backgroundColor: triggered ? colors.dangerBg : 'rgba(255,255,255,0.2)',
          },
        ]}
      />
      <AppIcon
        name="siren"
        size={18}
        color={triggered ? colors.danger : holding ? '#FFFFFF' : colors.danger}
      />
      <Text
        style={[
          typography.bodyMedium,
          {
            color: triggered ? colors.danger : holding ? '#FFFFFF' : colors.danger,
            fontWeight: '600',
          },
        ]}
      >
        {triggered
          ? 'Đã kích hoạt cảnh báo SOS khẩn cấp'
          : holding
            ? `Đang giữ... (${remainingSec}s)`
            : 'Giữ 3 giây để gửi SOS khẩn cấp'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 52,
    borderRadius: radii.control,
    borderWidth: 1.5,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
  },
  fillBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
});
