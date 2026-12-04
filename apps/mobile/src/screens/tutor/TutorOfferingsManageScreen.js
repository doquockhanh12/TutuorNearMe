import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralEmptyState } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianInlineAlert } from '../../components/lucian/LucianToastAndAlert';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useTutorProfile } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

/**
 * M21 — Tutor Offerings Management Screen (strictly scoped to current tutorId/account).
 */
export default function TutorOfferingsManageScreen({ navigate, goBack }) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const [tutorProfile] = useTutorProfile();
  const { tutorOfferings = [], deleteOffering } = useMobileDomain();
  const [notice, setNotice] = useState(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState(null);

  const myOfferings = useMemo(
    () =>
      (tutorOfferings || []).filter(
        (o) => o.tutorId === tutorProfile?.id || o.tutorAccountId === user?.id || o.accountId === user?.id,
      ),
    [tutorOfferings, tutorProfile?.id, user?.id],
  );

  const confirmDelete = () => {
    if (!pendingDeleteItem) return;
    const res = deleteOffering?.(pendingDeleteItem.id);
    setPendingDeleteItem(null);
    if (res?.error) {
      setNotice({ tone: 'danger', msg: res.error });
      return;
    }
    setNotice({ tone: 'info', msg: 'Đã xóa gói lớp khỏi danh sách hiển thị.' });
  };

  return (
    <CoralScreen
      header={
        <CoralHeader
          title="Gói lớp đang mở"
          subtitle={`${myOfferings.length} lớp nhận học viên`}
          onBack={goBack}
          showThemeToggle
          rightSlot={
            <CoralButton label="Thêm mới" icon="plus" onPress={() => navigate?.('TutorPostClass')} />
          }
        />
      }
    >
      {notice ? (
        <LucianInlineAlert tone={notice.tone} message={notice.msg} onDismiss={() => setNotice(null)} />
      ) : null}

      {myOfferings.length === 0 ? (
        <CoralEmptyState
          icon3d="empty_offerings"
          title="Bạn chưa đăng gói lớp nào"
          message="Tạo gói lớp với học phí và khung giờ cố định để học viên dễ dàng đăng ký."
          actionLabel="Mở lớp ngay"
          onAction={() => navigate?.('TutorPostClass')}
        />
      ) : (
        <View style={styles.listGap}>
          {myOfferings.map((item) => {
            const fee = Number(item.price ?? item.feePerSessionMinor ?? item.fee ?? 0);
            const isOpen = item.published !== false;
            return (
              <CoralCard key={item.id} style={{ gap: spacing.sm }}>
                <View style={styles.rowTop}>
                  <CoralIcon3D name={subjectToCoralIconName(item.subject)} size={42} pedestal tone="coral" />
                  <View style={styles.rowCol}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {item.title || item.classTitle || item.subject}
                    </Text>
                    <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                      {[item.level, item.format || 'Tại nhà', item.location || item.area].filter(Boolean).join(' · ')}
                    </Text>
                    <Text style={[typography.meta, { color: colors.inkMuted }]}>
                      {item.durationWeeks || 4} tuần · {item.totalSessions || 8} buổi
                      {item.scheduleSummary ? ` · ${item.scheduleSummary}` : ''}
                    </Text>
                  </View>
                </View>

                <View style={styles.footRow}>
                  <View style={styles.badgePair}>
                    <CoralBadge tone="coral" label={`${formatVnd(fee)}/buổi`} />
                    <CoralBadge tone={isOpen ? 'lime' : 'neutral'} label={isOpen ? 'Đang mở' : 'Đã ẩn'} />
                  </View>
                  <View style={styles.btnPair}>
                    <CoralButton
                      label="Sửa"
                      variant="outline"
                      icon="edit-3"
                      onPress={() => navigate?.('TutorPostClass', { offeringId: item.id })}
                      style={{ flex: 1 }}
                    />
                    <CoralButton
                      label="Xóa"
                      variant="danger"
                      icon="trash-2"
                      onPress={() => setPendingDeleteItem(item)}
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}

      <LucianBottomSheet
        visible={Boolean(pendingDeleteItem)}
        onClose={() => setPendingDeleteItem(null)}
        title="Xác nhận xóa gói lớp"
        subtitle={pendingDeleteItem?.title || pendingDeleteItem?.subject}
        footer={
          <View style={styles.btnPair}>
            <CoralButton
              label="Hủy"
              variant="outline"
              onPress={() => setPendingDeleteItem(null)}
              style={{ flex: 1 }}
            />
            <CoralButton label="Xóa gói lớp" variant="danger" onPress={confirmDelete} style={{ flex: 1 }} />
          </View>
        }
      >
        <Text style={[typography.body, { color: colors.inkSecondary }]}>
          Gói lớp sẽ bị gỡ khỏi danh sách Tìm gia sư công khai. Các buổi học đã chốt trước đó vẫn được giữ nguyên.
        </Text>
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  listGap: {
    gap: spacing.sm,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  footRow: {
    gap: spacing.sm,
  },
  badgePair: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  btnPair: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
});
