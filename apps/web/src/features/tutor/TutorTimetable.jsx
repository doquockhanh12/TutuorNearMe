import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import Button from '../../components/Button.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import { TutorShell } from './TutorPages.jsx';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import {
  localDateKey,
  shortDate,
  timeLabel,
  overlaps,
  weekDates,
} from '../../data/tutorSchedule.js';
import WeeklyTimeline from '../scheduling/WeeklyTimeline.jsx';
import LessonDetailModal from './LessonDetailModal.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';
import { selectFourWeekCourses } from '../domain/demoDomain.js';
import { resolveClassLifecycleMeta } from '../domain/statusMetadata.js';
import { isApiMode } from '../../api/mode.js';
import './timetable.css';

export function TimetableBoard() {
  const domain = useTutorWorkspace();
  const {
    tutorId,
    lessons,
    saveLessonNotes,
    completeLesson,
    changeAvailabilityWindow,
    calendarLoadError,
    loading,
    refresh,
  } = domain;

  const [offset, setOffset] = useState(0);
  const [selectedLesson, setSelectedLesson] = useState(null);

  const dates = weekDates(offset);
  useEffect(() => {
    if (!isApiMode()) return;
    const from = new Date(dates[0]); from.setHours(0, 0, 0, 0);
    const to = new Date(from); to.setDate(to.getDate() + 7);
    changeAvailabilityWindow(from.toISOString(), to.toISOString());
  }, [offset]);
  const visibleDates = new Set(dates.map(localDateKey));
  const tutorLessons = lessons.filter(
    (lesson) => lesson.tutorId === tutorId && !['cancelled', 'pending'].includes(lesson.status)
  );
  const visibleLessons = tutorLessons.filter((lesson) => visibleDates.has(lesson.date));
  const conflicts = visibleLessons.flatMap((lesson, index) =>
    visibleLessons
      .slice(index + 1)
      .filter((other) => overlaps(lesson, other))
      .map((other) => [lesson, other])
  );
  const blocks = visibleLessons.map((lesson) => {
    const sessionPart =
      Number.isFinite(lesson.sessionIndex) && Number.isFinite(lesson.totalSessions)
        ? ` · Buổi ${lesson.sessionIndex}/${lesson.totalSessions}`
        : '';
    const statusPart = ['completed', 'ended'].includes(lesson.status)
      ? ' · Hoàn tất'
      : ['ongoing', 'in_progress', 'started'].includes(lesson.status)
        ? ' · Đang diễn ra'
        : '';
    const absencePart = lesson.absenceReport ? ' · Báo vắng' : '';
    return {
      ...lesson,
      kind: 'lesson',
      title: lesson.subject,
      subtitle: `${lesson.learner}${sessionPart}${statusPart}${absencePart}`,
      draft: false,
    };
  });

  // KPI stats for this week
  const weekCompletedCount = visibleLessons.filter((l) => ['completed', 'ended'].includes(l.status)).length;
  const weekOngoingCount = visibleLessons.filter((l) => ['ongoing', 'in_progress', 'started'].includes(l.status)).length;
  const weekUpcomingCount = visibleLessons.filter((l) => ['upcoming', 'confirmed', 'scheduled'].includes(l.status)).length;
  const weekTotalMinutes = visibleLessons.reduce((sum, l) => sum + (l.end - l.start), 0);
  const weekHours = (weekTotalMinutes / 60).toFixed(1).replace('.0', '');
  const weekStudentsCount = new Set(visibleLessons.map((l) => l.learner)).size;
  const syncedFourWeekCourses = isApiMode()
    ? []
    : selectFourWeekCourses(domain, { tutorId });

  const courseStatusMeta = (course) => {
    const meta = resolveClassLifecycleMeta(
      {
        status: course.courseStatus === 'completed' ? 'closed' : 'matched',
        courseStatus: course.courseStatus,
        lifecyclePhase: course.lifecyclePhase,
        completedSessions: course.completedSessions,
        totalSessions: course.totalSessions,
      },
      null,
      course.lessons || [],
    );
    const tone =
      meta.group === 'completed' || meta.group === 'closed' || meta.allCompleted
        ? 'completed'
        : meta.label === 'Đang diễn ra'
          ? 'ongoing'
          : 'upcoming';
    return { tone, label: meta.label };
  };

  return (
    <section className="teaching-timetable" aria-label="Thời khóa biểu giảng dạy chính thức">
      {/* 1. Header Highlight / Summary KPI Cards (Coral / Sky / Lime / Purple) */}
      {!calendarLoadError && <StaggerGroup className="timetable-highlights-grid">
        <StaggerItem>
          <div className="timetable-kpi-card timetable-kpi-card--coral">
            <div className="timetable-kpi-card__icon">
              <TNMIcon name="schedule" size={38} />
            </div>
            <div className="timetable-kpi-card__body">
              <span className="timetable-kpi-card__label">Buổi dạy tuần này</span>
              <strong className="timetable-kpi-card__value timetable-kpi-card__value--coral">{visibleLessons.length} buổi</strong>
              <span className="timetable-kpi-card__meta">Tuần {dates[0].toLocaleDateString('vi-VN')} – {dates[6].toLocaleDateString('vi-VN')}</span>
            </div>
          </div>
        </StaggerItem>
        <StaggerItem>
          <div className="timetable-kpi-card timetable-kpi-card--sky">
            <div className="timetable-kpi-card__icon">
              <TNMIcon name="lesson_in_progress" size={38} />
            </div>
            <div className="timetable-kpi-card__body">
              <span className="timetable-kpi-card__label">Sắp tới &amp; Đang dạy</span>
              <strong className="timetable-kpi-card__value timetable-kpi-card__value--upcoming">{weekUpcomingCount + weekOngoingCount} buổi</strong>
              <span className="timetable-kpi-card__meta">
                {weekOngoingCount > 0 ? `${weekOngoingCount} buổi đang diễn ra · ${weekUpcomingCount} sắp diễn ra` : 'Cần chuẩn bị giáo án & di chuyển'}
              </span>
            </div>
          </div>
        </StaggerItem>
        <StaggerItem>
          <div className="timetable-kpi-card timetable-kpi-card--lime">
            <div className="timetable-kpi-card__icon">
              <TNMIcon name="completed_lesson" confirmed={true} size={38} />
            </div>
            <div className="timetable-kpi-card__body">
              <span className="timetable-kpi-card__label">Hoàn thành tuần này</span>
              <strong className="timetable-kpi-card__value timetable-kpi-card__value--completed">{weekCompletedCount} buổi</strong>
              <span className="timetable-kpi-card__meta">Đã tính vào thu nhập đối soát</span>
            </div>
          </div>
        </StaggerItem>
        <StaggerItem>
          <div className="timetable-kpi-card timetable-kpi-card--purple">
            <div className="timetable-kpi-card__icon">
              <TNMIcon name="classroom_lesson" size={38} />
            </div>
            <div className="timetable-kpi-card__body">
              <span className="timetable-kpi-card__label">Thời lượng tuần này</span>
              <strong className="timetable-kpi-card__value timetable-kpi-card__value--safety">
                {weekHours} giờ dạy
              </strong>
              <span className="timetable-kpi-card__meta">
                {weekStudentsCount > 0 ? `${weekStudentsCount} học viên trong tuần` : 'Chưa có buổi dạy tuần này'}
              </span>
            </div>
          </div>
        </StaggerItem>
      </StaggerGroup>}

      {/* 2. Timetable Toolbar */}
      <div className="teaching-timetable__toolbar">
        <div className="teaching-timetable__week">
          <Button
            variant="secondary"
            size="sm"
            aria-label="Tuần trước"
            onClick={() => setOffset((value) => value - 1)}
          >
            <ChevronLeft size={18} />
          </Button>
          <strong>
            Tuần: {dates[0].toLocaleDateString('vi-VN')} – {dates[6].toLocaleDateString('vi-VN')}
          </strong>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Tuần sau"
            onClick={() => setOffset((value) => value + 1)}
          >
            <ChevronRight size={18} />
          </Button>
          {offset !== 0 && (
            <Button variant="quiet" size="sm" onClick={() => setOffset(0)}>
              Trở về hiện tại
            </Button>
          )}
        </div>
      </div>

      {/* 3. Timetable Legend */}
      <div className="teaching-timetable__legend">
        <span>
          <i className="legend-completed" />
          Hoàn tất (Xám)
        </span>
        <span>
          <i className="legend-ongoing" />
          Đang diễn ra (Xanh lá)
        </span>
        <span>
          <i className="legend-upcoming" />
          Sắp diễn ra (Vàng)
        </span>
        <p>
          Lịch học gắn trực tiếp với từng lớp trong chu kỳ 4 tuần (4 × số buổi/tuần). Buổi đầu tiên tự động bắt đầu từ buổi gần nhất kể từ ngày kết nối hai bên và kết thúc khi học đủ số buổi.
        </p>
      </div>

      {/* 4. Conflict feedback if any */}
      {!!conflicts.length && (
        <div
          className="teaching-timetable__feedback teaching-timetable__feedback--error teaching-timetable__conflicts"
          role="alert"
        >
          <strong>Trùng lịch trong dữ liệu đã lưu</strong>
          <p>
            Các lớp dưới đây có giờ trùng nhau và được hiển thị ở cột riêng. Ngày giờ được giữ nguyên; cần xác nhận lại lịch trước khi dạy.
          </p>
          <ul>
            {conflicts.map(([first, second]) => (
              <li key={`${first.id}:${second.id}`}>
                {shortDate(first.date)}: {first.subject} · {first.learner} ({timeLabel(first.start)}–
                {timeLabel(first.end)}) / {second.subject} · {second.learner} ({timeLabel(second.start)}–
                {timeLabel(second.end)})
              </li>
            ))}
          </ul>
        </div>
      )}

      <ApiPagination resource="lessons" label="Phân trang buổi học trong tuần" />

      {/* 5. Protected Weekly Timeline (Read-Only) */}
      <WeeklyTimeline
        dates={dates}
        blocks={blocks}
        showLeadInHour
        editable={false}
        readOnly
        label="Lịch dạy chính thức của gia sư"
        onBlockClick={(block) => setSelectedLesson(block)}
      />

      {/* Empty week notice if no lessons */}
      {calendarLoadError && (
        <div className="teaching-timetable__feedback teaching-timetable__feedback--error">
          <p role="alert">
            Không tải được thời khóa biểu.
            {calendarLoadError.message && ` ${calendarLoadError.message}`}
            {calendarLoadError.requestId && ` Mã yêu cầu: ${calendarLoadError.requestId}`}
          </p>
          <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={() => refresh()}>Thử lại</Button>
        </div>
      )}
      {!calendarLoadError && visibleLessons.length === 0 && (
        <div className="timetable-empty-banner">
          <TNMIcon name="empty_timetable" size={68} animated motion="float" />
          <div>
            <h3>Tuần này không có buổi dạy chính thức nào</h3>
            <p>Các buổi học được chấp nhận từ yêu cầu học sẽ tự động hiển thị trên thời khóa biểu theo chu kỳ 4 tuần.</p>
          </div>
        </div>
      )}

      <p className="teaching-timetable__note">
        Timeline hiển thị 06:00–24:00 và chỉ bao gồm các buổi giảng dạy chính thức theo từng lớp trong chu kỳ 4 tuần.
      </p>

      {/* 6. 4-Week Class-Bound Course Summary */}
      {syncedFourWeekCourses.length > 0 && (
        <section className="four-week-sync-section" aria-labelledby="tutor-four-week-sync-title">
          <div className="four-week-sync-head">
            <div>
              <h2 id="tutor-four-week-sync-title">Lộ trình Khóa học 4 Tuần đang đồng bộ TKB</h2>
              <p>
                Lịch học gắn trực tiếp với từng lớp trong chu kỳ 4 tuần (4 × số buổi/tuần). Buổi đầu tiên tự động bắt đầu từ buổi gần nhất kể từ ngày kết nối hai bên và kết thúc khi học đủ số buổi.
              </p>
            </div>
            <span className="four-week-sync-pill">{syncedFourWeekCourses.length} khóa 4 tuần</span>
          </div>
          <div className="four-week-sync-grid">
            {syncedFourWeekCourses.map((course) => {
              const { tone, label } = courseStatusMeta(course);
              const total = course.totalSessions || 4 * (course.weeklySlots?.length || 1);
              const completed = course.completedSessions ?? 0;
              const pct = Math.min(100, Math.round((completed / Math.max(1, total)) * 100));
              return (
                <Link
                  key={course.id}
                  to={`/tutor/classes/${encodeURIComponent(course.id)}`}
                  className={`four-week-course-card is-${tone}`}
                >
                  <div className="four-week-course-top">
                    <div>
                      <h3>{course.title || `${course.subject}${course.grade ? ` · ${course.grade}` : ''}`}</h3>
                      <p className="four-week-course-partner">
                        Học viên: {course.learnerName || 'Học viên'} · {course.format || 'Tại nhà'}
                      </p>
                    </div>
                    <span className={`four-week-status-badge is-${tone}`}>{label}</span>
                  </div>
                  <div className="four-week-slots" aria-label="Lịch học hàng tuần">
                    {(course.weeklySlots || []).map((slot, idx) => (
                      <span key={`${course.id}-slot-${idx}`} className="four-week-slot-chip">
                        {slot.dayLabel} ({slot.timeRange || `${timeLabel(slot.start)}–${timeLabel(slot.end)}`})
                      </span>
                    ))}
                  </div>
                  <div className="four-week-meta-row">
                    <span>
                      Kết nối: <strong>{course.connectedDayLabel}</strong> → Buổi 1: <strong>{course.firstSessionDayLabel}</strong>
                    </span>
                    <strong>{completed}/{total} buổi ({course.sessionsPerWeek || course.weeklySlots?.length || 0} × 4 tuần)</strong>
                  </div>
                  <div className="four-week-progress-track" aria-hidden="true">
                    <span className={`four-week-progress-fill is-${tone}`} style={{ width: `${pct}%` }} />
                  </div>
                  <span className="four-week-course-link-cue">Xem chi tiết lớp →</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Lesson Detail Modal */}
      {selectedLesson && (
        <LessonDetailModal
          lesson={lessons.find((l) => l.id === selectedLesson.id) || selectedLesson}
          classDetailHref={isApiMode() ? `/tutor/classes/${encodeURIComponent(selectedLesson.id)}` : undefined}
          onClose={() => setSelectedLesson(null)}
          onSaveNotes={saveLessonNotes}
          onComplete={completeLesson}
        />
      )}
    </section>
  );
}

export default function TutorTimetable() {
  return (
    <TutorShell
      title="Thời Khóa Biểu Giảng Dạy"
      subtitle="Xem thời khóa biểu giảng dạy chính thức theo từng lớp trong chu kỳ 4 tuần."
    >
      <TimetableBoard />
    </TutorShell>
  );
}
