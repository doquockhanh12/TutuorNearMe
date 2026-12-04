// Lucian UX/UI Prompt #074 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#074
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { LineIcon } from '../coral/LineIcon';

const USE_NATIVE = Platform.OS !== 'web';

/**
 * Ported from Lucian #074: Animated Notification Bell with wiggle on new unread badge.
 */
export function LucianNotificationBell({ unreadCount = 0, onPress }) {
  const { colors, reducedMotion } = useAppTheme();
  const rot = useRef(new Animated.Value(0)).current;
  const prevCount = useRef(unreadCount);

  useEffect(() => {
    if (unreadCount > prevCount.current && !reducedMotion) {
      Animated.sequence([
        Animated.timing(rot, { toValue: 16, duration: 90, easing: Easing.out(Easing.ease), useNativeDriver: USE_NATIVE }),
        Animated.timing(rot, { toValue: -14, duration: 90, easing: Easing.out(Easing.ease), useNativeDriver: USE_NATIVE }),
        Animated.timing(rot, { toValue: 10, duration: 80, easing: Easing.out(Easing.ease), useNativeDriver: USE_NATIVE }),
        Animated.timing(rot, { toValue: 0, duration: 80, easing: Easing.out(Easing.ease), useNativeDriver: USE_NATIVE }),
      ]).start();
    }
    prevCount.current = unreadCount;
  }, [unreadCount, reducedMotion, rot]);

  const rotateStr = rot.interpolate({
    inputRange: [-20, 20],
    outputRange: ['-20deg', '20deg'],
  });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'
      }
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        {
          backgroundColor: colors.surfaceSubtle,
          borderColor: colors.border,
          opacity: pressed ? 0.78 : 1,
        },
      ]}
    >
      <Animated.View style={{ transform: [{ rotate: rotateStr }] }}>
        <LineIcon name="bell" size={19} color={colors.inkPrimary} />
      </Animated.View>
      {unreadCount > 0 ? (
        <View style={[styles.badge, { backgroundColor: colors.brand, borderColor: colors.surface }]}>
          <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    right: -3,
    top: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
