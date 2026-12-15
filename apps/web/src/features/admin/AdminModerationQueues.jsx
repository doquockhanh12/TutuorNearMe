import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { contextSnapshot } from '../../api/session-context.js';
import {
  adminModerationError,
  fetchModerationDetail,
  fetchModerationDisciplines,
  fetchModerationQueue,
  isValidModerationRevision,
  submitModerationDecision,
} from '../../api/adminModeration.js';

const PAGE_LIMIT = 20;

const QUEUE_TABS = [
  { key: 'classes', label: 'Bài đăng tìm lớp', heading: 'Hàng chờ kiểm duyệt bài đăng tìm lớp' },
  { key: 'offerings', label: 'Gói dạy gia sư', heading: 'Hàng chờ kiểm duyệt gói dạy gia sư' },
];

const DECISION_OPTIONS = [
  {
    value: 'approve',
    label: 'Phê duyệt công bố',
    description: 'Cho phép hiển thị tiêu đề và nội dung công khai trên kết quả tìm kiếm.',
  },
  {
    value: 'reject',
    label: 'Từ chối công bố',
    description: 'Giữ ẩn nội dung công khai kèm lý do gửi đến người đăng.',
  },
  {
    value: 'flag',
    label: 'Đưa vào hàng chờ xem xét',
    description: 'Giữ nội dung ở hàng chờ để rà soát bổ sung.',
  },
];

const MODERATION_STATUS_META = {
  pending: { label: 'Chờ kiểm duyệt', tone: 'warning' },
  approved: { label: 'Đã công bố', tone: 'success' },
  rejected: { label: 'Đã từ chối', tone: 'danger' },
};

const CLASS_STATUS_LABELS = {
  open: 'Đang mở',
  matched: 'Đã chốt lớp',
  closed: 'Đã đóng',
  awaiting_deposit: 'Chờ giữ học phí',
  hidden: 'Đang tạm ẩn',
  cancelled: 'Đã hủy',
  expired: 'Đã hết hạn',
};

const OFFERING_STATUS_LABELS = {
  draft: 'Bản nháp',
  active: 'Đang công khai',
  paused: 'Đang tạm dừng kiểm tra',
  archived: 'Đã lưu trữ',
};

const vnDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatDateTime(iso) {
  if (!iso) return 'Chưa ghi nhận';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Chưa ghi nhận';
  return vnDateTimeFormatter.format(new Date(ts));
}

function formatModerationStatus(status) {
  if (status == null) return { label: 'Chưa qua kiểm duyệt', tone: 'neutral' };
  return Object.hasOwn(MODERATION_STATUS_META, status)
    ? MODERATION_STATUS_META[status]
    : { label: 'Đang cập nhật', tone: 'neutral' };
}

function formatItemStatus(kind, status) {
  const table = kind === 'offerings' ? OFFERING_STATUS_LABELS : CLASS_STATUS_LABELS;
  if (!status) return 'Đang cập nhật';
  return Object.hasOwn(table, status) ? table[status] : 'Đang cập nhật';
}

function formatTeachingMode(format) {
  if (format === 'online') return 'Trực tuyến';
  if (format === 'in_person') return 'Tại nhà';
  return 'Chưa xác định';
}

function formatRiskSummary(riskCodes) {
  const count = Array.isArray(riskCodes) ? riskCodes.filter(Boolean).length : 0;
  return count > 0
    ? `${count} điểm cần rà soát`
    : 'Không có cảnh báo';
}

function defaultActionForRecord(record) {
  if (!record) return 'approve';
  return record.moderation_status === 'approved' ? 'flag' : 'approve';
}

function contextKeyFromSnapshot(snap) {
  if (snap?.stale) return 'stale';
  if (!snap || !snap.context) return 'anonymous';
  return `${snap.generation}:${snap.context.accountId}:${snap.context.context}`;
}

export default function AdminModerationQueues({
  queueKind = 'classes',
  onQueueKindChange,
  onClose,
  onModerationApplied,
  embedded = false,
  panelId,
  reloadVersion = 0,
  onStatusChange,
}) {
  const normalizedKind = queueKind === 'offerings' ? 'offerings' : 'classes';
  const currentTab = QUEUE_TABS.find(tab => tab.key === normalizedKind) || QUEUE_TABS[0];

  const [accountKey, setAccountKey] = useState(() => contextKeyFromSnapshot(contextSnapshot()));
  const [page, setPage] = useState(1);
  const [queueVersion, setQueueVersion] = useState(0);
  const [queueResult, setQueueResult] = useState(null);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueError, setQueueError] = useState('');

  const [disciplineMap, setDisciplineMap] = useState(() => new Map());

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [action, setAction] = useState('approve');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionFeedback, setDecisionFeedback] = useState('');

  const reasonId = useId();
  const reasonHintId = useId();

  const mountedRef = useRef(true);
  const queueReqRef = useRef(0);
  const detailReqRef = useRef(0);
  const queueAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const submittingRef = useRef(false);
  const pendingOpRef = useRef(null);
  const kindRef = useRef(normalizedKind);
  const selectedIdRef = useRef(selectedId);
  const rowButtonRefs = useRef(new Map());

  kindRef.current = normalizedKind;
  selectedIdRef.current = selectedId;

  useEffect(() => {
    onStatusChange?.({ loading: queueLoading, submitting });
  }, [onStatusChange, queueLoading, submitting]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      queueAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (contextSnapshot().stale) return undefined;
    const controller = new AbortController();
    fetchModerationDisciplines({ signal: controller.signal }).then(res => {
      if (!mountedRef.current || controller.signal.aborted || !res.ok) return;
      const next = new Map();
      for (const item of res.data) {
        if (item?.id && item?.name) next.set(item.id, item.name);
      }
      setDisciplineMap(next);
    });
    return () => controller.abort();
  }, [accountKey]);

  useEffect(() => {
    const resetOnSessionChange = (authMessage = '') => {
      queueAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      queueReqRef.current += 1;
      detailReqRef.current += 1;
      pendingOpRef.current = null;
      setSelectedId(null);
      setDetail(null);
      setDetailError('');
      setReason('');
      setConfirmed(false);
      setDecisionError('');
      setDecisionFeedback('');
      setAccountKey(contextKeyFromSnapshot(contextSnapshot()));
      if (authMessage) {
        setQueueResult(null);
        setQueueLoading(false);
        setQueueError(authMessage);
      }
    };

    const onContext = () => resetOnSessionChange('');
    const onStale = () => resetOnSessionChange('Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.');
    const onUnauthorized = () => resetOnSessionChange('Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.');

    window.addEventListener('tnm:account-context', onContext);
    window.addEventListener('tnm:context-stale', onStale);
    window.addEventListener('tnm:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('tnm:account-context', onContext);
      window.removeEventListener('tnm:context-stale', onStale);
      window.removeEventListener('tnm:unauthorized', onUnauthorized);
    };
  }, []);

  useEffect(() => {
    detailAbortRef.current?.abort();
    detailReqRef.current += 1;
    pendingOpRef.current = null;
    setPage(1);
    setSelectedId(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setReason('');
    setConfirmed(false);
    setDecisionError('');
    setDecisionFeedback('');
  }, [normalizedKind, accountKey]);

  useEffect(() => {
    if (contextSnapshot().stale) {
      queueAbortRef.current?.abort();
      setQueueResult(null);
      setQueueLoading(false);
      setQueueError('Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang hoặc đăng nhập lại.');
      return undefined;
    }
    queueAbortRef.current?.abort();
    const controller = new AbortController();
    queueAbortRef.current = controller;
    const reqId = ++queueReqRef.current;

    setQueueLoading(true);
    setQueueError('');

    fetchModerationQueue(normalizedKind, { page, limit: PAGE_LIMIT }, { signal: controller.signal }).then(res => {
      if (!mountedRef.current || controller.signal.aborted || reqId !== queueReqRef.current) return;
      if (res.ok) {
        setQueueResult(res.data);
      } else {
        setQueueResult(null);
        setQueueError(adminModerationError(res, 'Không tải được hàng chờ kiểm duyệt. Vui lòng thử lại.'));
      }
      setQueueLoading(false);
    }).catch(() => {
      if (!mountedRef.current || controller.signal.aborted || reqId !== queueReqRef.current) return;
      setQueueResult(null);
      setQueueError('Không tải được hàng chờ kiểm duyệt. Vui lòng thử lại.');
      setQueueLoading(false);
    });

    return () => controller.abort();
  }, [normalizedKind, page, queueVersion, reloadVersion, accountKey]);

  const loadDetail = useCallback(async (targetKind, targetId, { preserveFeedback = false } = {}) => {
    if (!targetId) return;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqId = ++detailReqRef.current;

    setSelectedId(targetId);
    setDetailLoading(true);
    setDetailError('');
    if (!preserveFeedback) {
      setDecisionError('');
      setDecisionFeedback('');
      setReason('');
      setConfirmed(false);
      pendingOpRef.current = null;
    }

    try {
      const res = await fetchModerationDetail(targetKind, targetId, { signal: controller.signal });
      if (!mountedRef.current || controller.signal.aborted || reqId !== detailReqRef.current) return;
      if (kindRef.current !== targetKind || selectedIdRef.current !== targetId) return;

      if (res.ok) {
        setDetail(res.data);
        if (!preserveFeedback) {
          setAction(defaultActionForRecord(res.data));
        }
      } else {
        setDetail(null);
        setDetailError(adminModerationError(res, 'Không tải được chi tiết kiểm duyệt.'));
        if (res.status === 404) {
          setQueueVersion(v => v + 1);
        }
      }
    } catch {
      if (!mountedRef.current || controller.signal.aborted || reqId !== detailReqRef.current) return;
      setDetail(null);
      setDetailError('Không tải được chi tiết kiểm duyệt. Vui lòng thử lại.');
    } finally {
      if (mountedRef.current && !controller.signal.aborted && reqId === detailReqRef.current) {
        setDetailLoading(false);
      }
    }
  }, []);

  const closeDetail = useCallback((restoreFocus = false) => {
    const closedId = selectedIdRef.current;
    detailAbortRef.current?.abort();
    detailReqRef.current += 1;
    pendingOpRef.current = null;
    setSelectedId(null);
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setReason('');
    setConfirmed(false);
    setDecisionError('');
    if (restoreFocus && closedId) {
      requestAnimationFrame(() => rowButtonRefs.current.get(closedId)?.focus());
    }
  }, []);

  const handlePageChange = nextPage => {
    if (nextPage < 1 || queueLoading || submitting) return;
    closeDetail(false);
    setDecisionFeedback('');
    setPage(nextPage);
  };

  const handleTabSwitch = nextKind => {
    if (nextKind === normalizedKind || submitting) return;
    onQueueKindChange?.(nextKind);
  };

  const handleSubmit = async event => {
    event.preventDefault();
    if (submittingRef.current || submitting) return;

    const targetKind = normalizedKind;
    const targetId = selectedId;
    const trimmedReason = reason.trim();

    if (!detail || !targetId || detail.id !== targetId || !isValidModerationRevision(detail.revision)) {
      setDecisionError('Chưa có phiên bản kiểm duyệt hợp lệ. Vui lòng tải lại chi tiết trước khi gửi.');
      return;
    }
    if (trimmedReason.length < 10 || trimmedReason.length > 500) {
      setDecisionError('Vui lòng nhập lý do kiểm duyệt từ 10 đến 500 ký tự.');
      return;
    }
    if (!confirmed) {
      setDecisionError('Vui lòng đánh dấu xác nhận trước khi gửi quyết định kiểm duyệt.');
      return;
    }

    const opKey = JSON.stringify([targetKind, targetId, detail.revision, action, trimmedReason]);
    if (pendingOpRef.current?.key !== opKey) {
      pendingOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    submittingRef.current = true;
    setSubmitting(true);
    setDecisionError('');
    setDecisionFeedback('');

    try {
      const res = await submitModerationDecision(targetKind, targetId, {
        operationId: pendingOpRef.current.id,
        action,
        expectedRevision: detail.revision,
        reason: trimmedReason,
      });

      if (!mountedRef.current) return;

      if (res.ok) {
        pendingOpRef.current = null;
        setReason('');
        setConfirmed(false);
        setDecisionError('');
        setDecisionFeedback('Đã lưu quyết định kiểm duyệt và cập nhật danh sách mới nhất.');
        setQueueVersion(v => v + 1);
        onModerationApplied?.(targetKind);
        await loadDetail(targetKind, targetId, { preserveFeedback: true });
        return;
      }

      if (res.status > 0 && res.status < 500) {
        pendingOpRef.current = null;
      }
      setDecisionError(adminModerationError(res));

      if (res.status === 409) {
        setConfirmed(false);
        setQueueVersion(v => v + 1);
        if (targetKind === 'classes') {
          onModerationApplied?.(targetKind);
        }
        await loadDetail(targetKind, targetId, { preserveFeedback: true });
      } else if (res.status === 404) {
        setDetail(null);
        setQueueVersion(v => v + 1);
      }
    } catch {
      if (mountedRef.current) {
        setDecisionError('Không kết nối được máy chủ. Kết quả chưa được xác nhận; bạn có thể thử lại cùng thao tác.');
      }
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const rows = queueResult?.data || [];
  const meta = queueResult?.meta || { page, limit: PAGE_LIMIT, hasMore: false };
  const trimmedReason = reason.trim();
  const hasValidRevision = Boolean(detail && detail.id === selectedId && isValidModerationRevision(detail.revision));
  const selectedActionMeta = useMemo(
    () => DECISION_OPTIONS.find(option => option.value === action) || DECISION_OPTIONS[0],
    [action],
  );
  const disciplineName = id => (id && disciplineMap.get(id)) || 'Môn học theo danh mục';

  const queueBody = (
    <>
      {decisionFeedback && (
        <div role="status" className="admin-feedback-banner admin-feedback-banner--success">
          {decisionFeedback}
        </div>
      )}

      {queueError && (
        <div role="alert" className="admin-feedback-banner admin-feedback-banner--danger" style={{ justifyContent: 'space-between' }}>
          <span>{queueError}</span>
          <Button type="button" size="xs" variant="secondary" style={{ boxShadow: 'none' }} onClick={() => setQueueVersion(v => v + 1)}>
            Thử lại
          </Button>
        </div>
      )}

      {queueLoading && (
        <p role="status" className="admin-api-muted" style={{ margin: 0 }}>
          Đang tải danh sách chờ kiểm duyệt…
        </p>
      )}

      {!queueLoading && !queueError && (
        <div style={{ border: '1px solid var(--border-default-color, #e8e4dc)', borderRadius: 12, overflow: 'hidden' }}>
          <div className="admin-table-scroll" tabIndex={0} role="region" aria-label={currentTab.heading}>
            <table className="admin-table admin-table--api">
              <thead>
                <tr>
                  <th>Tiêu đề &amp; Môn học</th>
                  <th>Trạng thái</th>
                  <th>Rà soát &amp; Hạn xem xét</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(item => {
                  const modMeta = formatModerationStatus(item.moderation_status);
                  const riskCount = Array.isArray(item.risk_codes) ? item.risk_codes.filter(Boolean).length : 0;
                  const isSelected = selectedId === item.id;
                  return (
                    <tr key={item.id} data-record-id={item.id}>
                      <td>
                        <strong>{item.title || 'Chưa có tiêu đề'}</strong>
                        <div className="admin-api-muted">
                          {disciplineName(item.discipline_id)}
                          {normalizedKind === 'classes' ? ` · ${formatTeachingMode(item.format)}` : ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          <Badge tone={modMeta.tone}>{modMeta.label}</Badge>
                          <Badge tone="neutral">{formatItemStatus(normalizedKind, item.status)}</Badge>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                          <Badge tone={riskCount > 0 ? 'warning' : 'neutral'}>
                            {riskCount > 0 ? `${riskCount} điểm cần rà soát` : 'Không có cảnh báo'}
                          </Badge>
                          {item.overdue && <Badge tone="danger">Quá hạn xem xét</Badge>}
                        </div>
                        <div className="admin-api-muted">
                          {item.review_due_at
                            ? `Hạn xem xét: ${formatDateTime(item.review_due_at)}`
                            : `Vào hàng chờ: ${formatDateTime(item.queued_at)}`}
                        </div>
                      </td>
                      <td className="admin-table__actions-cell" style={{ textAlign: 'right' }}>
                        <Button
                          ref={el => {
                            if (el) rowButtonRefs.current.set(item.id, el);
                            else rowButtonRefs.current.delete(item.id);
                          }}
                          type="button"
                          size="sm"
                          variant={isSelected ? 'primary' : 'secondary'}
                          aria-pressed={isSelected}
                          disabled={submitting}
                          style={{ boxShadow: 'none' }}
                          onClick={() => loadDetail(normalizedKind, item.id)}
                        >
                          Xem &amp; kiểm duyệt
                        </Button>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="admin-table__empty">
                      <div className="admin-empty-wrap">
                        <TNMIcon name="empty_classes" size={44} />
                        <p className="admin-empty-text">
                          {normalizedKind === 'offerings'
                            ? 'Hiện không có gói dạy gia sư nào đang chờ kiểm duyệt.'
                            : 'Hiện không có bài đăng tìm lớp nào đang chờ kiểm duyệt.'}
                        </p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <nav
            aria-label="Phân trang hàng chờ kiểm duyệt"
            className="admin-section__filter"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderBottom: 0 }}
          >
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={meta.page <= 1 || queueLoading || submitting}
              style={{ boxShadow: 'none' }}
              onClick={() => handlePageChange(meta.page - 1)}
            >
              Trang trước
            </Button>
            <span className="admin-api-muted" style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              Trang {meta.page}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!meta.hasMore || queueLoading || submitting}
              style={{ boxShadow: 'none' }}
              onClick={() => handlePageChange(meta.page + 1)}
            >
              Trang sau
            </Button>
          </nav>
        </div>
      )}

      {selectedId && (
        <section
          className="admin-detail-group"
          style={{ marginTop: 16 }}
          aria-labelledby="admin-moderation-detail-heading"
        >
          <div className="admin-section__heading" style={{ padding: 0, minHeight: 0, marginBottom: 14 }}>
            <div>
              <h3 id="admin-moderation-detail-heading" style={{ margin: 0, fontSize: '1.04rem', fontWeight: 600 }}>
                Chi tiết nội dung kiểm duyệt
              </h3>
              {detail && (
                <p className="admin-api-muted" style={{ margin: '4px 0 0' }}>
                  {detail.title || 'Chưa có tiêu đề'}
                </p>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={detailLoading || submitting}
                style={{ boxShadow: 'none' }}
                onClick={() => loadDetail(normalizedKind, selectedId, { preserveFeedback: true })}
              >
                Tải lại chi tiết
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={submitting}
                style={{ boxShadow: 'none' }}
                onClick={() => closeDetail(true)}
              >
                Đóng chi tiết
              </Button>
            </div>
          </div>

          {detailLoading && (
            <p role="status" className="admin-api-muted">
              Đang tải chi tiết và phiên bản kiểm duyệt mới nhất…
            </p>
          )}

          {detailError && (
            <div role="alert" className="admin-feedback-banner admin-feedback-banner--danger">
              {detailError}
            </div>
          )}

          {!detailLoading && detail && detail.id === selectedId && (
            <div style={{ display: 'grid', gap: 16 }} data-revision={detail.revision}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <Badge tone={formatModerationStatus(detail.moderation_status).tone}>
                  {formatModerationStatus(detail.moderation_status).label}
                </Badge>
                <Badge tone="neutral">{formatItemStatus(normalizedKind, detail.status)}</Badge>
                {detail.overdue && <Badge tone="danger">Quá hạn xem xét</Badge>}
              </div>

              <div className="admin-api-detail-card">
                <span className="admin-api-detail-label">
                  {normalizedKind === 'offerings' ? 'Mô tả gói dạy công khai' : 'Mục tiêu học tập công khai'}
                </span>
                <p className="admin-detail-text" style={{ marginTop: 4 }}>
                  {normalizedKind === 'offerings'
                    ? (detail.description || 'Gia sư chưa nhập mô tả chi tiết.')
                    : (detail.learning_goal || 'Học viên chưa nhập mục tiêu học tập.')}
                </p>
              </div>

              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, margin: 0 }}>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Môn học</dt>
                  <dd className="admin-api-detail-value" style={{ margin: 0 }}>{disciplineName(detail.discipline_id)}</dd>
                </div>
                {normalizedKind === 'classes' && (
                  <div className="admin-api-detail-card">
                    <dt className="admin-api-detail-label">Hình thức học</dt>
                    <dd className="admin-api-detail-value" style={{ margin: 0 }}>{formatTeachingMode(detail.format)}</dd>
                  </div>
                )}
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Rà soát nội dung</dt>
                  <dd className="admin-api-detail-value" style={{ margin: 0 }}>{formatRiskSummary(detail.risk_codes)}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Thời điểm vào hàng chờ</dt>
                  <dd className="admin-api-detail-value" style={{ margin: 0 }}>{formatDateTime(detail.queued_at)}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Hạn xem xét</dt>
                  <dd className="admin-api-detail-value" style={{ margin: 0 }}>{formatDateTime(detail.review_due_at)}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Xử lý gần nhất</dt>
                  <dd className="admin-api-detail-value" style={{ margin: 0 }}>
                    {detail.moderated_at
                      ? `${formatDateTime(detail.moderated_at)} · ${detail.moderated_by ? 'Đã có quản trị viên xử lý' : 'Chưa ghi nhận người xử lý'}`
                      : 'Chưa có lượt xử lý trước đó'}
                  </dd>
                </div>
                {detail.moderation_note && (
                  <div className="admin-api-detail-card" style={{ gridColumn: '1 / -1' }}>
                    <dt className="admin-api-detail-label">Ghi chú kiểm duyệt gần nhất</dt>
                    <dd className="admin-api-detail-value" style={{ margin: 0 }}>{detail.moderation_note}</dd>
                  </div>
                )}
              </dl>

              {!hasValidRevision ? (
                <div role="alert" className="admin-feedback-banner admin-feedback-banner--danger">
                  Thiếu thông tin phiên bản hợp lệ. Vui lòng bấm “Tải lại chi tiết” trước khi quyết định.
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  style={{ display: 'grid', gap: 14, paddingTop: 14, borderTop: '1px solid var(--border-default-color, #e8e4dc)' }}
                  aria-labelledby="admin-moderation-decision-heading"
                >
                  <h4 id="admin-moderation-decision-heading" style={{ margin: 0, fontSize: '0.98rem', fontWeight: 600 }}>
                    Xác nhận quyết định kiểm duyệt
                  </h4>

                  <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                    <legend style={{ fontWeight: 600, fontSize: '0.88rem', marginBottom: 6 }}>
                      Chọn hướng xử lý *
                    </legend>
                    {DECISION_OPTIONS.map(option => {
                      const selected = action === option.value;
                      return (
                        <label
                          key={option.value}
                          className="admin-api-detail-card"
                          style={{
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'flex-start',
                            gap: 10,
                            cursor: submitting ? 'not-allowed' : 'pointer',
                            borderColor: selected
                              ? (option.value === 'reject' ? 'var(--status-danger, #dc2626)' : 'var(--brand-primary, #d83d2e)')
                              : undefined,
                          }}
                        >
                          <input
                            type="radio"
                            name="moderation-action"
                            value={option.value}
                            checked={selected}
                            disabled={submitting}
                            style={{ marginTop: 3 }}
                            onChange={() => {
                              setAction(option.value);
                              setConfirmed(false);
                              setDecisionError('');
                            }}
                          />
                          <span style={{ display: 'grid', gap: 2 }}>
                            <strong className="admin-api-detail-value" style={{ fontSize: '0.9rem', fontWeight: 600 }}>{option.label}</strong>
                            <small className="admin-api-muted">{option.description}</small>
                          </span>
                        </label>
                      );
                    })}
                  </fieldset>

                  <div>
                    <label htmlFor={reasonId} style={{ display: 'block', fontWeight: 600, fontSize: '0.88rem', marginBottom: 6 }}>
                      Lý do kiểm duyệt (10–500 ký tự) *
                    </label>
                    <textarea
                      id={reasonId}
                      className="admin-textarea"
                      rows={3}
                      required
                      minLength={10}
                      maxLength={500}
                      disabled={submitting}
                      aria-describedby={reasonHintId}
                      value={reason}
                      onChange={event => {
                        setReason(event.target.value);
                        if (decisionError) setDecisionError('');
                      }}
                      placeholder="Ghi rõ căn cứ đối chiếu tiêu đề và nội dung công khai..."
                    />
                    <div
                      id={reasonHintId}
                      className="admin-api-muted"
                      style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}
                    >
                      <span>
                        {trimmedReason.length > 0 && trimmedReason.length < 10
                          ? 'Cần ít nhất 10 ký tự hợp lệ.'
                          : 'Bắt buộc ghi rõ lý do để lưu lịch sử kiểm duyệt.'}
                      </span>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>{trimmedReason.length}/500</span>
                    </div>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      fontSize: '0.86rem',
                      lineHeight: 1.45,
                      color: 'var(--color-ink, var(--text-primary, #18213b))',
                      cursor: submitting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={submitting}
                      onChange={event => {
                        setConfirmed(event.target.checked);
                        if (decisionError) setDecisionError('');
                      }}
                    />
                    <span>
                      Tôi xác nhận áp dụng quyết định “{selectedActionMeta.label}” cho nội dung này.
                    </span>
                  </label>

                  {decisionError && (
                    <div role="alert" className="admin-feedback-banner admin-feedback-banner--danger" style={{ marginBottom: 0 }}>
                      {decisionError}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={submitting || !confirmed || trimmedReason.length < 10 || trimmedReason.length > 500}
                      style={{ boxShadow: 'none' }}
                    >
                      {submitting ? 'Đang gửi quyết định…' : 'Xác nhận gửi quyết định'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={submitting}
                      style={{ boxShadow: 'none' }}
                      onClick={() => closeDetail(true)}
                    >
                      Hủy
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );

  if (embedded) {
    return (
      <div
        id={panelId}
        style={{ borderTop: '1px solid var(--border-default-color, #e8e4dc)', padding: '16px 20px 20px' }}
      >
        {queueBody}
      </div>
    );
  }

  return (
    <section
      id={panelId}
      className="admin-section"
      style={{ marginBottom: 20, padding: 20, boxShadow: 'none' }}
      aria-labelledby="admin-moderation-queue-heading"
    >
      <div className="admin-section__heading" style={{ padding: 0, minHeight: 0, marginBottom: 14 }}>
        <div>
          <h3 id="admin-moderation-queue-heading" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 600 }}>
            {currentTab.heading}
          </h3>
          <p className="admin-api-muted" style={{ margin: '4px 0 0' }}>
            Rà soát và quyết định trạng thái hiển thị cho nội dung trong hàng chờ.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={queueLoading || submitting}
            style={{ boxShadow: 'none' }}
            onClick={() => setQueueVersion(v => v + 1)}
          >
            <RefreshCw size={15} aria-hidden="true" /> Tải lại hàng chờ
          </Button>
          {onClose && (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              disabled={submitting}
              style={{ boxShadow: 'none' }}
              onClick={onClose}
            >
              Thu gọn
            </Button>
          )}
        </div>
      </div>

      {onQueueKindChange && (
        <div
          role="group"
          aria-label="Chọn hàng chờ kiểm duyệt"
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}
        >
          {QUEUE_TABS.map(tab => (
            <Button
              key={tab.key}
              type="button"
              size="sm"
              variant={normalizedKind === tab.key ? 'primary' : 'secondary'}
              aria-pressed={normalizedKind === tab.key}
              disabled={submitting}
              style={{ boxShadow: 'none' }}
              onClick={() => handleTabSwitch(tab.key)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
      )}

      {queueBody}
    </section>
  );
}
