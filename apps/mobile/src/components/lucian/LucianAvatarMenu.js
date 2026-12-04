// Lucian UX/UI Prompt #408 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#408
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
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
 * Ported from Lucian #408: Avatar button with online mint dot + spring popover menu
 * matching Web's UserAvatarMenu.jsx (Profile, Wallet, Theme, Security, Charity, Policies, Help, Logout).
 * Zero Demo Switcher clutter.
 */
export function LucianAvatarMenu({
  initials = 'TN',
  displayName = 'Tài khoản',
  roleLabel = '',
  items = [], // [{ key, label, icon, danger?, dividerBefore?, onPress }]
}) {
  const { colors, isDark, reducedMotion } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const scale = useRef(new Animated.Value(0.82)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!open) return;
    if (reducedMotion) {
      scale.setValue(1);
      opacity.setValue(1);
      return;
    }
    scale.setValue(0.84);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 160,
        useNativeDriver: USE_NATIVE,
      }),
      Animated.spring(scale, {
        toValue: 1,
        tension: 170,
        friction: 13,
        useNativeDriver: USE_NATIVE,
      }),
    ]).start();
  }, [open, reducedMotion, scale, opacity]);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mở menu tài khoản"
        accessibilityState={{ expanded: open }}
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.avatarBtn,
          {
            backgroundColor: colors.brandTint,
            borderColor: open ? colors.brand : colors.borderCoral,
            transform: pressed ? [{ scale: 0.94 }] : [],
          },
        ]}
      >
        <Text style={[typography.meta, { color: colors.brandText, fontWeight: '800' }]}>
          {initials}
        </Text>
        <View
          style={[
            styles.dot,
            { backgroundColor: colors.lime, borderColor: colors.surface },
          ]}
        />
      </Pressable>

      <Modal visible={open} transparent animationType="none" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={[styles.backdrop, { backgroundColor: colors.scrim }]}
          onPress={() => setOpen(false)}
          accessibilityLabel="Đóng menu tài khoản"
        >
          <View
            style={[
              styles.anchorWrap,
              { paddingTop: Math.max(spacing.xl, insets.top + 52) },
            ]}
          >
            <Animated.View
              style={[
                styles.menu,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity,
                  transform: [{ scale }],
                },
                platformShadow('md', isDark),
              ]}
            >
              <View style={[styles.menuHeader, { borderBottomColor: colors.border }]}>
                <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>
                  {displayName}
                </Text>
                {roleLabel ? (
                  <Text style={[typography.caption, { color: colors.inkMuted }]}>{roleLabel}</Text>
                ) : null}
              </View>

              {items.map((item) => (
                <React.Fragment key={item.key}>
                  {item.dividerBefore ? (
                    <View style={[styles.divider, { backgroundColor: colors.border }]} />
                  ) : null}
                  <Pressable
                    accessibilityRole="menuitem"
                    onPress={() => {
                      setOpen(false);
                      item.onPress?.();
                    }}
                    style={({ pressed }) => [
                      styles.menuItem,
                      pressed && {
                        backgroundColor: item.danger ? colors.dangerBg : colors.surfaceSubtle,
                      },
                    ]}
                  >
                    <LineIcon
                      name={item.icon || 'user'}
                      size={18}
                      color={item.danger ? colors.danger : colors.inkSecondary}
                    />
                    <Text
                      style={[
                        typography.bodyMedium,
                        {
                          color: item.danger ? colors.dangerText : colors.inkPrimary,
                          flex: 1,
                          minWidth: 0,
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                </React.Fragment>
              ))}
            </Animated.View>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  avatarBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
  },
  backdrop: {
    flex: 1,
  },
  anchorWrap: {
    alignItems: 'flex-end',
    paddingHorizontal: spacing.base,
  },
  menu: {
    width: 248,
    maxWidth: '86%',
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: 6,
  },
  menuHeader: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    marginBottom: 4,
    gap: 2,
  },
  menuItem: {
    minHeight: 44,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  divider: {
    height: 1,
    marginVertical: 4,
    marginHorizontal: 6,
  },
});
