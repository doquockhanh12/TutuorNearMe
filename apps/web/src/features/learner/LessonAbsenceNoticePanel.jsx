import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';

export default function LessonAbsenceNoticePanel({ lessonId, endsAt }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const path = `/api/lessons/${encodeURIComponent(lessonId)}/absence-notices`;
  useEffect(() => {
    let active = true;
    apiClient(path).then(result => {
      if (!active) return;
      if (result.ok && Array.isArray(result.data?.notices)) setState(result.data);
      else setError(result.error || 'Không tải được báo vắng.');
    });
    return () => { active = false; };
  }, [path]);
  const canReport = state && ['scheduled', 'in_progress'].includes(state.lessonStatus)
    && Number.isFinite(Date.parse(endsAt)) && Date.now() <= Date.parse(endsAt)
    && !state.notices.some(item => item.actorRole === 'learner' && item.status === 'reported');
  async function submit(event) {
    event.preventDefault();
    if (!canReport || busy || Date.now() > Date.parse(endsAt)) return;
    const key = note.trim();
    if (!operation.current || operation.current.key !== key) operation.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setError('');
    const result = await apiClient(path, { method: 'POST', body: { operationId: operation.current.id, reasonCode: 'other', ...(key ? { note: key } : {}) } });
    setBusy(false);
    if (!result.ok) { setError(result.error || 'Không gửi được báo vắng.'); return; }
    if (!Array.isArray(result.data?.notices)) { setError('Không tải được trạng thái báo vắng.'); return; }
    setState(result.data);
    operation.current = null;
    setExpanded(false);
  }
  return <section aria-label="Báo vắng buổi học">
    <h3>Báo vắng buổi học</h3>
    {state?.notices.filter(item => item.actorRole === 'learner').map(item => <p key={item.noticeId}>Báo vắng: {item.status === 'withdrawn' ? 'Đã rút' : 'Đã gửi'}{item.note ? ` · ${item.note}` : ''}</p>)}
    {error && <p role="alert">{error}</p>}
    {canReport && <p>Bạn có thể báo vắng cho buổi này. Website hiện chưa hỗ trợ đổi lịch đã chốt.</p>}
    {canReport && <button type="button" onClick={() => setExpanded(!expanded)}>Báo vắng</button>}
    {canReport && expanded && <form onSubmit={submit}>
      <label>Lý do báo vắng<textarea maxLength={2000} value={note} onChange={event => setNote(event.target.value)} /></label>
      <button type="submit" disabled={busy}>Gửi báo vắng</button>
    </form>}
  </section>;
}
