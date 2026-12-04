import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  TIMELINE_END,
  TIMELINE_START,
  canPlaceWeeklySlot,
  layoutDayBlocks,
  latestAllowedStart,
  timeLabel,
  weekdays,
} from '../../shared/webSsotBridge';
import { useAppTheme } from '../../theme/ThemeContext';
import { radii, spacing, typography } from '../../theme/tokens';
import { LucianInlineAlert } from '../lucian/LucianToastAndAlert';
import { LineIcon } from './LineIcon';

const DAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HOUR_ROW_HEIGHT = 44;
const LEAD_IN_MINUTE = 300; // 05:00 visual-only non-interactive lead-in
const START_HOURS = Array.from({ length: 18 }, (_, idx) => 6 + idx); // 06:00..23:00

function normalizeWeekday(slot) {
  if (Number.isInteger(slot?.weekday) && slot.weekday >= 1 && slot.weekday <= 7) {
    return slot.weekday;
  }
  if (Number.isInteger(slot?.dayOfWeek)) {
    return slot.dayOfWeek === 0 ? 7 : slot.dayOfWeek;
  }
  if (typeof slot?.day === 'string') {
    const lower = slot.day.toLowerCase();
    if (lower.includes('2')) return 1;
    if (lower.includes('3')) return 2;
    if (lower.includes('4')) return 3;
    if (lower.includes('5')) return 4;
    if (lower.includes('6')) return 5;
    if (lower.includes('7')) return 6;
    if (lower.includes('cn') || lower.includes('chủ nhật')) return 7;
  }
  return 1;
}

/**
 * Rebuilt Coral Bloom 7-day Weekly Timeline preserving ALL protected UX rules:
 * - Visual-only non-interactive 05:00 lead-in header band (never bookable)
 * - Active 06:00–24:00 (360..1440) using shared layoutDayBlocks for zero-overlap multi-lane layout
 * - Overlap rejection / adjacent slot acceptance in picker mode
 * - Strict read-only mode on Official Tutor Timetable (zero edit controls)
 */
export function CoralWeeklyTimeline({
  blocks = [],
  mode = 'readonly', // 'readonly' | 'picker'
  selectedSlots = [],
  onChangeSlots,
  sessionMinutes = 90,
  onSelectBlock,
  embeddedHeight,
  initialDay = 1,
}) {
  const { colors } = useAppTheme();
  const [selectedDay, setSelectedDay] = useState(initialDay);
  const [feedback, setFeedback] = useState('');
  const scrollRef = useRef(null);

  const normalizedBlocks = useMemo(() => {
    const base = (blocks || []).map((b, idx) => ({
      ...b,
      id: b.id || `blk-${idx}`,
      weekday: normalizeWeekday(b),
      start: Number(b.start) || TIMELINE_START,
      end:
        Number(b.end) ||
        Math.min(TIMELINE_END, (Number(b.start) || TIMELINE_START) + sessionMinutes),
    }));
    const slotBlocks =
      mode === 'picker'
        ? (selectedSlots || []).map((s, idx) => ({
            id: s.id || `picked-${idx}`,
            weekday: normalizeWeekday(s),
            start: Number(s.start),
            end: Number(s.end) || Number(s.start) + sessionMinutes,
            title: `Khung ${idx + 1} (${timeLabel(Number(s.start))}–${timeLabel(
              Number(s.end) || Number(s.start) + sessionMinutes,
            )})`,
            subtitle: `${sessionMinutes} phút`,
            kind: 'picked',
            rawSlot: s,
          }))
        : [];
    return [...base, ...slotBlocks];
  }, [blocks, mode, selectedSlots, sessionMinutes]);

  const countsByDay = useMemo(() => {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
    normalizedBlocks.forEach((b) => {
      if (counts[b.weekday] !== undefined) counts[b.weekday] += 1;
    });
    return counts;
  }, [normalizedBlocks]);

  const dayBlocks = useMemo(
    () => normalizedBlocks.filter((b) => b.weekday === selectedDay),
    [normalizedBlocks, selectedDay],
  );

  useEffect(() => {
    if (!embeddedHeight || !scrollRef.current || dayBlocks.length === 0) return;
    const earliest = Math.min(...dayBlocks.map((b) => Number(b.start) || TIMELINE_START));
    const targetY = Math.max(0, ((earliest - TIMELINE_START) / 60) * HOUR_ROW_HEIGHT - 16);
    const id = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: targetY, animated: false });
    }, 60);
    return () => clearTimeout(id);
  }, [embeddedHeight, selectedDay, dayBlocks.length]);

  const laidOutBlocks = useMemo(() => {
    const laid = layoutDayBlocks(
      dayBlocks.map((b) => ({
        ...b,
        start: Math.max(TIMELINE_START, b.start),
        end: Math.min(TIMELINE_END, b.end),
      })),
    );
    return laid.map((b) => {
      const top = ((b.start - TIMELINE_START) / 60) * HOUR_ROW_HEIGHT;
      const height = Math.max(30, ((b.end - b.start) / 60) * HOUR_ROW_HEIGHT - 2);
      const laneCount = Math.max(1, Number(b.laneCount) || 1);
      const lane = Math.max(0, Number(b.lane) || 0);
      return { ...b, top, height, lane, laneCount };
    });
  }, [dayBlocks]);

  const activeDayMeta = weekdays.find((d) => d.weekday === selectedDay) || weekdays[0];
  const gridBodyHeight = START_HOURS.length * HOUR_ROW_HEIGHT;

  const blockColors = (kind) => {
    if (kind === 'picked' || kind === 'slot') {
      return { bg: colors.brandTint, border: colors.brand, text: colors.brandText };
    }
    if (kind === 'trial') {
      return { bg: colors.sunBg, border: colors.sunBorder, text: colors.sunText };
    }
    if (kind === 'busy') {
      return { bg: colors.dangerBg, border: colors.dangerBorder, text: colors.dangerText };
    }
    return { bg: colors.skyBg, border: colors.skyBorder, text: colors.skyText };
  };

  const handleTapHourRow = (hour) => {
    if (mode !== 'picker') return;
    setFeedback('');
    const candidateStart = hour * 60;
    const maxStart = latestAllowedStart(sessionMinutes);
    if (candidateStart > maxStart) {
      setFeedback(`Ca ${sessionMinutes} phút bắt đầu muộn nhất là ${timeLabel(maxStart)} để kết thúc trước 24:00.`);
      return;
    }
    const check = canPlaceWeeklySlot(
      selectedSlots,
      { weekday: selectedDay, start: candidateStart, end: candidateStart + sessionMinutes },
      { durationMinutes: sessionMinutes },
    );
    if (!check.ok) {
      setFeedback(check.error || 'Khung giờ bị trùng với buổi đã chọn.');
      return;
    }
    const nextSlots = [
      ...selectedSlots,
      {
        weekday: selectedDay,
        dayOfWeek: selectedDay === 7 ? 0 : selectedDay,
        dayLabel: activeDayMeta.label,
        start: candidateStart,
        end: candidateStart + sessionMinutes,
        startsAt: timeLabel(candidateStart),
        endsAt: timeLabel(candidateStart + sessionMinutes),
        timeRange: `${timeLabel(candidateStart)}–${timeLabel(candidateStart + sessionMinutes)}`,
      },
    ];
    onChangeSlots?.(nextSlots);
  };

  const handlePressBlock = (blk) => {
    if (mode === 'picker' && blk.kind === 'picked') {
      setFeedback('');
      onChangeSlots?.(
        selectedSlots.filter(
          (s) => !(normalizeWeekday(s) === blk.weekday && Number(s.start) === Number(blk.start)),
        ),
      );
      return;
    }
    onSelectBlock?.(blk);
  };

  return (
    <View style={[styles.wrap, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[
          styles.dayTabsRow,
          { backgroundColor: colors.surfaceSubtle, borderBottomColor: colors.border },
        ]}
      >
        {DAY_SHORT.map((shortLabel, idx) => {
          const wd = idx + 1;
          const active = wd === selectedDay;
          const count = countsByDay[wd] || 0;
          return (
            <Pressable
              key={shortLabel}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${weekdays[idx]?.label || shortLabel}, ${count} khung`}
              onPress={() => {
                setFeedback('');
                setSelectedDay(wd);
              }}
              style={[
                styles.dayTab,
                {
                  backgroundColor: active ? colors.brand : colors.surface,
                  borderColor: active ? colors.brand : colors.border,
                },
              ]}
            >
              <Text
                style={[
                  typography.meta,
                  { color: active ? colors.onBrand : colors.inkPrimary, fontWeight: '700' },
                ]}
              >
                {shortLabel}
              </Text>
              {count > 0 ? (
                <View
                  style={[
                    styles.countDot,
                    { backgroundColor: active ? 'rgba(255,255,255,0.28)' : colors.brandTint },
                  ]}
                >
                  <Text
                    style={[
                      styles.countNum,
                      { color: active ? colors.onBrand : colors.brandText },
                    ]}
                  >
                    {count}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <View
        style={[
          styles.dayInfoBar,
          { backgroundColor: colors.surface, borderBottomColor: colors.border },
        ]}
      >
        <Text style={[typography.bodyMedium, { color: colors.inkPrimary }]}>
          {activeDayMeta?.label || 'Thứ 2'}
        </Text>
        <Text style={[typography.meta, { color: colors.inkMuted }]}>
          {mode === 'picker'
            ? `Chạm dòng giờ (06:00–24:00) thêm ca ${sessionMinutes}p · Chạm khối để gỡ`
            : `${dayBlocks.length} mục trong ngày (06:00–24:00)`}
        </Text>
      </View>

      {feedback ? (
        <View style={{ padding: spacing.sm }}>
          <LucianInlineAlert tone="warning" message={feedback} onDismiss={() => setFeedback('')} />
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        showsVerticalScrollIndicator
        style={embeddedHeight ? { height: embeddedHeight } : undefined}
      >
        {/* Visual-only 05:00 lead-in header band (never bookable) */}
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.leadInRow,
            { backgroundColor: colors.surfaceSubtle, borderBottomColor: colors.border },
          ]}
        >
          <View style={styles.gutter}>
            <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
              {timeLabel(LEAD_IN_MINUTE)}
            </Text>
          </View>
          <View style={styles.leadInCell}>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>
              Giờ dẫn nhập (khung dạy bắt đầu từ 06:00)
            </Text>
          </View>
        </View>

        <View style={[styles.gridBody, { height: gridBodyHeight }]}>
          {START_HOURS.map((hour, rIdx) => (
            <Pressable
              key={hour}
              disabled={mode !== 'picker'}
              onPress={() => handleTapHourRow(hour)}
              style={({ pressed }) => [
                styles.hourRow,
                {
                  top: rIdx * HOUR_ROW_HEIGHT,
                  height: HOUR_ROW_HEIGHT,
                  borderBottomColor: colors.border,
                  backgroundColor: pressed && mode === 'picker' ? colors.brandTint : 'transparent',
                },
              ]}
            >
              <View style={styles.gutter}>
                <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
                  {timeLabel(hour * 60)}
                </Text>
              </View>
              <View style={[styles.hourLane, { borderLeftColor: colors.border }]}>
                {mode === 'picker' ? (
                  <Text style={[typography.meta, { color: colors.inkMuted, opacity: 0.45 }]}>
                    + Thêm {timeLabel(hour * 60)}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          ))}

          <View pointerEvents="box-none" style={styles.blocksOverlay}>
            {laidOutBlocks.map((blk) => {
              const tone = blockColors(blk.kind);
              const laneWidthPct = 100 / blk.laneCount;
              const leftPct = blk.lane * laneWidthPct;
              const canPress =
                (mode === 'picker' && blk.kind === 'picked') ||
                (mode === 'readonly' && typeof onSelectBlock === 'function');

              return (
                <Pressable
                  key={blk.id}
                  disabled={!canPress}
                  onPress={() => handlePressBlock(blk)}
                  style={({ pressed }) => [
                    styles.blockCard,
                    {
                      top: blk.top + 1,
                      height: blk.height,
                      left: `${leftPct + 0.8}%`,
                      width: `${laneWidthPct - 1.6}%`,
                      backgroundColor: tone.bg,
                      borderColor: tone.border,
                      borderLeftWidth: 3.5,
                      opacity: pressed && canPress ? 0.84 : 1,
                    },
                  ]}
                >
                  <Text numberOfLines={1} style={[typography.meta, { color: tone.text, fontWeight: '800' }]}>
                    {blk.title}
                  </Text>
                  <Text numberOfLines={1} style={[typography.meta, typography.tabular, { color: colors.inkSecondary }]}>
                    {blk.subtitle || `${timeLabel(blk.start)}–${timeLabel(blk.end)}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View
          style={[
            styles.endCapRow,
            { backgroundColor: colors.surfaceSubtle, borderTopColor: colors.border },
          ]}
        >
          <View style={styles.gutter}>
            <Text style={[typography.meta, typography.tabular, { color: colors.inkMuted }]}>
              24:00
            </Text>
          </View>
          <View style={styles.leadInCell}>
            <Text style={[typography.meta, { color: colors.inkMuted }]}>Kết thúc khung giờ trong ngày</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  dayTabsRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
  },
  dayTab: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  countDot: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countNum: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  dayInfoBar: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    gap: 2,
  },
  leadInRow: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  endCapRow: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
  },
  gutter: {
    width: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  leadInCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: spacing.sm,
  },
  gridBody: {
    position: 'relative',
  },
  hourRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
  },
  hourLane: {
    flex: 1,
    height: '100%',
    borderLeftWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingTop: 6,
  },
  blocksOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 60,
    right: 6,
  },
  blockCard: {
    position: 'absolute',
    borderRadius: radii.sm,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    justifyContent: 'center',
    gap: 1,
  },
});
