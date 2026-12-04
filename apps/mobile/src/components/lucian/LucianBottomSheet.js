// Lucian UX/UI Prompt #336 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#336
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { LineIcon } from '../coral/LineIcon';

const USE_NATIVE = Platform.OS !== 'web';

/**
 * Ported from Lucian #336: Tactile spring bottom sheet with grabber handle,
 * scrim backdrop, safe-area inset footer, and scrollable content body.
 */
export function LucianBottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
}) {
  const { colors, isDark, reducedMotion } = useAppTheme();
  const insets = useSafeAreaInsets();
  const slideY = useRef(new Animated.Value(36)).current;
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    if (reducedMotion) {
      slideY.setValue(0);
      fade.setValue(1);
      return;
    }
    slideY.setValue(36);
    fade.setValue(0);
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE,
      }),
      Animated.spring(slideY, {
        toValue: 0,
        tension: 120,
        friction: 14,
        useNativeDriver: USE_NATIVE,
      }),
    ]).start();
  }, [visible, reducedMotion, slideY, fade]);

  return (
    <Modal visible={Boolean(visible)} transparent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View style={[styles.backdrop, { backgroundColor: colors.scrim, opacity: fade }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Đóng hộp thoại" />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(spacing.base, insets.bottom + spacing.sm),
              transform: [{ translateY: slideY }],
            },
            platformShadow('md', isDark),
          ]}
        >
          <View style={styles.grabWrap}>
            <View style={[styles.grabber, { backgroundColor: colors.borderStrong }]} />
          </View>

          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <View style={styles.headText}>
              <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>{title}</Text>
              {subtitle ? (
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>{subtitle}</Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              hitSlop={10}
              onPress={onClose}
              style={[
                styles.closeBtn,
                { backgroundColor: colors.surfaceRaised, borderColor: colors.border },
              ]}
            >
              <LineIcon name="x" size={18} color={colors.inkPrimary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>

          {footer ? (
            <View style={[styles.footer, { borderTopColor: colors.border }]}>{footer}</View>
          ) : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  grabWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  grabber: {
    width: 42,
    height: 4,
    borderRadius: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  headText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    padding: spacing.base,
    gap: spacing.md,
  },
  footer: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
});
