import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError } from '../../api/payments.js';
import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './finance-disputes.css';

export default function FinanceDisputesPanel({ onResolved }) {
  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('open');
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [outcome, setOutcome] = useState('refund');
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const operation = useRef(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    setRows(null);
    apiClient(`/api/admin/finance/disputes?${new URLSearchParams({ page, limit: 20, ...(status ? { status } : {}) })}`).then(r => {
      if (active) {
        if (r.ok) setRows(r.data);
        else setError(financialError(r));
      }
    });
    return () => { active = false; };
  }, [page, status, version]);

  const resolve = async e => {
    e.preventDefault();
    if (inFlight.current || !selected) return;
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
      setError('Lý do quyết định tài chính phải từ 10 đến 2.000 ký tự.');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    const key = JSON.stringify([selected.id, outcome, trimmedReason]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    try {
      const r = await apiClient(`/api/admin/finance/disputes/${selected.id}/resolve`, {
        method: 'POST',
        body: { operationId: operation.current.id, outcome, reason: trimmedReason },
      });
      if (!r.ok) {
        setError(financialError(r));
        if (r.status > 0 && r.status < 500) operation.current = null;
      } else {
        operation.current = null;
        setSelected(null);
        setVersion(v => v + 1);
        onResolved?.();
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="admin-section finance-disputes-panel">
      <div className="finance-disputes-panel__header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <TNMIcon name="finance_dispute" size={36} />
          <div>
            <h2>Tranh chấp học phí</h2>
            <p>Chỉ giải ngân toàn phần hoặc hoàn toàn phần sau khi xem báo cáo và minh chứng. Không có xử lý tự động khi Learner im lặng.</p>
          </div>
        </div>
      </div>

      {error && <p role="alert" className="auth-message auth-message--error">{error}</p>}

      <div className="finance-disputes-panel__filter">
        <label>
          <span>Trạng thái tranh chấp:</span>
          <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">Tất cả</option>
            <option value="open">Đang chờ</option>
            <option value="release">Đã giải ngân</option>
            <option value="refund">Đã hoàn</option>
          </select>
        </label>
      </div>

      {!rows ? (
        <p role="status" className="finance-disputes__loading">Đang tải tranh chấp…</p>
      ) : (
        <div className="finance-disputes-list">
          {(Array.isArray(rows.data) ? rows.data : []).map(d => (
            <article key={d.id} className="finance-dispute-card">
              <div className="finance-dispute-card__info">
                <strong>Mã: {d.id}</strong>
                {d.lesson_id && (
                  <span className="finance-dispute-card__meta">Buổi học: {d.lesson_id}</span>
                )}
                {d.created_at && Number.isFinite(Date.parse(d.created_at)) && (
                  <span className="finance-dispute-card__meta">Mở lúc: {new Date(d.created_at).toLocaleString('vi-VN')}</span>
                )}
                <span className="finance-dispute-card__reason">{d.reason}</span>
                <span className={`finance-dispute-tag finance-dispute-tag--${d.status}`}>
                  {d.status === 'open' ? 'Đang chờ giải quyết' : d.status === 'release' ? 'Đã giải ngân' : d.status === 'refund' ? 'Đã hoàn tiền' : d.status}
                </span>
              </div>
              <Button size="xs" variant="secondary" onClick={() => { setSelected(d); setReason(''); setError(''); }}>
                Xem bằng chứng và xử lý
              </Button>
            </article>
          ))}
          {(!Array.isArray(rows.data) || !rows.data.length) && (
            <div className="admin-empty-wrap" style={{ padding: '24px 0' }}>
              <TNMIcon name="empty_wallet" size={44} />
              <p>Chưa có tranh chấp phù hợp.</p>
            </div>
          )}
          <div className="finance-disputes-pagination">
            <Button size="xs" variant="secondary" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trang trước</Button>
            <span>Trang {page}</span>
            <Button size="xs" variant="secondary" disabled={!rows.meta?.hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</Button>
          </div>
        </div>
      )}

      {selected && (
        <div className="finance-dispute-detail-modal">
          <LessonCompletionPanel key={selected.id + version} lessonId={selected.lesson_id} role="admin" adminDisputeId={selected.id} />
          {selected.status === 'open' && (
            <form onSubmit={resolve} className="finance-dispute-resolve-form">
              <label>
                <span>Kết quả giải quyết</span>
                <select value={outcome} onChange={e => setOutcome(e.target.value)}>
                  <option value="refund">Hoàn lại Learner toàn phần</option>
                  <option value="release">Giải ngân Tutor toàn phần</option>
                </select>
              </label>
              <label>
                <span>Lý do quyết định (10–2000 ký tự) *</span>
                <textarea
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={4}
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="Ghi rõ căn cứ đối soát minh chứng và kết quả giải quyết tranh chấp..."
                />
              </label>
              <div className="finance-dispute-actions">
                <Button type="submit" variant="primary" disabled={busy || reason.trim().length < 10 || reason.trim().length > 2000}>
                  {busy ? 'Đang lưu…' : 'Xác nhận quyết định tài chính'}
                </Button>
                <Button type="button" variant="secondary" onClick={() => setSelected(null)}>
                  Đóng tranh chấp
                </Button>
              </div>
            </form>
          )}
          {selected.status !== 'open' && (
            <div style={{ marginTop: 14 }}>
              <Button type="button" variant="secondary" onClick={() => setSelected(null)}>
                Đóng chi tiết
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
