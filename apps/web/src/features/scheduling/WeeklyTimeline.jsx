import { useEffect, useRef, useState } from 'react';
import { Plus, Minus, X } from 'lucide-react';

import {
  localDateKey,
  timetableDays,
  timeLabel,
} from '../../data/tutorSchedule.js';

import {
  TIMELINE_START,
  TIMELINE_END,
  COLLAPSED_HOUR_HEIGHT,
  hourHeight,
  minuteToY,
  yToMinute,
  minuteSnap,
  layoutDayBlocks,
} from './timelineGeometry.js';

import './weekly-timeline.css';

export default function WeeklyTimeline({
  dates,
  blocks = [],
  editable = false,
  onDayAdd,
  onTimeClick,
  onMove,
  onDelete,
  onBlockClick,
  isRangeAllowed = () => true,
  isStartAvailable = () => true,
  label = 'Lịch tuần',
  showDates = true,
  showLeadInHour = false,
  durationMinutes = null,
  readOnly = false,
  dayLabels = timetableDays,
}) {
  const [expanded, setExpanded] = useState(null);
  const [drag, setDrag] = useState(null);
  const [preview, setPreview] = useState(null);
  const [isScrolled, setIsScrolled] = useState(false);

  // Lesson cards with an onBlockClick handler remain interactive buttons;
  // readOnly prevents schedule time editing (drag, add, delete), not lesson inspection.
  const isBlockInteractive = Boolean(onBlockClick) || !readOnly;
  const BlockContent = isBlockInteractive ? 'button' : 'div';

  const columns = useRef([]);
  const previewRef = useRef(null);
  const callbacks = useRef({});

  callbacks.current = {
    onMove,
    isRangeAllowed,
  };

  // A display-only 05:00 band shares the same time axis and day columns.
  // Scheduling and snapping still start at TIMELINE_START (06:00).
  const leadInHeight = showLeadInHour ? COLLAPSED_HOUR_HEIGHT : 0;
  const toY = (minute) => leadInHeight + minuteToY(minute, expanded);
  const fromY = (y) => yToMinute(y - leadInHeight, expanded);
  const total = toY(TIMELINE_END);
  const visibleBlockHeight = (start, end) => Math.min(
    Math.max(28, toY(end) - toY(start)),
    Math.max(0, total - toY(start))
  );
  const canStartAt = (start) => durationMinutes === null || (
    Number.isInteger(durationMinutes) && durationMinutes > 0
    && start >= TIMELINE_START && start + durationMinutes <= TIMELINE_END
  );
  const layouts = dates.map((date) => layoutDayBlocks(blocks.filter((block) => block.date === localDateKey(date)), expanded));
  const dayWidths = layouts.map((day) => 128 * Math.max(1, ...day.map((block) => block.layout.laneCount)));

  useEffect(() => {
    if (!drag) return undefined;

    const move = (event) => {
      const index = columns.current.findIndex((column) => {
        const rect = column?.getBoundingClientRect();

        return (
          rect &&
          event.clientX >= rect.left &&
          event.clientX <= rect.right
        );
      });

      if (index < 0) {
        previewRef.current = null;
        setPreview(null);
        return;
      }

      const rect =
        columns.current[index].getBoundingClientRect();

      // Keep draggable lessons within the bookable timetable (06:00 onward).
      // The optional 05:00 row is display-only, not a selectable time.
      const duration = drag.block.end - drag.block.start;
      const latestStart = Math.max(TIMELINE_START, TIMELINE_END - duration);
      const start = Math.min(latestStart, Math.max(TIMELINE_START, minuteSnap(
        fromY(event.clientY - rect.top) - drag.offset,
        expanded
      )));

      const next = {
        ...drag.block,
        date: localDateKey(dates[index]),
        start,
        end:
          start +
          drag.block.end -
          drag.block.start,
      };

      const candidate = {
        ...next,
        invalid:
          !callbacks.current.isRangeAllowed(
            next,
            drag.block.id
          ),
      };

      previewRef.current = candidate;
      setPreview(candidate);
    };

    const end = () => {
      if (previewRef.current && !previewRef.current.invalid) {
        callbacks.current.onMove?.(
          drag.block.id,
          previewRef.current
        );
      }

      previewRef.current = null;
      setPreview(null);
      setDrag(null);
    };

    const cancel = () => {
      previewRef.current = null;
      setPreview(null);
      setDrag(null);
    };

    window.addEventListener(
      'pointermove',
      move
    );

    window.addEventListener(
      'pointerup',
      end,
      { once: true }
    );

    window.addEventListener(
      'pointercancel',
      cancel,
      { once: true }
    );

    return () => {
      window.removeEventListener(
        'pointermove',
        move
      );

      window.removeEventListener(
        'pointerup',
        end
      );

      window.removeEventListener(
        'pointercancel',
        cancel
      );
    };
  }, [drag, expanded, dates, showLeadInHour]);

  const startDrag = (
    event,
    block,
    column
  ) => {
    if (
      !editable ||
      block.kind !== 'availability' ||
      event.target.closest(
        '.weekly-timeline-remove'
      )
    ) {
      return;
    }

    event.preventDefault();

    const rect =
      column.getBoundingClientRect();

    setDrag({
      block,
      offset: fromY(event.clientY - rect.top) - block.start,
    });
  };

  return (
    <div
      className="weekly-timeline-scroll"
      role="region"
      tabIndex={0}
      aria-label={`${label}, cuộn ngang và dọc để xem đầy đủ`}
      onScroll={(e) => {
        const scrolled = e.currentTarget.scrollTop > 2;
        if (scrolled !== isScrolled) {
          setIsScrolled(scrolled);
        }
      }}
    >
      <div
        className={
          'weekly-timeline' +
          (isScrolled ? ' is-scrolled' : '') +
          (showLeadInHour ? ' has-lead-in' : '') +
          (readOnly ? ' is-read-only' : '')
        }
        style={{
          '--timeline-height': `${total}px`,
          '--timeline-columns': `74px ${dayWidths.map((width) => `${width}px`).join(' ')}`,
          '--timeline-width': `${74 + dayWidths.reduce((sum, width) => sum + width, 0)}px`,
        }}
      >
        {/* Cột giờ */}
        <div className="weekly-timeline-corner">
          Giờ
        </div>

        {/* Header ngày */}
        {dates.map((date, index) => (
          <div
            className="weekly-timeline-day-head"
            key={localDateKey(date)}
          >
            <strong>
              {dayLabels[index] ?? timetableDays[index]}
            </strong>

            {showDates && <small>
              {date.toLocaleDateString(
                'vi-VN',
                {
                  day: '2-digit',
                  month: '2-digit',
                }
              )}
            </small>}

            {editable && !readOnly && (
              <button
                type="button"
                disabled={!canStartAt(expanded === null ? 480 : TIMELINE_START + expanded * 60) || !isStartAvailable(localDateKey(date), expanded === null ? 480 : TIMELINE_START + expanded * 60)}
                onClick={() => {
                  const start = expanded === null ? 480 : TIMELINE_START + expanded * 60;
                  if (canStartAt(start) && isStartAvailable(localDateKey(date), start)) onDayAdd?.(localDateKey(date), start);
                }}
                aria-label={`Thêm lịch rảnh ${timetableDays[index]}`}
              >
                <Plus size={18} />
              </button>
            )}
          </div>
        ))}

        {/* Trục thời gian */}
        <div
          className="weekly-timeline-axis"
          style={{
            height: total,
          }}
        >
          {showLeadInHour && (
            <div
              className="weekly-timeline-axis-band is-lead-in"
              key="lead-in-axis"
              style={{ top: 0, height: leadInHeight }}
            >
              <div className="weekly-timeline-axis-main is-first">
                <span>05:00</span>
                <span className="weekly-timeline-axis-placeholder" aria-hidden="true" />
              </div>
            </div>
          )}
          {Array.from(
            { length: 18 },
            (_, hour) => (
              <div
                className="weekly-timeline-axis-band"
                key={hour}
                style={{
                  top: toY(360 + hour * 60),
                  height: hourHeight(
                    hour,
                    expanded
                  ),
                }}
              >
                <div
                  className={
                    'weekly-timeline-axis-main' +
                    (hour === 0 && !showLeadInHour
                      ? ' is-first'
                      : '') +
                    (expanded === hour
                      ? ' is-expanded'
                      : '')
                  }
                >
                  <span>
                    {timeLabel(
                      360 +
                        hour * 60
                    )}
                  </span>

                  <button
                    type="button"
                    aria-expanded={
                      expanded === hour
                    }
                    aria-label={
                      (expanded === hour
                        ? 'Thu gọn '
                        : 'Mở chi tiết ') +
                      timeLabel(
                        360 +
                          hour * 60
                      )
                    }
                    onClick={() =>
                      setExpanded(
                        expanded === hour
                          ? null
                          : hour
                      )
                    }
                  >
                    {expanded ===
                    hour ? (
                      <Minus
                        size={14}
                      />
                    ) : (
                      <Plus
                        size={14}
                      />
                    )}
                  </button>
                </div>

                {expanded ===
                  hour &&
                  Array.from(
                    { length: 11 },
                    (_, i) => (
                      <span
                        className="weekly-timeline-minor-label"
                        key={i}
                        style={{
                          top:
                            (i + 1) *
                            20,
                        }}
                      >
                        {timeLabel(
                          365 +
                            hour *
                              60 +
                            i * 5
                        )}
                      </span>
                    )
                  )}
              </div>
            )
          )}

          <span
            className={
              'weekly-timeline-end' +
              (expanded === 17
                ? ' is-expanded'
                : '')
            }
            style={{
              top: total,
            }}
          >
            24:00
          </span>
        </div>

        {/* Các ngày */}
        {dates.map(
          (date, index) => {
            const key =
              localDateKey(date);

            const dayBlocks =
              layouts[index];

            return (
              <div
                className="weekly-timeline-column"
                key={key}
                ref={(node) => {
                  columns.current[
                    index
                  ] = node;
                }}
                style={{
                  height: total,
                }}
              >
                {showLeadInHour && (
                  <div
                    className="weekly-timeline-hour is-lead-in"
                    style={{ top: 0, height: leadInHeight }}
                    aria-hidden="true"
                  />
                )}
                {/* Các hàng giờ */}
                {Array.from(
                  { length: 18 },
                  (_, hour) => (
                    <div
                      key={hour}
                      className={
                        'weekly-timeline-hour' +
                        (expanded ===
                        hour
                          ? ' is-expanded'
                          : '')
                      }
                      style={{
                        top: toY(360 + hour * 60),
                        height:
                          hourHeight(
                            hour,
                            expanded
                          ),
                      }}
                    >
                      {!readOnly && expanded ===
                        hour &&
                        Array.from(
                          {
                            length:
                              12,
                          },
                          (_, i) => {
                            const start =
                              360 +
                              hour *
                                60 +
                              i * 5;

                            return (
                              <button
                                className="weekly-timeline-time-target"
                                key={
                                  i
                                }
                                type="button"
                                disabled={!canStartAt(start) || !isStartAvailable(key, start)}
                                style={{
                                  top:
                                    i *
                                    20,
                                }}
                                aria-label={`${
                                  editable
                                    ? 'Thêm lịch rảnh '
                                    : 'Chọn giờ '
                                }${showDates ? key : (dayLabels[index] ?? timetableDays[index])} ${timeLabel(
                                  start
                                )}`}
                                onClick={() => {
                                  if (canStartAt(start) && isStartAvailable(key, start)) onTimeClick?.({ date: key, start });
                                }}
                              >
                                <span>
                                  {timeLabel(
                                    start
                                  )}
                                </span>
                              </button>
                            );
                          }
                        )}
                    </div>
                  )
                )}

                {/* Block lịch */}
                {dayBlocks.map(
                  (block) => {
                    const duration =
                      block.end -
                      block.start;

                    const isCompact =
                      duration <= 45;

                    // Minimum display height cannot extend beyond 24:00.
                    const blockHeight = visibleBlockHeight(block.start, block.end);
                    const isLessonCompleted =
                      block.kind === 'lesson' &&
                      ['completed', 'ended'].includes(block.status);
                    const isLessonOngoing =
                      block.kind === 'lesson' &&
                      ['ongoing', 'in_progress', 'started'].includes(block.status);
                    const isLessonUpcoming =
                      block.kind === 'lesson' &&
                      ['upcoming', 'confirmed', 'scheduled', 'pending'].includes(block.status);
                    const blockAccessibleLabel = [
                      block.title || 'Lịch rảnh',
                      block.subtitle,
                      block.statusLabel,
                      key,
                      `${timeLabel(block.start)}–${timeLabel(block.end)}`,
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <div
                        className={
                          'weekly-timeline-block ' +
                          (block.kind ||
                            'availability') +
                          (isLessonCompleted ? ' is-completed' : '') +
                          (isLessonOngoing ? ' is-ongoing' : '') +
                          (isLessonUpcoming ? ' is-upcoming' : '') +
                          (block.draft
                            ? ' is-draft'
                            : '') +
                          (drag?.block
                            .id ===
                          block.id
                            ? ' is-dragging'
                            : '') +
                          (!editable &&
                          block.kind ===
                            'availability'
                            ? ' is-public'
                            : '')
                        }
                        key={
                          block.id
                        }
                        style={{
                          left: `calc(${block.layout.lane * 100 / block.layout.laneCount}% + 4px)`,
                          right: 'auto',
                          width: `calc(${100 / block.layout.laneCount}% - 8px)`,
                          top: toY(block.start),
                          height:
                            blockHeight,
                        }}
                        onPointerDown={readOnly ? undefined : (event) =>
                          startDrag(event, block, columns.current[index])
                        }
                      >
                        <BlockContent
                          type={isBlockInteractive ? 'button' : undefined}
                          className="weekly-timeline-block-content"
                          onClick={isBlockInteractive ? () => onBlockClick?.(block) : undefined}
                          disabled={isBlockInteractive ? (!editable && block.kind === 'availability' && !onBlockClick) : undefined}
                          title={blockAccessibleLabel}
                          aria-label={blockAccessibleLabel}
                        >
                          {isCompact ? (
                            <>
                              {/* Giờ bắt đầu */}
                              <span className="weekly-timeline-block-start">
                                {timeLabel(
                                  block.start
                                )}
                              </span>

                              {/* Chỉ môn học / loại lịch */}
                              <span className="weekly-timeline-block-middle">
                                <strong>
                                  {block.title ||
                                    'RẢNH'}
                                </strong>
                              </span>

                              {/* Giờ kết thúc */}
                              <small>
                                {timeLabel(
                                  block.end
                                )}
                              </small>
                            </>
                          ) : (
                            <>
                              {/* Giờ bắt đầu */}
                              <span className="weekly-timeline-block-start">
                                {timeLabel(
                                  block.start
                                )}
                              </span>

                              {/* Nội dung */}
                              <span className="weekly-timeline-block-middle">
                                <strong>
                                  {block.title ||
                                    'RẢNH'}
                                </strong>

                                {block.subtitle && (
                                  <span className="weekly-timeline-block-subtitle">
                                    {
                                      block.subtitle
                                    }
                                  </span>
                                )}

                                {block.statusLabel && (
                                  <span className="weekly-timeline-block-status">
                                    {block.statusLabel}
                                  </span>
                                )}
                              </span>

                              {/* Giờ kết thúc */}
                              <small>
                                {timeLabel(
                                  block.end
                                )}
                              </small>
                            </>
                          )}
                        </BlockContent>

                        {/* Nút xóa lịch rảnh */}
                        {editable && !readOnly &&
                          block.kind ===
                            'availability' && (
                            <button
                              type="button"
                              className="weekly-timeline-remove"
                              aria-label={`Xóa lịch rảnh ${key} ${timeLabel(
                                block.start
                              )}`}
                              onClick={() =>
                                onDelete?.(
                                  block.id
                                )
                              }
                            >
                              <X
                                size={
                                  14
                                }
                              />
                            </button>
                          )}
                      </div>
                    );
                  }
                )}

                {/* Preview khi kéo */}
                {preview?.date ===
                  key && (
                  <div
                    className={
                      'weekly-timeline-preview' +
                      (preview.invalid
                        ? ' is-invalid'
                        : '')
                    }
                    style={{
                      top: toY(preview.start),
                      height: visibleBlockHeight(preview.start, preview.end),
                    }}
                  >
                    {preview.invalid
                      ? 'Không hợp lệ / trùng lịch'
                      : `${timeLabel(
                          preview.start
                        )}–${timeLabel(
                          preview.end
                        )}`}
                  </div>
                )}
              </div>
            );
          }
        )}
      </div>
    </div>
  );
}