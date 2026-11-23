import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext';
import { platformShadow, radii, spacing, typography } from '../../theme/tokens';
import { AppIcon } from './AppIcon';

export function ScreenShell({
  children,
  header,
  footer,
  bottomTabs,
  scrollable = true,
  keyboardAware = false,
  refreshControl,
  contentStyle,
}) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();

  const body = scrollable ? (
    <ScrollView
      style={styles.flex1}
      contentContainerStyle={[
        styles.scrollContent,
        {
          paddingBottom: bottomTabs ? spacing.lg : Math.max(spacing.xl, insets.bottom + spacing.base),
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
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.canvas} />
      {header}
      {wrappedBody}
      {footer ? (
        <View
          style={[
            styles.stickyFooter,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.hairline,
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

export function TopAppBar({
  title,
  subtitle,
  onBack,
  unreadCount = 0,
  onOpenNotifications,
  onOpenSwitcher,
  onOpenProfile,
  initials,
  rightSlot,
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.topBar, { backgroundColor: colors.surface, borderBottomColor: colors.hairline }]}>
      <View style={styles.topBarLeft}>
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            hitSlop={10}
            onPress={onBack}
            android_ripple={{ color: colors.hairlineStrong, borderless: true }}
            style={({ pressed }) => [
              styles.iconPillBtn,
              { backgroundColor: colors.surfaceRaised, borderColor: colors.hairline },
              pressed && { opacity: 0.65 },
            ]}
          >
            <AppIcon name="arrow-left" size={20} color={colors.inkPrimary} />
          </Pressable>
        ) : null}
        <View style={styles.topBarTitleWrap}>
          {subtitle ? (
            <Text style={[typography.meta, { color: colors.accentInk }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]} numberOfLines={1}>
            {title}
          </Text>
        </View>
      </View>

      <View style={styles.topBarRight}>
        {rightSlot}
        {onOpenSwitcher ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chuyển vai trò hoặc giao diện"
            hitSlop={8}
            onPress={onOpenSwitcher}
            android_ripple={{ color: colors.hairlineStrong, borderless: true }}
            style={({ pressed }) => [
              styles.iconPillBtn,
              { backgroundColor: colors.surfaceRaised, borderColor: colors.hairline },
              pressed && { opacity: 0.72 },
            ]}
          >
            <AppIcon name="repeat" size={16} color={colors.inkPrimary} />
          </Pressable>
        ) : null}

        {onOpenNotifications ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={unreadCount > 0 ? `Thông báo, có ${unreadCount} chưa đọc` : 'Thông báo'}
            hitSlop={8}
            onPress={onOpenNotifications}
            android_ripple={{ color: colors.hairlineStrong, borderless: true }}
            style={({ pressed }) => [
              styles.iconPillBtn,
              { backgroundColor: colors.surfaceRaised, borderColor: colors.hairline },
              pressed && { opacity: 0.72 },
            ]}
          >
            <AppIcon name="bell" size={18} color={colors.inkPrimary} />
            {unreadCount > 0 ? (
              <View style={[styles.notifBadge, { backgroundColor: colors.accent }]}>
                <Text style={[styles.notifBadgeText, { color: colors.onAccent }]}>
                  {unreadCount > 9 ? '9+' : unreadCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        {onOpenProfile ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mở hồ sơ cá nhân"
            hitSlop={8}
            onPress={onOpenProfile}
            style={({ pressed }) => [
              styles.avatarCircle,
              { backgroundColor: colors.accentSubtle, borderColor: colors.accent },
              pressed && { opacity: 0.75 },
            ]}
          >
            <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
              {initials || 'TN'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

export function SurfaceCard({
  children,
  accentRule = false,
  ruleColor,
  raised = false,
  onPress,
  accessibilityLabel,
  style,
}) {
  const { colors, isDark } = useAppTheme();
  const baseStyle = [
    styles.card,
    {
      backgroundColor: raised ? colors.surfaceRaised : colors.surface,
      borderColor: colors.hairline,
    },
    platformShadow('sm', isDark),
    accentRule && {
      borderLeftWidth: 3,
      borderLeftColor: ruleColor || colors.accent,
    },
    style,
  ];

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        android_ripple={{ color: colors.hairline }}
        style={({ pressed }) => [...baseStyle, pressed && { opacity: 0.88 }]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={baseStyle}>{children}</View>;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary', // primary | secondary | ghost | danger
  icon,
  disabled = false,
  loading = false,
  fullWidth = true,
  style,
}) {
  const { colors } = useAppTheme();
  const palette = {
    primary: { bg: colors.accent, border: colors.accent, text: colors.onAccent },
    secondary: { bg: colors.surfaceRaised, border: colors.hairlineStrong, text: colors.inkPrimary },
    ghost: { bg: 'transparent', border: 'transparent', text: colors.accentInk },
    danger: { bg: colors.danger, border: colors.danger, text: '#FFFFFF' },
  }[variant] || { bg: colors.accent, border: colors.accent, text: colors.onAccent };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      android_ripple={{ color: colors.hairlineStrong }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'ghost' ? 0 : 1,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          opacity: disabled || loading ? 0.48 : pressed ? 0.82 : 1,
        },
        style,
      ]}
    >
      {icon ? <AppIcon name={icon} size={18} color={palette.text} /> : null}
      <Text
        style={[
          typography.bodyMedium,
          { color: palette.text, fontWeight: '600', textAlign: 'center', paddingHorizontal: 2 },
        ]}
      >
        {loading ? 'Đang xử lý…' : label}
      </Text>
    </Pressable>
  );
}

export function AppInput({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  multiline = false,
  keyboardType = 'default',
  secureTextEntry = false,
  autoCapitalize = 'sentences',
  editable = true,
  rightAction,
  style,
}) {
  const { colors } = useAppTheme();
  const [focused, setFocused] = useState(false);

  return (
    <View style={[styles.inputGroup, style]}>
      {label ? (
        <Text style={[typography.bodyMedium, { color: colors.inkSecondary }]}>{label}</Text>
      ) : null}
      <View
        style={[
          styles.inputBox,
          {
            backgroundColor: editable ? colors.surface : colors.surfaceRaised,
            borderColor: error ? colors.danger : focused ? colors.accent : colors.hairlineStrong,
            minHeight: multiline ? 92 : 48,
            alignItems: multiline ? 'flex-start' : 'center',
          },
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          keyboardType={keyboardType}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          editable={editable}
          multiline={multiline}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={label || placeholder}
          style={[
            typography.body,
            styles.textInput,
            {
              color: colors.inkPrimary,
              textAlignVertical: multiline ? 'top' : 'center',
              paddingVertical: multiline ? spacing.md : spacing.sm,
            },
          ]}
        />
        {rightAction}
      </View>
      {error ? (
        <Text role="alert" style={[typography.caption, { color: colors.danger }]}>
          {error}
        </Text>
      ) : hint ? (
        <Text style={[typography.caption, { color: colors.inkMuted }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function BadgePill({ label, tone = 'neutral', icon }) {
  const { colors } = useAppTheme();
  const map = {
    neutral: { bg: colors.surfaceRaised, text: colors.inkSecondary, border: colors.hairline },
    accent: { bg: colors.accentSubtle, text: colors.accentInk, border: colors.accent },
    success: { bg: colors.positiveBg, text: colors.positive, border: colors.positive },
    warning: { bg: colors.warningBg, text: colors.warning, border: colors.warning },
    danger: { bg: colors.dangerBg, text: colors.danger, border: colors.danger },
    info: { bg: colors.escrowBg, text: colors.escrow, border: colors.escrow },
  };
  const t = map[tone] || map.neutral;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg, borderColor: t.border }]}>
      {icon ? <AppIcon name={icon} size={13} color={t.text} /> : null}
      <Text
        numberOfLines={1}
        style={[typography.meta, { color: t.text, fontWeight: '500', paddingHorizontal: 2 }]}
      >
        {label}
      </Text>
    </View>
  );
}

export function FilterChip({ label, selected, onPress, icon }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.accentSubtle : colors.surface,
          borderColor: selected ? colors.accent : colors.hairlineStrong,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      {icon ? (
        <AppIcon name={icon} size={15} color={selected ? colors.accentInk : colors.inkSecondary} />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          typography.caption,
          {
            color: selected ? colors.accentInk : colors.inkSecondary,
            fontWeight: selected ? '600' : '500',
            paddingHorizontal: 2,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Gate 6 & Gate 7: At most 1 icon, tabular-nums, uniform height in rows, no uppercase clutter */
export function StatCard({ label, value, sub, icon, tone = 'default', onPress, style }) {
  const { colors } = useAppTheme();
  const valueColor =
    tone === 'accent'
      ? colors.accent
      : tone === 'positive'
        ? colors.positive
        : tone === 'escrow'
          ? colors.escrow
          : colors.inkPrimary;

  return (
    <SurfaceCard onPress={onPress} style={[styles.statCard, style]}>
      <View style={styles.statHead}>
        <Text style={[typography.caption, { color: colors.inkSecondary, flex: 1, minWidth: 0 }]}>
          {label}
        </Text>
        {icon ? <AppIcon name={icon} size={18} color={valueColor} /> : null}
      </View>
      <Text style={[typography.figureMd, { color: valueColor, marginTop: spacing.xs }]}>
        {value}
      </Text>
      {sub ? (
        <Text style={[typography.caption, { color: colors.inkMuted, marginTop: spacing.xs }]}>
          {sub}
        </Text>
      ) : null}
    </SurfaceCard>
  );
}

export function SegmentTabs({ tabs, activeKey, onChange }) {
  const { colors } = useAppTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tabsRow}
    >
      {tabs.map((tab) => {
        const active = tab.key === activeKey;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(tab.key)}
            style={[
              styles.tabItem,
              {
                backgroundColor: active ? colors.accent : colors.surface,
                borderColor: active ? colors.accent : colors.hairlineStrong,
              },
            ]}
          >
            <Text
              style={[
                typography.caption,
                { color: active ? colors.onAccent : colors.inkSecondary, fontWeight: active ? '600' : '500' },
              ]}
            >
              {tab.label}
              {typeof tab.count === 'number' ? ` (${tab.count})` : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function SectionHeader({ title, kicker, actionLabel, onAction }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.sectionHead}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {kicker ? (
          <Text style={[typography.meta, { color: colors.accentInk, marginBottom: 2 }]}>{kicker}</Text>
        ) : null}
        <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>{title}</Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          onPress={onAction}
          style={({ pressed }) => [styles.sectionAction, pressed && { opacity: 0.7 }]}
        >
          <Text style={[typography.caption, { color: colors.accentInk, fontWeight: '600' }]}>
            {actionLabel}
          </Text>
          <AppIcon name="chevron-right" size={16} color={colors.accentInk} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyStateBox({ icon = 'book-open', title, description, actionLabel, onAction }) {
  const { colors } = useAppTheme();
  return (
    <SurfaceCard style={styles.emptyBox}>
      <View style={[styles.emptyIconWrap, { backgroundColor: colors.surfaceRaised }]}>
        <AppIcon name={icon} size={24} color={colors.inkMuted} />
      </View>
      <Text style={[typography.cardTitle, { color: colors.inkPrimary, textAlign: 'center' }]}>
        {title}
      </Text>
      {description ? (
        <Text style={[typography.body, { color: colors.inkSecondary, textAlign: 'center' }]}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <AppButton
          label={actionLabel}
          onPress={onAction}
          variant="secondary"
          fullWidth={false}
          style={{ marginTop: spacing.xs }}
        />
      ) : null}
    </SurfaceCard>
  );
}

export function BottomSheetModal({ visible, onClose, title, subtitle, children, footer }) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={[styles.modalBackdrop, { backgroundColor: colors.scrim }]}>
        <Pressable style={styles.modalDismiss} onPress={onClose} accessibilityLabel="Đóng hộp thoại" />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: colors.surface,
                borderColor: colors.hairline,
                paddingBottom: Math.max(spacing.base, insets.bottom),
              },
            ]}
          >
            <View style={[styles.sheetHandle, { backgroundColor: colors.hairlineStrong }]} />
            <View style={[styles.sheetHeader, { borderBottomColor: colors.hairline }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                {subtitle ? (
                  <Text style={[typography.meta, { color: colors.accentInk }]}>{subtitle}</Text>
                ) : null}
                <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>{title}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Đóng"
                hitSlop={10}
                onPress={onClose}
                style={styles.iconHitBtn}
              >
                <AppIcon name="x" size={20} color={colors.inkSecondary} />
              </Pressable>
            </View>
            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetBody}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>
            {footer ? (
              <View style={[styles.sheetFooter, { borderTopColor: colors.hairline }]}>{footer}</View>
            ) : null}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/** Gate 7 chartGridAlignment === 0: Y grid lines are anchored strictly inside the bar track box. */
export function BarChartNative({
  items = [], // { key, label, amount, formattedValue, tier }
  maxAmount = 1,
  selectedKey,
  onSelect,
  legend = [], // { label, color }
}) {
  const { colors } = useAppTheme();
  const TRACK_HEIGHT = 136;
  const safeMax = Math.max(1, maxAmount);
  const tierColor = (tier, isSelected) => {
    if (isSelected) return colors.accent;
    if (tier === 'high') return colors.chartHigh;
    if (tier === 'medium') return colors.chartMedium;
    return colors.chartLow;
  };

  return (
    <View style={styles.chartWrap}>
      <View style={styles.chartBody}>
        <View style={[styles.chartTrack, { height: TRACK_HEIGHT, borderBottomColor: colors.hairlineStrong }]}>
          {/* Aligned Y-grid lines inside track */}
          {[0, 0.5, 1].map((ratio) => (
            <View
              key={ratio}
              pointerEvents="none"
              style={[
                styles.chartGridLine,
                {
                  bottom: ratio * TRACK_HEIGHT,
                  backgroundColor: colors.hairline,
                },
              ]}
            />
          ))}

          <View style={styles.chartBarsRow}>
            {items.map((item) => {
              const barH = item.amount > 0 ? Math.max(8, Math.round((item.amount / safeMax) * (TRACK_HEIGHT - 24))) : 3;
              const isSelected = selectedKey === item.key;
              const barColor = item.amount > 0 ? tierColor(item.tier, isSelected) : colors.hairlineStrong;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label}: ${item.formattedValue}`}
                  onPress={() => onSelect?.(item)}
                  style={styles.chartBarCol}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.chartBarVal,
                      typography.tabular,
                      { color: isSelected ? colors.inkPrimary : colors.inkMuted },
                    ]}
                  >
                    {item.compactValue ?? item.formattedValue ?? ''}
                  </Text>
                  <View
                    style={[
                      styles.chartBarFill,
                      {
                        height: barH,
                        backgroundColor: barColor,
                        borderWidth: isSelected ? 1.5 : 0,
                        borderColor: colors.inkPrimary,
                      },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.chartLabelsRow}>
          {items.map((item) => (
            <Text
              key={`lbl-${item.key}`}
              numberOfLines={1}
              style={[
                styles.chartAxisLabel,
                typography.tabular,
                { color: selectedKey === item.key ? colors.accentInk : colors.inkMuted },
              ]}
            >
              {item.label}
            </Text>
          ))}
        </View>
      </View>

      {legend.length > 0 ? (
        <View style={styles.chartLegendRow}>
          {legend.map((entry) => (
            <View key={entry.label} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: entry.color }]} />
              <Text style={[typography.caption, { color: colors.inkSecondary }]}>{entry.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  safe: { flex: 1 },
  scrollContent: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.base,
    gap: spacing.base,
  },
  stickyFooter: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  topBar: {
    minHeight: 56,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  topBarLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  topBarTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconHitBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBadgeText: {
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    borderRadius: radii.card,
    borderWidth: 1,
    padding: spacing.base,
    gap: spacing.sm,
  },
  button: {
    minHeight: 48,
    borderRadius: radii.control,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  inputGroup: {
    gap: spacing.xs,
  },
  inputBox: {
    borderWidth: 1,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    gap: spacing.sm,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  chip: {
    minHeight: 40,
    borderRadius: radii.control,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statCard: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'space-between',
  },
  statHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  tabsRow: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  tabItem: {
    minHeight: 40,
    borderRadius: radii.control,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionAction: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    gap: spacing.sm,
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: radii.card,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  sheetContainer: {
    maxHeight: '86%',
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: spacing.sm,
  },
  sheetHeader: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sheetScroll: {
    maxHeight: 620,
  },
  sheetBody: {
    padding: spacing.base,
    gap: spacing.md,
  },
  sheetFooter: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  chartWrap: {
    gap: spacing.md,
  },
  chartBody: {
    gap: spacing.xs,
  },
  chartTrack: {
    position: 'relative',
    borderBottomWidth: 1,
    justifyContent: 'flex-end',
  },
  chartGridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
  },
  chartBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.xs,
    height: '100%',
    paddingHorizontal: 2,
  },
  chartBarCol: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
    gap: 4,
  },
  chartBarVal: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  chartBarFill: {
    width: '72%',
    maxWidth: 34,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  chartLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  chartAxisLabel: {
    flex: 1,
    minWidth: 0,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '500',
  },
  chartLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
