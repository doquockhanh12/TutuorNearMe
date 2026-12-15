import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import { useEffect, useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  Video,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  X,
  ChevronLeft,
  ChevronRight,
  Download,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import Button from '../../components/Button.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import LessonHomework from '../domain/LessonHomework.jsx';
import { isApiMode } from '../../api/mode.js';
import { learnerRenewalClassHref } from '../../api/renewal-proposals.js';
import { classOperation } from './learnerClassForm.js';
import LearnerHeader from './LearnerHeader.jsx';
import Badge from '../../components/Badge.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import OfferSessionPicker from '../chat/OfferSessionPicker.jsx';
import { weekDates, localDateKey, timeLabel, shortDate, overlaps } from '../../data/tutorSchedule.js';
import WeeklyTimeline from '../scheduling/WeeklyTimeline.jsx';
import { learnerLessonClassHref, learnerTimetableWeek } from '../scheduling/learnerTimetable.js';
import * as demoDomain from '../domain/demoDomain.js';

const { selectFourWeekCourses } = demoDomain;
const resolveEffectiveLessonStatus = (lesson, now = new Date()) =>
  typeof demoDomain.resolveEffectiveLessonStatus === 'function'
    ? demoDomain.resolveEffectiveLessonStatus(lesson, now)
    : (lesson?.status || 'confirmed');
import { sessionStatusMeta } from '../domain/statusMetadata.js';
import '../tutor/timetable.css';
import './schedule.css';
import './learner-stitch-workspace.css';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './wallet.css';

export default function LearnerSchedule() {
  const { user } = useDemoAuth();
  const domain = useDemoDomain();
  const { lessons, profiles, escrowTransactions, cancelLessonWithPenalty, refundEscrow, setListQuery, calendarLoadError, loading, refresh } = domain;

  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedLesson, setSelectedLesson] = useState(null);
  const [toastMessage, setToastMessage] = useState('');

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4000);
  };

  const learnerLessons = useMemo(() => {
    if (isApiMode()) return lessons || [];
    return (lessons || []).filter(
      (l) => user?.id && l.learnerId === user.id && l.status !== 'pending'
    );
  }, [lessons, user]);

  const officialWeek = isApiMode() ? learnerTimetableWeek(weekOffset) : null;
  const dates = officialWeek?.dates ?? weekDates(weekOffset);
  const from = officialWeek?.from;
  const to = officialWeek?.to;
  useEffect(() => {
    if (isApiMode()) setListQuery('lessons', { from, to, order: 'asc', page: 1, limit: 20 });
  }, [from, to, setListQuery]);

  const datesKeys = dates.map(localDateKey);
  const getEffectiveStatus = (lesson) =>
    isApiMode() ? (lesson?.status || 'confirmed') : resolveEffectiveLessonStatus(lesson);
  const weekLessons = learnerLessons.filter(lesson => datesKeys.includes(lesson.date));
  const activeWeekLessons = weekLessons.filter(lesson => getEffectiveStatus(lesson) !== 'cancelled');
  const conflicts = activeWeekLessons.flatMap((lesson, index) =>
    activeWeekLessons
      .slice(index + 1)
      .filter((other) => overlaps(lesson, other))
      .map((other) => [lesson, other])
  );
  const nextLessons = isApiMode()
    ? weekLessons
    : learnerLessons
        .filter(
          (lesson) =>
            ['confirmed', 'upcoming'].includes(getEffectiveStatus(lesson)) &&
            new Date(`${lesson.date}T00:00:00`).getTime() + lesson.start * 60000 >= Date.now()
        )
        .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);

  const tutorNameMap = useMemo(() => {
    return Object.fromEntries((profiles || []).map(p => [p.id, p.name]));
  }, [profiles]);

  const blocks = useMemo(() => {
    return weekLessons
      .filter((lesson) => getEffectiveStatus(lesson) !== 'pending')
      .map((lesson) => {
        const effectiveStatus = getEffectiveStatus(lesson);
        const meta = sessionStatusMeta(effectiveStatus);
        const sessionTag =
          Number.isFinite(lesson.sessionIndex) && Number.isFinite(lesson.totalSessions)
            ? `Buổi ${lesson.sessionIndex}/${lesson.totalSessions} · `
            : '';
        const tutorDisplay = lesson.tutorName || tutorNameMap[lesson.tutorId] || 'Gia sư';
        const absenceTag = lesson.absenceReport ? ' · Đã báo vắng' : '';
        return {
          ...lesson,
          status: effectiveStatus,
          kind: effectiveStatus === 'cancelled' ? 'cancelled-lesson' : 'lesson',
          title: lesson.subject,
          subtitle: `${sessionTag}${tutorDisplay}`,
          statusLabel: `${meta.label}${absenceTag}`,
        };
      });
  }, [weekLessons, tutorNameMap]);

  const syncedFourWeekCourses = useMemo(() => {
    if (isApiMode()) return [];
    return selectFourWeekCourses(domain, { learnerId: user?.id });
  }, [domain, user?.id]);

  const courseStatusMeta = (course) => {
    const phase =
      course.courseStatus === 'completed' ||
      course.lifecyclePhase === 'completed' ||
      (course.completedSessions ?? 0) >= (course.totalSessions || 1)
        ? 'completed'
        : course.lifecyclePhase === 'ongoing' || (course.completedSessions ?? 0) > 0
        ? 'ongoing'
        : 'upcoming';
    if (phase === 'completed') return { tone: 'completed', label: 'Hoàn tất' };
    if (phase === 'ongoing') return { tone: 'ongoing', label: 'Đang diễn ra' };
    return { tone: 'upcoming', label: 'Sắp khai giảng' };
  };

  return (
    <div className="public-page public-page--learner learner-search-page learner-schedule-page learner-stitch density-comfortable">
      <LearnerHeader stitch />
      <main id="main-content" className="learner-container learner-dashboard-main">
        <header className="schedule-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <TNMIcon name="schedule" size={48} className="schedule-header-icon" />
            <div>
              <span className="wallet-kicker">Lịch học &amp; lớp trực tuyến</span>
              <h1 className="wallet-title">Thời khóa biểu tuần này</h1>
              <p className="wallet-subtitle">
                {isApiMode()
                  ? 'Theo dõi lịch học và trạng thái buổi học đã lưu trên máy chủ.'
                  : 'Theo dõi lịch học theo tuần, tài liệu buổi học và tiến độ từng lớp học của bạn.'}
              </p>
            </div>
          </div>
        </header>

        {!calendarLoadError && <div className="stitch-schedule-metrics">
          <div>
            <CalendarDays size={20} />
            <strong>{weekLessons.filter(lesson => getEffectiveStatus(lesson) !== 'cancelled').length}</strong>
            <span>{weekOffset === 0 ? 'Buổi học tuần này' : 'Buổi học tuần đang xem'}{isApiMode() ? ' (trong trang)' : ''}</span>
          </div>
          <div>
            <Clock size={20} />
            <strong>{nextLessons.length}</strong>
            <span>{isApiMode() ? 'Buổi học đã tải (trong trang)' : 'Buổi học sắp tới'}</span>
          </div>
          <div>
            <CheckCircle2 size={20} />
            <strong>{(isApiMode() ? weekLessons : learnerLessons).filter(lesson => getEffectiveStatus(lesson) === 'completed').length}</strong>
            <span>{isApiMode() ? 'Buổi hoàn tất tuần đang xem (trong trang)' : 'Buổi hoàn tất trong lịch sử'}</span>
          </div>
          <div>
            <FileText size={20} />
            <strong>{(isApiMode() ? weekLessons : learnerLessons).filter(lesson => lesson.materials?.length).length}</strong>
            <span>Buổi có tài liệu{isApiMode() ? ' (trong trang)' : ''}</span>
          </div>
        </div>}
        <div className="stitch-schedule-notice">
          <ShieldCheck size={22} />
          <div>
            <strong>Chủ động lịch học, theo dõi đúng buổi</strong>
            <p>
              {isApiMode()
                ? 'Chọn một buổi trong lịch để xem thông tin đã lưu trên máy chủ.'
                : 'Chọn một buổi học trên lịch để xem nội dung, tài liệu, bài tập và thông báo buổi học.'}
            </p>
          </div>
        </div>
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
        {!calendarLoadError && activeWeekLessons.length === 0 && (
          <div className="stitch-panel" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px 20px', marginBottom: '16px', background: 'var(--surface-card, #ffffff)', borderRadius: '16px', border: '1px solid var(--border-default-color, #e8e4dc)' }}>
            <TNMIcon name="empty_timetable" size={80} animated />
            <div>
              <strong style={{ fontSize: '14px', color: 'var(--text-primary, #131b2e)' }}>Tuần này không có buổi học nào</strong>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-secondary, #464555)' }}>Chọn "Tuần trước" hoặc "Tuần sau" để xem các buổi học khác trong chu kỳ 4 tuần.</p>
            </div>
          </div>
        )}

        <section className="teaching-timetable" aria-label="Thời khóa biểu lịch học của học viên">
          <div className="teaching-timetable__toolbar">
            <div className="teaching-timetable__week">
              <Button
                variant="secondary"
                size="sm"
                aria-label="Tuần trước"
                onClick={() => setWeekOffset((value) => value - 1)}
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
                onClick={() => setWeekOffset((value) => value + 1)}
              >
                <ChevronRight size={18} />
              </Button>
              {weekOffset !== 0 && (
                <Button variant="quiet" size="sm" onClick={() => setWeekOffset(0)}>
                  Trở về hiện tại
                </Button>
              )}
            </div>
          </div>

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
              Đã xác nhận / Sắp diễn ra (Vàng)
            </span>
            <p>
              Lịch học gắn trực tiếp với từng lớp trong chu kỳ 4 tuần (4 × số buổi/tuần). Buổi đầu tiên tự động bắt đầu từ buổi gần nhất kể từ ngày kết nối hai bên và kết thúc khi học đủ số buổi.
            </p>
          </div>

          {!!conflicts.length && (
            <div
              className="teaching-timetable__feedback teaching-timetable__feedback--error teaching-timetable__conflicts"
              role="alert"
            >
              <strong>Trùng lịch trong dữ liệu đã lưu</strong>
              <p>
                Các buổi học dưới đây có giờ trùng nhau và được hiển thị ở cột riêng. Ngày giờ được giữ nguyên; cần xác nhận lại lịch trước khi học.
              </p>
              <ul>
                {conflicts.map(([first, second]) => (
                  <li key={`${first.id}:${second.id}`}>
                    {shortDate(first.date)}: {first.subject} · {first.tutorName || tutorNameMap[first.tutorId] || 'Gia sư'} ({timeLabel(first.start)}–
                    {timeLabel(first.end)}) / {second.subject} · {second.tutorName || tutorNameMap[second.tutorId] || 'Gia sư'} ({timeLabel(second.start)}–
                    {timeLabel(second.end)})
                  </li>
                ))}
              </ul>
            </div>
          )}

          <WeeklyTimeline
            dates={dates}
            blocks={blocks}
            label="Thời khóa biểu của bạn"
            showLeadInHour
            onBlockClick={(block) => {
              const found = learnerLessons.find((lesson) => lesson.id === block.id);
              if (found) setSelectedLesson(found);
            }}
          />
          <ApiPagination resource="lessons" label="Phân trang lịch học trong tuần" />

          <p className="teaching-timetable__note">
            Timeline hiển thị 06:00–24:00; lịch học và buổi học gắn trực tiếp với từng lớp trong chu kỳ 4 tuần.{' '}
            {isApiMode()
              ? 'Ngày giờ và trạng thái được lấy từ buổi học đã lưu trên máy chủ.'
              : 'Ngày giờ và trạng thái được đồng bộ trực tiếp theo từng lớp học của bạn.'}
          </p>

          {syncedFourWeekCourses.length > 0 && (
            <section className="four-week-sync-section" aria-labelledby="learner-four-week-sync-title">
              <div className="four-week-sync-head">
                <div>
                  <h2 id="learner-four-week-sync-title">Lộ trình Khóa học 4 Tuần đang đồng bộ TKB</h2>
                  <p>
                    Lịch học gắn trực tiếp với từng lớp trong chu kỳ 4 tuần (4 × số buổi/tuần). Nhấn vào từng thẻ để mở chi tiết lớp và theo dõi buổi học.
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
                  const targetRoute = `/learner/classes/${encodeURIComponent(course.classPostId || course.id)}`;
                  return (
                    <Link
                      key={course.id}
                      to={targetRoute}
                      className={`four-week-course-card is-${tone} is-clickable`}
                    >
                      <div className="four-week-course-top">
                        <div>
                          <h3>{course.title || `${course.subject}${course.grade ? ` · ${course.grade}` : ''}`}</h3>
                          <p className="four-week-course-partner">
                            Gia sư: {course.tutorName || 'Gia sư'} · {course.format || 'Tại nhà'}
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
                      <span className="four-week-course-cta">
                        Mở chi tiết lớp <ArrowRight size={14} aria-hidden="true" />
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          <div className="stitch-schedule-bottom">
            <section className="stitch-panel">
              <h2>{isApiMode() ? 'Buổi học trong trang hiện tại' : 'Buổi học sắp tới'}</h2>
              {nextLessons.slice(0, 3).map((lesson) => (
                <button
                  type="button"
                  className="stitch-upcoming"
                  key={lesson.id}
                  onClick={() => setSelectedLesson(lesson)}
                >
                  <strong>{lesson.subject}</strong>
                  <span>
                    {shortDate(lesson.date)} · {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
                  </span>
                  <ArrowRight size={18} />
                </button>
              ))}
              {!calendarLoadError && !nextLessons.length && <p>{isApiMode() ? 'Trang hiện tại không có buổi học.' : 'Chưa có buổi học sắp tới.'}</p>}
            </section>
            <section className="stitch-panel">
              <h2>Chủ động việc học mỗi ngày</h2>
              <p>Mở từng buổi học để xem tài liệu, nộp bài, xác nhận hoàn thành và theo dõi nhận xét từ gia sư.</p>
            </section>
          </div>
        </section>

        {selectedLesson && (
          <LearnerLessonDetailModal
            lesson={selectedLesson}
            tutor={(profiles || []).find((p) => p.id === selectedLesson.tutorId)}
            escrowTransactions={escrowTransactions || []}
            onClose={() => setSelectedLesson(null)}
            onCancelLesson={(lessonId, hours, reason) => {
              const result = cancelLessonWithPenalty(lessonId, 'learner', hours, reason);
              if (result?.error) { showToast(result.error); return; }
              showToast('Đã hủy buổi học và cập nhật hoàn phí theo quy định.');
              setSelectedLesson(null);
            }}
            onOneClickRefund={(escrowId, amount, reason) => {
              if (!escrowId) {
                return;
              }
              const result = refundEscrow(escrowId, amount, reason, selectedLesson.id);
              if (result?.error) { showToast(result.error); return; }
              const verifiedAmount = Number(result?.refundAmount);
              showToast(
                Number.isFinite(verifiedAmount) && verifiedAmount > 0
                  ? `Đã ghi nhận phản ánh sự cố và đối soát hoàn ${verifiedAmount.toLocaleString('vi-VN')} đ theo quy định buổi học.`
                  : 'Đã ghi nhận phản ánh sự cố để đối soát theo quy định buổi học.',
              );
              setSelectedLesson(null);
            }}
          />
        )}

        {toastMessage && (
          <div className="wallet-toast" role="status">
            <CheckCircle2 size={20} />
            <span>{toastMessage}</span>
          </div>
        )}
      </main>
    </div>
  );
}

function LearnerLessonDetailModal({
  lesson: selectedLesson,
  tutor,
  escrowTransactions,
  onClose,
  onCancelLesson,
  onOneClickRefund,
}) {
  const selectedLessonId = selectedLesson.id;
  const navigate = useNavigate();
  const { lessons, availability, settings, renewLesson, submitLearnerReview, submitLessonHomework } = useDemoDomain();
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [cancelReason, setCancelReason] = useState('Bận việc gia đình đột xuất');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const dialogRef = useDialogFocus(onClose);
  const [renewCount, setRenewCount] = useState(4);
  const [renewSessions, setRenewSessions] = useState([]);
  const [rating, setRating] = useState(5);
  const reviewOperation = useRef(null);
  const [comment, setComment] = useState('');
  const [lessonFeedback, setLessonFeedback] = useState('');
  const [roomOpen, setRoomOpen] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [refundUnavailable, setRefundUnavailable] = useState(false);

  const currentLesson = lessons.find(item => item.id === selectedLessonId) || selectedLesson;
  const lesson = currentLesson;
  const effectiveStatus = isApiMode() ? (lesson.status || 'confirmed') : resolveEffectiveLessonStatus(lesson);
  const isCancelled = effectiveStatus === 'cancelled';
  const meetingUrl = /^https?:\/\//u.test(lesson.meeting || '') ? lesson.meeting : null;
  const canOpenRoom = !isCancelled && (!isApiMode() || Boolean(meetingUrl));
  const lessonMeta = sessionStatusMeta(effectiveStatus);
  const lessonStartMs = isApiMode() && lesson.startsAt
    ? Date.parse(lesson.startsAt)
    : new Date(`${lesson.date}T00:00:00`).setMinutes(lesson.start);
  const hoursBeforeLesson = (lessonStartMs - Date.now()) / 3600000;

  const uploadHomework = event => {
    if (isCancelled || isApiMode()) return;
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 500 * 1024) { setUploadSuccess('Tệp đính kèm có dung lượng tối đa 500 KB.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const result = submitLessonHomework(lesson.id, { name: file.name, type: file.type, dataUrl: reader.result });
      setUploadSuccess(result.error || 'Đã nộp bài tập cho buổi học.');
    };
    reader.readAsDataURL(file);
  };

  const escrow = escrowTransactions.find(
    (e) =>
      e.status === 'held' &&
      (e.lessonId === lesson.id ||
        (lesson.escrowId && e.id === lesson.escrowId) ||
        (Array.isArray(e.lessonIds) && e.lessonIds.includes(lesson.id)))
  );

  const sessionFee = Number.isFinite(lesson.sessionFee) ? lesson.sessionFee : null;
  const canCancel = !isApiMode() && ['confirmed', 'upcoming', 'pending'].includes(effectiveStatus);

  let penaltyRuleLabel = '';
  let learnerRefundPercent = 100;
  let tutorCompensationPercent = 0;
  let penaltyDesc = '';

  if (hoursBeforeLesson >= 24) {
    penaltyRuleLabel = 'Hủy trước >= 24h: Hoàn tiền 100%';
    learnerRefundPercent = 100;
    tutorCompensationPercent = 0;
    penaltyDesc = 'Bạn được hoàn lại 100% học phí vào ví khả dụng. Khung giờ buổi học này được cập nhật lại trên thời khóa biểu.';
  } else if (hoursBeforeLesson >= 2 && hoursBeforeLesson < 24) {
    penaltyRuleLabel = 'Hủy trong 2h – 24h: Hoàn tiền 50%';
    learnerRefundPercent = 50;
    tutorCompensationPercent = 50;
    penaltyDesc = 'Bạn nhận lại 50% học phí. 50% còn lại được bồi thường cho gia sư do sắp xếp lịch sát giờ.';
  } else {
    penaltyRuleLabel = 'Hủy sát giờ < 2h: Không hoàn tiền (0%)';
    learnerRefundPercent = 0;
    tutorCompensationPercent = 100;
    penaltyDesc = 'Không hoàn phí. 100% học phí được chuyển bồi thường cho gia sư bù đắp chi phí chuẩn bị.';
  }

  const refundAmount = sessionFee === null ? 0 : Math.round((sessionFee * learnerRefundPercent) / 100);
  const compensationAmount = sessionFee === null ? 0 : Math.round((sessionFee * tutorCompensationPercent) / 100);
  const classDetailHref = learnerLessonClassHref(lesson, isApiMode());
  const renewalHref = isApiMode() ? learnerRenewalClassHref(lesson) : null;

  return createPortal(
    <div className="wallet-modal-overlay learner-stitch stitch-workspace-modal" onClick={onClose}>
      <div
        className="wallet-modal lesson-modal-dialog"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lesson-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="wallet-modal-close" onClick={onClose} aria-label="Đóng cửa sổ">
          <X size={20} />
        </button>

        <header className="lesson-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', justifyContent: 'space-between', flexWrap: 'wrap', paddingRight: '40px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <TNMIcon name={effectiveStatus === 'completed' ? 'completed_lesson' : 'schedule'} confirmed={effectiveStatus === 'completed'} size={40} />
              <div>
                <span className="wallet-kicker">
                  Chi tiết buổi học{Number.isFinite(lesson.sessionIndex) && Number.isFinite(lesson.totalSessions) ? ` · Buổi ${lesson.sessionIndex}/${lesson.totalSessions}` : ''}
                </span>
                <h2 id="lesson-modal-title" className="wallet-title" style={{ fontSize: '1.35rem', margin: 0 }}>
                  {lesson.subject}
                </h2>
              </div>
            </div>
            <Badge tone={lessonMeta.tone}>{lessonMeta.label}</Badge>
          </div>
          <div className="lesson-info-meta" style={{ marginTop: '10px' }}>
            <span>
              <Clock size={15} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />
              {shortDate(lesson.date)} · {timeLabel(lesson.start)} – {timeLabel(lesson.end)}
            </span>
            <span>·</span>
            <span>Gia sư: <strong>{lesson.tutorName || tutor?.name || 'Chưa có thông tin gia sư'}</strong></span>
            <span>·</span>
            <span>Học phí: <strong>{sessionFee === null ? 'Chưa có dữ liệu' : `${sessionFee.toLocaleString('vi-VN')} đ`}</strong></span>
          </div>
          {classDetailHref && (
            <div style={{ marginTop: '10px' }}>
              <Link className="learner-class-text-link" to={classDetailHref} onClick={onClose}>
                Mở chi tiết lớp học <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>
          )}
        </header>

        {lesson.absenceReport && (
          <section className="lesson-section-box" aria-label="Trạng thái báo vắng">
            <h3 className="lesson-section-title">
              <AlertTriangle size={18} />
              Thông báo báo vắng
            </h3>
            <p style={{ margin: '0 0 6px', fontSize: '0.88rem' }}>
              <strong>Trạng thái:</strong>{' '}
              {lesson.absenceReport.status === 'acknowledged' ? 'Đã xác nhận tiếp nhận' : 'Đang chờ phản hồi'}
            </p>
            <p style={{ margin: 0, fontSize: '0.88rem' }}>
              <strong>Lý do:</strong> {lesson.absenceReport.reason}
            </p>
          </section>
        )}

        {/online|trực tuyến/i.test(lesson.format || lesson.place || '') && (
          <div style={{ marginBottom: '18px' }}>
            <button
              type="button"
              className="btn-online-room"
              style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '1rem' }}
              disabled={!canOpenRoom}
              title={canOpenRoom ? undefined : isCancelled ? 'Buổi học đã hủy' : 'Đường dẫn phòng học chưa khả dụng cho buổi này'}
              onClick={() => setRoomOpen(open => !open)}
            >
              <Video size={20} /> Vào phòng học trực tuyến (Google Meet)
            </button>
            <small style={{ color: 'var(--text-muted)', display: 'block', textAlign: 'center', marginTop: '6px' }}>
              Đường dẫn phòng học trực tuyến do gia sư cung cấp cho buổi học này.
            </small>
            {roomOpen && canOpenRoom && (
              <div role="status" className="lesson-section-box">
                <strong>Phòng học trực tuyến · {lesson.subject}</strong>
                <p>Ngày {shortDate(lesson.date)}, {timeLabel(lesson.start)}–{timeLabel(lesson.end)}. Kiểm tra đường dẫn phòng học bên dưới trước giờ vào lớp.</p>
                {meetingUrl && (
                  <a href={meetingUrl} target="_blank" rel="noopener noreferrer">Mở đường dẫn phòng học do gia sư cung cấp</a>
                )}
              </div>
            )}
          </div>
        )}

        {isApiMode() ? (
          <div className="lesson-section-box">
            <LessonHomework key={lesson.id} lessonId={lesson.id} role="learner" readOnly />
            <p><strong>Nhận xét / Tiến độ:</strong> {currentLesson.progress || currentLesson.notes || 'Chưa có nhận xét từ gia sư.'}</p>
          </div>
        ) : <section className="lesson-section-box">
          <h3 className="lesson-section-title">
            <FileText size={18} style={{ color: 'var(--brand-primary)' }} /> Tài liệu &amp; Bài tập về nhà
          </h3>
          <div className="lesson-materials" style={{ display: 'grid', gap: '8px', fontSize: '0.88rem' }}>
            {(currentLesson.materials || []).map((file, index) => (
              <div className="lesson-material-row" key={`${file.name}-${index}`}>
                <strong>{file.name}</strong>
                <a className="button button--secondary button--sm" download={file.name} href={file.dataUrl} aria-label={`Tải ${file.name}`}>
                  <Download size={15} /> Tải về
                </a>
              </div>
            ))}
            {!currentLesson.materials?.length && <p>Gia sư chưa đính kèm tài liệu cho buổi học này.</p>}
            <label className="lesson-homework-label">
              Nộp bài tập
              <input
                type="file"
                disabled={isCancelled}
                title={isCancelled ? 'Buổi học đã hủy' : undefined}
                onChange={uploadHomework}
              />
            </label>
            {(currentLesson.submissions || []).map((file, index) => (
              <div key={`${file.name}-${index}`}>
                <strong>{file.name}</strong>
                <span> · Bài đã nộp</span>
              </div>
            ))}
            {uploadSuccess && <p role="status">{uploadSuccess}</p>}
            <p><strong>Nhận xét / Tiến độ:</strong> {currentLesson.progress || currentLesson.notes || 'Chưa có nhận xét từ gia sư.'}</p>
          </div>
        </section>}

        {isApiMode() && <LessonCompletionPanel lessonId={lesson.id} role="learner" enableRating />}
        {effectiveStatus === 'completed' && (
          <section className="lesson-section-box">
            <h3 className="lesson-section-title">{isApiMode() ? 'Gia hạn khóa học' : 'Đánh giá & Gia hạn khóa học'}</h3>
            {!isApiMode() && <>
            <label htmlFor="lesson-rating">Đánh giá gia sư</label>
            <select id="lesson-rating" value={rating} onChange={event => setRating(Number(event.target.value))}>
              {[5, 4, 3, 2, 1].map(value => (
                <option key={value} value={value}>{value} / 5</option>
              ))}
            </select>
            <label htmlFor="lesson-review">Nhận xét</label>
            <textarea id="lesson-review" value={comment} onChange={event => setComment(event.target.value)} />
            <button
              className="button button--secondary"
              type="button"
              onClick={async () => {
                reviewOperation.current = classOperation(reviewOperation.current, { rating, comment });
                const result = await submitLearnerReview(lesson.id, { rating, comment, operationId: reviewOperation.current.id });
                setLessonFeedback(result.error || 'Đã gửi đánh giá.');
              }}
            >
              Gửi đánh giá buổi học
            </button>
            </>}
            {isApiMode() ? (renewalHref ? (
              <Link className="button button--secondary" to={renewalHref}>Mở chi tiết lớp để gia hạn</Link>
            ) : <p>Không tìm thấy lớp liên kết để gia hạn.</p>) : <>
            <label htmlFor="renew-count">Gia hạn với gia sư {tutor?.name}</label>
            <select
              id="renew-count"
              value={renewCount}
              onChange={event => {
                setRenewCount(Number(event.target.value));
                setRenewSessions([]);
              }}
            >
              {[4, 8, 12].map(value => (
                <option key={value} value={value}>{value} buổi</option>
              ))}
            </select>
            <OfferSessionPicker
              tutorId={lesson.tutorId}
              availability={availability}
              lessons={lessons}
              duration={settings?.[lesson.tutorId]?.sessionMinutes}
              selected={renewSessions}
              onChange={setRenewSessions}
              limit={renewCount}
            />
            <button
              type="button"
              className="button button--primary"
              onClick={() => {
                const result = renewLesson(lesson.id, { sessionsCount: renewCount, proposals: renewSessions });
                setLessonFeedback(result.error || 'Đã giữ học phí và gia hạn các buổi học đã chọn.');
              }}
            >
              Đặt cọc gia hạn
            </button>
            </>}
            {lessonFeedback && <p role="status">{lessonFeedback}</p>}
          </section>
        )}

        {isApiMode() && <p role="status">Hủy/đổi lịch và hoàn tiền trực tuyến hiện chưa khả dụng trong chế độ máy chủ.</p>}
        {canCancel && (
          <section className="lesson-section-box" style={{ borderColor: 'var(--status-warning-border, #fed7aa)', background: 'var(--status-warning-bg, #fffaf0)' }}>
            <div className="lesson-locked-schedule-note" style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '8px', background: 'var(--surface-card, #ffffff)', border: '1px solid var(--border-default-color, #e2e8f0)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-primary, #18213b)' }}>
                Lịch buổi học đã chốt cố định theo lớp. Để xử lý nghỉ buổi, vui lòng dùng mục Báo vắng trong Chi tiết lớp.
              </p>
              <div>
                <Link
                  className="button button--secondary button--sm"
                  to={
                    lesson.classPostId
                      ? `/learner/classes/${encodeURIComponent(lesson.classPostId)}?lesson=${encodeURIComponent(lesson.id)}&action=absence`
                      : classDetailHref
                        ? `${classDetailHref}&action=absence`
                        : '/learner/my-classes'
                  }
                  onClick={onClose}
                >
                  {lesson.classPostId || classDetailHref ? 'Mở Chi tiết lớp để Báo vắng' : 'Mở Lớp của tôi'}
                </Link>
              </div>
            </div>
            <h3 className="lesson-section-title" style={{ color: 'var(--status-warning, #c2410c)' }}>
              <AlertTriangle size={18} /> Chính sách &amp; Hủy buổi học
            </h3>

            <div style={{ marginBottom: '10px' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                Thời gian trước giờ học: {Number.isFinite(hoursBeforeLesson) ? `${Math.max(0, hoursBeforeLesson).toFixed(1)} giờ` : 'Chưa xác định'}
              </span>
            </div>

            <div className="penalty-calculator-box">
              <div className="penalty-rule-item is-current">
                <span>Quy chế áp dụng:</span>
                <span>{penaltyRuleLabel}</span>
              </div>
              <div className="penalty-rule-item">
                <span>Số tiền bạn được hoàn:</span>
                <span style={{ color: 'var(--status-success, #16a34a)', fontWeight: 800 }}>
                  {sessionFee === null ? 'Chưa xác định học phí' : `+${refundAmount.toLocaleString('vi-VN')} đ (${learnerRefundPercent}%)`}
                </span>
              </div>
              <div className="penalty-rule-item">
                <span>Bồi thường cho gia sư:</span>
                <span style={{ color: 'var(--status-danger, #b91c1c)', fontWeight: 800 }}>
                  {sessionFee === null ? 'Chưa xác định học phí' : `${compensationAmount.toLocaleString('vi-VN')} đ (${tutorCompensationPercent}%)`}
                </span>
              </div>
              <p style={{ margin: '8px 0 0', fontSize: '0.82rem', color: 'var(--status-warning, #92400e)' }}>
                {penaltyDesc}
              </p>
            </div>

            {!showCancelConfirm ? (
              <button
                type="button"
                className="wallet-tab-btn"
                style={{ marginTop: '12px', background: 'var(--status-warning-bg, #fed7aa)', color: 'var(--status-warning, #9a3412)', border: '1px solid var(--status-warning-border, #feda75)', fontWeight: 700 }}
                onClick={() => setShowCancelConfirm(true)}
              >
                Hủy buổi học này
              </button>
            ) : (
              <div style={{ marginTop: '12px', padding: '12px', background: 'var(--surface-card, #ffffff)', borderRadius: '8px', border: '1px solid var(--status-warning-border, #f97316)' }}>
                <label htmlFor="learner-cancel-reason" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 700, marginBottom: '6px' }}>
                  Lý do hủy buổi học:
                </label>
                <select
                  id="learner-cancel-reason"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  style={{ width: '100%', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-strong, #cbd5e1)', marginBottom: '10px', background: 'var(--surface-warm, #ffffff)', color: 'var(--text-primary, #18213b)' }}
                >
                  <option value="Bận việc gia đình đột xuất">Bận việc gia đình đột xuất</option>
                  <option value="Kẹt lịch học ở trường">Kẹt lịch học ở trường</option>
                  <option value="Lý do sức khỏe">Lý do sức khỏe</option>
                  <option value="Lý do khác">Lý do khác</option>
                </select>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    style={{ flex: 1, padding: '8px', border: '1px solid var(--border-strong, #cbd5e1)', borderRadius: '6px', background: 'var(--surface-pill-neutral, #f8fafc)', color: 'var(--text-primary, #18213b)', fontWeight: 700 }}
                    onClick={() => setShowCancelConfirm(false)}
                  >
                    Quay lại
                  </button>
                  <button
                    type="button"
                    style={{ flex: 2, padding: '8px', background: '#dc2626', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 700, cursor: 'pointer' }}
                    onClick={() => onCancelLesson(lesson.id, hoursBeforeLesson, cancelReason)}
                  >
                    Xác nhận hủy buổi học
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {!isCancelled && (
          <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--border-default-color, #e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <span style={{ fontWeight: 700, fontSize: '0.88rem', display: 'block' }}>Gặp sự cố trong buổi học?</span>
              <small style={{ color: 'var(--text-muted)' }}>Khoản điều chỉnh hoặc hoàn học phí được đối soát sau khi kiểm tra kết quả buổi học và quy định liên quan.</small>
              <label className="lesson-refund-label" htmlFor="lesson-refund-reason">Lý do phản ánh sự cố</label>
              <select id="lesson-refund-reason" value={refundReason} onChange={event => { setRefundReason(event.target.value); setRefundUnavailable(false); }}>
                <option value="">Chọn sự cố đã xảy ra</option>
                <option>Gia sư vắng mặt</option>
                <option>Gia sư trễ từ 15 phút</option>
                <option>Buổi đầu không hài lòng</option>
              </select>
            </div>
            <button
              type="button"
              className="one-click-refund-btn"
              disabled={!refundReason}
              onClick={() => {
                if (isApiMode()) {
                  const target = lesson.classPostId
                    ? `/learner/classes/${encodeURIComponent(lesson.classPostId)}?lesson=${encodeURIComponent(lesson.id)}&action=absence&reason=${encodeURIComponent(refundReason)}`
                    : `/appeals?source=lesson_incident&targetType=lesson&targetId=${encodeURIComponent(lesson.id)}&reason=${encodeURIComponent(refundReason)}`;
                  onClose();
                  navigate(target);
                  return;
                }
                if (!escrow?.id) { setRefundUnavailable(true); return; }
                onOneClickRefund(escrow.id, sessionFee ?? 0, refundReason);
              }}
            >
              <ShieldCheck size={18} /> Gửi phản ánh &amp; yêu cầu xem xét
            </button>
            {refundUnavailable && <p role="alert">
              Chưa ghi nhận phản ánh vì buổi học chưa có thông tin ký quỹ.{' '}
              <Link to={`/appeals?source=lesson_incident&targetType=lesson&targetId=${encodeURIComponent(lesson.id)}&reason=${encodeURIComponent(refundReason)}`}>
                Mở khiếu nại
              </Link>
            </p>}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
