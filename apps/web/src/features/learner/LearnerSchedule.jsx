import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import { useEffect, useState, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  Upload,
  ShieldCheck,
  ShieldAlert,
  ArrowRight,
  ExternalLink,
  Info,
} from 'lucide-react';
import Button from '../../components/Button.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { classOperation } from './learnerClassForm.js';
import LearnerHeader from './LearnerHeader.jsx';
import Avatar from '../../components/Avatar.jsx';
import Badge from '../../components/Badge.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import OfferSessionPicker from '../chat/OfferSessionPicker.jsx';
import { weekDates, localDateKey, timeLabel, shortDate, overlaps } from '../../data/tutorSchedule.js';
import WeeklyTimeline from '../scheduling/WeeklyTimeline.jsx';
import { selectFourWeekCourses } from '../domain/demoDomain.js';
import '../tutor/timetable.css';
import './schedule.css';
import './learner-stitch-workspace.css';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem, Interactive3DCard } from '../../design-system/motion/MotionSystem.jsx';
import './wallet.css';

export default function LearnerSchedule() {
  const { user } = useDemoAuth();
  const domain = useDemoDomain();
  const { lessons, profiles, escrowTransactions, cancelLessonWithPenalty, refundEscrow, setListQuery } = domain;

  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedLesson, setSelectedLesson] = useState(null);
  const [toastMessage, setToastMessage] = useState('');

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 4000);
  };

  // Filter lessons for current learner
  const learnerLessons = useMemo(() => {
    if (isApiMode()) return lessons || [];
    return (lessons || []).filter(
      (l) =>
        user?.id && l.learnerId === user.id
    );
  }, [lessons, user]);

  // Week dates for weekly timetable
  const dates = weekDates(weekOffset);
  const weekStart = new Date(dates[0]); weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart); weekEnd.setDate(weekEnd.getDate() + 7);
  const from = weekStart.toISOString();
  const to = new Date(weekEnd.getTime() - 1).toISOString();
  useEffect(() => {
    if (isApiMode()) setListQuery('lessons', { from, to, order: 'asc', page: 1, limit: 20 });
  }, [from, to, setListQuery]);
  const datesKeys = dates.map(localDateKey);
  const weekLessons = isApiMode() ? learnerLessons : learnerLessons.filter(lesson => datesKeys.includes(lesson.date));
  const activeWeekLessons = weekLessons.filter(lesson => lesson.status !== 'cancelled');
  const conflicts = activeWeekLessons.flatMap((lesson, index) =>
    activeWeekLessons
      .slice(index + 1)
      .filter((other) => overlaps(lesson, other))
      .map((other) => [lesson, other])
  );
  const nextLessons = isApiMode() ? learnerLessons : learnerLessons.filter(lesson => ['confirmed', 'upcoming'].includes(lesson.status) && new Date(`${lesson.date}T00:00:00`).getTime() + lesson.start * 60000 >= Date.now()).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);

  const tutorNameMap = useMemo(() => {
    return Object.fromEntries((profiles || []).map(p => [p.id, p.name]));
  }, [profiles]);

  const blocks = useMemo(() => {
    return weekLessons.map((lesson) => ({
      ...lesson,
      kind: lesson.status === 'cancelled' ? 'cancelled-lesson' : 'lesson',
      title: lesson.subject,
      subtitle: `${lesson.tutorName || tutorNameMap[lesson.tutorId] || 'Gia sư'} · ${
        ['completed', 'ended'].includes(lesson.status)
          ? 'Hoàn tất'
          : lesson.status === 'cancelled'
          ? 'Đã hủy'
          : ['ongoing', 'in_progress', 'started'].includes(lesson.status)
          ? 'Đang bắt đầu'
          : lesson.status === 'pending'
          ? 'Chờ xác nhận'
          : 'Sắp diễn ra'
      }`,
    }));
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
    if (phase === 'completed') return { tone: 'completed', label: 'Đã kết thúc' };
    if (phase === 'ongoing') return { tone: 'ongoing', label: 'Đang bắt đầu' };
    return { tone: 'upcoming', label: 'Sắp diễn ra' };
  };


  return (
    <div className="public-page public-page--learner learner-search-page learner-schedule-page learner-stitch density-comfortable">
      <LearnerHeader stitch />
      <main id="main-content" className="learner-container learner-dashboard-main">
        {/* Page Header */}
        <header className="schedule-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <TNMIcon name="schedule" size={48} className="schedule-header-icon" />
            <div>
              <span className="wallet-kicker">Lịch học &amp; lớp trực tuyến</span>
              <h1 className="wallet-title">Thời khóa biểu tuần này</h1>
              <p className="wallet-subtitle">
                {isApiMode() ? 'Theo dõi lịch học và trạng thái buổi học đã lưu trên máy chủ. Phòng học trực tuyến và thanh toán chưa được hỗ trợ.' : 'Theo dõi lịch học, tài liệu và tiến độ của bạn. Phòng học và thanh toán hiện là demo.'}
              </p>
            </div>
          </div>
        </header>

        <div className="stitch-schedule-metrics">
          <div>
            <CalendarDays size={20} />
            <strong>{weekLessons.filter(lesson => lesson.status !== 'cancelled').length}</strong>
            <span>Buổi học tuần này{isApiMode() ? ' (trong trang)' : ''}</span>
          </div>
          <div>
            <Clock size={20} />
            <strong>{nextLessons.length}</strong>
            <span>{isApiMode() ? 'Buổi học đã tải' : 'Buổi học sắp tới'}{isApiMode() ? ' (trong trang)' : ''}</span>
          </div>
          <div>
            <CheckCircle2 size={20} />
            <strong>{learnerLessons.filter(lesson => lesson.status === 'completed').length}</strong>
            <span>Buổi đã hoàn tất{isApiMode() ? ' (trong trang)' : ''}</span>
          </div>
          <div>
            <FileText size={20} />
            <strong>{learnerLessons.filter(lesson => lesson.materials?.length).length}</strong>
            <span>Buổi có tài liệu{isApiMode() ? ' (trong trang)' : ''}</span>
          </div>
        </div>
        <div className="stitch-schedule-notice"><ShieldCheck size={22} /><div><strong>Chủ động lịch học, theo dõi đúng buổi</strong><p>{isApiMode() ? 'Chọn một buổi trong lịch để xem thông tin đã lưu. Các chức năng chưa được API hỗ trợ được ghi rõ trong chi tiết buổi học.' : 'Chọn một buổi trong lịch để xem tiến độ, tài liệu và các thao tác demo liên quan.'}</p></div></div>
        {activeWeekLessons.length === 0 && (
          <div className="stitch-panel" style={{ display: 'flex', alignItems: 'center', gap: '16px', padding: '16px 20px', marginBottom: '16px', background: 'var(--surface-card, #ffffff)', borderRadius: '16px', border: '1px solid var(--border-default-color, #e8e4dc)' }}>
            <TNMIcon name="empty_timetable" size={80} animated />
            <div>
              <strong style={{ fontSize: '14px', color: 'var(--text-primary, #131b2e)' }}>Tuần này không có buổi học nào</strong>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-secondary, #464555)' }}>Chọn "Tuần trước" hoặc "Tuần sau" để xem các buổi học khác trong chu kỳ 4 tuần.</p>
            </div>
          </div>
        )}
        {/* Weekly Timetable */}
        <section className="teaching-timetable" aria-label="Thời khóa biểu lịch học của học viên">
            {/* Timetable Toolbar */}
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
                Đã kết thúc (Xám)
              </span>
              <span>
                <i className="legend-ongoing" />
                Đang bắt đầu (Xanh lá)
              </span>
              <span>
                <i className="legend-upcoming" />
                Sắp diễn ra (Vàng)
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
              onBlockClick={(block) => {
                const found = learnerLessons.find((lesson) => lesson.id === block.id);
                if (found) setSelectedLesson(found);
              }}
            />
            <ApiPagination resource="lessons" label="Phân trang lịch học trong tuần" />

            <p className="teaching-timetable__note">
              Timeline hiển thị 06:00–24:00; lịch học và buổi học gắn trực tiếp với từng lớp trong chu kỳ 4 tuần. {isApiMode() ? 'Ngày giờ và trạng thái được lấy từ buổi học đã lưu trên máy chủ.' : 'Dữ liệu được mô phỏng trong prototype.'}
            </p>

            {syncedFourWeekCourses.length > 0 && (
              <section className="four-week-sync-section" aria-labelledby="learner-four-week-sync-title">
                <div className="four-week-sync-head">
                  <div>
                    <h2 id="learner-four-week-sync-title">Lộ trình Khóa học 4 Tuần đang đồng bộ TKB</h2>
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
                      <article key={course.id} className={`four-week-course-card is-${tone}`}>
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
                      </article>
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
                {!nextLessons.length && <p>{isApiMode() ? 'Trang hiện tại không có buổi học.' : 'Chưa có buổi học sắp tới.'}</p>}
              </section>
              <section className="stitch-panel">
                <h2>Chủ động việc học mỗi ngày</h2>
                <p>Mở từng buổi học để xem tài liệu, nộp bài và theo dõi nhận xét từ gia sư.</p>
              </section>
            </div>
          </section>

        {/* Lesson Detail Modal */}
        {selectedLesson && (
          <LearnerLessonDetailModal
            lesson={selectedLesson}
            tutor={(profiles || []).find((p) => p.id === selectedLesson.tutorId)}
            escrowTransactions={escrowTransactions || []}
            onClose={() => setSelectedLesson(null)}
            onCancelLesson={(lessonId, hours, reason) => {
              const result = cancelLessonWithPenalty(lessonId, 'learner', hours, reason);
              if (result?.error) { showToast(result.error); return; }
              showToast('Đã hủy buổi học demo và xử lý khoản ký quỹ local liên kết.');
              setSelectedLesson(null);
            }}
            onOneClickRefund={(escrowId, amount, reason) => {
              if (!escrowId) { showToast('Buổi học này không có khoản ký quỹ liên kết để hoàn tiền.'); return; }
              const result = refundEscrow(escrowId, amount, reason, selectedLesson.id);
              if (result?.error) { showToast(result.error); return; }
              showToast('Đã xử lý hoàn khoản ký quỹ demo liên kết về ví local.');
              setSelectedLesson(null);
            }}
          />
        )}

        {/* Toast */}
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

// Lesson Detail Modal with Google Meet, Homework & Materials, Dynamic Penalty Cancellation, and One-Click Refund
function LearnerLessonDetailModal({
  lesson: selectedLesson,
  tutor,
  escrowTransactions,
  onClose,
  onCancelLesson,
  onOneClickRefund,
}) {
  const selectedLessonId = selectedLesson.id;
  const { lessons, availability, settings, renewLesson, submitLearnerReview, submitLessonHomework, rescheduleLesson } = useDemoDomain();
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
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rescheduleSelection, setRescheduleSelection] = useState([]);
  const [refundReason, setRefundReason] = useState('');
  const currentLesson = lessons.find(item => item.id === selectedLessonId) || selectedLesson;
  const lesson = currentLesson;
  const isCancelled = lesson.status === 'cancelled';
  const lessonStart = new Date(`${lesson.date}T00:00:00`);
  lessonStart.setMinutes(lesson.start);
  const hoursBeforeLesson = (lessonStart.getTime() - Date.now()) / 3600000;
  const uploadHomework = event => {
    if (isCancelled || isApiMode()) return;
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 500 * 1024) { setUploadSuccess('Tệp tối đa 500 KB trong prototype.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const result = submitLessonHomework(lesson.id, { name: file.name, type: file.type, dataUrl: reader.result });
      setUploadSuccess(result.error || 'Đã lưu bài tập vào buổi học demo.');
    };
    reader.readAsDataURL(file);
  };

  // Find relevant escrow transaction
  const escrow = escrowTransactions.find(
    (e) =>
      e.status === 'held' &&
      (e.lessonId === lesson.id ||
        (lesson.escrowId && e.id === lesson.escrowId) ||
        (Array.isArray(e.lessonIds) && e.lessonIds.includes(lesson.id)))
  );

  const sessionFee = Number.isFinite(lesson.sessionFee) ? lesson.sessionFee : null;
  const canCancel = !isApiMode() && ['confirmed', 'upcoming', 'pending'].includes(lesson.status);

  // Determine dynamic cancellation penalty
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

  const refundAmount = Math.round((sessionFee * learnerRefundPercent) / 100);
  const compensationAmount = Math.round((sessionFee * tutorCompensationPercent) / 100);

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
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <TNMIcon name={lesson.status === 'completed' ? 'completed_lesson' : 'schedule'} confirmed={lesson.status === 'completed'} size={40} />
            <div>
              <span className="wallet-kicker">Chi tiết buổi học</span>
              <h2 id="lesson-modal-title" className="wallet-title" style={{ fontSize: '1.4rem', margin: 0 }}>
                {lesson.subject}
              </h2>
            </div>
          </div>
          {isCancelled && <Badge tone="danger">Đã hủy</Badge>}
          <div className="lesson-info-meta">
            <span>
              <Clock size={15} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />
              {shortDate(lesson.date)} · {timeLabel(lesson.start)} – {timeLabel(lesson.end)}
            </span>
            <span>•</span>
            <span>Gia sư: <strong>{lesson.tutorName || tutor?.name || 'Chưa có thông tin gia sư'}</strong></span>
            <span>•</span>
            <span>Học phí: <strong>{sessionFee === null ? 'Chưa có dữ liệu' : `${sessionFee.toLocaleString('vi-VN')} đ`}</strong></span>
          </div>
        </header>

        {/* 1. Button Vào phòng học Online */}
        {/online|trực tuyến/i.test(lesson.format || lesson.place || '') && (
        <div style={{ marginBottom: '18px' }}>
          <button
            type="button"
            className="btn-online-room"
            style={{ width: '100%', justifyContent: 'center', padding: '12px', fontSize: '1rem' }}
            disabled={isCancelled || isApiMode()}
            title={isCancelled ? 'Buổi học đã hủy' : isApiMode() ? 'Phòng học trực tuyến chưa được API hỗ trợ' : undefined}
            onClick={() => setRoomOpen(open => !open)}
          >
            <Video size={20} /> Vào phòng học Online (Google Meet)
          </button>
          <small style={{ color: 'var(--text-muted)', display: 'block', textAlign: 'center', marginTop: '6px' }}>Prototype: không kết nối phòng học hay Google Meet thật.</small>
          {roomOpen && !isCancelled && !isApiMode() && <div role="status" className="lesson-section-box"><strong>Phòng học demo · {lesson.subject}</strong><p>Ngày {shortDate(lesson.date)}, {timeLabel(lesson.start)}–{timeLabel(lesson.end)}. Không bật camera, gửi dữ liệu hay kết nối dịch vụ video.</p>{/^https:\/\//.test(currentLesson.meeting || '') && <a href={currentLesson.meeting} target="_blank" rel="noreferrer">Mở đường dẫn phòng học do gia sư cung cấp</a>}</div>}
        </div>
        )}

        {/* 2. Homework & Study Materials Section */}
        <section className="lesson-section-box">
          <h3 className="lesson-section-title">
            <FileText size={18} style={{ color: 'var(--brand-primary)' }} /> Tài liệu & Bài tập về nhà
          </h3>
          <div className="lesson-materials" style={{ display: 'grid', gap: '8px', fontSize: '0.88rem' }}>
            {(currentLesson.materials || []).map((file,index) => <div className="lesson-material-row" key={`${file.name}-${index}`}><strong>{file.name}</strong><a className="button button--secondary button--sm" download={file.name} href={file.dataUrl} aria-label={`Tải ${file.name}`}><Download size={15} /> Tải về</a></div>)}
            {!currentLesson.materials?.length && <p>Gia sư chưa đính kèm tài liệu cho buổi học này.</p>}
            <label className="lesson-homework-label">Nộp bài tập<input type="file" disabled={isCancelled || isApiMode()} title={isCancelled ? 'Buổi học đã hủy' : isApiMode() ? 'Nộp tệp chưa được API hỗ trợ' : undefined} onChange={uploadHomework} /></label>
            {(currentLesson.submissions || []).map((file,index) => <div key={`${file.name}-${index}`}><strong>{file.name}</strong><span> · Bài đã nộp</span></div>)}
            {uploadSuccess && <p role="status">{uploadSuccess}</p>}
            <p><strong>Nhận xét / Tiến độ:</strong> {currentLesson.progress || currentLesson.notes || 'Chưa có nhận xét từ gia sư.'}</p>
          </div>
        </section>

        {isApiMode()&&<LessonCompletionPanel lessonId={lesson.id} role="learner"/>}
        {lesson.status === 'completed' && <section className="lesson-section-box">
          <h3 className="lesson-section-title">Đánh giá & Gia hạn khóa học</h3>
          <label htmlFor="lesson-rating">Đánh giá gia sư</label><select id="lesson-rating" value={rating} onChange={event => setRating(Number(event.target.value))}>{(isApiMode() ? [10,9,8,7,6,5,4,3,2,1] : [5,4,3,2,1]).map(value => <option key={value} value={value}>{value} / {isApiMode() ? 10 : 5}</option>)}</select>
          <label htmlFor="lesson-review">Nhận xét</label><textarea id="lesson-review" value={comment} onChange={event => setComment(event.target.value)} />
          <button className="button button--secondary" type="button" onClick={async () => { reviewOperation.current = classOperation(reviewOperation.current, { rating, comment }); const result = await submitLearnerReview(lesson.id, { rating, comment, operationId: reviewOperation.current.id }); setLessonFeedback(result.error || 'Đã gửi đánh giá.'); }}>Gửi đánh giá buổi học</button>
          <label htmlFor="renew-count">Gia hạn với gia sư {tutor?.name}</label><select id="renew-count" value={renewCount} onChange={event => { setRenewCount(Number(event.target.value)); setRenewSessions([]); }}>{[4,8,12].map(value => <option key={value} value={value}>{value} buổi</option>)}</select>
          <OfferSessionPicker tutorId={lesson.tutorId} availability={availability} lessons={lessons} duration={settings?.[lesson.tutorId]?.sessionMinutes} selected={renewSessions} onChange={setRenewSessions} limit={renewCount} />
          <button type="button" className="button button--primary" disabled={isApiMode()} title={isApiMode() ? 'Gia hạn/đặt cọc chưa được API hỗ trợ' : undefined} onClick={() => { const result = renewLesson(lesson.id, { sessionsCount: renewCount, proposals: renewSessions }); setLessonFeedback(result.error || 'Đã đặt cọc và gia hạn các buổi học đã chọn.'); }}>Đặt cọc gia hạn</button>
          {lessonFeedback && <p role="status">{lessonFeedback}</p>}
        </section>}

        {/* 3. Button Hủy buổi học with Dynamic Cancellation Penalty */}
        {isApiMode() && <p role="status">Hủy/đổi lịch, hoàn tiền và bồi thường sau xác nhận đang BLOCKED: chưa có chính sách/API được duyệt.</p>}
        {canCancel && (
          <section className="lesson-section-box" style={{ borderColor: 'var(--status-warning-border, #fed7aa)', background: 'var(--status-warning-bg, #fffaf0)' }}>
            <button type="button" className="button button--secondary" onClick={() => setRescheduleOpen(open => !open)}>Yêu cầu đổi lịch</button>
            {rescheduleOpen && <div className="lesson-reschedule"><p>Đổi lịch trước giờ học ít nhất 24 giờ. Chọn một khung giờ học thay thế cùng thời lượng.</p><OfferSessionPicker tutorId={lesson.tutorId} availability={availability} lessons={lessons} duration={lesson.end - lesson.start} selected={rescheduleSelection} onChange={setRescheduleSelection} limit={1} /><button type="button" className="button button--primary" onClick={() => { const result = rescheduleLesson(lesson.id, rescheduleSelection[0]); setLessonFeedback(result.error || 'Đã đổi lịch buổi học.'); }}>Xác nhận đổi lịch</button>{lessonFeedback && <p role="status">{lessonFeedback}</p>}</div>}
            <h3 className="lesson-section-title" style={{ color: 'var(--status-warning, #c2410c)' }}>
              <AlertTriangle size={18} /> Chính sách & Hủy buổi học
            </h3>

            {/* The preview and domain decision use the actual scheduled date. */}
            <div style={{ marginBottom: '10px' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                Thời gian trước giờ học: {Number.isFinite(hoursBeforeLesson) ? `${Math.max(0, hoursBeforeLesson).toFixed(1)} giờ` : 'Chưa xác định'}
              </span>
            </div>

            {/* Dynamic penalty display */}
            <div className="penalty-calculator-box">
              <div className="penalty-rule-item is-current">
                <span>Quy chế áp dụng:</span>
                <span>{penaltyRuleLabel}</span>
              </div>
              <div className="penalty-rule-item">
                <span>Số tiền bạn được hoàn:</span>
                <span style={{ color: 'var(--status-success, #16a34a)', fontWeight: 800 }}>{sessionFee === null ? 'Chưa xác định học phí' : `+${refundAmount.toLocaleString('vi-VN')} đ (${learnerRefundPercent}%)`}</span>
              </div>
              <div className="penalty-rule-item">
                <span>Bồi thường cho gia sư:</span>
                <span style={{ color: 'var(--status-danger, #b91c1c)', fontWeight: 800 }}>{sessionFee === null ? 'Chưa xác định học phí' : `${compensationAmount.toLocaleString('vi-VN')} đ (${tutorCompensationPercent}%)`}</span>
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

        {/* 4. Button Yêu cầu Hoàn tiền 100% vì Sự cố (One-Click Refund) */}
        {!isCancelled && <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--border-default-color, #e2e8f0)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <span style={{ fontWeight: 700, fontSize: '0.88rem', display: 'block' }}>Gặp sự cố hoặc gia sư vắng mặt?</span>
            <small style={{ color: 'var(--text-muted)' }}>Chỉ hoàn khoản ký quỹ demo còn giữ và liên kết với buổi học này.</small>
            <label className="lesson-refund-label" htmlFor="lesson-refund-reason">Lý do yêu cầu hoàn tiền</label>
            <select id="lesson-refund-reason" value={refundReason} onChange={event => setRefundReason(event.target.value)}>
              <option value="">Chọn sự cố đã xảy ra</option>
              <option>Gia sư vắng mặt</option>
              <option>Gia sư trễ từ 15 phút</option>
              <option>Buổi đầu không hài lòng</option>
            </select>
          </div>
          <button
            type="button"
            className="one-click-refund-btn"
            disabled={isApiMode() || !refundReason || sessionFee === null}
            onClick={() => {
              if (escrow?.id) {
                onOneClickRefund(escrow.id, sessionFee, refundReason);
              } else onOneClickRefund(null, 0, 'Không có khoản ký quỹ liên kết');
            }}
          >
            <ShieldCheck size={18} /> Yêu cầu Hoàn tiền 100% vì Sự cố
          </button>
        </div>}
      </div>
    </div>,
    document.body
  );
}