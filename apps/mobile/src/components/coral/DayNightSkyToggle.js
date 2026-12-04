import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';

/**
 * Signature TutorNearMe Day/Night Sky Toggle matching Web's header toggle
 * (Sunny blue sky with fluffy clouds <-> Midnight starry sky with moon).
 */
export function DayNightSkyToggle({ style }) {
  const { isDark, toggleTheme, reducedMotion } = useAppTheme();
  const anim = useRef(new Animated.Value(isDark ? 1 : 0)).current;

  useEffect(() => {
    if (reducedMotion) {
      anim.setValue(isDark ? 1 : 0);
      return;
    }
    Animated.timing(anim, {
      toValue: isDark ? 1 : 0,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [isDark, reducedMotion, anim]);

  const knobTranslate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [3, 29],
  });

  const bgColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#5FB8FA', '#111C38'],
  });

  const borderColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: ['#91D2FF', '#2E4374'],
  });

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: isDark }}
      accessibilityLabel={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      hitSlop={8}
      onPress={toggleTheme}
      style={({ pressed }) => [pressed && { opacity: 0.88 }, style]}
    >
      <Animated.View
        style={[
          styles.track,
          {
            backgroundColor: bgColor,
            borderColor,
          },
        ]}
      >
        {isDark ? (
          <View style={styles.starsLayer} pointerEvents="none">
            <View style={[styles.star, { top: 6, left: 9, width: 3, height: 3 }]} />
            <View style={[styles.star, { top: 15, left: 16, width: 2, height: 2 }]} />
            <View style={[styles.star, { top: 9, left: 22, width: 2.5, height: 2.5 }]} />
          </View>
        ) : (
          <View style={styles.cloudsLayer} pointerEvents="none">
            <View style={[styles.cloud, { right: 6, bottom: -2, width: 16, height: 10 }]} />
            <View style={[styles.cloud, { right: 17, bottom: -3, width: 12, height: 8 }]} />
          </View>
        )}

        <Animated.View
          style={[
            styles.knob,
            {
              transform: [{ translateX: knobTranslate }],
              backgroundColor: isDark ? '#FDE68A' : '#FFD43B',
            },
          ]}
        >
          {isDark ? (
            <View style={styles.moonCrater} />
          ) : null}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 58,
    height: 32,
    borderRadius: 999,
    borderWidth: 1.5,
    justifyContent: 'center',
    overflow: 'hidden',
    position: 'relative',
  },
  knob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...(Platform.OS === 'web'
      ? { boxShadow: '0 2px 6px rgba(0, 0, 0, 0.22)' }
      : { elevation: 2 }),
  },
  moonCrater: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(180, 120, 20, 0.28)',
    transform: [{ translateX: 4 }, { translateY: -3 }],
  },
  cloudsLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  cloud: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
  },
  starsLayer: {
    ...StyleSheet.absoluteFillObject,
  },
  star: {
    position: 'absolute',
    borderRadius: 99,
    backgroundColor: '#F8FAFC',
    opacity: 0.9,
  },
});
