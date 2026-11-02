import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import Button from '../../components/Button.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { shortDate, timeLabel } from '../../data/tutorSchedule.js';
import { canCompleteLesson } from '../domain/demoDomain.js';
import { isApiMode } from '../../api/mode.js';
import useTutorWorkspace from './TutorWorkspaceState.jsx';
import LessonLearningRecord from './LessonLearningRecord.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';

const statuses = {
  confirmed: 'Đã xác nhận',
  upcoming: 'Sắp diễn ra',
  pending: 'Chờ xác nhận',
  completed: 'Hoàn tất',
  cancelled: 'Đã hủy',
};

export default function LessonDetailModal({
  lesson,
  onClose,
  onSaveNotes,
  onComplete,
}) {
  const ref = useDialogFocus(onClose);
  const [notes, setNotes] = useState(lesson.notes || '');
  const [message, setMessage] = useState('');
  const { loadLessonNotes } = useTutorWorkspace();
  const [revision, setRevision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isApiMode()) return;
    let current = true;
    loadLessonNotes(lesson.id).then((result) => {
      if (!current) return;
      if (!result.ok) setError(result.error);
      else {
        setNotes(result.data.privateNote);
        setRevision(result.data.revision);
      }
    });
    return () => {
      current = false;
    };
  }, [lesson.id, loadLessonNotes]);

  const completable = isApiMode()
    ? lesson.status === 'confirmed' && new Date(lesson.endsAt) <= new Date()
    : canCompleteLesson(lesson);

  const saveNotes = async () => {
    setBusy(true);
    setError('');
    const result = await onSaveNotes(lesson.id, notes, revision);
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
    if (notes !== (lesson.notes || '') && !(await saveNotes())) return;
    setBusy(true);
    const result = await onComplete(lesson.id);
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      return;
    }
    setMessage('Đã đánh dấu hoàn tất. Không tạo thanh toán hoặc quyết toán.');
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
              <p>BUỔI DẠY</p>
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
            <dd>{lesson.subject}</dd>
          </div>
          <div>
            <dt>Người học</dt>
            <dd>{lesson.learner}</dd>
          </div>
          <div>
            <dt>Thời gian</dt>
            <dd>
              {shortDate(lesson.date)}/{lesson.date.slice(0, 4)}
              <br />
              {timeLabel(lesson.start)}–{timeLabel(lesson.end)}
            </dd>
          </div>
          <div>
            <dt>Địa điểm</dt>
            <dd>{lesson.place || 'Chưa có địa điểm'}</dd>
          </div>
          <div>
            <dt>Học phí</dt>
            <dd>
              {Number.isFinite(lesson.sessionFee)
                ? `${new Intl.NumberFormat('vi-VN').format(lesson.sessionFee)}đ / buổi`
                : 'Chưa có học phí của buổi học'}
            </dd>
          </div>
          <div>
            <dt>Trạng thái</dt>
            <dd>
              {lesson.status === 'completed' && (
                <Check size={16} aria-hidden="true" />
              )}
              {statuses[lesson.status] || lesson.status}
            </dd>
          </div>
        </dl>
        {!isApiMode() && lesson.status === 'completed' && (
          <p className="lesson-detail-feedback">
            {Number.isFinite(lesson.sessionFee)
              ? `Buổi học này được tính vào thu nhập tháng ${lesson.date.slice(5, 7)}/${lesson.date.slice(0, 4)} theo ngày học.`
              : 'Buổi học chưa được tính vào thu nhập vì chưa có học phí. Không lấy mức phí hiện tại của hồ sơ thay thế.'}
          </p>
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
        <LessonLearningRecord lesson={lesson} />
        {isApiMode() && (
          <LessonCompletionPanel lessonId={lesson.id} role="tutor" />
        )}
        <footer>
          <Button
            variant="secondary"
            onClick={saveNotes}
            disabled={
              busy ||
              (isApiMode() && revision === null) ||
              notes === (lesson.notes || '')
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
