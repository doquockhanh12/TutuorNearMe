import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { fetchAdminDispute, fetchAdminDisputeEvidence, fetchLessonCompletion, fetchLessonDetail, fetchLessonEvidence } from '../../api/lessons.js';
import { financialError, financialMoney } from '../../api/payments.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import AttendanceCapture from './AttendanceCapture.jsx';
import LessonAdjudicationPanel from './LessonAdjudicationPanel.jsx';
import LessonRatingPanel from './LessonRatingPanel.jsx';
import { attendanceAnomalyLabel } from './attendanceCopy.js';

const labels = {
  scheduled: 'Chờ Tutor nộp minh chứng',
  awaiting_learner_confirmation: 'Chờ Learner xác nhận',
  completion_confirmed: 'Đã xác nhận hoàn thành',
  disputed: 'Đang tranh chấp · Chờ Admin xem xét',
  resolved_release: 'Admin đã giải ngân',
  resolved_refund: 'Admin đã hoàn tiền',
};

const attendanceStatusLabel = {
  verified: 'Đã xác minh',
  review_required: 'Chờ xem xét',
  rejected: 'Không hợp lệ',
};

const answered = value => value === 'yes' || value === 'no';

async function readAttendanceGroup(lessonId, completion, signal) {
  const detail = await fetchLessonDetail(lessonId, signal);
  if (!detail.ok) return { error: financialError(detail) };
  const group = detail.data?.attendanceGroup;
  if (!group) return { group: null, attendance: completion.attendance };
  if (!Array.isArray(group.groupLessonIds) || !group.groupLessonIds.includes(lessonId) || !group.groupRevision) {
    return { error: 'Chưa đọc được nhóm buổi học. Hãy tải lại trước khi điểm danh.' };
  }
  const first = group.groupLessonIds[0];
  const last = group.groupLessonIds.at(-1);
  const boundary = async (id, eventType) => {
    const result = id === lessonId ? { ok: true, data: completion } : await fetchLessonCompletion(id, signal);
    if (!result.ok) return { error: financialError(result) };
    return { events: (result.data?.attendance?.events ?? [])
      .filter(event => event.eventType === eventType).map(event => ({ ...event, lessonId: id })) };
  };
  const [checkIn, checkOut] = await Promise.all([boundary(first, 'check_in'), boundary(last, 'check_out')]);
  const error = checkIn.error || checkOut.error;
  if (error) return { error };
  return { group, attendance: { ...completion.attendance, events: [...checkIn.events, ...checkOut.events] } };
}

export default function LessonCompletionPanel({ lessonId, role = 'learner', adminDisputeId, enableRating = false }) {
  const { refresh } = useDemoDomain();
  const [data, setData] = useState(null);
  const [attendanceState, setAttendanceState] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [report, setReport] = useState('');
  const [assessment, setAssessment] = useState('');
  const [rating, setRating] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [punctual, setPunctual] = useState('');
  const [fullDuration, setFullDuration] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [images, setImages] = useState({});
  const operation = useRef(null);
  const inFlight = useRef(false);
  const uploadState = useRef(null);
  const base = `/api/lessons/${encodeURIComponent(lessonId)}`;
  const [now, setNow] = useState(() => Date.now());
  const completionWindow = data?.completionWindow;
  const opensAt = Date.parse(completionWindow?.opensAt);
  const completionDeadline = Date.parse(completionWindow?.deadlineAt);
  const classCloseout = Date.parse(data?.financialWindow?.classTeachingEndedAt);
  const disputeDeadline = Date.parse(data?.financialWindow?.disputeDeadline);

  useEffect(() => {
    const future = [opensAt, completionDeadline, classCloseout, disputeDeadline].filter(time => time > now);
    if (!future.length) return undefined;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(1, Math.min(...future) - Date.now())));
    return () => window.clearTimeout(timer);
  }, [opensAt, completionDeadline, classCloseout, disputeDeadline, now]);

  useEffect(() => {
    setAssessment('');
    setRating('');
    setConfirmed(false);
    setPunctual('');
    setFullDuration('');
    setDisputeReason('');
    operation.current = null;
  }, [lessonId]);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setAttendanceState(null);
    setError('');
    async function load() {
      const result = await (adminDisputeId ? fetchAdminDispute(adminDisputeId) : fetchLessonCompletion(lessonId, controller.signal));
      if (controller.signal.aborted) return;
      if (!result.ok) {
        setError(financialError(result));
        return;
      }
      if (!Array.isArray(result.data?.evidence)) {
        setError('Máy chủ trả về dữ liệu xác nhận buổi học không hợp lệ.');
        return;
      }
      setData(result.data);
      if (!result.data.attendance) return;
      if (adminDisputeId) {
        setAttendanceState({ group: null, attendance: result.data.attendance });
        return;
      }
      const group = await readAttendanceGroup(lessonId, result.data, controller.signal);
      if (!controller.signal.aborted) setAttendanceState(group);
    }
    load();
    return () => controller.abort();
  }, [lessonId, adminDisputeId, version]);

  const mutate = async (action, payload) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    const key = JSON.stringify([action, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    try {
      const r = await apiClient(`${base}/${action}`, { method: 'POST', body: { ...payload, operationId: operation.current.id } });
      if (!r.ok) setError(financialError(r));
      else {
        operation.current = null;
        setVersion(v => v + 1);
        if (role !== 'admin') await refresh?.();
      }
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  };

  const upload = async file => {
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5242880) {
        throw new Error('Chọn ảnh PNG/JPEG/WebP tối đa 5 MiB.');
      }
      // Decode/re-encode strips EXIF and normalizes photos to the backend's bounded PNG format.
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob || blob.size > 5242880) throw new Error('Ảnh sau xử lý vượt 5 MiB. Hãy chọn ảnh nhỏ hơn.');
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (uploadState.current?.key !== key) {
        uploadState.current = { key, operationId: crypto.randomUUID(), attachOperationId: crypto.randomUUID(), id: null };
      }
      if (!uploadState.current.id) {
        const r = await apiClient(`${base}/evidence/upload-intent`, { method: 'POST', body: { operationId: uploadState.current.operationId } });
        if (!r.ok) { setError(financialError(r)); return; }
        uploadState.current.id = r.data.evidenceId;
      }
      const id = uploadState.current.id;
      const form = new FormData();
      form.append('file', blob, 'evidence.png');
      const r = await apiClient(`${base}/evidence/${id}/content`, { method: 'POST', body: form });
      if (!r.ok) { setError(financialError(r)); return; }
      if (role === 'learner') {
        const linked = await apiClient(`${base}/disputes/evidence`, { method: 'POST', body: { operationId: uploadState.current.attachOperationId, evidenceId: id } });
        if (!linked.ok) { setError(financialError(linked)); return; }
      }
      uploadState.current = null;
      setVersion(v => v + 1);
    } catch (e) {
      setError(
        e instanceof DOMException
          ? 'Không thể đọc ảnh. Hãy chọn ảnh PNG/JPEG/WebP hợp lệ, tối đa 5 MiB và thử lại.'
          : e instanceof Error ? e.message : 'Không thể đọc ảnh.'
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const showImage = async (id, variant, evidenceLessonId = lessonId) => {
    setError('');
    const r = adminDisputeId
      ? await fetchAdminDisputeEvidence(adminDisputeId, id)
      : await fetchLessonEvidence(evidenceLessonId, id, variant);
    const cacheKey = variant ? `${id}:${variant}` : id;
    if (!r.ok) setError(financialError(r));
    else setImages(prev => ({ ...prev, [cacheKey]: r.data.url }));
  };

  const readyCompletionEvidence = (data?.evidence || []).filter(e => e.status === 'ready' && e.purpose === 'completion');
  const readyEvidence = new Map((data?.evidence ?? []).filter(item => item.status === 'ready').map(item => [item.id, item]));
  if (!adminDisputeId) {
    const events = attendanceState?.attendance?.events ?? data?.attendance?.events ?? [];
    for (const event of events) {
      if (event.evidenceId && !readyEvidence.has(event.evidenceId)) {
        readyEvidence.set(event.evidenceId, { id: event.evidenceId, purpose: 'attendance', lessonId: event.lessonId });
      }
    }
  }
  const disputeWindowClosed = Number.isFinite(disputeDeadline) && now >= disputeDeadline;
  const teachingOpen = Boolean(completionWindow) && now >= opensAt && now < completionDeadline;
  const outcome = data?.teachingOutcome?.outcome;
  const canConfirm = role === 'learner' && (completionWindow
    ? teachingOpen && data?.escrow?.status === 'held' && !outcome && ['scheduled', 'awaiting_learner_confirmation'].includes(data.status)
    : data?.status === 'awaiting_learner_confirmation');
  const canDispute = role === 'learner' && data?.escrow?.status === 'held' && !data?.canonicalAppeal && !disputeWindowClosed && (completionWindow
    ? teachingOpen || (Number.isFinite(classCloseout) && now >= classCloseout && Number.isFinite(disputeDeadline))
    : data.status === 'completion_confirmed');
  const attendanceRequired = Boolean(completionWindow && data?.teachingOutcome?.attendanceQuestionsRequired);
  const attendanceAnswered = !attendanceRequired || (answered(punctual) && answered(fullDuration));
  const displayedAssessment = (outcome ? data.teachingOutcome : data?.assessment);
  const ratingVisible = enableRating && role === 'learner' && (data?.lessonRating === undefined
    ? outcome === 'completed' || data?.status === 'completion_confirmed'
    : Boolean(data.lessonRating?.canWrite || data.lessonRating?.review));

  const submitTeachingReview = decision => {
    const fields = { decision, assessment: assessment.trim(), ...(rating && decision !== 'decline' ? { rating: Number(rating) } : {}) };
    if (completionWindow) fields.expectedRevision = completionWindow.revision;
    if (decision === 'approve' && attendanceRequired) {
      fields.tutorOnTime = punctual === 'yes';
      fields.tutorTaughtFullDuration = fullDuration === 'yes';
    }
    return mutate('completion-review', fields);
  };

  return (
    <>
      <section className="lesson-section-box" aria-label="Xác nhận hoàn thành và minh chứng">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 10px' }}>
          <TNMIcon name="completion_review" size={32} confirmed={true} />
          <h3 style={{ margin: 0 }}>Xác nhận hoàn thành & minh chứng</h3>
        </div>
        {error && <p role="alert">{error}</p>}
        {!data ? (
          <p role="status">{error ? 'Chưa tải được trạng thái. Bạn có thể bấm tải lại bên dưới.' : 'Đang tải trạng thái xác nhận…'}</p>
        ) : (
          <>
            <p role="status">{outcome === 'completed' ? 'Đã xác nhận hoàn thành' : outcome === 'not_completed'
              ? 'Đã ghi nhận chưa hoàn thành' : labels[data.status] || data.status}</p>

            {attendanceState?.error && <p role="status">{attendanceState.error}</p>}
            {['in_person', 'online'].includes(attendanceState?.attendance?.format) && (
              <>
                <h4>Điểm danh buổi học</h4>
                <ul>
                  {(attendanceState.attendance.events || []).map(event => (
                    <li key={event.attendanceId}>
                      {event.eventType === 'check_in' ? 'Check-in' : 'Check-out'} · {new Date(event.recordedAt).toLocaleString('vi-VN')} · {attendanceStatusLabel[event.verificationResult] || 'Chờ xem xét'}
                      {event.distanceM != null ? ` · Khoảng cách ${Number(event.distanceM).toFixed(1)} m` : ''}
                      {event.anomalyFlags?.length > 0 && ` · ${event.anomalyFlags.map(attendanceAnomalyLabel).join(' · ')}`}
                    </li>
                  ))}
                </ul>
                {data.attendance.actualSeconds != null && (
                  <p>
                    Thời lượng ghi nhận: {Math.floor(data.attendance.actualSeconds / 60)} phút · Thiếu: {Math.ceil((data.attendance.missingSeconds || 0) / 60)} phút.
                  </p>
                )}
                {role === 'tutor' && data.status === 'scheduled' && !outcome && (!attendanceState.group ||
                  [attendanceState.group.groupLessonIds[0], attendanceState.group.groupLessonIds.at(-1)].includes(lessonId)) && (
                  <AttendanceCapture
                    key={lessonId}
                    lessonId={lessonId}
                    attendance={attendanceState.attendance}
                    attendanceGroup={attendanceState.group}
                    disabled={busy}
                    onRecorded={() => setVersion(v => v + 1)}
                  />
                )}
              </>
            )}

            {data.escrow && (
              <p style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <TNMIcon name="escrow_held" size={20} />
                <span>Escrow: {financialMoney(data.escrow.amount_minor)}</span> · {({ held: 'Đang giữ', disputed: 'Bị khóa do tranh chấp', settled: 'Đã quyết toán', refunded: 'Đã hoàn tiền' })[data.escrow.status] || data.escrow.status}
              </p>
            )}

            {data.report && (
              <>
                <h4>Báo cáo Tutor</h4>
                <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{data.report}</p>
              </>
            )}

            <ul>
              {Array.from(readyEvidence.values(), e => {
                const isAttendance = e.purpose === 'attendance' && !adminDisputeId;
                const defaultKey = isAttendance ? `${e.id}:watermark` : e.id;
                const originalKey = `${e.id}:original`;
                return (
                  <li key={e.id} style={{ marginBottom: 8 }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Button variant="secondary" onClick={() => showImage(e.id, isAttendance ? 'watermark' : undefined, e.lessonId)}>
                        {isAttendance ? `Xem ảnh điểm danh đóng dấu ${e.id.slice(0, 8)}` : `Xem ảnh minh chứng ${e.id.slice(0, 8)}`}
                      </Button>
                      {isAttendance && (
                        <Button variant="quiet" onClick={() => showImage(e.id, 'original', e.lessonId)}>
                          Xem ảnh gốc {e.id.slice(0, 8)}
                        </Button>
                      )}
                    </div>
                    {images[defaultKey] && (
                      <img
                        src={images[defaultKey]}
                        alt={isAttendance ? 'Minh chứng điểm danh có đóng dấu' : 'Minh chứng kết quả buổi học'}
                        style={{ maxWidth: '100%', maxHeight: 360, objectFit: 'contain', marginTop: 8 }}
                        onError={() => {
                          setImages(p => ({ ...p, [defaultKey]: null }));
                          setError('Quyền xem ảnh đã hết hạn. Bấm xem ảnh để lấy quyền mới.');
                        }}
                      />
                    )}
                    {isAttendance && images[originalKey] && (
                      <img
                        src={images[originalKey]}
                        alt="Minh chứng điểm danh gốc"
                        style={{ maxWidth: '100%', maxHeight: 360, objectFit: 'contain', marginTop: 8 }}
                        onError={() => {
                          setImages(p => ({ ...p, [originalKey]: null }));
                          setError('Quyền xem ảnh gốc đã hết hạn. Bấm xem ảnh để lấy quyền mới.');
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>

            {role === 'tutor' && data.status === 'scheduled' && (
              <form onSubmit={e => {
                e.preventDefault();
                mutate('completion-submit', {
                  report,
                  evidenceIds: readyCompletionEvidence.slice(0, 5).map(item => item.id),
                });
              }}>
                <label>
                  Báo cáo kết quả buổi học
                  <textarea required minLength={20} maxLength={5000} value={report} onChange={e => setReport(e.target.value)} />
                </label>
                <label>
                  Ảnh minh chứng cuối buổi
                  <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => upload(e.target.files?.[0])} />
                </label>
                <p>Ít nhất 1, tối đa 5 ảnh. Không yêu cầu ảnh khuôn mặt hoặc giấy tờ cá nhân. Thời gian nhận ảnh do máy chủ ghi nhận; không xác nhận giờ chụp bằng EXIF.</p>
                <Button type="submit" disabled={busy || !readyCompletionEvidence.length}>
                  Gửi Learner xác nhận
                </Button>
              </form>
            )}

            {canConfirm && (
              <form onSubmit={e => {
                e.preventDefault();
                if (confirmed && attendanceAnswered && assessment.trim().length >= 10) submitTeachingReview('approve');
              }}>
                <label>
                  Đánh giá việc hoàn thành
                  <textarea required minLength={10} maxLength={2000} value={assessment} onChange={e => setAssessment(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: '4px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <TNMIcon name="lesson_rating" size={18} /> Điểm chất lượng (không bắt buộc)
                  </span>
                  <select value={rating} onChange={e => setRating(e.target.value)}>
                    <option value="">Chưa chấm điểm</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => <option key={n} value={n}>{n} / 10</option>)}
                  </select>
                </label>
                <label>
                  <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
                  {completionWindow ? 'Tôi xác nhận buổi học đã hoàn thành.' : 'Tôi đã xem báo cáo, minh chứng và xác nhận buổi học đã hoàn thành.'}
                </label>
                {attendanceRequired && [
                  ['Gia sư có đi dạy đúng giờ không?', 'punctual', punctual, setPunctual],
                  ['Gia sư có dạy đủ thời lượng buổi học không?', 'full-duration', fullDuration, setFullDuration],
                ].map(([question, name, value, setValue]) => (
                  <fieldset key={name}>
                    <legend>{question}</legend>
                    {[['yes', 'Có'], ['no', 'Không']].map(([answer, label]) => (
                      <label key={answer}>
                        <input type="radio" name={`${lessonId}-${name}`} value={answer} checked={value === answer} onChange={() => setValue(answer)} />
                        {label}
                      </label>
                    ))}
                  </fieldset>
                ))}
                <Button type="submit" disabled={busy || !confirmed || !attendanceAnswered || assessment.trim().length < 10}>
                  Xác nhận hoàn thành
                </Button>
                <Button type="button" variant="secondary" disabled={busy || assessment.trim().length < 10}
                  onClick={() => submitTeachingReview(completionWindow ? 'decline' : 'dispute')}>
                  {completionWindow ? 'Xác nhận chưa hoàn thành' : 'Phản đối · Khóa escrow'}
                </Button>
              </form>
            )}

            {displayedAssessment?.assessment && (
              <p>Đánh giá hoàn thành: {displayedAssessment.assessment}{displayedAssessment.rating ? ` · ${displayedAssessment.rating} / 10` : ''}</p>
            )}

            {ratingVisible && (
              <LessonRatingPanel key={lessonId} lessonId={lessonId} initialReview={data.lessonRating?.review} closed={data.lessonRating?.canWrite === false} />
            )}

            {data.financialWindow && (
              <p>
                Học phí chỉ được đối soát sau cửa sổ tranh chấp 24 giờ kể từ khi toàn bộ lớp kết thúc hợp lệ.{' '}
                {data.financialWindow.disputeDeadline
                  ? `${disputeWindowClosed ? 'Cửa sổ tranh chấp 24 giờ đã đóng lúc' : 'Hạn tranh chấp'}: ${new Date(data.financialWindow.disputeDeadline).toLocaleString('vi-VN')}.`
                  : 'Lớp chưa kết thúc; tiền tiếp tục được giữ.'}
              </p>
            )}

            {role === 'learner' && data.status === 'disputed' && (
              <label>
                Thêm ảnh phản hồi
                <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => upload(e.target.files?.[0])} />
              </label>
            )}

            {canDispute && (
              <form onSubmit={e => {
                e.preventDefault();
                if (disputeReason.trim().length < 10) return;
                mutate('disputes', { reason: disputeReason.trim(), ...(completionWindow ? { expectedRevision: completionWindow.revision } : {}) });
              }}>
                <label>
                  Lý do tranh chấp trong thời hạn 24 giờ
                  <textarea required minLength={10} maxLength={2000} value={disputeReason} onChange={e => setDisputeReason(e.target.value)} />
                </label>
                <Button type="submit" disabled={busy || disputeReason.trim().length < 10}>
                  Mở tranh chấp · Khóa escrow
                </Button>
              </form>
            )}

            {data.canonicalAppeal?.status === 'queued' && <p role="status">Đã gửi kháng cáo, đang chờ xem xét.</p>}

            {data.dispute?.decision && (
              <p>
                Quyết định Admin: {data.dispute.decision.outcome === 'release' ? 'Giải ngân Tutor' : 'Hoàn Learner'} — {data.dispute.decision.reason}
              </p>
            )}

            {['awaiting_learner_confirmation', 'disputed'].includes(data.status) && (
              <p>Tiền tiếp tục được giữ khi chưa có quyết định hợp lệ. Không tự động giải ngân nếu Learner chưa phản hồi.</p>
            )}
          </>
        )}
        <Button variant="quiet" disabled={busy} onClick={() => setVersion(v => v + 1)}>Tải lại xác nhận</Button>
      </section>
      <LessonAdjudicationPanel
        key={lessonId}
        lessonId={lessonId}
        role={role}
        attendance={data?.attendance}
        onChanged={() => setVersion(v => v + 1)}
      />
    </>
  );
}
