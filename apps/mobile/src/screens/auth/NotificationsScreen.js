import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { AppIcon } from '../../components/ui/AppIcon';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

function formatNotifDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function NotificationsScreen({ onBack, onNavigate }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    notifications = [],
    markNotificationAsRead,
    markAllNotificationsAsRead,
  } = useMobileDomain();

  const list = [...notifications]
    .filter((n) => n.recipientId === user?.id)
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const unreadCount = list.filter((n) => !n.isRead).length;

  const handleOpenNotif = (item) => {
    markNotificationAsRead(item.id);
    if (item.link?.includes('/learner/my-classes')) {
      onNavigate('LearnerMyClasses');
    } else if (item.link?.includes('/tutor/find-students')) {
      onNavigate('TutorFindStudents');
    } else if (item.link?.includes('/tutor/requests')) {
      onNavigate('TutorRequests');
    } else if (item.link?.includes('/tutor/classes')) {
      onNavigate('TutorClasses');
    } else {
      onBack();
    }
  };

  return (
    <ScreenShell
      header={<TopAppBar title="Thông báo" subtitle="Cập nhật mới" onBack={onBack} />}
    >
      {unreadCount > 0 ? (
        <View style={styles.topActionRow}>
          <BadgePill label={`${unreadCount} thông báo chưa đọc`} tone="accent" />
          <AppButton
            label="Đánh dấu đã đọc tất cả"
            variant="ghost"
            fullWidth={false}
            onPress={() => markAllNotificationsAsRead(user?.id)}
          />
        </View>
      ) : null}

      {list.length === 0 ? (
        <EmptyStateBox
          icon="bell"
          title="Chưa có thông báo mới"
          description="Mọi cập nhật về đơn ứng tuyển, lịch học và giao dịch ví sẽ hiển thị tại đây."
        />
      ) : (
        <View style={styles.list}>
          {list.map((item) => (
            <SurfaceCard
              key={item.id}
              accentRule={!item.isRead}
              onPress={() => handleOpenNotif(item)}
            >
              <View style={styles.rowHead}>
                <AppIcon
                  name={item.type === 'sos_alert' ? 'siren' : 'bell'}
                  size={18}
                  color={item.isRead ? colors.inkMuted : colors.accent}
                />
                <Text style={[typography.cardTitle, { color: colors.inkPrimary, flex: 1, minWidth: 0 }]}>
                  {item.title}
                </Text>
                {!item.isRead ? <View style={[styles.dot, { backgroundColor: colors.accent }]} /> : null}
              </View>
              <Text style={[typography.body, { color: colors.inkSecondary }]}>{item.message}</Text>
              <Text style={[typography.meta, { color: colors.inkMuted }]}>
                {formatNotifDate(item.createdAt)}
              </Text>
            </SurfaceCard>
          ))}
        </View>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  topActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  list: {
    gap: spacing.md,
  },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
});
