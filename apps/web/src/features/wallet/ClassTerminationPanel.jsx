import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { isApiMode } from '../../api/mode.js';
import { contextSnapshot, snapshotCurrent } from '../../api/session-context.js';
import {
  classTerminationError,
  confirmClassTermination,
  fetchClassTermination,
  requestClassTermination,
  respondClassTermination,
} from '../../api/termination.js';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import '../classes/class-renewal-panel.css';

const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

const formatViDateTime = value => {
  if (!value) return 'Chưa có';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Chưa có' : dateTimeFormat.format(parsed);
};

const roleLabel = value => ({
  learner: 'Học viên',
  tutor: 'Gia sư',
  admin: 'Quản trị viên',
})[value] || 'Người tham gia';

const statusMeta = termination => {
  if (!termination) return { label: 'Chưa có yêu cầu', tone: 'neutral' };
  if (termination.status === 'effective') {
    return {
      label: termination.source === 'legal' ? 'Đã chấm dứt theo quyết định pháp lý' : 'Đã chấm dứt lớp',
      tone: 'danger',
    };
  }
  if (termination.status === 'awaiting_response') {
    return { label: 'Đang chờ bên còn lại phản hồi', tone: 'warning' };
  }
  if (termination.status === 'awaiting_confirmation') {
    return { label: 'Chờ người yêu cầu xác nhận hủy', tone: 'warning' };
  }
  if (termination.status === 'expired') {
    return { label: 'Yêu cầu đã hết hiệu lực', tone: 'neutral' };
  }
  return { label: 'Đang cập nhật', tone: 'neutral' };
};

const validTerminationPayload = (payload, expectedRequestId) => {
  if (!payload || payload.requestId !== expectedRequestId) return false;
  if (payload.termination === null) return true;
  const term = payload.termination;
  return typeof term === 'object' && term !== null && typeof term.id === 'string' && typeof term.status === 'string';
};

const validRevision = value => Number.isSafeInteger(value) && value >= 1;

const boxStyle = {
  marginTop: 12,
  padding: '12px 16px',
  borderRadius: '12px',
  border: '1px solid var(--border-default-color, #e8e4dc)',
  background: 'var(--surface-warm, #faf8f6)',
};

const noticeStyle = {
  marginTop: 12,
  padding: '12px 16px',
  borderRadius: '12px',
  border: '1px solid var(--border-default-color, #e8e4dc)',
  background: 'var(--surface-card, #ffffff)',
};

const errorStyle = {
  marginTop: 12,
  padding: '12px 16px',
  borderRadius: '12px',
  border: '1px solid var(--status-danger-border, #fecaca)',
  background: 'var(--status-danger-bg, #fef2f2)',
  color: 'var(--status-error-text, #93000a)',
};

const headerRowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
};

const actionRowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 12,
  marginTop: 12,
};

const fieldStyle = {
  display: 'grid',
  gap: 8,
  marginBlock: 12,
};

const textareaStyle = {
  boxSizing: 'border-box',
  width: '100%',
  minWidth: 0,
  padding: '12px',
  borderRadius: '8px',
  border: '1px solid var(--border-strong, #cbd5e1)',
  background: 'var(--surface-card, #ffffff)',
  color: 'inherit',
  font: 'inherit',
  resize: 'vertical',
};

const detailValueStyle = {
  minWidth: 0,
  fontVariantNumeric: 'tabular-nums',
};

export default function ClassTerminationPanel({ requestId, role, onChanged }) {
  const headingId = useId();
  const bodyId = useId();
  const reasonId = useId();
  const { user } = useDemoAuth();
  const { refresh } = useDemoDomain();
  const apiMode = isApiMode();

  const [expanded, setExpanded] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');

  const [reason, setReason] = useState('');
  const [confirmRequest, setConfirmRequest] = useState(false);
  const [confirmAgree, setConfirmAgree] = useState(false);
  const [confirmUnilateral, setConfirmUnilateral] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const controllerRef = useRef(null);
  const contextGenRef = useRef(0);
  const readSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const operationRef = useRef(null);

  const resetPanelState = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    contextGenRef.current += 1;
    readSeqRef.current += 1;
    inFlightRef.current = false;
    operationRef.current = null;
    setData(null);
    setLoading(false);
    setBusy(false);
    setError(null);
    setStatusMessage('');
    setReason('');
    setConfirmRequest(false);
    setConfirmAgree(false);
    setConfirmUnilateral(false);
  }, []);

  useEffect(() => {
    resetPanelState();
    setExpanded(false);
  }, [requestId, role, user?.id, user?.context, resetPanelState]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleContextChange = () => {
      resetPanelState();
      setExpanded(false);
    };
    window.addEventListener('tnm:account-context', handleContextChange);
    window.addEventListener('tnm:context-stale', handleContextChange);
    window.addEventListener('tnm:unauthorized', handleContextChange);
    return () => {
      window.removeEventListener('tnm:account-context', handleContextChange);
      window.removeEventListener('tnm:context-stale', handleContextChange);
      window.removeEventListener('tnm:unauthorized', handleContextChange);
    };
  }, [resetPanelState]);

  useEffect(() => () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    contextGenRef.current += 1;
    readSeqRef.current += 1;
    inFlightRef.current = false;
  }, []);

  const loadTermination = useCallback(async ({ keepNotice = false, keepError = false } = {}) => {
    if (!apiMode || !requestId || !['learner', 'tutor'].includes(role)) return null;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const gen = contextGenRef.current;
    const readSeq = ++readSeqRef.current;
    const snapshot = contextSnapshot();
    const targetRequestId = requestId;

    setLoading(true);
    if (!keepError) setError(null);
    if (!keepNotice) setStatusMessage('');

    const result = await fetchClassTermination(targetRequestId, controller.signal);
    if (controller.signal.aborted || readSeq !== readSeqRef.current || gen !== contextGenRef.current) {
      return null;
    }
    if (!snapshotCurrent(snapshot)) {
      resetPanelState();
      return null;
    }

    setLoading(false);
    if (!result.ok) {
      setError({ text: classTerminationError(result), status: result.status });
      return null;
    }
    if (!validTerminationPayload(result.data, targetRequestId)) {
      setError({ text: 'Máy chủ trả về dữ liệu chấm dứt lớp không khớp với lớp đang chọn.', status: 502 });
      return null;
    }
    setData(result.data);
    setNow(Date.now());
    return result.data;
  }, [apiMode, requestId, role, resetPanelState]);

  const termination = data?.termination ?? null;
  const responseDeadlineMs = Date.parse(termination?.responseDeadlineAt || '');
  const voluntaryCutoffMs = Date.parse(termination?.voluntaryCutoffAt || '');
  const isVoluntaryActive = Boolean(
    termination &&
      termination.source === 'voluntary' &&
      ['awaiting_response', 'awaiting_confirmation'].includes(termination.status),
  );

  useEffect(() => {
    if (!isVoluntaryActive) return undefined;
    const upcoming = [
      termination.status === 'awaiting_response' ? responseDeadlineMs : NaN,
      voluntaryCutoffMs,
    ].filter(timestamp => Number.isFinite(timestamp) && timestamp > now);
    if (!upcoming.length) return undefined;
    const delay = Math.min(2147483647, Math.max(1000, Math.min(...upcoming) - Date.now()));
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [isVoluntaryActive, termination?.status, responseDeadlineMs, voluntaryCutoffMs, now]);

  if (!apiMode || !requestId || !['learner', 'tutor'].includes(role)) return null;

  const isInitiator = Boolean(
    termination &&
      termination.source === 'voluntary' &&
      termination.requestedRole === role,
  );
  const isRecipient = Boolean(
    termination &&
      termination.source === 'voluntary' &&
      ['learner', 'tutor'].includes(termination.requestedRole) &&
      termination.requestedRole !== role,
  );
  const cutoffReached = termination?.source === 'voluntary' && Number.isFinite(voluntaryCutoffMs) && now >= voluntaryCutoffMs;
  const responseWindowElapsed = termination?.source === 'voluntary' && Number.isFinite(responseDeadlineMs) && now >= responseDeadlineMs;
  const badge = statusMeta(termination);

  const handleToggle = () => {
    if (expanded) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      readSeqRef.current += 1;
      setLoading(false);
      setExpanded(false);
      return;
    }
    setExpanded(true);
    void loadTermination();
  };

  const runMutation = async (actionKey, execute, successCopy) => {
    if (inFlightRef.current) return;
    const gen = contextGenRef.current;
    const snapshot = contextSnapshot();
    const targetRequestId = requestId;
    if (!snapshotCurrent(snapshot)) {
      resetPanelState();
      return;
    }

    controllerRef.current?.abort();
    controllerRef.current = null;
    readSeqRef.current += 1;
    setLoading(false);

    if (operationRef.current?.key !== actionKey) {
      operationRef.current = { key: actionKey, id: crypto.randomUUID() };
    }

    inFlightRef.current = true;
    setBusy(true);
    setError(null);
    setStatusMessage('');

    try {
      const result = await execute(operationRef.current.id);
      if (gen !== contextGenRef.current) return;
      if (!snapshotCurrent(snapshot)) {
        resetPanelState();
        return;
      }

      if (!result.ok) {
        setError({ text: classTerminationError(result), status: result.status });
        if (result.status >= 400 && result.status < 500 && result.status !== 429) {
          operationRef.current = null;
        }
        if (result.status === 409) {
          setConfirmRequest(false);
          setConfirmAgree(false);
          setConfirmUnilateral(false);
          const synced = await loadTermination({ keepNotice: false, keepError: true });
          if (gen !== contextGenRef.current) return;
          if (!snapshotCurrent(snapshot)) {
            resetPanelState();
            return;
          }
          if (synced?.termination?.status === 'effective') {
            try {
              await refresh?.();
              if (gen !== contextGenRef.current || !snapshotCurrent(snapshot)) return;
              await onChanged?.();
            } catch {
              // Parent domain refresh errors are surfaced by the provider.
            }
          }
        }
        return;
      }

      operationRef.current = null;
      setReason('');
      setConfirmRequest(false);
      setConfirmAgree(false);
      setConfirmUnilateral(false);

      const hasValidMutationData = validTerminationPayload(result.data, targetRequestId);
      if (hasValidMutationData) {
        setData(result.data);
        setNow(Date.now());
      }
      setStatusMessage(successCopy);

      const synced = await loadTermination({ keepNotice: true });
      if (gen !== contextGenRef.current) return;
      if (!snapshotCurrent(snapshot)) {
        resetPanelState();
        return;
      }
      if (synced || hasValidMutationData) {
        try {
          await refresh?.();
          if (gen !== contextGenRef.current || !snapshotCurrent(snapshot)) return;
          await onChanged?.();
        } catch {
          // Parent domain refresh errors are surfaced by the provider.
        }
      }
    } finally {
      if (gen === contextGenRef.current) {
        inFlightRef.current = false;
        setBusy(false);
      }
    }
  };

  const handleRequestSubmit = event => {
    event.preventDefault();
    if (inFlightRef.current || !data || termination) return;
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > 2000) {
      setError({ text: 'Vui lòng nhập lý do chấm dứt lớp (từ 1 đến 2.000 ký tự).', status: 400 });
      return;
    }
    if (!confirmRequest) {
      setError({ text: 'Vui lòng xác nhận bạn đã hiểu rõ hiệu lực trước khi gửi yêu cầu.', status: 400 });
      return;
    }
    const key = JSON.stringify(['request', requestId, role, trimmed]);
    void runMutation(
      key,
      operationId => requestClassTermination(requestId, { operationId, reason: trimmed }),
      'Đã gửi yêu cầu chấm dứt lớp lên máy chủ. Bên còn lại có tối đa 24 giờ (trước mốc khóa) để phản hồi.',
    );
  };

  const handleRespond = agreed => {
    if (
      inFlightRef.current ||
      !termination ||
      !isRecipient ||
      termination.source !== 'voluntary' ||
      termination.status !== 'awaiting_response'
    ) {
      return;
    }
    if (!validRevision(termination.revision)) {
      setError({ text: 'Chưa có phiên bản trạng thái hợp lệ. Vui lòng tải lại trạng thái.', status: 409 });
      return;
    }
    if (agreed && !confirmAgree) {
      setError({ text: 'Vui lòng đánh dấu xác nhận trước khi đồng ý chấm dứt lớp.', status: 400 });
      return;
    }
    const key = JSON.stringify(['respond', requestId, role, termination.id, termination.revision, agreed]);
    void runMutation(
      key,
      operationId => respondClassTermination(requestId, {
        operationId,
        expectedRevision: termination.revision,
        agreed,
      }),
      agreed
        ? 'Đã ghi nhận đồng ý chấm dứt lớp. Việc chấm dứt lớp đã có hiệu lực trên máy chủ.'
        : 'Đã ghi nhận phản hồi không đồng ý chấm dứt lớp.',
    );
  };

  const handleConfirmUnilateral = () => {
    if (
      inFlightRef.current ||
      !termination ||
      !isInitiator ||
      termination.source !== 'voluntary' ||
      termination.status !== 'awaiting_confirmation'
    ) {
      return;
    }
    if (!validRevision(termination.revision)) {
      setError({ text: 'Chưa có phiên bản trạng thái hợp lệ. Vui lòng tải lại trạng thái.', status: 409 });
      return;
    }
    if (!confirmUnilateral) {
      setError({ text: 'Vui lòng đánh dấu xác nhận chấp nhận hậu quả trước khi chấm dứt đơn phương.', status: 400 });
      return;
    }
    const key = JSON.stringify(['confirm', requestId, role, termination.id, termination.revision]);
    void runMutation(
      key,
      operationId => confirmClassTermination(requestId, {
        operationId,
        expectedRevision: termination.revision,
      }),
      'Đã xác nhận chấm dứt lớp đơn phương trên máy chủ. Dữ liệu lớp học đã được đồng bộ lại.',
    );
  };

  return (
    <section
      className="class-renewal-panel"
      aria-labelledby={headingId}
      data-termination-panel="true"
      data-termination-status={termination?.status || 'none'}
      data-termination-revision={termination?.revision ?? ''}
    >
      <div style={headerRowStyle}>
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <h2 id={headingId} style={{ margin: 0 }}>Chấm dứt lớp trước hạn</h2>
          <p style={{ margin: '4px 0 0' }}>
            Kiểm tra trạng thái hoặc gửi yêu cầu chấm dứt tự nguyện trước giờ bắt đầu chính thức của buổi học cuối.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {expanded && data && <Badge tone={badge.tone}>{badge.label}</Badge>}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={expanded}
            aria-controls={bodyId}
            disabled={busy}
            onClick={handleToggle}
          >
            {expanded ? 'Thu gọn' : 'Mở quản lý chấm dứt lớp'}
          </Button>
        </div>
      </div>

      {expanded && (
        <div id={bodyId} style={{ marginTop: 12 }}>
          {loading && !data && <p role="status">Đang tải trạng thái chấm dứt lớp từ máy chủ…</p>}

          {error && (
            <div role="alert" style={errorStyle} data-error-status={error.status ?? ''}>
              <p style={{ margin: 0 }}>{error.text}</p>
            </div>
          )}

          {statusMessage && (
            <p role="status" style={noticeStyle}>
              {statusMessage}
            </p>
          )}

          {!data && !loading && (
            <div style={actionRowStyle}>
              <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void loadTermination()}>
                Thử tải lại trạng thái
              </Button>
            </div>
          )}

          {data && !termination && (
            <div style={boxStyle}>
              <p style={{ marginTop: 0 }}>
                <strong>Hiện chưa có yêu cầu chấm dứt lớp nào.</strong>
              </p>
              <p>
                Bạn chỉ có thể gửi yêu cầu chấm dứt tự nguyện trước giờ bắt đầu chính thức của buổi học cuối theo lịch
                cam kết và khi lớp chưa hoàn tất toàn bộ nghĩa vụ giảng dạy. Trong lúc yêu cầu chưa có hiệu lực, các
                buổi học thực tế vẫn được ghi nhận bình thường và lịch học không tự động thay đổi.
              </p>

              <form onSubmit={handleRequestSubmit}>
                <label htmlFor={reasonId} style={fieldStyle}>
                  <span>Lý do yêu cầu chấm dứt lớp *</span>
                  <textarea
                    id={reasonId}
                    rows={3}
                    required
                    minLength={1}
                    maxLength={2000}
                    disabled={busy}
                    style={textareaStyle}
                    value={reason}
                    onChange={event => setReason(event.target.value)}
                    placeholder="Nêu rõ lý do cần chấm dứt lớp trước hạn để bên còn lại xem xét"
                  />
                </label>

                <label className="class-renewal-panel__check">
                  <input
                    type="checkbox"
                    checked={confirmRequest}
                    disabled={busy}
                    onChange={event => setConfirmRequest(event.target.checked)}
                  />
                  <span>
                    Tôi hiểu bên còn lại có tối đa 24 giờ (không vượt mốc khóa hủy) để phản hồi; nếu bên còn lại đồng ý
                    trước mốc khóa, việc chấm dứt lớp sẽ có hiệu lực ngay và không thể hoàn tác.
                  </span>
                </label>

                <div style={actionRowStyle}>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={busy || !reason.trim() || !confirmRequest}
                  >
                    {busy ? 'Đang gửi yêu cầu…' : 'Gửi yêu cầu chấm dứt lớp'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy || loading}
                    onClick={() => void loadTermination()}
                  >
                    {loading ? 'Đang tải…' : 'Tải lại trạng thái'}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {data && termination && (
            <article className="class-renewal-panel__detail" style={{ marginTop: 12 }}>
              <dl>
                <dt>Trạng thái</dt>
                <dd>{badge.label}</dd>
                <dt>Hình thức</dt>
                <dd>
                  {termination.source === 'legal'
                    ? 'Thi hành quyết định pháp lý đã được xác minh'
                    : 'Chấm dứt tự nguyện'}
                </dd>
                <dt>Bên yêu cầu</dt>
                <dd>{roleLabel(termination.requestedRole)}</dd>
                <dt>Lý do</dt>
                <dd style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontWeight: 500 }}>
                  {termination.reason}
                </dd>
                <dt>Thời điểm gửi yêu cầu</dt>
                <dd style={detailValueStyle}>
                  <time dateTime={termination.requestedAt}>{formatViDateTime(termination.requestedAt)}</time>
                </dd>
                {termination.source === 'voluntary' && (
                  <>
                    <dt>Hạn phản hồi (tối đa 24 giờ)</dt>
                    <dd style={detailValueStyle}>
                      <time dateTime={termination.responseDeadlineAt}>
                        {formatViDateTime(termination.responseDeadlineAt)}
                      </time>
                    </dd>
                    <dt>Mốc khóa hủy tự nguyện</dt>
                    <dd style={detailValueStyle}>
                      <time dateTime={termination.voluntaryCutoffAt}>
                        {formatViDateTime(termination.voluntaryCutoffAt)}
                      </time>
                    </dd>
                  </>
                )}
                {(termination.respondedAt || typeof termination.agreed === 'boolean') && (
                  <>
                    <dt>Phản hồi bên còn lại</dt>
                    <dd style={detailValueStyle}>
                      {termination.agreed === true
                        ? 'Đã đồng ý chấm dứt'
                        : termination.agreed === false
                          ? 'Không đồng ý chấm dứt'
                          : 'Chưa có phản hồi'}
                      {termination.respondedAt ? ` (${formatViDateTime(termination.respondedAt)})` : ''}
                    </dd>
                  </>
                )}
                {termination.terminationEffectiveAt && (
                  <>
                    <dt>Thời điểm có hiệu lực</dt>
                    <dd style={detailValueStyle}>
                      <time dateTime={termination.terminationEffectiveAt}>
                        {formatViDateTime(termination.terminationEffectiveAt)}
                      </time>
                    </dd>
                  </>
                )}
                {Array.isArray(termination.evidenceRefs) && termination.evidenceRefs.length > 0 && (
                  <>
                    <dt>Chứng từ đính kèm</dt>
                    <dd style={detailValueStyle}>{termination.evidenceRefs.length} tệp đã liên kết</dd>
                  </>
                )}
              </dl>

              {termination.status === 'awaiting_response' && isRecipient && (
                <div style={boxStyle}>
                  <h3 style={{ marginTop: 0 }}>Phản hồi yêu cầu chấm dứt lớp</h3>
                  {cutoffReached && (
                    <p>
                      Mốc khóa hủy tự nguyện có thể đã đến theo giờ thiết bị; máy chủ sẽ kiểm tra thời điểm chính thức
                      khi xử lý. Bạn có thể bấm <strong>Tải lại trạng thái</strong> để cập nhật từ máy chủ.
                    </p>
                  )}
                  {!cutoffReached && responseWindowElapsed && (
                    <p>
                      Thời hạn phản hồi 24 giờ có thể đã qua theo giờ thiết bị; máy chủ sẽ kiểm tra thời điểm chính thức
                      khi xử lý. Bạn có thể bấm <strong>Tải lại trạng thái</strong> để cập nhật từ máy chủ.
                    </p>
                  )}
                  <p>
                    <strong>Lưu ý quan trọng:</strong> Nếu bạn <strong>đồng ý</strong> trước mốc khóa{' '}
                    <strong>{formatViDateTime(termination.voluntaryCutoffAt)}</strong>, việc chấm dứt lớp sẽ có hiệu
                    lực ngay khi máy chủ ghi nhận và <strong>không thể hoàn tác</strong>. Nếu bạn{' '}
                    <strong>không đồng ý</strong> (hoặc không phản hồi trong 24 giờ), lớp sẽ không tự động chấm dứt;
                    bên yêu cầu chỉ có thể tự xác nhận hủy đơn phương trước mốc khóa và chịu hậu quả theo chính sách.
                  </p>
                  <label className="class-renewal-panel__check">
                    <input
                      type="checkbox"
                      checked={confirmAgree}
                      disabled={busy}
                      onChange={event => setConfirmAgree(event.target.checked)}
                    />
                    <span>
                      Tôi hiểu việc đồng ý chấm dứt lớp có hiệu lực ngay lập tức và không thể hoàn tác.
                    </span>
                  </label>
                  <div style={actionRowStyle}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || !confirmAgree}
                      onClick={() => handleRespond(true)}
                    >
                      {busy ? 'Đang xử lý…' : 'Đồng ý chấm dứt lớp'}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleRespond(false)}
                    >
                      {busy ? 'Đang xử lý…' : 'Không đồng ý chấm dứt'}
                    </Button>
                  </div>
                </div>
              )}

              {termination.status === 'awaiting_response' && isInitiator && (
                <div style={boxStyle}>
                  <p style={{ margin: 0 }}>
                    Bạn đã gửi yêu cầu chấm dứt lớp và đang chờ bên còn lại phản hồi trước{' '}
                    <strong>{formatViDateTime(termination.responseDeadlineAt)}</strong>. Trong khi yêu cầu chưa có hiệu
                    lực, các buổi học thực tế vẫn được ghi nhận và lịch học không tự động thay đổi.
                  </p>
                  {responseWindowElapsed && !cutoffReached && (
                    <p style={{ margin: '8px 0 0' }}>
                      Thời hạn phản hồi 24 giờ đã qua. Bấm <strong>Tải lại trạng thái</strong> để kiểm tra bước xác
                      nhận hủy đơn phương từ máy chủ.
                    </p>
                  )}
                  {cutoffReached && (
                    <p style={{ margin: '8px 0 0' }}>
                      Mốc khóa hủy tự nguyện đã đến. Bấm <strong>Tải lại trạng thái</strong> để cập nhật kết quả hết
                      hiệu lực từ máy chủ.
                    </p>
                  )}
                </div>
              )}

              {termination.status === 'awaiting_confirmation' && isInitiator && (
                <div style={boxStyle}>
                  <h3 style={{ marginTop: 0 }}>Xác nhận chấm dứt lớp đơn phương</h3>
                  {cutoffReached && (
                    <p>
                      Mốc khóa hủy tự nguyện có thể đã đến theo giờ thiết bị; máy chủ sẽ kiểm tra thời điểm chính thức
                      khi xử lý. Bạn có thể bấm <strong>Tải lại trạng thái</strong> để cập nhật từ máy chủ.
                    </p>
                  )}
                  <p>
                    Bên còn lại đã không đồng ý hoặc quá 24 giờ không phản hồi. Yêu cầu{' '}
                    <strong>không tự động hủy lớp</strong>. Nếu bạn xác nhận chấm dứt đơn phương trước mốc khóa{' '}
                    <strong>{formatViDateTime(termination.voluntaryCutoffAt)}</strong>, việc chấm dứt sẽ có hiệu lực
                    ngay, <strong>không thể hoàn tác</strong> và áp dụng hệ quả hủy ngang đơn phương theo chính sách
                    hiện hành. Nếu không xác nhận trước mốc khóa, yêu cầu sẽ hết hiệu lực mà không phát sinh vi phạm
                    hủy ngang.
                  </p>
                  <label className="class-renewal-panel__check">
                    <input
                      type="checkbox"
                      checked={confirmUnilateral}
                      disabled={busy}
                      onChange={event => setConfirmUnilateral(event.target.checked)}
                    />
                    <span>
                      Tôi hiểu thao tác chấm dứt lớp đơn phương là không thể hoàn tác và chấp nhận hệ quả theo chính
                      sách hiện hành.
                    </span>
                  </label>
                  <div style={actionRowStyle}>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || !confirmUnilateral}
                      onClick={handleConfirmUnilateral}
                    >
                      {busy ? 'Đang xác nhận…' : 'Xác nhận chấm dứt lớp đơn phương'}
                    </Button>
                  </div>
                </div>
              )}

              {termination.status === 'awaiting_confirmation' && isRecipient && (
                <div style={boxStyle}>
                  <p style={{ margin: 0 }}>
                    Yêu cầu chưa được đồng thuận và lớp <strong>không tự động chấm dứt</strong>. Chỉ bên yêu cầu mới có
                    thể xác nhận hủy đơn phương trước mốc khóa{' '}
                    <strong>{formatViDateTime(termination.voluntaryCutoffAt)}</strong>. Khi yêu cầu chưa có hiệu lực, các
                    buổi học thực tế vẫn được ghi nhận bình thường.
                  </p>
                </div>
              )}

              {termination.status === 'effective' && (
                <div style={boxStyle}>
                  <p style={{ margin: 0 }}>
                    {termination.source === 'legal'
                      ? 'Lớp học đã chấm dứt theo quyết định pháp lý đã được xác minh trên hệ thống.'
                      : termination.agreed === true
                        ? 'Hai bên đã đồng thuận chấm dứt lớp trước mốc khóa. Việc chấm dứt đã có hiệu lực.'
                        : `Việc chấm dứt lớp đơn phương do ${roleLabel(termination.requestedRole).toLowerCase()} xác nhận đã có hiệu lực.`}
                  </p>
                </div>
              )}

              {termination.status === 'expired' && (
                <div style={boxStyle}>
                  <p style={{ margin: 0 }}>
                    Yêu cầu chấm dứt tự nguyện đã hết hiệu lực do đã đến giờ bắt đầu buổi học cuối của lịch cam kết. Yêu
                    cầu hết hiệu lực không phát sinh phạt hay vi phạm hủy ngang và không loại lớp khỏi xếp hạng. Buổi học
                    cuối, xác nhận hoàn thành và quyết toán tiếp tục bình thường.
                  </p>
                </div>
              )}

              <div style={actionRowStyle}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy || loading}
                  onClick={() => void loadTermination()}
                >
                  {loading ? 'Đang tải…' : 'Tải lại trạng thái'}
                </Button>
              </div>
            </article>
          )}

          <p style={{ margin: '12px 0 0', fontSize: '0.88rem' }}>
            Nếu cần xét lý do hoặc có bất đồng, bạn có thể gửi khiếu nại kèm chứng từ rõ ràng tại{' '}
            <Link to="/appeals">Hỗ trợ &amp; Kháng cáo</Link> hoặc xem điều khoản liên quan tại{' '}
            <Link to="/policies">Trung tâm Chính sách</Link>.
          </p>
        </div>
      )}
    </section>
  );
}
