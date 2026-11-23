import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  AppButton,
  BadgePill,
  EmptyStateBox,
  ScreenShell,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

export default function TutorOfferingsManageScreen({
  navigate,
  goBack,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const { tutorOfferings = [], tutorId, deleteOffering, updateOffering } = useMobileDomain();
  const [banner, setBanner] = useState('');

  const myOfferings = useMemo(
    () =>
      tutorOfferings.filter(
        (o) => o.tutorId === tutorId || o.accountId === user?.id,
      ),
    [tutorOfferings, tutorId, user?.id],
  );

  const handleTogglePause = (offering) => {
    const res = updateOffering(offering.id, { paused: !offering.paused });
    if (res?.ok) {
      setBanner(offering.paused ? `Đã mở lại gói "${offering.title}".` : `Đã tạm ẩn gói "${offering.title}".`);
    }
  };

  const handleDelete = (offering) => {
    const res = deleteOffering(offering.id);
    if (res?.ok) {
      setBanner(`Đã xóa gói "${offering.title}".`);
    }
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Quản lý gói mở lớp"
          subtitle={`${myOfferings.length} lớp bạn đã tạo`}
          onBack={goBack}
          rightSlot={
            <AppButton
              label="Tạo mới"
              icon="plus"
              fullWidth={false}
              onPress={() => navigate('TutorPostClass')}
            />
          }
        />
      }
    >
      {banner ? (
        <SurfaceCard accentRule>
          <Text style={[typography.bodyMedium, { color: colors.positive }]}>{banner}</Text>
        </SurfaceCard>
      ) : null}

      {myOfferings.length === 0 ? (
        <EmptyStateBox
          icon="book-open"
          title="Bạn chưa có gói mở lớp nào"
          description="Tạo gói lớp 4 tuần với học phí và khung giờ cố định để học viên dễ dàng đăng ký."
          action={
            <AppButton
              label="Tạo gói mở lớp đầu tiên"
              icon="plus"
              onPress={() => navigate('TutorPostClass')}
            />
          }
        />
      ) : (
        <View style={styles.listGap}>
          {myOfferings.map((o) => {
            const fee = o.feePerSessionMinor ?? o.price;
            return (
              <SurfaceCard key={o.id} accentRule={!o.paused}>
                <View style={styles.rowBetween}>
                  <BadgePill label={`${o.subject} · ${o.level}`} tone="accent" />
                  <BadgePill
                    label={o.paused ? 'Đang tạm ẩn' : 'Đang hiển thị'}
                    tone={o.paused ? 'warning' : 'success'}
                  />
                </View>

                <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                  {o.title}
                </Text>

                <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                  {o.scheduleSummary || `${o.sessionMinutes} phút/buổi`} · {o.format}
                </Text>

                <View style={styles.rowBetween}>
                  <Text style={[typography.figureMd, { color: colors.accentInk }]}>
                    {formatVnd(fee)}/buổi
                  </Text>
                  <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                    Khóa {o.durationWeeks || 4} tuần · {o.totalSessions || 8} buổi
                  </Text>
                </View>

                <View style={styles.btnGrid}>
                  <AppButton
                    label="Xem trước"
                    variant="secondary"
                    icon="eye"
                    onPress={() =>
                      navigate('TutorPublicProfile', {
                        offeringId: o.id,
                        tutorId: o.tutorId,
                        previewOnly: true,
                      })
                    }
                    style={styles.gridBtn}
                  />
                  <AppButton
                    label="Chỉnh sửa"
                    variant="secondary"
                    icon="edit-3"
                    onPress={() => navigate('TutorPostClass', { offeringId: o.id })}
                    style={styles.gridBtn}
                  />
                  <AppButton
                    label={o.paused ? 'Mở lại' : 'Tạm ẩn'}
                    variant="secondary"
                    onPress={() => handleTogglePause(o)}
                    style={styles.gridBtn}
                  />
                  <AppButton
                    label="Xóa"
                    variant="danger"
                    icon="trash-2"
                    onPress={() => handleDelete(o)}
                    style={styles.gridBtn}
                  />
                </View>
              </SurfaceCard>
            );
          })}
        </View>
      )}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  listGap: {
    gap: spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  btnGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  gridBtn: {
    flexBasis: '47%',
    flexGrow: 1,
    minWidth: 120,
  },
});
