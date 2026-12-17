import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { CalendarClock, Check, Star, X } from 'lucide-react';
import Button from '../../components/Button.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { shortDate, timeLabel } from '../../data/tutorSchedule.js';
import { canCompleteLesson } from '../domain/demoDomain.js';
import { sessionStatusMeta } from '../domain/statusMetadata.js';
import { learnerCompletionWindow, selectSessionReviews } from '../domain/learning.js';
import { isApiMode } from '../../api/mode.js';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import LessonLearningRecord from './LessonLearningRecord.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './timetable.css';

export default function LessonDetailModal({
  lesson,
  classDetailHref,
  onClose,
  onSaveNotes,
  onComplete,
}) {
  const ref = useDialogFocus(onClose);
  const [notes, setNotes] = useState(lesson.notes || '');
  const [message, setMessage] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const domain = useTutorWorkspace();
  const {
    lessons = [],
    twoWayReviews = [],
    loadLessonNotes,
    acknowledgeSessionAbsence,
    confirmSessionCompletion,
  } = domain;
  const liveLesson = lessons.find((l) => l.id === lesson.id) || lesson;
  const [revision, setRevision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isApiMode()) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isApiMode()) return;
    let current = true;
    const controller = new AbortController();
    loadLessonNotes(liveLesson.id, controller.signal).then((result) => {
      if (!current) return;
      if (!result.ok) setError(result.error);
      else {
        setNotes(result.data.privateNote);
        setRevision(result.data.revision);
      }
    });
    return () => {
      current = false;
      controller.abort();
    };
  }, [liveLesson.id, loadLessonNotes]);

  const completionWindow = isApiMode() ? null : learnerCompletionWindow({lessons}, liveLesson);
  const completable = isApiMode()
    ? liveLesson.status === 'confirmed' && new Date(liveLesson.endsAt) <= new Date()
    : canCompleteLesson(liveLesson) && !liveLesson.tutorConfirmedCompletedAt && completionWindow &&
      nowMs >= completionWindow.opensAt && nowMs < completionWindow.deadline;

  const sessionStatus = sessionStatusMeta(
    liveLesson.status === 'absent' ? 'no_show' : liveLesson.status,
  );

  const sessionReviews = selectSessionReviews({ twoWayReviews }, liveLesson.id);
  const learnerReview = sessionReviews?.learnerReview || null;
  const absenceReport = liveLesson.absenceReport || null;

  const saveNotes = async () => {
    setBusy(true);
    setError('');
    const result = await onSaveNotes(liveLesson.id, notes, revision);
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      return false;
    }
    if (result?.data?.revision) setRevision(result.data.revision);
    setMessage('Đã lưu ghi chú riêng tư.');
    return true;
  };

  const complete = async () => {
    if (!completable || busy) return;
    if (notes !== (liveLesson.notes || '') && !(await saveNotes())) return;
    setBusy(true);
    const result = !isApiMode() && confirmSessionCompletion
      ? await confirmSessionCompletion(liveLesson.id, {role:'tutor'})
      : await onComplete(liveLesson.id);
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setMessage('Đã ghi nhận xác nhận của gia sư. Học phí ký quỹ (nếu có) sẽ được đối soát theo quy định.');
  };

  const handleAcknowledgeAbsence = () => {
    if (!acknowledgeSessionAbsence) return;
    const res = acknowledgeSessionAbsence(liveLesson.id);
    if (res?.error) {
      setError(res.error);
      return;
    }
    setError('');
    setMessage('Đã xác nhận nắm thông tin buổi học.');
  };

  return createPortal(
    <div className="lesson-detail-overlay">
      <section
        ref={ref}
        className="lesson-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lesson-detail-title"
        tabIndex={-1}
      >
        <header>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <TNMIcon name="classroom_lesson" size={32} />
            <div>
              <p>Buổi dạy</p>
              <h2 id="lesson-detail-title">Chi tiết lớp học</h2>
            </div>
          </div>
          <Button
            variant="quiet"
            size="sm"
            aria-label="Đóng chi tiết lớp học"
            onClick={onClose}
          >
            <X size={20} />
          </Button>
        </header>
        <dl>
          <div>
            <dt>Môn học</dt>
            <dd>{liveLesson.subject}</dd>
          </div>
          <div>
            <dt>Người học</dt>
            <dd>{liveLesson.learner}</dd>
          </div>
          <div>
            <dt>Thời gian</dt>
            <dd>
              {shortDate(liveLesson.date)}/{liveLesson.date.slice(0, 4)}
              <br />
              {timeLabel(liveLesson.start)}–{timeLabel(liveLesson.end)}
            </dd>
          </div>
          <div>
            <dt>Địa điểm</dt>
            <dd>{liveLesson.place || 'Chưa có địa điểm'}</dd>
          </div>
          <div>
            <dt>Học phí</dt>
            <dd>
              {Number.isFinite(liveLesson.sessionFee)
                ? `${new Intl.NumberFormat('vi-VN').format(liveLesson.sessionFee)}đ / buổi`
                : 'Chưa có học phí của buổi học'}
            </dd>
          </div>
          <div>
            <dt>Trạng thái</dt>
            <dd>
              {liveLesson.status === 'completed' && (
                <Check size={16} aria-hidden="true" />
              )}
              {sessionStatus.label}
            </dd>
          </div>
        </dl>
        {!isApiMode() && liveLesson.status === 'completed' && (
          <p className="lesson-detail-feedback">
            {Number.isFinite(liveLesson.sessionFee)
              ? `Buổi học này được tính vào thu nhập tháng ${liveLesson.date.slice(5, 7)}/${liveLesson.date.slice(0, 4)} theo ngày học.`
              : 'Buổi học chưa được tính vào thu nhập vì chưa có học phí. Không lấy mức phí hiện tại của hồ sơ thay thế.'}
          </p>
        )}
        {!isApiMode() && absenceReport && (
          <div className="lesson-detail-sync-card is-absence">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <CalendarClock size={15} aria-hidden="true" />
                Thông báo báo vắng
              </strong>
              <span>
                {absenceReport.status === 'acknowledged' ? 'Đã xác nhận tiếp nhận' : 'Đang chờ phản hồi'}
              </span>
            </div>
            <p>
              Người gửi: {absenceReport.reportedByRole === 'learner' ? 'Học viên' : 'Gia sư'}
              {absenceReport.reportedByName ? ` (${absenceReport.reportedByName})` : ''} · Lý do: {absenceReport.reason}
            </p>
            {absenceReport.reportedByRole === 'learner' &&
              absenceReport.status === 'pending' &&
              acknowledgeSessionAbsence && (
                <div>
                  <Button variant="secondary" size="sm" onClick={handleAcknowledgeAbsence}>
                    Xác nhận đã nắm thông tin
                  </Button>
                </div>
              )}
          </div>
        )}
        {!isApiMode() && learnerReview && (
          <div className="lesson-detail-sync-card is-review">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <strong>Đánh giá từ học viên</strong>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontWeight: 700 }}>
                <Star size={14} fill="currentColor" aria-hidden="true" />
                {learnerReview.rating}/5 sao
              </span>
            </div>
            <p>{learnerReview.comment || 'Học viên đã gửi đánh giá sao cho buổi học này.'}</p>
            {learnerReview.createdAt && (
              <small>
                {new Date(learnerReview.createdAt).toLocaleString('vi-VN')}
              </small>
            )}
          </div>
        )}
        <label className="lesson-detail-notes" htmlFor="lesson-notes">
          Ghi chú cho lớp học
          <textarea
            id="lesson-notes"
            rows={4}
            value={notes}
            onChange={(event) => {
              setNotes(event.target.value);
              setMessage('');
            }}
            placeholder="Nội dung đã học, bài tập hoặc lưu ý cho buổi sau…"
          />
        </label>
        {message && (
          <p className="lesson-detail-feedback" role="status">
            {message}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <LessonLearningRecord
          lesson={liveLesson}
          classDetailHref={classDetailHref}
          hasClassDetail={Boolean(classDetailHref)}
          showClassDetailLink={false}
        />
        {isApiMode() && (
          <LessonCompletionPanel lessonId={liveLesson.id} role="tutor" />
        )}
        <footer>
          {classDetailHref && (
            <Link
              className="button button--secondary button--md"
              to={classDetailHref}
              onClick={onClose}
            >
              Mở chi tiết lớp học
            </Link>
          )}
          <Button
            variant="secondary"
            onClick={saveNotes}
            disabled={
              busy ||
              (isApiMode() && revision === null) ||
              notes === (liveLesson.notes || '')
            }
          >
            Lưu ghi chú
          </Button>
          {!isApiMode() && completable && (
            <Button onClick={complete} disabled={busy}>
              <Check size={17} />
              Đánh dấu hoàn tất
            </Button>
          )}
        </footer>
      </section>
    </div>,
    document.body,
  );
}
