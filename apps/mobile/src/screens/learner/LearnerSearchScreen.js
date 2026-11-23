import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../components/ui/AppIcon';
import {
  AppButton,
  AppInput,
  BadgePill,
  BottomSheetModal,
  EmptyStateBox,
  FilterChip,
  ScreenShell,
  SegmentTabs,
  SurfaceCard,
  TopAppBar,
} from '../../components/ui/Primitives';
import {
  canonicalAvailabilityOptions,
  canonicalFilterLabels,
  canonicalPostClassCatalog,
} from '../../shared/webSsotBridge';
import { useMobileAuth } from '../../store/MobileAuthContext';
import { formatVnd, useMobileDomain, useSavedTutors } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { spacing, typography } from '../../theme/tokens';

const AREA_CHIPS = ['Tất cả khu vực', 'Quận 1', 'Quận 3', 'Bình Thạnh', 'Thủ Đức', 'Online'];
const FEE_CAPS = [
  { key: 'all', label: 'Mọi mức phí', max: Number.POSITIVE_INFINITY },
  { key: '200', label: 'Dưới 200.000 đ', max: 200000 },
  { key: '250', label: 'Dưới 250.000 đ', max: 250000 },
  { key: '350', label: 'Dưới 350.000 đ', max: 350000 },
];

export default function LearnerSearchScreen({
  routeParams,
  navigate,
  openSwitcher,
  bottomTabs,
}) {
  const { colors } = useAppTheme();
  const { user } = useMobileAuth();
  const {
    tutorOfferings = [],
    profiles = [],
    classPosts = [],
    proposals = [],
    notifications = [],
    setClassPostStatus,
  } = useMobileDomain();
  const profileMap = useMemo(
    () => Object.fromEntries((profiles || []).map((p) => [p.id, p])),
    [profiles],
  );
  const userInitials = String(user?.fullName || 'HV')
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
  const [savedIds, setSavedIds] = useSavedTutors();

  const [activeTab, setActiveTab] = useState(routeParams?.initialTab || 'offerings');
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [selectedSubject, setSelectedSubject] = useState('Tất cả môn');
  const [selectedArea, setSelectedArea] = useState('Tất cả khu vực');
  const [selectedTime, setSelectedTime] = useState(canonicalFilterLabels.allTimes);
  const [feeCapKey, setFeeCapKey] = useState('all');

  const unreadCount = notifications.filter((n) => n.recipientId === user?.id && !n.isRead).length;
  const subjects = useMemo(
    () => [
      canonicalFilterLabels.allSubjects,
      ...Array.from(new Set(tutorOfferings.map((o) => o.subject).filter(Boolean))),
      ...(canonicalPostClassCatalog?.academicSubjects || []).slice(0, 4),
    ].filter((v, i, arr) => arr.indexOf(v) === i),
    [tutorOfferings],
  );

  const feeCapObj = FEE_CAPS.find((f) => f.key === feeCapKey) || FEE_CAPS[0];
  const filteredOfferings = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tutorOfferings.filter((o) => {
      if (o.paused || o.moderationStatus === 'rejected') return false;
      const fee = Number(o.feePerSessionMinor ?? o.price ?? 0);
      if (fee > feeCapObj.max) return false;
      if (
        selectedSubject !== canonicalFilterLabels.allSubjects &&
        !String(o.subject || '').toLowerCase().includes(selectedSubject.toLowerCase()) &&
        !(o.subjects || []).some((s) => s.toLowerCase().includes(selectedSubject.toLowerCase()))
      ) {
        return false;
      }
      if (
        selectedArea !== 'Tất cả khu vực' &&
        !String(o.area || o.location || o.format || '')
          .toLowerCase()
          .includes(selectedArea.toLowerCase())
      ) {
        return false;
      }
      if (
        selectedTime !== canonicalFilterLabels.allTimes &&
        !(o.availability || []).some((a) =>
          String(a).toLowerCase().includes(selectedTime.toLowerCase()),
        )
      ) {
        return false;
      }
      if (!q) return true;
      return [o.title, o.name, o.subject, o.university, o.level, o.scheduleSummary]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [tutorOfferings, query, feeCapObj, selectedSubject, selectedArea, selectedTime]);

  const myPosts = useMemo(
    () =>
      classPosts
        .filter((p) => p.learnerId === user?.id)
        .filter((p) =>
          !query.trim()
            ? true
            : [p.subject, p.grade, p.location, p.learningGoal]
                .filter(Boolean)
                .some((v) => String(v).toLowerCase().includes(query.trim().toLowerCase())),
        ),
    [classPosts, user?.id, query],
  );

  const activeFiltersCount =
    (selectedSubject !== canonicalFilterLabels.allSubjects ? 1 : 0) +
    (selectedArea !== 'Tất cả khu vực' ? 1 : 0) +
    (selectedTime !== canonicalFilterLabels.allTimes ? 1 : 0) +
    (feeCapKey !== 'all' ? 1 : 0);

  const toggleSaveOffering = (offeringId) => {
    setSavedIds((prev) =>
      prev.includes(offeringId) ? prev.filter((id) => id !== offeringId) : [...prev, offeringId],
    );
  };

  return (
    <ScreenShell
      header={
        <TopAppBar
          title="Tìm lớp & Gia sư"
          subtitle="Khám phá hoặc đăng nhu cầu riêng"
          unreadCount={unreadCount}
          onOpenNotifications={() => navigate('Notifications')}
          onOpenSwitcher={openSwitcher}
          onOpenProfile={() => navigate('LearnerProfile')}
          initials={userInitials}
        />
      }
      bottomTabs={bottomTabs}
    >
      <SegmentTabs
        tabs={[
          { key: 'offerings', label: 'Lớp gia sư mở', count: filteredOfferings.length },
          { key: 'my_posts', label: 'Tin tìm gia sư của bạn', count: myPosts.length },
        ]}
        activeKey={activeTab}
        onChange={setActiveTab}
      />

      <View style={styles.searchBarRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppInput
            value={query}
            onChangeText={setQuery}
            placeholder={
              activeTab === 'offerings'
                ? 'Tìm môn, tên gia sư, trường ĐH...'
                : 'Tìm trong các tin bạn đã đăng...'
            }
          />
        </View>
        {activeTab === 'offerings' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mở bộ lọc tìm kiếm"
            onPress={() => setFilterOpen(true)}
            style={[
              styles.filterBtn,
              {
                backgroundColor: activeFiltersCount > 0 ? colors.accentSubtle : colors.surface,
                borderColor: activeFiltersCount > 0 ? colors.accent : colors.hairlineStrong,
              },
            ]}
          >
            <AppIcon
              name="sliders-horizontal"
              size={18}
              color={activeFiltersCount > 0 ? colors.accentInk : colors.inkPrimary}
            />
            {activeFiltersCount > 0 ? (
              <Text style={[typography.meta, { color: colors.accentInk, fontWeight: '600' }]}>
                {activeFiltersCount}
              </Text>
            ) : null}
          </Pressable>
        ) : (
          <AppButton
            label="Đăng tin"
            icon="plus"
            fullWidth={false}
            onPress={() => navigate('LearnerPostClass')}
          />
        )}
      </View>

      {activeTab === 'offerings' ? (
        filteredOfferings.length === 0 ? (
          <EmptyStateBox
            icon="search"
            title="Không tìm thấy lớp phù hợp"
            description="Thử xóa bớt bộ lọc hoặc đăng tin tìm gia sư theo mức học phí mong muốn."
            action={
              <AppButton
                label="Đặt lại bộ lọc"
                variant="secondary"
                onPress={() => {
                  setQuery('');
                  setSelectedSubject(canonicalFilterLabels.allSubjects);
                  setSelectedArea('Tất cả khu vực');
                  setSelectedTime(canonicalFilterLabels.allTimes);
                  setFeeCapKey('all');
                }}
              />
            }
          />
        ) : (
          <View style={styles.listGap}>
            {filteredOfferings.map((o) => {
              const saved = savedIds.includes(o.id);
              const fee = o.feePerSessionMinor ?? o.price;
              return (
                <SurfaceCard key={o.id}>
                  <View style={styles.cardTop}>
                    <BadgePill label={`${o.subject} · ${o.level}`} tone="accent" />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={saved ? 'Bỏ lưu lớp này' : 'Lưu lớp học'}
                      hitSlop={10}
                      onPress={() => toggleSaveOffering(o.id)}
                      style={styles.bookmarkBtn}
                    >
                      <AppIcon
                        name="bookmark"
                        size={18}
                        color={saved ? colors.accent : colors.inkMuted}
                      />
                    </Pressable>
                  </View>

                  <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                    {o.title}
                  </Text>

                  <View style={styles.metaLine}>
                    <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {o.name}
                    </Text>
                    {o.verified || profileMap[o.tutorId]?.verified ? (
                      <BadgePill label="Đã eKYC" icon="shield-check" tone="success" />
                    ) : null}
                  </View>

                  <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                    {o.university} · {o.rating ? `${o.rating} ★ (${o.reviews} đánh giá)` : 'Gia sư mới'}
                  </Text>

                  <Text style={[typography.caption, { color: colors.inkMuted }]}>
                    {o.scheduleSummary || `${o.sessionMinutes} phút/buổi`} · {o.format}
                  </Text>

                  <View style={styles.priceActionBar}>
                    <View>
                      <Text style={[typography.meta, { color: colors.inkMuted }]}>Học phí cố định</Text>
                      <Text style={[typography.figureMd, { color: colors.accentInk }]}>
                        {formatVnd(fee)}/buổi
                      </Text>
                    </View>
                  </View>

                  <View style={styles.twoActionRow}>
                    <AppButton
                      label="Xem chi tiết"
                      variant="secondary"
                      onPress={() =>
                        navigate('TutorPublicProfile', {
                          offeringId: o.id,
                          tutorId: o.tutorId,
                        })
                      }
                      style={styles.halfBtn}
                    />
                    <AppButton
                      label="Đăng ký học"
                      variant="primary"
                      onPress={() =>
                        navigate('LearnerNewRequest', {
                          offeringId: o.id,
                          tutorId: o.tutorId,
                        })
                      }
                      style={styles.halfBtn}
                    />
                  </View>
                </SurfaceCard>
              );
            })}
          </View>
        )
      ) : myPosts.length === 0 ? (
        <EmptyStateBox
          icon="file-text"
          title="Bạn chưa đăng tin tìm gia sư nào"
          description="Tạo tin tìm gia sư theo môn học, lịch rảnh 4 tuần và học phí bạn đặt."
          action={
            <AppButton
              label="Đăng tin tìm lớp ngay"
              icon="plus"
              onPress={() => navigate('LearnerPostClass')}
            />
          }
        />
      ) : (
        <View style={styles.listGap}>
          {myPosts.map((post) => {
            const propCount = proposals.filter(
              (p) => p.classPostId === post.id && p.status !== 'withdrawn',
            ).length;
            const statusTone =
              post.status === 'open'
                ? 'accent'
                : post.status === 'awaiting_deposit'
                  ? 'warning'
                  : 'neutral';
            const statusLabel =
              post.status === 'open'
                ? 'Đang mở'
                : post.status === 'awaiting_deposit'
                  ? 'Chờ thanh toán ký quỹ'
                  : 'Đã đóng';
            return (
              <SurfaceCard key={post.id} accentRule={post.status === 'open'}>
                <View style={styles.cardTop}>
                  <BadgePill label={statusLabel} tone={statusTone} />
                  <Text style={[typography.cardTitle, typography.tabular, { color: colors.accentInk }]}>
                    {post.budgetAmount ? `${formatVnd(post.budgetAmount)}/buổi` : 'Thỏa thuận'}
                  </Text>
                </View>
                <Text style={[typography.sectionTitle, { color: colors.inkPrimary }]}>
                  {post.subject} · {post.grade}
                </Text>
                <Text style={[typography.caption, { color: colors.inkSecondary }]}>
                  {post.districtLabel || post.location} · {post.scheduleDesc}
                </Text>
                <Text style={[typography.meta, { color: colors.inkMuted }]}>
                  {propCount} hồ sơ ứng tuyển
                </Text>
                <View style={styles.twoActionRow}>
                  <AppButton
                    label="Xem đề xuất"
                    variant="primary"
                    onPress={() => navigate('LearnerRequests', { classPostId: post.id })}
                    style={styles.halfBtn}
                  />
                  <AppButton
                    label={post.status === 'open' ? 'Đóng tin' : 'Mở lại'}
                    variant="secondary"
                    onPress={() =>
                      setClassPostStatus(post.id, post.status === 'open' ? 'closed' : 'open')
                    }
                    style={styles.halfBtn}
                  />
                </View>
              </SurfaceCard>
            );
          })}
        </View>
      )}

      {/* Filter Bottom Sheet */}
      <BottomSheetModal
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Bộ lọc lớp gia sư"
        subtitle="Lọc theo tiêu chí thực tế"
        footer={
          <View style={styles.twoActionRow}>
            <AppButton
              label="Xóa bộ lọc"
              variant="secondary"
              onPress={() => {
                setSelectedSubject(canonicalFilterLabels.allSubjects);
                setSelectedArea('Tất cả khu vực');
                setSelectedTime(canonicalFilterLabels.allTimes);
                setFeeCapKey('all');
              }}
              style={styles.halfBtn}
            />
            <AppButton
              label="Áp dụng"
              onPress={() => setFilterOpen(false)}
              style={styles.halfBtn}
            />
          </View>
        }
      >
        <View style={styles.filterGroup}>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Môn học</Text>
          <View style={styles.chipWrap}>
            {subjects.map((sub) => (
              <FilterChip
                key={sub}
                label={sub}
                selected={selectedSubject === sub}
                onPress={() => setSelectedSubject(sub)}
              />
            ))}
          </View>
        </View>

        <View style={styles.filterGroup}>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Khu vực / Hình thức</Text>
          <View style={styles.chipWrap}>
            {AREA_CHIPS.map((area) => (
              <FilterChip
                key={area}
                label={area}
                selected={selectedArea === area}
                onPress={() => setSelectedArea(area)}
              />
            ))}
          </View>
        </View>

        <View style={styles.filterGroup}>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Khung giờ dạy</Text>
          <View style={styles.chipWrap}>
            {canonicalAvailabilityOptions.map((opt) => (
              <FilterChip
                key={opt}
                label={opt}
                selected={selectedTime === opt}
                onPress={() => setSelectedTime(opt)}
              />
            ))}
          </View>
        </View>

        <View style={styles.filterGroup}>
          <Text style={[typography.cardTitle, { color: colors.inkPrimary }]}>Mức học phí</Text>
          <View style={styles.chipWrap}>
            {FEE_CAPS.map((f) => (
              <FilterChip
                key={f.key}
                label={f.label}
                selected={feeCapKey === f.key}
                onPress={() => setFeeCapKey(f.key)}
              />
            ))}
          </View>
        </View>
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  filterBtn: {
    minWidth: 48,
    height: 46,
    paddingHorizontal: spacing.md,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  listGap: {
    gap: spacing.md,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  bookmarkBtn: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  priceActionBar: {
    paddingTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  twoActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  halfBtn: {
    flex: 1,
    minWidth: 0,
  },
  filterGroup: {
    gap: spacing.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
