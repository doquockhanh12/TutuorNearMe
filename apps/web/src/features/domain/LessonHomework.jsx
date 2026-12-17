import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BookOpen, FileCheck, Plus } from 'lucide-react';
import ApiPagination from '../../components/ApiPagination.jsx';
import {
  assignLessonHomework, deleteHomeworkSubmission, downloadHomeworkAssignment, downloadLessonMaterial,
  downloadHomeworkSubmission, fetchHomeworkSubmissions, fetchLessonMaterials,
  gradeHomeworkSubmission, replaceHomeworkSubmission, submitHomework, uploadLessonMaterial,
} from '../../api/lessons.js';
import './lesson-homework.css';

const vietnamTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
});
const dateLabel = value => value ? vietnamTime.format(new Date(value)) : 'Chưa xác định';

function homeworkError(result, fallback) {
  const message = result.status === 400 ? 'Thông tin bài tập chưa hợp lệ. Hãy kiểm tra rồi thử lại.' : result.error || fallback;
  return result.requestId ? `${message} Mã yêu cầu: ${result.requestId}` : message;
}

function useHomeworkRead(read) {
  const [state, setState] = useState({ value: null, loading: true, error: '' });
  const request = useRef(null);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState(previous => ({ ...previous, loading: true, error: '' }));
    const result = await read(controller.signal);
    if (!controller.signal.aborted) {
      const valid = result.ok && Array.isArray(result.data?.items);
      setState(previous => ({
        value: valid ? result.data : previous.value,
        loading: false,
        error: valid ? '' : homeworkError(result, 'Máy chủ trả về dữ liệu bài tập không hợp lệ.'),
      }));
    }
  }, [read]);

  useEffect(() => {
    void refresh();
    const onFocus = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      request.current?.abort();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refresh]);

  return { ...state, refresh };
}

function useHomeworkWrite(refresh) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const inFlight = useRef(false);
  const retry = useRef(new Map());

  async function save(action, inputs, send, message) {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setNotice(null);
    const previous = retry.current.get(action);
    const isRetry = previous?.inputs.length === inputs.length && inputs.every((value, index) => value === previous.inputs[index]);
    const operationId = isRetry ? previous.operationId : crypto.randomUUID();
    try {
      const result = await send(operationId);
      const uncertain = !result.ok && (result.status === 0 || result.status >= 500 || (result.status >= 200 && result.status < 300));
      if (uncertain) retry.current.set(action, { inputs, operationId });
      else retry.current.delete(action);
      if (result.ok || result.status === 409 || uncertain) await refresh();
      setNotice(result.ok ? { text: message } : { text: homeworkError(result, 'Chưa lưu được bài tập.'), error: true });
      return result.ok;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, notice, save };
}

function ReadStatus({ state }) {
  if (state.error) return (
    <p role="alert" className="tnm-hw-alert">
      <span>{state.error}</span>
      <button type="button" className="button button--secondary button--sm" onClick={state.refresh}>Tải lại</button>
    </p>
  );
  if (state.loading && !state.value) return <p role="status" className="tnm-hw-status">Đang tải bài tập…</p>;
  return null;
}

function WriteNotice({ notice }) {
  return notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'tnm-hw-alert' : 'tnm-hw-status'}>{notice.text}</p>;
}

function DownloadButton({ getFile, name, label, onFinished, disabled }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function download() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await getFile();
      if (!result.ok) {
        setError(homeworkError(result, 'Không tải được tệp.'));
        return;
      }
      const url = URL.createObjectURL(result.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = result.filename || name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } finally {
      try {
        await onFinished?.();
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  return <div className="tnm-hw-download">
    <button type="button" className="button button--secondary button--sm" disabled={busy || disabled} onClick={download}>{busy ? 'Đang tải tệp…' : label}</button>
    {error && <p role="alert" className="tnm-hw-alert">{error}</p>}
  </div>;
}

function FileForm({ label, action, disabled, onSubmit, assignment = false }) {
  const id = useId();
  const [file, setFile] = useState(null);
  const [deadline, setDeadline] = useState('');

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (disabled || !file) return;
    if (await onSubmit(file, deadline ? `${deadline}:00+07:00` : undefined)) {
      form.reset();
      setFile(null);
      setDeadline('');
    }
  }

  return <form className={assignment ? 'tutor-homework-form tnm-hw-form' : 'session-submit-form tnm-hw-form'} onSubmit={submit}>
    <label className="tnm-hw-field" htmlFor={id}>{label}</label>
    <input id={id} type="file" className="session-file-input" required disabled={disabled} onChange={event => setFile(event.target.files[0] ?? null)} />
    {assignment && <>
      <label className="tnm-hw-field" htmlFor={`${id}-deadline`}>Hạn nộp lần đầu (giờ Việt Nam)</label>
      <input id={`${id}-deadline`} type="datetime-local" required disabled={disabled} value={deadline} onChange={event => setDeadline(event.target.value)} />
    </>}
    <div className="tnm-hw-actions">
      <button type="submit" className={assignment ? 'tutor-classes__primary' : 'button button--primary button--sm'} disabled={disabled || !file || (assignment && !deadline)}>{action}</button>
    </div>
  </form>;
}

function GradeForm({ grade, disabled, onSubmit }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState(grade?.score ?? '');
  const [feedback, setFeedback] = useState(grade?.feedback ?? '');
  if (grade && !editing) return (
    <div className="tnm-hw-actions">
      <button type="button" className="button button--secondary button--sm" disabled={disabled} onClick={() => setEditing(true)}>Sửa điểm và nhận xét</button>
    </div>
  );

  return <form className="tutor-homework-form tnm-hw-form" onSubmit={async event => {
    event.preventDefault();
    if (!disabled && score !== '' && feedback.trim() && await onSubmit(Number(score), feedback.trim())) setEditing(false);
  }}>
    <label className="tnm-hw-field" htmlFor={`${id}-score`}>Điểm / 10</label>
    <input id={`${id}-score`} type="number" min="0" max="10" step="0.01" required disabled={disabled} value={score} onChange={event => setScore(event.target.value)} />
    <label className="tnm-hw-field" htmlFor={`${id}-feedback`}>Nhận xét bài làm</label>
    <textarea id={`${id}-feedback`} required maxLength={2000} disabled={disabled} value={feedback} onChange={event => setFeedback(event.target.value)} />
    <div className="tnm-hw-actions">
      <button type="submit" className="tutor-classes__primary" disabled={disabled}>Lưu điểm và nhận xét</button>
      {grade && <button type="button" className="button button--secondary button--sm" disabled={disabled} onClick={() => {
        setScore(grade.score);
        setFeedback(grade.feedback);
        setEditing(false);
      }}>Hủy sửa</button>}
    </div>
  </form>;
}

function HomeworkRow({ lessonId, assignmentId, row, tutor, readOnly, write, refresh, disabled }) {
  const { id, contentRevision, grade, originalName } = row;
  const gradeRevision = grade?.revision ?? 0;
  const [confirmDelete, setConfirmDelete] = useState(false);
  return <div className={`${tutor ? 'tutor-homework-card' : 'session-homework-card'} tnm-hw-subcard`}>
    <h5>{row.attemptKind === 'initial' ? 'Bài nộp lần đầu' : `Bài nộp lại · Lượt ${row.attemptNumber}`}</h5>
    <p className="tnm-hw-meta">{originalName} · Đã nộp lúc {dateLabel(row.submittedAt)}</p>
    {row.tutorDownloadRequestedAt && <p className="tnm-hw-meta">Gia sư đã yêu cầu tải lúc {dateLabel(row.tutorDownloadRequestedAt)}</p>}
    {grade ? <><p className="tnm-hw-grade-score">Điểm <strong>{grade.score}/10</strong></p><p className="tnm-hw-grade-feedback">{grade.feedback}</p></> : <p className="session-grading-pending">Đang chờ chấm</p>}
    {tutor && <DownloadButton label="Tải bài làm" name={originalName} disabled={disabled} onFinished={refresh}
      getFile={() => downloadHomeworkSubmission(lessonId, assignmentId, id)} />}
    {tutor && !readOnly && row.canGrade && <GradeForm key={gradeRevision} grade={grade} disabled={disabled} onSubmit={(score, feedback) =>
      write.save(`grade-${id}`, [gradeRevision, score, feedback], operationId =>
        gradeHomeworkSubmission(lessonId, assignmentId, id, score, feedback, gradeRevision, operationId), 'Đã lưu điểm và nhận xét.')} />}
    {!tutor && !readOnly && row.canEdit && <FileForm key={contentRevision} label="Chọn tệp thay thế" action="Lưu bài làm thay thế" disabled={disabled} onSubmit={file =>
      write.save(`replace-${id}`, [contentRevision, file], operationId =>
        replaceHomeworkSubmission(lessonId, assignmentId, id, file, contentRevision, operationId), 'Đã thay tệp bài làm.')} />}
    {!tutor && !readOnly && row.canDelete && (confirmDelete ? <div className="tnm-hw-delete-confirm">
      <p>Xóa bài làm {originalName}?</p>
      <div className="tnm-hw-actions">
        <button type="button" className="button button--secondary button--sm" disabled={disabled} onClick={() => write.save(`delete-${id}`, [contentRevision], operationId =>
          deleteHomeworkSubmission(lessonId, assignmentId, id, contentRevision, operationId), 'Đã xóa bài làm.')}>Xác nhận xóa</button>
        <button type="button" className="button button--secondary button--sm" disabled={disabled} onClick={() => setConfirmDelete(false)}>Hủy xóa</button>
      </div>
    </div> : <div className="tnm-hw-actions">
      <button type="button" className="button button--secondary button--sm" disabled={disabled} onClick={() => setConfirmDelete(true)}>Xóa bài làm</button>
    </div>)}
  </div>;
}

function HomeworkAssignment({ lessonId, assignment, tutor, readOnly }) {
  const assignmentId = assignment.id;
  const [page, setPage] = useState(1);
  const read = useCallback(signal => fetchHomeworkSubmissions(lessonId, assignmentId, page, signal), [lessonId, assignmentId, page]);
  const state = useHomeworkRead(read);
  const write = useHomeworkWrite(state.refresh);
  const current = state.value?.page === page ? state.value : null;
  const permission = current?.submissionState;
  const disabled = write.busy || state.loading || Boolean(state.error);
  const canSubmit = permission?.canSubmit && (permission.kind === 'initial' || permission.kind === 'resubmission');

  return <article className={`${tutor ? 'tutor-homework-card' : 'session-homework-card'} tnm-hw-card`}>
    <h4>{assignment.originalName}</h4>
    <p className="tnm-hw-meta">Hạn nộp lần đầu {dateLabel(assignment.submissionDeadlineAt)} (giờ Việt Nam)</p>
    <DownloadButton label="Tải đề bài" name={assignment.originalName} getFile={() => downloadHomeworkAssignment(lessonId, assignmentId)} />
    <ReadStatus state={state} />
    {current?.items.map(row => <HomeworkRow key={`${row.id}-${row.contentRevision}`} lessonId={lessonId}
      assignmentId={assignmentId} row={row} tutor={tutor} readOnly={readOnly} write={write} refresh={state.refresh} disabled={disabled} />)}
    {current && <ApiPagination meta={current} onPageChange={setPage} disabled={disabled} label={`Bài nộp cho ${assignment.originalName}`} />}
    {current?.page === 1 && current.items.length === 0 && <p>Chưa có bài làm.</p>}
    {!tutor && permission?.awaitingGrade && <p role="status" className="tnm-hw-status">Đang chờ gia sư chấm bài.</p>}
    {!tutor && !readOnly && canSubmit && <FileForm key={permission.kind} label={permission.kind === 'initial' ? 'Chọn tệp nộp lần đầu' : 'Chọn tệp nộp lại'}
      action={permission.kind === 'initial' ? 'Nộp bài' : 'Nộp lại'} disabled={disabled} onSubmit={file =>
        write.save('submit', [permission.kind, file], operationId => submitHomework(lessonId, assignmentId, file, operationId), 'Đã nộp bài làm.')} />}
    <WriteNotice notice={write.notice} />
  </article>;
}

export default function LessonHomework({ lessonId, role, readOnly = false }) {
  const tutor = role === 'tutor';
  const materialKindId = useId();
  const [showAssignment, setShowAssignment] = useState(false);
  const [showMaterial, setShowMaterial] = useState(false);
  const [materialKind, setMaterialKind] = useState('lesson_material');
  const read = useCallback(signal => fetchLessonMaterials(lessonId, signal), [lessonId]);
  const state = useHomeworkRead(read);
  const write = useHomeworkWrite(state.refresh);
  const assignments = state.value?.items.filter(item => item.kind === 'homework');
  const materials = state.value?.items.filter(item => item.kind === 'lesson_material' || item.kind === 'reference');

  return <section className={`${tutor ? 'tutor-class-detail__panel tutor-homework-panel' : 'session-block session-block--homework'} tnm-hw-panel`}>
    {tutor ? <div className="tutor-class-detail__section-title">
      <span className="tutor-class-detail__icon is-amber"><BookOpen /></span>
      <div className="tutor-homework-header-split">
        <h2>Quản lý &amp; Chấm bài tập về nhà</h2>
        {!readOnly && <button type="button" className="tutor-classes__primary tutor-btn-add-hw" disabled={write.busy} onClick={() => setShowAssignment(open => !open)}>
          <Plus size={16} /> {showAssignment ? 'Đóng form' : 'Tạo bài tập mới'}
        </button>}
      </div>
    </div> : <div className="session-block-heading"><FileCheck size={20} /><h3>Bài tập về nhà</h3></div>}
    {showAssignment && <FileForm label="Chọn tệp đề bài" action="Giao bài tập" assignment disabled={write.busy} onSubmit={async (file, deadline) => {
      const saved = await write.save('assign', [file, deadline], operationId => assignLessonHomework(lessonId, file, deadline, operationId), 'Đã giao bài tập.');
      if (saved) setShowAssignment(false);
      return saved;
    }} />}
    <WriteNotice notice={write.notice} />
    <ReadStatus state={state} />
    {assignments?.length === 0 && <p>Chưa có bài tập về nhà cho buổi học này.</p>}
    <div className={`${tutor ? 'tutor-homework-list' : 'session-homework-list'} tnm-hw-list`}>
      {assignments?.map(assignment => <HomeworkAssignment key={assignment.id} lessonId={lessonId} assignment={assignment} tutor={tutor} readOnly={readOnly} />)}
    </div>
    <section aria-label="Tài liệu buổi học" className="tnm-hw-materials">
      <div className="tnm-hw-header-row">
        <h3>Tài liệu buổi học</h3>
        {tutor && !readOnly && (
          <button type="button" className="button button--secondary button--sm" disabled={write.busy} onClick={() => setShowMaterial(open => !open)}>
            {showMaterial ? 'Đóng tải tài liệu' : 'Thêm tài liệu'}
          </button>
        )}
      </div>
      {tutor && !readOnly && showMaterial && <div className="tnm-hw-material-picker">
        <label className="tnm-hw-field" htmlFor={materialKindId}>Loại tài liệu</label>
        <select id={materialKindId} className="tnm-hw-select" value={materialKind} disabled={write.busy} onChange={event => setMaterialKind(event.target.value)}>
          <option value="lesson_material">Tài liệu chính</option>
          <option value="reference">Tài liệu bổ sung</option>
        </select>
        <p className="tnm-hw-meta">Tài liệu chính cần hoàn tất trước giờ bắt đầu buổi học. Tài liệu bổ sung cần hoàn tất trước buổi tiếp theo hoặc trong 24 giờ sau khi buổi cuối kết thúc. Tài liệu nộp muộn vẫn có thể sử dụng.</p>
        <FileForm key={materialKind} label="Chọn tệp tài liệu" action="Tải tài liệu lên" disabled={write.busy} onSubmit={async file => {
          const saved = await write.save('material', [materialKind, file], operationId => uploadLessonMaterial(lessonId, file, materialKind, operationId), 'Đã tải tài liệu lên.');
          if (saved) setShowMaterial(false);
          return saved;
        }} />
      </div>}
      {materials?.length === 0 && <p>Chưa có tài liệu cho buổi học này.</p>}
      <div className={`${tutor ? 'tutor-homework-list' : 'session-homework-list'} tnm-hw-list`}>
        {materials?.map(material => <article key={material.id} className={`${tutor ? 'tutor-homework-card' : 'session-homework-card'} tnm-hw-card`}>
          <h4>{material.originalName}</h4>
          <p className="tnm-hw-meta">{material.kind === 'lesson_material' ? 'Tài liệu chính' : 'Tài liệu bổ sung'}{material.readyAt ? ` · Hoàn tất lúc ${dateLabel(material.readyAt)}` : ''}{material.onTime === true ? ' · Đúng hạn' : material.onTime === false ? ' · Nộp muộn' : ''}</p>
          <DownloadButton label="Tải tài liệu" name={material.originalName} getFile={() => downloadLessonMaterial(lessonId, material.id)} />
        </article>)}
      </div>
    </section>
  </section>;
}
