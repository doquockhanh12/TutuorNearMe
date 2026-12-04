import React from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { LucianAvatarMenu } from '../lucian/LucianAvatarMenu';
import { LucianNotificationBell } from '../lucian/LucianNotificationBell';
import { DayNightSkyToggle } from './DayNightSkyToggle';
import { LineIcon } from './LineIcon';

/**
 * Coral Bloom Screen Shell: SafeArea + StatusBar + Header + Scroll/Static Body + Sticky Footer + Floating Bottom Tabs.
 */
export function CoralScreen({
  children,
  header,
  footer,
  bottomTabs,
  scrollable = true,
  keyboardAware = false,
  refreshControl,
  scrollRef,
  contentStyle,
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const body = scrollable ? (
    <ScrollView
      ref={scrollRef}
      style={styles.flex1}
      contentContainerStyle={[
        styles.scrollContent,
        {
          paddingBottom: bottomTabs
            ? spacing.lg
            : Math.max(spacing.xl, insets.bottom + spacing.base),
        },
        contentStyle,
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.flex1, contentStyle]}>{children}</View>
  );

  const wrappedBody = keyboardAware ? (
    <KeyboardAvoidingView
      style={styles.flex1}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top : 0}
    >
      {body}
    </KeyboardAvoidingView>
  ) : (
    body
  );

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.canvas }]}
      edges={bottomTabs || footer ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']}
    >
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.surface}
      />
      {header}
      {wrappedBody}
      {footer ? (
        <View
          style={[
            styles.stickyFooter,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.border,
              paddingBottom: Math.max(spacing.md, insets.bottom),
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
      {bottomTabs || null}
    </SafeAreaView>
  );
}

/**
 * Unified Website-parity Mobile Header:
 * - Soft-coral TN mark (when root) or Back pill button (when subscreen)
 * - Clean title + subtitle
 * - DayNightSkyToggle + Notification Bell (#074) + Account Avatar Menu (#408)
 * - Zero fake Demo Switcher clutter.
 */
export function CoralHeader({
  title,
  subtitle,
  onBack,
  onBrandPress,
  unreadCount = 0,
  onOpenNotifications,
  avatarInitials,
  avatarName,
  avatarRoleLabel,
  avatarMenuItems = [],
  showThemeToggle = false,
  rightSlot,
}) {
  const { colors } = useAppTheme();

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View style={styles.headerLeft}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            hitSlop={10}
            onPress={onBack}
            style={({ pressed }) => [
              styles.backBtn,
              {
                backgroundColor: colors.surfaceSubtle,
                borderColor: colors.border,
                opacity: pressed ? 0.72 : 1,
              },
            ]}
          >
            <LineIcon name="arrow-left" size={19} color={colors.inkPrimary} />
          </Pressable>
        ) : (
          <Pressable
            disabled={!onBrandPress}
            onPress={onBrandPress}
            accessibilityLabel="TutorNearMe"
            style={[
              styles.brandMark,
              { backgroundColor: colors.brandTint, borderColor: colors.borderCoral },
            ]}
          >
            <Text style={[typography.meta, { color: colors.brandText, fontWeight: '800' }]}>
              TN
            </Text>
          </Pressable>
        )}

        <View style={styles.titleCol}>
          <Text numberOfLines={1} style={[typography.cardTitle, { color: colors.inkPrimary }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={[typography.meta, { color: colors.inkMuted }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.headerRight}>
        {rightSlot}
        {showThemeToggle ? <DayNightSkyToggle /> : null}
        {onOpenNotifications ? (
          <LucianNotificationBell unreadCount={unreadCount} onPress={onOpenNotifications} />
        ) : null}
        {avatarMenuItems.length > 0 ? (
          <LucianAvatarMenu
            initials={avatarInitials}
            displayName={avatarName}
            roleLabel={avatarRoleLabel}
            items={avatarMenuItems}
          />
        ) : null}
      </View>
    </View>
  );
}

/**
 * Tactile Coral Bloom Card (zero nested cards; crisp hairline + gentle shadow).
 * Supports variants matching Web 5-color Coral Bloom system:
 * default | coralTint | skyTint | limeTint | purpleTint | sunTint | subtle
 */
export function CoralCard({
  children,
  variant = 'default',
  onPress,
  accessibilityLabel,
  style,
}) {
  const { colors, isDark } = useAppTheme();

  const surfacePalette = {
    coralTint: { bg: colors.brandTint, border: colors.borderCoral },
    skyTint: { bg: colors.skyBg, border: colors.skyBorder },
    limeTint: { bg: colors.limeBg, border: colors.limeBorder },
    purpleTint: { bg: colors.purpleBg, border: colors.purpleBorder },
    sunTint: { bg: colors.sunBg, border: colors.sunBorder },
    subtle: { bg: colors.surfaceSubtle, border: colors.border },
    default: { bg: colors.surface, border: colors.border },
  }[variant] || { bg: colors.surface, border: colors.border };

  const cardStyle = [
    styles.card,
    {
      backgroundColor: surfacePalette.bg,
      borderColor: surfacePalette.border,
    },
    platformShadow(variant === 'subtle' ? 'none' : 'sm', isDark),
    style,
  ];

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [
          cardStyle,
          pressed && { opacity: 0.9, transform: [{ scale: 0.99 }] },
        ]}
      >
        {children}
      </Pressable>
    );
  }

  return <View style={cardStyle}>{children}</View>;
}

export function CoralSectionHeader({ title, actionLabel, onAction, style }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.sectionHead, style]}>
      <Text style={[typography.sectionTitle, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
        {title}
      </Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <Text style={[typography.caption, { color: colors.brandText, fontWeight: '700' }]}>
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
    minHeight: 0,
  },
  safe: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.base,
    gap: spacing.base,
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
  },
  header: {
    minHeight: 58,
    borderBottomWidth: 1,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 0,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1.25,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    padding: spacing.base,
    gap: spacing.sm,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
