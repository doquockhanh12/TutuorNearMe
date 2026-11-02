import { useEffect, useRef, useState } from 'react';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { isApiMode } from '../../api/mode.js';
import { financialError } from '../../api/payments.js';
import { retryOperation } from '../../api/tutor.js';
import { appealAttendance, appealNoShow, decideAttendance, decideNoShow, evaluateTutorClass, fetchAttendanceCase, fetchAttendanceEvidence, fetchEvaluationLesson, fetchNoShow, fetchNoShowEvidence, fetchTutorEvaluation, uploadNoShowEvidence } from '../../api/tutorEvaluation.js';

const decisionLabel = value => ({ verified: 'Đã xác minh', rejected: 'Không xác nhận', review_required: 'Chờ xem xét' })[value] || 'Chờ xem xét';
const latestRevision = records => Math.max(0, ...(records || []).map(record => Number(record.revision) || 0));
const fieldStyle = { display: 'grid', gap: 6, marginBlock: 12 };
const errorText = result => result.status === 503 ? 'Chức năng xem xét chưa sẵn sàng trên máy chủ. Vui lòng tải lại sau.'
  : result.status === 409 ? 'Hồ sơ đã thay đổi hoặc chưa cho phép thao tác. Tải lại và kiểm tra trước khi gửi tiếp.'
  : result.status === 403 ? 'Tài khoản chưa có quyền xem hoặc xử lý hồ sơ này.'
  : result.status === 404 ? 'Không tìm thấy hồ sơ buổi học thuộc quyền truy cập của bạn.'
  : result.status === 400 ? 'Nội dung hoặc minh chứng chưa hợp lệ. Kiểm tra lý do, ảnh và hồ sơ được chọn.' : financialError(result);

export default function LessonAdjudicationPanel({ lessonId, role, attendance, onChanged }) {
  const [record, setRecord] = useState(null), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false), [version, setVersion] = useState(0), [evaluation, setEvaluation] = useState(null), [images, setImages] = useState({});
  const [reason, setReason] = useState(''), [decision, setDecision] = useState(''), [selectedEvent, setSelectedEvent] = useState(''), [evidenceIds, setEvidenceIds] = useState([]), [file, setFile] = useState(null);
  const operation = useRef(retryOperation()), inFlight = useRef(false), uploadAttempt = useRef(null);
  const admin = role === 'admin';
  useEffect(() => {
    if (!isApiMode()) return;
    let current = true; setRecord(null); setError(''); setImages({}); setEvaluation(null); setDecision(''); setEvidenceIds([]);
    (admin ? fetchAttendanceCase(lessonId) : fetchNoShow(lessonId)).then(result => {
      if (current) { if (result.ok) setRecord(result.data); else setError(errorText(result)); }
    });
    return () => { current = false; };
  }, [lessonId, admin, version]);
  if (!isApiMode()) return null;

  const decisions = admin ? record?.noShowDecisions || [] : record?.decisions || [];
  const appeals = admin ? record?.noShowAppeals || [] : record?.appeals || [];
  const events = admin ? record?.events || [] : attendance?.events || [];
  const event = events.find(row => (row.id || row.attendanceId) === selectedEvent);
  const run = async action => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setMessage('');
    try { await action(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được thao tác. Hãy tải lại và thử tiếp.'); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const mutate = async (kind, payload, execute) => {
    const result = await operation.current(`${lessonId}:${kind}`, payload, operationId => execute({ ...payload, operationId }));
    if (!result.ok) { setError(errorText(result)); return; }
    setReason(''); setMessage(admin ? 'Máy chủ đã ghi nhận quyết định. Hồ sơ được tải lại bên dưới.' : 'Đã gửi phản hồi. Nội dung đang chờ quản trị viên xem xét; chưa thay đổi quyết định hiện tại.');
    setVersion(v => v + 1); onChanged?.();
  };
  const submit = eventObject => {
    eventObject.preventDefault();
    run(async () => {
      const payload = { reason: reason.trim() };
      if (admin) {
        if (event) await mutate('attendance-decision', { ...payload, decision, evidenceId: event.evidenceId, expectedRevision: latestRevision(event.decisions) }, input => decideAttendance(lessonId, selectedEvent, input));
        else await mutate('no-show-decision', { ...payload, decision, evidenceIds, expectedRevision: latestRevision(decisions) }, input => decideNoShow(lessonId, input));
      } else if (event) await mutate(`attendance-appeal:${selectedEvent}`, payload, input => appealAttendance(lessonId, selectedEvent, input));
      else await mutate('no-show-appeal', payload, input => appealNoShow(lessonId, input));
    });
  };
  const upload = () => run(async () => {
    if (!uploadAttempt.current) {
      if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 5242880) throw new Error('Chọn ảnh PNG/JPEG/WebP hợp lệ, tối đa 5 MiB.');
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!photo || photo.size > 5242880) throw new Error('Ảnh sau xử lý vượt 5 MiB. Hãy chọn ảnh nhỏ hơn.');
        uploadAttempt.current = { photo, operationId: crypto.randomUUID() };
      } finally { bitmap.close(); }
    }
    const result = await uploadNoShowEvidence(lessonId, uploadAttempt.current);
    if (!result.ok) { setError(errorText(result)); return; }
    uploadAttempt.current = null; setFile(null); setMessage('Ảnh đã được máy chủ tiếp nhận riêng tư. Chưa có quyết định xác nhận gia sư vắng mặt.');
    setVersion(v => v + 1); onChanged?.();
  });
  const showEvidence = (key, load) => run(async () => {
    const result = await load();
    if (!result.ok) setError(errorText(result));
    else if (!result.data?.url) setError('Máy chủ chưa cấp quyền xem ảnh. Hãy thử lại.');
    else setImages(previous => ({ ...previous, [key]: result.data.url }));
  });
  const loadEvaluation = () => run(async () => {
    let requestId = record?.requestId;
    if (!requestId && !admin) {
      const lesson = await fetchEvaluationLesson(lessonId);
      if (!lesson.ok) { setError(errorText(lesson)); return; }
      requestId = lesson.data?.request_id;
    }
    if (!requestId) { setError('Hồ sơ máy chủ chưa có mã lớp để đánh giá. Hãy tải lại sau.'); return; }
    const result = admin ? await operation.current('evaluate-class', { requestId }, operationId => evaluateTutorClass(requestId, operationId)) : await fetchTutorEvaluation(requestId);
    if (!result.ok) setError(errorText(result)); else setEvaluation(result.data);
  });
  const canSubmit = record && reason.trim().length >= 10 && (!admin || (decision && (event || evidenceIds.length > 0))) && (event || decisions.length > 0 || admin);

  return <section className="lesson-section-box" aria-label="Điểm danh, vắng mặt và phản hồi">
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', margin: '0 0 8px' }}><TNMIcon name="dispute_evidence" size={32} /><h3 style={{ margin: 0 }}>Điểm danh & phản hồi vắng mặt</h3></div>
    <p>Quyết định dựa trên hồ sơ của máy chủ. Gửi phản hồi hoặc tải ảnh không tự xác nhận vắng mặt, điểm danh hay thanh toán.</p>
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    {!record ? <p role="status">{error ? 'Chưa tải được hồ sơ xem xét.' : 'Đang tải hồ sơ xem xét…'}</p> : <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '16px 0 8px' }}><TNMIcon name="finance_dispute" size={22} /><h4 style={{ margin: 0 }}>Kết quả xem xét vắng mặt</h4></div>
      {!decisions.length ? <p>Chưa có quyết định xác nhận vắng mặt.</p> : <ul>{decisions.map(row => <li key={row.id}>{decisionLabel(row.decision)} · Lần {row.revision}<p>{row.reason}</p></li>)}</ul>}
      {appeals.length > 0 && <><h4>Phản hồi đã gửi</h4><ul>{appeals.map(row => <li key={row.id}>{row.reason} · {new Date(row.createdAt).toLocaleString('vi-VN')}</li>)}</ul><p>Phản hồi cần được quản trị viên xem xét; không tự ghi đè kết quả.</p></>}
      {role === 'learner' && <div>
        <label style={fieldStyle}>Ảnh phản ánh gia sư vắng mặt<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || !!uploadAttempt.current} onChange={e => setFile(e.target.files?.[0] || null)} /></label>
        <p>Chỉ gửi sau giờ kết thúc buổi học. Tối đa 5 MiB; ảnh được loại bỏ EXIF. Không cần chụp khuôn mặt hay giấy tờ.</p>
        <Button disabled={busy || (!file && !uploadAttempt.current)} onClick={upload}>{uploadAttempt.current ? 'Thử gửi lại cùng ảnh' : 'Gửi ảnh để xem xét'}</Button>
      </div>}
      {admin && (record.noShowEvidence || []).filter(row => row.status === 'ready').map(row => <div key={row.id}>
        <label><input type="checkbox" checked={evidenceIds.includes(row.id)} disabled={busy || (evidenceIds.length >= 5 && !evidenceIds.includes(row.id))} onChange={e => setEvidenceIds(ids => e.target.checked ? [...ids, row.id] : ids.filter(id => id !== row.id))} />Chọn ảnh cho quyết định vắng mặt</label>
        <Button variant="secondary" disabled={busy} onClick={() => showEvidence(row.id, () => fetchNoShowEvidence(lessonId, row.id))}>Xem ảnh phản ánh</Button>
        {images[row.id] && <img src={images[row.id]} alt="Ảnh phản ánh vắng mặt được cấp quyền riêng tư" style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain' }} onError={() => { setImages(previous => ({ ...previous, [row.id]: null })); setError('Quyền xem ảnh đã hết hạn. Bấm xem ảnh để lấy quyền mới.'); }} />}
      </div>)}
      {(admin || decisions.length > 0 || events.length > 0) && <form onSubmit={submit}>
        <label style={fieldStyle}>Hồ sơ cần {admin ? 'xem xét' : 'phản hồi'}<select value={selectedEvent} disabled={busy} onChange={e => { setSelectedEvent(e.target.value); setDecision(''); }}>
          <option value="">Vắng mặt của gia sư</option>{events.map(row => <option key={row.id || row.attendanceId} value={row.id || row.attendanceId}>{row.eventType === 'check_in' ? 'Check-in' : 'Check-out'} · {decisionLabel(row.verificationResult || row.capturedResult)}</option>)}
        </select></label>
        {admin && event && <><dl><dt>Thời gian máy chủ ghi nhận</dt><dd>{new Date(event.recordedAt).toLocaleString('vi-VN')}</dd><dt>GPS minh chứng</dt><dd>{event.latitude}, {event.longitude} · Sai số {event.accuracyM} m</dd><dt>Khoảng cách được ghi nhận</dt><dd>{event.distanceM == null ? 'Chưa có kết quả' : `${event.distanceM} m`}</dd></dl>
          {(event.anomalyFlags || []).length > 0 && <p>Cờ cần xem xét: {event.anomalyFlags.join(', ')}</p>}
          {(event.decisions || []).map(row => <p key={row.id}>Quyết định lần {row.revision}: {decisionLabel(row.decision)} · {row.reason}</p>)}
          {(event.appeals || []).map(row => <p key={row.id}>Phản hồi: {row.reason}</p>)}
        </>}
        {admin && event && <Button variant="secondary" disabled={busy} onClick={() => showEvidence(selectedEvent, () => fetchAttendanceEvidence(lessonId, selectedEvent))}>Xem ảnh điểm danh gốc</Button>}
        {admin && event && images[selectedEvent] && <img src={images[selectedEvent]} alt="Minh chứng điểm danh gốc" style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain' }} onError={() => { setImages(previous => ({ ...previous, [selectedEvent]: null })); setError('Quyền xem ảnh đã hết hạn. Bấm xem ảnh để lấy quyền mới.'); }} />}
        {admin && <label style={fieldStyle}>Kết quả<select aria-label="Kết quả xem xét" required value={decision} disabled={busy} onChange={e => setDecision(e.target.value)}><option value="">Chọn sau khi xem minh chứng</option><option value="verified">{event ? 'Xác minh điểm danh' : 'Xác minh gia sư vắng mặt'}</option><option value="rejected">Không xác nhận</option></select></label>}
        <label style={fieldStyle}>{admin ? 'Lý do quyết định' : 'Nội dung phản hồi'}<textarea required minLength={10} maxLength={2000} disabled={busy} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <Button type="submit" disabled={busy || !canSubmit}>{busy ? 'Đang gửi…' : admin ? 'Ghi nhận quyết định xem xét' : 'Gửi phản hồi để xem xét'}</Button>
      </form>}
      {['tutor', 'admin'].includes(role) && <><h4>Đánh giá toàn bộ lớp</h4><Button variant="secondary" disabled={busy} onClick={loadEvaluation}>{admin ? 'Tính và lưu đánh giá lớp' : 'Xem đánh giá lớp'}</Button>
        {evaluation && <><p>{evaluation.teachingEnded ? 'Lớp đã kết thúc hợp lệ.' : 'Lớp chưa kết thúc; kết quả hiện tại chưa phải đánh giá cuối lớp.'}</p>
          <dl><dt>Tổng số buổi</dt><dd>{evaluation.totalLessons}</dd><dt>Điểm danh sớm / muộn</dt><dd>{evaluation.earlyLessons} / {evaluation.lateLessons}</dd><dt>Vắng mặt đã xác minh</dt><dd>{evaluation.verifiedNoShowLessons}</dd><dt>Điểm tài liệu</dt><dd>{evaluation.materialsPoints} / {evaluation.materialsMaxPoints}</dd><dt>Điểm chất lượng</dt><dd>{evaluation.averageRating == null ? 'Chưa có đánh giá được duyệt' : `${Number(evaluation.averageRating).toLocaleString('vi-VN')} / 10`}</dd></dl>
          {evaluation.newClassAllowed === false && <p role="status">Gia sư đang bị hạn chế nhận nghĩa vụ dạy mới theo kết quả vắng mặt đã được xác minh.</p>}
          {evaluation.teachingEnded && <p>Danh hiệu của lớp: {[
            evaluation.friendlyBadge && 'Gia sư thân thiện', evaluation.orderlyBadge && 'Gia sư nền nếp', evaluation.dedicatedBadge && 'Gia sư tận tụy',
          ].filter(Boolean).join(' · ') || 'Chưa đạt danh hiệu'}. Đây là kết quả của lớp này.</p>}
          {evaluation.penaltyPosted === false && <p>Chưa hạch toán tiền phạt.</p>}
          {evaluation.rankProjection && <><p>Xếp hạng đã lưu: {({ standard: 'Chưa có danh hiệu nâng cao', elite: 'Gia sư ưu tú', inspiring: 'Gia sư truyền lửa', tutor_of_the_year: 'Gia sư của năm' })[evaluation.rankProjection.rankCode] || 'Chưa xác định'} · {evaluation.rankProjection.qualifyingWeeks} tuần chuỗi.</p>
            {evaluation.rankProjection.reconciliationRequired && <p role="status">Dữ liệu đánh giá đã thay đổi. Cần đối soát lịch sử trước khi cập nhật danh hiệu.</p>}
            {evaluation.rankProjection.periods?.some(period => period.status === 'pending') && <p>Còn kỳ chờ đủ 4 tuần hoặc chờ tổng kết đầy đủ các lớp; chưa được cộng chuỗi.</p>}
            {evaluation.rankProjection.annualReward?.status === 'blocked' && <p>Chưa đủ điều kiện thực hiện chi thưởng; chưa tạo giao dịch thưởng.</p>}
          </>}
          {evaluation.rankPolicy?.contractWeeks === 4 && <p>Chuỗi được xét theo khóa 4 tuần; tất cả lớp trong kỳ phải đủ ba danh hiệu. Khi không đạt: còn tuần tích lũy thì reset về 0; đang ở 0 tuần thì hạ một bậc.</p>}
          {evaluation.annualRewardPolicy?.incomePeriod === 'qualified_48_teaching_weeks' && <p>Thưởng bằng 20% thu nhập đủ điều kiện của 48 tuần giảng dạy, chỉ tính các khóa 4 tuần đã hoàn tất; khóa chưa hoàn tất không được tính. Thu nhập được chốt trước khi trao danh hiệu. Hồ sơ chờ xét vào đợt gần nhất ngày 1/1, 1/3, 1/6 hoặc 1/9; sau khi nhận thưởng cần tích lũy thêm 48 tuần giảng dạy mới.</p>}
          {evaluation.noShowPenaltyBeneficiaryUserId && <p>Người thụ hưởng tiền phạt là học viên của lớp này. {evaluation.noShowPenaltyExactAmountMinor == null ? 'Khoản tính toán có phần lẻ, chưa được hạch toán hoặc làm tròn.' : 'Số tiền được tính chính xác từ thu nhập giảng dạy đã ghi sổ.'}</p>}
          {(evaluation.evaluationComplete === false || evaluation.unresolvedPolicies?.length > 0) && <p>Đánh giá còn phần chưa hoàn tất. Chưa xác nhận đã chi thưởng hoặc chuyển tiền phạt.</p>}
        </>}
      </>}
    </>}
    <Button variant="quiet" disabled={busy} onClick={() => setVersion(v => v + 1)}>Tải lại hồ sơ xem xét</Button>
  </section>;
}
