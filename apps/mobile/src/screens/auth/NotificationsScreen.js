import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M06 — Notifications Inbox (Strictly scoped to current user.id, synced with Web SSOT).
 */
export default function NotificationsScreen({ goBack, navigate }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { notifications = [], markNotificationAsRead, markAllNotificationsAsRead } = useMobileDomain();
  const [filter, setFilter] = useState('all');

  const userNotifs = useMemo(
    () =>
      (notifications || [])
        .filter((n) => n.recipientId === user?.id)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
    [notifications, user?.id],
  );

  const visible = useMemo(
    () => (filter === 'unread' ? userNotifs.filter((n) => !n.isRead) : userNotifs),
    [userNotifs, filter],
  );

  const unreadCount = userNotifs.filter((n) => !n.isRead).length;

  const handleOpen = (item) => {
    markNotificationAsRead?.(item.id);
    const route = String(item.route || item.targetRoute || '').toLowerCase();
    const isTutor = user?.role === 'tutor';
    if (route.includes('wallet') || route.includes('income')) {
      navigate?.(isTutor ? 'TutorWallet' : 'LearnerWallet');
      return;
    }
    if (route.includes('appeal')) {
      navigate?.('UserAppeals');
      return;
    }
    if (route.includes('request')) {
      navigate?.(isTutor ? 'TutorRequests' : 'LearnerRequests');
      return;
    }
    if (item.lessonId || route.includes('class')) {
      navigate?.(isTutor ? 'TutorClasses' : 'LearnerMyClasses');
    }
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Thông báo"
          subtitle={`${unreadCount} chưa đọc`}
          onBack={goBack}
          showThemeToggle
        />
      }
    >
      <View style={styles.topActions}>
        <LucianCategoryBar
          items={[
            { key: 'all', label: `Tất cả (${userNotifs.length})` },
            { key: 'unread', label: `Chưa đọc (${unreadCount})` },
          ]}
          activeKey={filter}
          onSelect={setFilter}
          style={{ flex: 1 }}
        />
        {unreadCount > 0 ? (
          <CoralButton
            label="Đọc tất cả"
            variant="ghost"
            size="sm"
            onPress={() => markAllNotificationsAsRead?.(user?.id)}
          />
        ) : null}
      </View>

      {visible.length === 0 ? (
        <CoralEmptyState
          icon3d="empty_messages"
          title="Không có thông báo mới"
          message="Khi có lớp học, đề xuất gia sư hoặc biến động số dư, thông báo sẽ hiện tại đây."
        />
      ) : (
        <View style={styles.listGap}>
          {visible.map((item) => (
            <CoralCard
              key={item.id}
              variant={item.isRead ? 'default' : 'coralTint'}
              onPress={() => handleOpen(item)}
            >
              <View style={styles.row}>
                <CoralIcon3D
                  name={item.isRead ? 'bell' : 'sparkle-star'}
                  size={36}
                  pedestal
                  tone={item.isRead ? 'neutral' : 'coral'}
                />
                <View style={styles.body}>
                  <View style={styles.titleRow}>
                    <Text
                      numberOfLines={1}
                      style={[typography.bodyMedium, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}
                    >
                      {item.title || 'Thông báo hệ thống'}
                    </Text>
                    {!item.isRead ? <CoralBadge tone="coral" label="Mới" /> : null}
                  </View>
                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {item.body || item.message}
                  </Text>
                  <Text style={[typography.meta, { color: colors.inkMuted }]}>
                    {String(item.createdAt || '').slice(0, 16).replace('T', ' ')}
                  </Text>
                </View>
              </View>
            </CoralCard>
          ))}
        </View>
      )}
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  listGap: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
});
