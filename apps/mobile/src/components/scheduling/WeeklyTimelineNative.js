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
import { AppIcon } from '../ui/AppIcon';

const DAY_SHORT = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const HOUR_ROW_HEIGHT = 44;
const LEAD_IN_MINUTE = 300; // 05:00 visual-only non-interactive lead-in
const START_HOURS = Array.from({ length: 18 }, (_, idx) => 6 + idx); // 06:00 .. 23:00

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
 * Shared 7-day weekly timeline for both Read-Only views and Slot-Picker forms.
 * - Visual-only 05:00 lead-in header band (never bookable)
 * - Active 06:00–24:00 (360..1440) using shared `timelineGeometry` + `layoutDayBlocks`
 */
export default function WeeklyTimelineNative({
  blocks = [], // { id, weekday|dayOfWeek|day, start, end, title, subtitle, kind: 'class'|'slot'|'busy', colorTone }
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
      end: Number(b.end) || Math.min(TIMELINE_END, (Number(b.start) || TIMELINE_START) + sessionMinutes),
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
    const targetY = Math.max(0, ((earliest - TIMELINE_START) / 60) * HOUR_ROW_HEIGHT - 20);
    const id = setTimeout(() => {
      scrollRef.current?.scrollTo({ y: targetY, animated: false });
    }, 60);
    return () => clearTimeout(id);
  }, [embeddedHeight, selectedDay, dayBlocks.length]);

  // Use shared geometry `layoutDayBlocks` for zero-overlap multi-column side-by-side layout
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
      const height = Math.max(28, ((b.end - b.start) / 60) * HOUR_ROW_HEIGHT - 2);
      const colSpan = Math.max(1, b.totalColumns || 1);
      const colIndex = Math.min(colSpan - 1, b.column || 0);
      return {
        ...b,
        top,
        height,
        leftPct: `${(colIndex / colSpan) * 100}%`,
        widthPct: `${100 / colSpan}%`,
      };
    });
  }, [dayBlocks]);

  const handleTapHour = (hour) => {
    if (mode !== 'picker' || typeof onChangeSlots !== 'function') return;
    setFeedback('');
    const startMinute = hour * 60;
    const maxStart = latestAllowedStart(sessionMinutes);
    if (startMinute > maxStart) {
      setFeedback(
        `Buổi ${sessionMinutes} phút kết thúc sau 24:00 nếu bắt đầu lúc ${timeLabel(startMinute)}. Vui lòng chọn muộn nhất ${timeLabel(maxStart)}.`,
      );
      return;
    }
    const existing = (selectedSlots || []).find(
      (s) => normalizeWeekday(s) === selectedDay && startMinute >= s.start && startMinute < s.end,
    );
    if (existing) {
      const next = selectedSlots.filter((s) => s !== existing);
      onChangeSlots(next);
      return;
    }
    const normalizedCurrent = (selectedSlots || []).map((s) => ({
      ...s,
      weekday: normalizeWeekday(s),
    }));
    if (!canPlaceWeeklySlot(normalizedCurrent, selectedDay, startMinute, sessionMinutes)) {
      setFeedback('Khung giờ bị trùng với khung bạn đã chọn trong ngày này.');
      return;
    }
    const dow = selectedDay === 7 ? 0 : selectedDay;
    const endMinute = startMinute + sessionMinutes;
    const nextSlot = {
      weekday: selectedDay,
      dayOfWeek: dow,
      dayLabel: weekdays[selectedDay - 1] || 'Thứ 2',
      start: startMinute,
      end: endMinute,
      startsAt: timeLabel(startMinute),
      endsAt: timeLabel(endMinute),
      timeRange: `${timeLabel(startMinute)}–${timeLabel(endMinute)}`,
    };
    onChangeSlots([...(selectedSlots || []), nextSlot]);
  };

  const blockStyleFor = (b) => {
    if (b.kind === 'picked' || b.kind === 'slot') {
      return { bg: colors.accentSubtle, border: colors.accent, text: colors.accentInk };
    }
    if (b.kind === 'trial') {
      return { bg: colors.warningBg, border: colors.warning, text: colors.warning };
    }
    if (b.kind === 'busy') {
      return { bg: colors.surfaceRaised, border: colors.hairlineStrong, text: colors.inkMuted };
    }
    return { bg: colors.escrowBg, border: colors.escrow, text: colors.escrow };
  };

  const timelineContent = (
    <View style={styles.timelineInner}>
      {/* Visual-only 05:00 lead-in band (strictly non-interactive per specification) */}
      <View
        style={[
          styles.leadInBand,
          { backgroundColor: colors.surfaceSubtle, borderBottomColor: colors.hairline },
        ]}
      >
        <Text style={[typography.meta, typography.tabular, styles.hourText, { color: colors.inkMuted }]}>
          {timeLabel(LEAD_IN_MINUTE)}
        </Text>
        <Text style={[typography.meta, { color: colors.inkMuted }]} numberOfLines={1}>
          Khung chuẩn bị (chỉ hiển thị tham khảo)
        </Text>
      </View>

      {/* Active 06:00–24:00 (360–1440) hour grid + absolute positioned blocks */}
      <View style={[styles.gridWrap, { height: START_HOURS.length * HOUR_ROW_HEIGHT }]}>
        {START_HOURS.map((hour) => {
          const rowPressable = mode === 'picker';
          return (
            <Pressable
              key={hour}
              disabled={!rowPressable}
              onPress={() => handleTapHour(hour)}
              accessibilityRole={rowPressable ? 'button' : undefined}
              accessibilityLabel={rowPressable ? `Chọn khung bắt đầu ${String(hour).padStart(2, '0')}:00` : undefined}
              style={[
                styles.hourRow,
                {
                  height: HOUR_ROW_HEIGHT,
                  borderBottomColor: colors.hairline,
                },
              ]}
            >
              <Text
                style={[
                  typography.meta,
                  typography.tabular,
                  styles.hourText,
                  { color: colors.inkMuted },
                ]}
              >
                {`${String(hour).padStart(2, '0')}:00`}
              </Text>
              <View style={[styles.hourLane, { borderLeftColor: colors.hairline }]}>
                {mode === 'picker' ? (
                  <Text style={[typography.meta, { color: colors.hairlineStrong, fontSize: 10.5 }]}>
                    + Chạm chọn {String(hour).padStart(2, '0')}:00
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}

        {/* Floating scheduled/selected blocks layer aligned strictly beside time gutter */}
        <View pointerEvents="box-none" style={styles.blocksOverlay}>
          {laidOutBlocks.map((b) => {
            const palette = blockStyleFor(b);
            return (
              <Pressable
                key={b.id}
                onPress={() => {
                  if (mode === 'picker' && b.kind === 'picked' && b.rawSlot && onChangeSlots) {
                    onChangeSlots((selectedSlots || []).filter((s) => s !== b.rawSlot));
                  } else {
                    onSelectBlock?.(b);
                  }
                }}
                style={[
                  styles.blockCard,
                  {
                    top: b.top + 1,
                    height: b.height,
                    left: b.leftPct,
                    width: b.widthPct,
                    backgroundColor: palette.bg,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[typography.meta, { color: palette.text, fontWeight: '600' }]}
                >
                  {b.title || `${timeLabel(b.start)}–${timeLabel(b.end)}`}
                </Text>
                {b.height >= 44 && b.subtitle ? (
                  <Text numberOfLines={1} style={[typography.meta, { color: colors.inkSecondary, fontSize: 11 }]}>
                    {b.subtitle}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );

  return (
    <View style={[styles.root, { borderColor: colors.hairline, backgroundColor: colors.surface }]}>
      {/* Day tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.dayStrip, { borderBottomColor: colors.hairline }]}
      >
        {DAY_SHORT.map((lbl, idx) => {
          const dayNum = idx + 1;
          const active = selectedDay === dayNum;
          const count = countsByDay[dayNum] || 0;
          return (
            <Pressable
              key={dayNum}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${weekdays[idx]} (${count} mục)`}
              onPress={() => {
                setFeedback('');
                setSelectedDay(dayNum);
              }}
              style={[
                styles.dayChip,
                {
                  backgroundColor: active ? colors.accent : colors.surfaceRaised,
                  borderColor: active ? colors.accent : colors.hairline,
                },
              ]}
            >
              <Text
                style={[
                  typography.meta,
                  { color: active ? colors.onAccent : colors.inkPrimary, fontWeight: '600' },
                ]}
              >
                {lbl}
              </Text>
              {count > 0 ? (
                <View
                  style={[
                    styles.dayDot,
                    { backgroundColor: active ? colors.onAccent : colors.accent },
                  ]}
                />
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={[styles.daySubHeader, { borderBottomColor: colors.hairline }]}>
        <AppIcon name="calendar-days" size={14} color={colors.accentInk} />
        <Text style={[typography.caption, { color: colors.inkSecondary, flex: 1, minWidth: 0 }]}>
          {weekdays[selectedDay - 1]} · {dayBlocks.length} khung hiển thị ({mode === 'picker' ? 'chạm giờ trống để thêm/bỏ' : 'chế độ chỉ xem'})
        </Text>
      </View>

      {feedback ? (
        <View style={[styles.feedbackBar, { backgroundColor: colors.warningBg }]}>
          <Text style={[typography.caption, { color: colors.warning }]}>{feedback}</Text>
        </View>
      ) : null}

      {embeddedHeight ? (
        <ScrollView
          ref={scrollRef}
          nestedScrollEnabled
          style={{ height: embeddedHeight }}
          showsVerticalScrollIndicator
        >
          {timelineContent}
        </ScrollView>
      ) : (
        timelineContent
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderWidth: 1,
    borderRadius: radii.card,
    overflow: 'hidden',
  },
  dayStrip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  dayChip: {
    minWidth: 44,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  dayDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  daySubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: 1,
  },
  feedbackBar: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
  },
  timelineInner: {
    width: '100%',
  },
  leadInBand: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: 1,
  },
  gridWrap: {
    position: 'relative',
    width: '100%',
  },
  hourRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.sm,
  },
  hourText: {
    width: 48,
    paddingTop: 4,
    fontSize: 11.5,
  },
  hourLane: {
    flex: 1,
    height: '100%',
    borderLeftWidth: 1,
    paddingLeft: spacing.sm,
    justifyContent: 'center',
  },
  blocksOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 56 + spacing.xs,
    right: spacing.sm,
  },
  blockCard: {
    position: 'absolute',
    borderLeftWidth: 3,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    justifyContent: 'center',
  },
});
