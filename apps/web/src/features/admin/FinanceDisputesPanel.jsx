import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { financialError } from '../../api/payments.js';
import { contextSnapshot, snapshotCurrent } from '../../api/session-context.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import LessonCompletionPanel from '../wallet/LessonCompletionPanel.jsx';
import AdminAppealDecision from './AdminAppealDecision.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import './finance-disputes.css';

const DISPUTE_STATUS_META = {
  open: { label: 'Đang chờ giải quyết', tone: 'warning' },
  queued: { label: 'Đang chờ giải quyết', tone: 'warning' },
  in_review: { label: 'Đang xem xét', tone: 'info' },
  decided: { label: 'Đã công bố phán quyết', tone: 'info' },
  reopened: { label: 'Đang xem xét lại', tone: 'warning' },
  resolved: { label: 'Đã giải quyết', tone: 'success' },
  finalized: { label: 'Đã chốt chung thẩm', tone: 'success' },
  release: { label: 'Đã giải ngân', tone: 'success' },
  refund: { label: 'Đã hoàn tiền', tone: 'neutral' },
};

const LEGACY_OUTCOMES = {
  refund: 'Hoàn lại Learner toàn phần',
  release: 'Giải ngân Tutor toàn phần',
};

function formatViDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export default function FinanceDisputesPanel({ onResolved }) {
  let authUser = null;
  try {
    authUser = useDemoAuth()?.user || null;
  } catch {
    authUser = null;
  }
  const roleBlocked = Boolean(authUser && authUser.role !== 'admin');

  const [rows, setRows] = useState(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('open');
  const [listError, setListError] = useState('');
  const [version, setVersion] = useState(0);

  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [panelVersion, setPanelVersion] = useState(0);
  const [actionNotice, setActionNotice] = useState('');

  const [outcome, setOutcome] = useState('');
  const [reason, setReason] = useState('');
  const [legacyError, setLegacyError] = useState('');
  const [legacyRetryNotice, setLegacyRetryNotice] = useState('');
  const [legacyConfirm, setLegacyConfirm] = useState(null);
  const [legacyConfirmChecked, setLegacyConfirmChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  const operation = useRef(null);
  const inFlight = useRef(false);
  const listSeqRef = useRef(0);
  const listAbortRef = useRef(null);
  const detailSeqRef = useRef(0);
  const detailAbortRef = useRef(null);

  const resetLegacyForm = useCallback(() => {
    setOutcome('');
    setReason('');
    setLegacyError('');
    setLegacyRetryNotice('');
    setLegacyConfirm(null);
    setLegacyConfirmChecked(false);
    operation.current = null;
  }, []);

  const closeDetail = useCallback(() => {
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    detailSeqRef.current += 1;
    setSelected(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setActionNotice('');
    resetLegacyForm();
  }, [resetLegacyForm]);

  const loadDetail = useCallback(async (disputeId, { keepNotice = false } = {}) => {
    if (!disputeId || roleBlocked) return null;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const seq = ++detailSeqRef.current;
    const snapshot = contextSnapshot();

    setDetailLoading(true);
    setDetailError('');
    if (!keepNotice) setActionNotice('');

    const r = await apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (controller.signal.aborted || seq !== detailSeqRef.current || !snapshotCurrent(snapshot)) {
      return null;
    }
    setDetailLoading(false);
    if (!r.ok) {
      setDetailError(financialError(r));
      return null;
    }
    if (!r.data || typeof r.data !== 'object') {
      setDetailError('Máy chủ trả về chi tiết tranh chấp không hợp lệ.');
      return null;
    }
    setDetail(r.data);
    return r.data;
  }, [roleBlocked]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleContextReset = () => {
      listAbortRef.current?.abort();
      listSeqRef.current += 1;
      setRows(null);
      setListError('');
      closeDetail();
    };
    window.addEventListener('tnm:account-context', handleContextReset);
    window.addEventListener('tnm:context-stale', handleContextReset);
    window.addEventListener('tnm:unauthorized', handleContextReset);
    return () => {
      window.removeEventListener('tnm:account-context', handleContextReset);
      window.removeEventListener('tnm:context-stale', handleContextReset);
      window.removeEventListener('tnm:unauthorized', handleContextReset);
    };
  }, [closeDetail]);

  useEffect(() => () => {
    listAbortRef.current?.abort();
    detailAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (roleBlocked) return undefined;
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const seq = ++listSeqRef.current;
    const snapshot = contextSnapshot();

    setRows(null);
    setListError('');
    const query = new URLSearchParams({ page, limit: 20, ...(status ? { status } : {}) });
    apiClient(`/api/admin/finance/disputes?${query}`, { signal: controller.signal, cache: 'no-store' }).then(r => {
      if (controller.signal.aborted || seq !== listSeqRef.current || !snapshotCurrent(snapshot)) return;
      if (r.ok) setRows(r.data);
      else setListError(financialError(r));
    });
    return () => controller.abort();
  }, [page, status, version, roleBlocked]);

  if (roleBlocked) return null;

  const selectDispute = row => {
    if (!row?.id) return;
    setSelected(row);
    setDetail(null);
    setDetailError('');
    setActionNotice('');
    resetLegacyForm();
    void loadDetail(row.id);
  };

  const handleAfterMutation = async (notice, { keepError = false, conflictOnly = false } = {}) => {
    if (notice) setActionNotice(notice);
    setVersion(v => v + 1);
    setPanelVersion(v => v + 1);
    if (!conflictOnly && !keepError) {
      onResolved?.();
    }
    if (selected?.id) {
      await loadDetail(selected.id, { keepNotice: Boolean(notice) });
    }
  };

  const isCanonicalCase = Boolean(
    selected
    && detail?.canonicalAppeal
    && typeof detail.canonicalAppeal === 'object'
    && detail.canonicalAppeal.id === selected.id
  );
  const isLegacyCase = Boolean(
    selected
    && !isCanonicalCase
    && detail?.dispute
    && typeof detail.dispute === 'object'
    && detail.dispute.id === selected.id
  );
  const canLegacyResolve = Boolean(
    isLegacyCase
    && detail.dispute.status === 'open'
    && !detail.dispute.decision
  );

  const prepareLegacyResolve = e => {
    e.preventDefault();
    if (inFlight.current || busy || !selected || !canLegacyResolve) return;
    setLegacyError('');
    setLegacyRetryNotice('');
    if (outcome !== 'refund' && outcome !== 'release') {
      setLegacyError('Vui lòng chọn kết quả giải quyết tài chính.');
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
      setLegacyError('Lý do quyết định tài chính phải từ 10 đến 2.000 ký tự.');
      return;
    }
    setLegacyConfirmChecked(false);
    setLegacyConfirm({ outcome, reason: trimmedReason });
  };

  const executeLegacyResolve = async () => {
    if (inFlight.current || busy || !selected || !canLegacyResolve || !legacyConfirm || !legacyConfirmChecked) return;
    const snapshot = contextSnapshot();
    const key = JSON.stringify([snapshot?.context?.accountId || '', selected.id, legacyConfirm.outcome, legacyConfirm.reason]);
    if (operation.current?.key !== key) {
      operation.current = { key, id: crypto.randomUUID() };
    }
    inFlight.current = true;
    setBusy(true);
    setLegacyError('');
    setLegacyRetryNotice('');
    try {
      const r = await apiClient(`/api/admin/finance/disputes/${encodeURIComponent(selected.id)}/resolve`, {
        method: 'POST',
        body: {
          operationId: operation.current.id,
          outcome: legacyConfirm.outcome,
          reason: legacyConfirm.reason,
        },
      });
      if (!snapshotCurrent(snapshot)) return;
      if (!r.ok) {
        setLegacyError(financialError(r));
        if (r.status === 0 || r.status >= 500 || r.status === 429) {
          setLegacyRetryNotice('Chưa xác nhận được phản hồi từ máy chủ. Nhấn xác nhận lại để gửi tiếp cùng mã chống trùng lặp.');
        } else {
          operation.current = null;
          if (r.status === 409) {
            setLegacyConfirm(null);
            setLegacyConfirmChecked(false);
            await handleAfterMutation('', { keepError: true, conflictOnly: true });
          }
        }
        return;
      }
      operation.current = null;
      resetLegacyForm();
      await handleAfterMutation('Đã ghi nhận quyết định tài chính và tải lại dữ liệu mới nhất.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const trimmedLegacyReasonLen = reason.trim().length;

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

      {listError && <p role="alert" className="auth-message auth-message--error">{listError}</p>}

      <div className="finance-disputes-panel__filter">
        <label>
          <span>Trạng thái tranh chấp:</span>
          <select
            value={status}
            onChange={e => {
              setStatus(e.target.value);
              setPage(1);
              closeDetail();
            }}
          >
            <option value="">Tất cả</option>
            <option value="open">Đang chờ</option>
            <option value="resolved">Đã xử lý</option>
            <option value="release">Đã giải ngân</option>
            <option value="refund">Đã hoàn</option>
          </select>
        </label>
      </div>

      {!rows ? (
        <p role="status" className="finance-disputes__loading">Đang tải tranh chấp…</p>
      ) : (
        <div className="finance-disputes-list">
          {(Array.isArray(rows.data) ? rows.data : []).map(d => {
            const statusMeta = DISPUTE_STATUS_META[d.status] || { label: 'Đang cập nhật', tone: 'neutral' };
            const isSelected = selected?.id === d.id;
            const openedAt = formatViDate(d.created_at);
            return (
              <article key={d.id} className="finance-dispute-card">
                <div className="finance-dispute-card__info">
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <strong>Mã: {d.id}</strong>
                    {d.attention_required === true && (
                      <Badge tone="danger">Ưu tiên xử lý</Badge>
                    )}
                    <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                  </div>
                  {d.lesson_id && (
                    <span className="finance-dispute-card__meta">Buổi học: {d.lesson_id}</span>
                  )}
                  {openedAt && (
                    <span className="finance-dispute-card__meta">Mở lúc: {openedAt}</span>
                  )}
                  <span className="finance-dispute-card__reason">{d.reason}</span>
                </div>
                <Button
                  size="xs"
                  variant={isSelected ? 'primary' : 'secondary'}
                  aria-pressed={isSelected}
                  onClick={() => selectDispute(d)}
                >
                  {isSelected ? 'Đang xem chi tiết' : 'Xem bằng chứng và xử lý'}
                </Button>
              </article>
            );
          })}
          {(!Array.isArray(rows.data) || !rows.data.length) && (
            <div className="admin-empty-wrap" style={{ padding: '24px 0' }}>
              <TNMIcon name="empty_wallet" size={44} />
              <p>Chưa có tranh chấp phù hợp.</p>
            </div>
          )}
          <div className="finance-disputes-pagination">
            <Button size="xs" variant="secondary" disabled={page === 1} onClick={() => { setPage(p => p - 1); closeDetail(); }}>Trang trước</Button>
            <span>Trang {page}</span>
            <Button size="xs" variant="secondary" disabled={!rows.meta?.hasMore} onClick={() => { setPage(p => p + 1); closeDetail(); }}>Trang sau</Button>
          </div>
        </div>
      )}

      {selected && (
        <div className="finance-dispute-detail-modal" style={{ marginTop: 16 }}>
          {actionNotice && (
            <p role="status" className="admin-feedback-banner admin-feedback-banner--success" style={{ marginBottom: 12 }}>
              {actionNotice}
            </p>
          )}

          {detailLoading && !detail && (
            <div className="admin-detail-group" style={{ display: 'grid', gap: 10 }}>
              <p role="status" className="finance-disputes__loading" style={{ margin: 0 }}>
                Đang tải chi tiết hồ sơ và minh chứng từ máy chủ…
              </p>
              <div>
                <Button type="button" size="sm" variant="secondary" onClick={closeDetail}>
                  Đóng chi tiết
                </Button>
              </div>
            </div>
          )}

          {!detailLoading && detailError && !detail && (
            <div className="admin-detail-group" style={{ display: 'grid', gap: 10 }}>
              <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
                {detailError}
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button type="button" size="sm" variant="secondary" onClick={() => void loadDetail(selected.id)}>
                  Tải lại chi tiết
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={closeDetail}>
                  Đóng chi tiết
                </Button>
              </div>
            </div>
          )}

          {detail && (
            <>
              {detailError && (
                <p role="alert" className="auth-message auth-message--error" style={{ marginBottom: 12 }}>
                  {detailError}
                </p>
              )}

              <LessonCompletionPanel
                key={`${selected.id}:${panelVersion}`}
                lessonId={detail.lessonId || selected.lesson_id}
                role="admin"
                adminDisputeId={selected.id}
              />

              {isCanonicalCase ? (
                <AdminAppealDecision
                  key={selected.id}
                  disputeId={selected.id}
                  detail={detail}
                  onMutated={handleAfterMutation}
                  onClose={closeDetail}
                />
              ) : isLegacyCase ? (
                canLegacyResolve ? (
                  <form onSubmit={prepareLegacyResolve} noValidate className="finance-dispute-resolve-form admin-detail-group" style={{ marginTop: 14 }}>
                    <label className="admin-form-field">
                      <span>Kết quả giải quyết *</span>
                      <select
                        className="admin-select"
                        required
                        disabled={busy}
                        value={outcome}
                        onChange={e => { setOutcome(e.target.value); setLegacyConfirm(null); setLegacyError(''); }}
                      >
                        <option value="">Chọn quyết định tài chính</option>
                        <option value="refund">{LEGACY_OUTCOMES.refund}</option>
                        <option value="release">{LEGACY_OUTCOMES.release}</option>
                      </select>
                    </label>
                    <label className="admin-form-field">
                      <span>Lý do quyết định (10–2.000 ký tự) *</span>
                      <textarea
                        className="admin-textarea"
                        required
                        minLength={10}
                        maxLength={2000}
                        rows={4}
                        disabled={busy}
                        value={reason}
                        onChange={e => { setReason(e.target.value); setLegacyConfirm(null); setLegacyError(''); }}
                        placeholder="Ghi rõ căn cứ đối soát minh chứng và kết quả giải quyết tranh chấp..."
                      />
                      <span className="admin-blind-charcount" style={{ fontVariantNumeric: 'tabular-nums' }}>
                        {trimmedLegacyReasonLen}/2.000 ký tự
                      </span>
                    </label>

                    {legacyError && (
                      <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
                        {legacyError}
                      </p>
                    )}

                    <div className="finance-dispute-actions admin-actions-row">
                      <Button type="submit" variant="primary" disabled={busy}>
                        Xem lại quyết định tài chính
                      </Button>
                      <Button type="button" variant="secondary" disabled={busy} onClick={closeDetail}>
                        Đóng chi tiết
                      </Button>
                    </div>

                    {legacyConfirm && (
                      <section className="admin-detail-group admin-detail-group--warning" aria-label="Xác nhận quyết định tài chính" style={{ display: 'grid', gap: 10 }}>
                        <h3 className="admin-detail-group__title" style={{ margin: 0 }}>Xác nhận quyết định tài chính</h3>
                        <dl className="admin-detail-grid" style={{ margin: 0 }}>
                          <div>
                            <dt>Kết quả</dt>
                            <dd>{LEGACY_OUTCOMES[legacyConfirm.outcome]}</dd>
                          </div>
                          <div>
                            <dt>Căn cứ quyết định</dt>
                            <dd style={{ overflowWrap: 'anywhere' }}>{legacyConfirm.reason}</dd>
                          </div>
                        </dl>
                        <label className="admin-check-row admin-blind-confirm" style={{ margin: 0 }}>
                          <input
                            type="checkbox"
                            checked={legacyConfirmChecked}
                            disabled={busy}
                            onChange={e => setLegacyConfirmChecked(e.target.checked)}
                          />
                          <span>
                            Tôi xác nhận đã đối chiếu đầy đủ báo cáo và minh chứng của buổi học trước khi thực hiện quyết định tài chính này.
                          </span>
                        </label>
                        {legacyRetryNotice && (
                          <p role="status" className="admin-api-muted" style={{ margin: 0 }}>
                            {legacyRetryNotice}
                          </p>
                        )}
                        <div className="admin-blind-submit-row">
                          <Button type="button" variant="primary" disabled={busy || !legacyConfirmChecked} onClick={executeLegacyResolve}>
                            {busy ? 'Đang lưu…' : legacyRetryNotice ? 'Thử gửi lại cùng mã giao dịch' : 'Xác nhận quyết định tài chính'}
                          </Button>
                          <Button type="button" variant="secondary" disabled={busy} onClick={() => { setLegacyConfirm(null); setLegacyConfirmChecked(false); }}>
                            Quay lại chỉnh sửa
                          </Button>
                        </div>
                      </section>
                    )}
                  </form>
                ) : (
                  <div className="admin-detail-group" style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <p className="admin-api-muted" style={{ margin: 0 }}>
                      Tranh chấp này đã có quyết định và không còn ở trạng thái chờ xử lý.
                    </p>
                    <Button type="button" variant="secondary" size="sm" onClick={closeDetail}>
                      Đóng chi tiết
                    </Button>
                  </div>
                )
              ) : (
                <div className="admin-detail-group" style={{ marginTop: 14, display: 'grid', gap: 10 }}>
                  <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
                    Không xác thực được loại hồ sơ tranh chấp từ máy chủ. Vui lòng tải lại chi tiết trước khi thao tác.
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button type="button" size="sm" variant="secondary" onClick={() => void loadDetail(selected.id)}>
                      Tải lại chi tiết
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={closeDetail}>
                      Đóng chi tiết
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
