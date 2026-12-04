import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CoralBadge, CoralButton, CoralInput } from '../../components/coral/CoralControls';
import { CoralIcon3D, subjectToCoralIconName } from '../../components/coral/CoralIcon3D';
import { CoralCard, CoralHeader, CoralScreen } from '../../components/coral/CoralLayout';
import { LineIcon } from '../../components/coral/LineIcon';
import { LucianBottomSheet } from '../../components/lucian/LucianBottomSheet';
import { LucianCategoryBar } from '../../components/lucian/LucianCategoryBar';
import { LucianEmptySearch } from '../../components/lucian/LucianEmptySearch';
import { canonicalCategoryPills, canonicalTutorOfferings } from '../../shared/webSsotBridge';
import { formatVnd, useMobileDomain, useSavedTutors } from '../../store/MobileDomainContext';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';

const FORMAT_FILTERS = ['Tất cả', 'Tại nhà', 'Online'];
const FEE_CAPS = [
  { id: 'all', label: 'Mọi mức phí', max: Infinity },
  { id: '200', label: 'Dưới 200k', max: 200000 },
  { id: '300', label: 'Dưới 300k', max: 300000 },
];

/**
 * M08 — Learner Search Screen (Search Offerings + Filter Bottom Sheet + Bookmarks).
 */
export default function LearnerSearchScreen({ navigate, bottomTabs, headerChrome = {} }) {
  const { colors } = useAppTheme();
  const { tutorOfferings = [], profiles = [], toggleSavedTutor } = useMobileDomain();
  const [savedIds = []] = useSavedTutors();

  const [query, setQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [formatFilter, setFormatFilter] = useState('Tất cả');
  const [feeCapId, setFeeCapId] = useState('all');
  const [filterOpen, setFilterOpen] = useState(false);

  const categoryItems = useMemo(() => {
    const raw = canonicalCategoryPills || [];
    return raw.slice(0, 8).map((cat, idx) => {
      const label = typeof cat === 'string' ? cat : cat?.label || cat?.name || '';
      const isAll = idx === 0 || label.toLowerCase().includes('tất cả');
      return {
        key: isAll ? 'all' : label,
        label: isAll ? 'Tất cả môn' : label,
        icon3d: isAll ? 'graduation_books' : subjectToCoralIconName(label),
      };
    });
  }, []);

  const combinedOfferings = useMemo(() => {
    const byId = new Map();
    [...(canonicalTutorOfferings || []), ...(tutorOfferings || [])].forEach((item) => {
      if (item?.id) byId.set(item.id, item);
    });
    return [...byId.values()].filter((o) => o.moderationStatus !== 'archived' && o.status !== 'archived');
  }, [tutorOfferings]);

  const maxFee = FEE_CAPS.find((f) => f.id === feeCapId)?.max ?? Infinity;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return combinedOfferings.filter((item) => {
      const fee = Number(item.price ?? item.feePerSessionMinor ?? item.fee ?? 0);
      if (fee > maxFee) return false;
      if (formatFilter !== 'Tất cả') {
        const fmt = `${item.format || ''} ${(item.formats || []).join(' ')}`.toLowerCase();
        if (!fmt.includes(formatFilter.toLowerCase())) return false;
      }
      if (selectedSubject !== 'all') {
        const subj = `${item.subject || ''} ${(item.subjects || []).join(' ')}`.toLowerCase();
        if (!subj.includes(selectedSubject.toLowerCase())) return false;
      }
      if (!q) return true;
      const tutor = (profiles || []).find((p) => p.id === item.tutorId);
      const hay = `${item.title || ''} ${item.classTitle || ''} ${item.subject || ''} ${item.name || tutor?.name || ''} ${item.area || tutor?.location || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [combinedOfferings, query, selectedSubject, formatFilter, maxFee, profiles]);

  const activeFilterCount = (formatFilter !== 'Tất cả' ? 1 : 0) + (feeCapId !== 'all' ? 1 : 0);

  return (
    <CoralScreen
      bottomTabs={bottomTabs}
      header={
        <CoralHeader
          title="Tìm lớp & gia sư"
          subtitle={`${filtered.length} lớp phù hợp`}
          showThemeToggle
          {...headerChrome}
        />
      }
    >
      <View style={styles.searchRow}>
        <CoralInput
          value={query}
          onChangeText={setQuery}
          placeholder="Tìm theo môn, tên gia sư hoặc khu vực..."
          style={{ flex: 1 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mở bộ lọc"
          onPress={() => setFilterOpen(true)}
          style={[
            styles.filterBtn,
            {
              backgroundColor: activeFilterCount > 0 ? colors.brandTint : colors.surface,
              borderColor: activeFilterCount > 0 ? colors.brand : colors.borderStrong,
            },
          ]}
        >
          <LineIcon
            name="sliders-horizontal"
            size={18}
            color={activeFilterCount > 0 ? colors.brandText : colors.inkPrimary}
          />
          {activeFilterCount > 0 ? (
            <View style={[styles.filterDot, { backgroundColor: colors.brand }]}>
              <Text style={styles.filterDotText}>{activeFilterCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <LucianCategoryBar items={categoryItems} activeKey={selectedSubject} onSelect={setSelectedSubject} />

      {filtered.length === 0 ? (
        <LucianEmptySearch
          suggestions={[
            ...(selectedSubject !== 'all'
              ? [{
                  key: 'subj',
                  currentLabel: `Môn: ${selectedSubject}`,
                  resultCount: combinedOfferings.length,
                  onRemove: () => setSelectedSubject('all'),
                }]
              : []),
            ...(formatFilter !== 'Tất cả'
              ? [{
                  key: 'fmt',
                  currentLabel: `Hình thức: ${formatFilter}`,
                  resultCount: combinedOfferings.length,
                  onRemove: () => setFormatFilter('Tất cả'),
                }]
              : []),
            ...(feeCapId !== 'all'
              ? [{
                  key: 'fee',
                  currentLabel: 'Giới hạn học phí',
                  resultCount: combinedOfferings.length,
                  onRemove: () => setFeeCapId('all'),
                }]
              : []),
          ]}
          onResetAll={() => {
            setQuery('');
            setSelectedSubject('all');
            setFormatFilter('Tất cả');
            setFeeCapId('all');
          }}
        />
      ) : (
        <View style={styles.listGap}>
          {filtered.map((item) => {
            const tutor = (profiles || []).find((p) => p.id === item.tutorId);
            const fee = Number(item.price ?? item.feePerSessionMinor ?? item.fee ?? 0);
            const isSaved = savedIds.includes(item.tutorId);
            return (
              <CoralCard
                key={item.id}
                onPress={() =>
                  navigate?.('TutorPublicProfile', {
                    tutorId: item.tutorId,
                    offeringId: item.id,
                  })
                }
              >
                <View style={styles.cardTop}>
                  <CoralIcon3D
                    name={subjectToCoralIconName(item.subject)}
                    size={44}
                    pedestal
                    tone="coral"
                  />
                  <View style={styles.cardCol}>
                    <Text numberOfLines={2} style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
                      {item.title || item.classTitle || `${item.subject} · ${item.level || ''}`}
                    </Text>
                    <Text numberOfLines={1} style={[typography.caption, { color: colors.inkSecondary }]}>
                      {item.name || tutor?.name || 'Gia sư đối tác'} · {item.area || tutor?.location || 'TP.HCM'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={isSaved ? 'Bỏ lưu gia sư' : 'Lưu gia sư'}
                    hitSlop={8}
                    onPress={() => toggleSavedTutor?.(item.tutorId)}
                  >
                    <LineIcon
                      name="bookmark"
                      size={20}
                      color={isSaved ? colors.brand : colors.inkMuted}
                    />
                  </Pressable>
                </View>

                <View style={styles.cardMetaRow}>
                  <CoralBadge tone="coral" label={`${formatVnd(fee)}/buổi`} />
                  <CoralBadge tone="sky" label={item.format || 'Tại nhà'} />
                  {tutor?.rating ? (
                    <CoralBadge tone="sun" icon="star" label={`${tutor.rating}`} />
                  ) : null}
                </View>
              </CoralCard>
            );
          })}
        </View>
      )}

      <LucianBottomSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Bộ lọc nâng cao"
        subtitle="Tinh chỉnh theo hình thức học & ngân sách"
        footer={<CoralButton label={`Xem ${filtered.length} kết quả`} onPress={() => setFilterOpen(false)} />}
      >
        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Hình thức học
        </Text>
        <View style={styles.chipWrap}>
          {FORMAT_FILTERS.map((fmt) => {
            const active = formatFilter === fmt;
            return (
              <Pressable
                key={fmt}
                onPress={() => setFormatFilter(fmt)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>
                  {fmt}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[typography.caption, { color: colors.inkSecondary, fontWeight: '700' }]}>
          Học phí mỗi buổi
        </Text>
        <View style={styles.chipWrap}>
          {FEE_CAPS.map((cap) => {
            const active = feeCapId === cap.id;
            return (
              <Pressable
                key={cap.id}
                onPress={() => setFeeCapId(cap.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.brand : colors.surfaceSubtle,
                    borderColor: active ? colors.brand : colors.border,
                  },
                ]}
              >
                <Text style={[typography.meta, { color: active ? colors.onBrand : colors.inkPrimary }]}>
                  {cap.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </LucianBottomSheet>
    </CoralScreen>
  );
}

const styles = StyleSheet.create({
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  filterBtn: {
    width: 48,
    height: 48,
    borderRadius: radii.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  filterDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterDotText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
  listGap: {
    gap: spacing.sm,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  cardCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cardMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  filterChip: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    justifyContent: 'center',
  },
});
