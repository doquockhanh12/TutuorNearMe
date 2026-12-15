import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client.js';
import { isApiMode } from '../../api/mode.js';
import { contextSnapshot, snapshotCurrent } from '../../api/session-context.js';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';

const WITHDRAWAL_LEAD_MS = 24 * 60 * 60 * 1000;
const REASON_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_WITHDRAWALS_PER_WINDOW = 3;

const REASON_OPTIONS = [
  { value: 'other', label: 'Lý do khác' },
  { value: 'illness', label: 'Sức khỏe hoặc ốm đột xuất' },
  { value: 'family_emergency', label: 'Việc gia đình đột xuất' },
  { value: 'schedule_conflict', label: 'Trùng lịch học hoặc công việc' },
  { value: 'exam_school', label: 'Lịch thi hoặc hoạt động tại trường' },
  { value: 'transport_issue', label: 'Sự cố di chuyển hoặc thời tiết' },
];

const REASON_LABELS = Object.fromEntries(REASON_OPTIONS.map(item => [item.value, item.label]));

const dateTimeFormat = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

function formatViDateTime(value) {
  if (!value) return '';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '' : dateTimeFormat.format(parsed);
}

function roleLabel(value) {
  if (value === 'learner') return 'Học viên';
  if (value === 'tutor') return 'Gia sư';
  return 'Người tham gia';
}

function reasonLabel(code) {
  return Object.hasOwn(REASON_LABELS, code) ? REASON_LABELS[code] : 'Lý do khác';
}

function validRevision(value) {
  return Number.isInteger(value) && value >= 1 && value <= 2147483647;
}

function validAbsencePayload(payload, expectedLessonId) {
  if (!payload || typeof payload !== 'object') return false;
  if (payload.lessonId !== expectedLessonId) return false;
  if (typeof payload.lessonStatus !== 'string') return false;
  if (!['none', 'pending', 'cancelled'].includes(payload.cancellationStatus)) return false;
  if (!Array.isArray(payload.notices)) return false;
  return payload.notices.every(
    item => item && typeof item === 'object'
      && typeof item.noticeId === 'string'
      && ['learner', 'tutor'].includes(item.actorRole)
      && ['reported', 'withdrawn'].includes(item.status)
      && validRevision(item.revision),
  );
}

function lessonCancellationBadge(state) {
  if (!state) return null;
  if (state.lessonStatus === 'cancelled' || state.cancellationStatus === 'cancelled') {
    return { label: 'Buổi học đã hủy', tone: 'danger' };
  }
  if (state.cancellationStatus === 'pending') {
    return { label: 'Đang chờ hủy buổi', tone: 'warning' };
  }
  if (state.lessonStatus === 'completed') {
    return { label: 'Buổi học đã hoàn tất', tone: 'success' };
  }
  return { label: 'Đang theo lịch', tone: 'info' };
}

function absenceErrorMessage(result, fallback) {
  if (!result) return fallback;
  const code = result.code || result.data?.code;
  const byCode = {
    AUTH_ACCOUNT_CONTEXT_CHANGED: 'Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang trước khi tiếp tục.',
    RATE_LIMITED: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lúc rồi thử lại.',
    NETWORK_ERROR: 'Không kết nối được máy chủ. Dữ liệu đang nhập vẫn được giữ để bạn thử lại an toàn.',
    ABSENCE_REPORT_WINDOW_CLOSED: 'Đã qua giờ kết thúc buổi học nên không thể gửi báo vắng mới. Nếu đủ điều kiện, bạn có thể gửi khiếu nại kèm minh chứng tại Hỗ trợ & Kháng cáo.',
    ABSENCE_RESPONSE_WINDOW_CLOSED: 'Đã hết hạn phản hồi báo vắng tại giờ bắt đầu buổi học.',
    ABSENCE_WITHDRAWAL_WINDOW_CLOSED: 'Đã qua mốc thu hồi (24 giờ trước giờ bắt đầu buổi học) nên không thể thu hồi báo vắng này.',
    ABSENCE_NOTICE_CONFLICT: 'Trạng thái hoặc phiên bản báo vắng đã thay đổi trên máy chủ. Đã tải lại dữ liệu mới nhất.',
    LESSON_CANCELLED: 'Buổi học đã bị hủy nên không còn tiếp nhận thao tác báo vắng này.',
    LESSON_NOT_PENDING_CANCELLATION: 'Chỉ có thể thu hồi báo vắng khi buổi học đang ở trạng thái chờ hủy.',
    ABSENCE_WITHDRAWAL_LIMIT_REACHED: 'Tài khoản của bạn đã dùng hết 3 lần thu hồi báo vắng thành công trong cửa sổ 1 tháng lịch hiện tại.',
    ABSENCE_NOTICES_UNAVAILABLE: 'Dịch vụ báo vắng tạm thời chưa sẵn sàng. Vui lòng thử lại sau.',
  };
  if (code && Object.hasOwn(byCode, code)) return byCode[code];
  if (result.status === 0) return byCode.NETWORK_ERROR;
  if (result.status === 429) return byCode.RATE_LIMITED;
  if (result.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (result.status === 403) return 'Tài khoản hiện tại không có quyền xem hoặc thao tác báo vắng cho buổi học này.';
  if (result.status === 404) return 'Không tìm thấy buổi học hoặc báo vắng thuộc tài khoản của bạn.';
  if (result.status === 400) return 'Thông tin báo vắng chưa hợp lệ. Vui lòng kiểm tra lại và thử lại.';
  if (result.status === 409) return 'Trạng thái báo vắng hoặc buổi học đã thay đổi trên máy chủ. Đã tải lại dữ liệu mới nhất.';
  return fallback;
}

const panelStyle = {
  marginTop: 16,
  padding: 16,
  borderRadius: 12,
  border: '1px solid var(--border-default-color, #e2e8f0)',
  background: 'var(--surface-card, #ffffff)',
  minWidth: 0,
  boxSizing: 'border-box',
};

const headerStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
};

const cardStyle = {
  marginTop: 12,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--border-default-color, #e2e8f0)',
  background: 'var(--surface-warm, #fff9f5)',
  minWidth: 0,
  boxSizing: 'border-box',
};

const confirmBoxStyle = {
  marginTop: 12,
  padding: 12,
  borderRadius: 8,
  border: '1px solid #fde68a',
  background: '#fffbeb',
  color: '#78350f',
};

const errorStyle = {
  marginTop: 12,
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid #fecaca',
  background: '#fef2f2',
  color: '#991b1b',
};

const statusStyle = {
  marginTop: 12,
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid #bbf7d0',
  background: '#f0fdf4',
  color: '#166534',
};

const metaListStyle = {
  display: 'grid',
  gridTemplateColumns: 'minmax(128px, max-content) minmax(0, 1fr)',
  gap: '4px 12px',
  margin: '8px 0 0',
};

const ddStyle = {
  margin: 0,
  minWidth: 0,
  overflowWrap: 'anywhere',
  fontVariantNumeric: 'tabular-nums',
};

const fieldStyle = {
  display: 'grid',
  gap: 4,
  marginTop: 12,
};

const controlStyle = {
  width: '100%',
  minWidth: 0,
  maxWidth: '100%',
  boxSizing: 'border-box',
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid var(--border-strong, #cbd5e1)',
  background: 'var(--surface-card, #ffffff)',
  color: 'inherit',
  font: 'inherit',
};

const checkboxLabelStyle = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  marginTop: 12,
  cursor: 'pointer',
};

const checkboxStyle = {
  width: 16,
  minWidth: 16,
  maxWidth: 16,
  height: 16,
  minHeight: 16,
  marginTop: 2,
  flex: '0 0 16px',
};

const actionRowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 8,
  marginTop: 12,
};

export default function LessonAbsenceNoticePanel({
  lessonId,
  role,
  startsAt,
  endsAt,
  lessonStatus,
  refreshKey = 0,
  onChanged,
}) {
  const reportFormId = useId();
  const reasonSelectId = useId();
  const noteInputId = useId();
  const { user } = useDemoAuth();
  const { refresh } = useDemoDomain();
  const apiMode = isApiMode();

  const resolvedRole = role || user?.role || null;
  const validRole = resolvedRole === 'learner' || resolvedRole === 'tutor';
  const actorMatches = validRole && (!user?.role || user.role === resolvedRole);
  const scopeKey = `${lessonId || ''}:${resolvedRole || ''}:${user?.id || ''}:${user?.context || ''}`;
  const path = lessonId ? `/api/lessons/${encodeURIComponent(lessonId)}/absence-notices` : '';

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [lastWithdrawal, setLastWithdrawal] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [reasonCode, setReasonCode] = useState('other');
  const [note, setNote] = useState('');
  const [confirmLateReport, setConfirmLateReport] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const controllerRef = useRef(null);
  const seqRef = useRef(0);
  const inFlightRef = useRef(false);
  const operationRef = useRef(null);
  const loadedScopeRef = useRef('');
  const cutoffReloadedRef = useRef('');
  const confirmBoxRef = useRef(null);
  const lastTriggerRef = useRef(null);

  const resetPanelState = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    seqRef.current += 1;
    inFlightRef.current = false;
    operationRef.current = null;
    cutoffReloadedRef.current = '';
    setState(null);
    setLoading(false);
    setBusyAction('');
    setError(null);
    setStatusMessage('');
    setLastWithdrawal(null);
    setExpanded(false);
    setReasonCode('other');
    setNote('');
    setConfirmLateReport(false);
    setPendingConfirm(null);
  }, []);

  const loadNotices = useCallback(async ({ keepNotice = false, keepError = false } = {}) => {
    if (!apiMode || !lessonId || !actorMatches) return null;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const seq = ++seqRef.current;
    const snapshot = contextSnapshot();

    setLoading(true);
    if (!keepError) setError(null);
    if (!keepNotice) setStatusMessage('');

    const result = await apiClient(path, { signal: controller.signal, cache: 'no-store' });
    if (controller.signal.aborted || seq !== seqRef.current || !snapshotCurrent(snapshot)) {
      return null;
    }

    setLoading(false);
    if (!result.ok) {
      setError({
        text: absenceErrorMessage(result, 'Không tải được trạng thái báo vắng.'),
        status: result.status,
        code: result.code || result.data?.code || '',
      });
      return null;
    }
    if (!validAbsencePayload(result.data, lessonId)) {
      setError({
        text: 'Máy chủ trả về dữ liệu báo vắng không khớp với buổi học đang chọn.',
        status: 502,
        code: 'INVALID_RESPONSE',
      });
      return null;
    }
    setState(result.data);
    setPendingConfirm(prev => {
      if (!prev) return null;
      const target = result.data.notices.find(item => item.noticeId === prev.noticeId);
      if (!target || target.status !== 'reported') return null;
      if (prev.type === 'withdraw' && result.data.cancellationStatus !== 'pending') return null;
      if (prev.type === 'respond' && target.response !== null) return null;
      return prev;
    });
    setNow(Date.now());
    return result.data;
  }, [apiMode, lessonId, actorMatches, path]);

  useEffect(() => {
    if (!apiMode || !lessonId || !actorMatches) {
      loadedScopeRef.current = '';
      resetPanelState();
      return;
    }
    if (loadedScopeRef.current !== scopeKey) {
      loadedScopeRef.current = scopeKey;
      resetPanelState();
      void loadNotices();
      return;
    }
    void loadNotices({ keepNotice: true, keepError: false });
  }, [apiMode, lessonId, actorMatches, scopeKey, refreshKey, lessonStatus, resetPanelState, loadNotices]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleSessionChange = () => {
      loadedScopeRef.current = '';
      resetPanelState();
    };
    window.addEventListener('tnm:account-context', handleSessionChange);
    window.addEventListener('tnm:context-stale', handleSessionChange);
    window.addEventListener('tnm:unauthorized', handleSessionChange);
    return () => {
      window.removeEventListener('tnm:account-context', handleSessionChange);
      window.removeEventListener('tnm:context-stale', handleSessionChange);
      window.removeEventListener('tnm:unauthorized', handleSessionChange);
    };
  }, [resetPanelState]);

  useEffect(() => () => {
    controllerRef.current?.abort();
  }, []);

  const startsAtMs = Date.parse(startsAt || '');
  const endsAtMs = Date.parse(endsAt || '');
  const withdrawalDeadlineMs = Number.isFinite(startsAtMs) ? startsAtMs - WITHDRAWAL_LEAD_MS : NaN;
  const withdrawalDeadlineIso = Number.isFinite(withdrawalDeadlineMs) ? new Date(withdrawalDeadlineMs).toISOString() : '';

  useEffect(() => {
    const boundaries = [withdrawalDeadlineMs, startsAtMs, endsAtMs].filter(
      timestamp => Number.isFinite(timestamp) && timestamp > now,
    );
    if (!boundaries.length) return undefined;
    const delay = Math.min(2147483647, Math.max(1000, Math.min(...boundaries) - Date.now()));
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [withdrawalDeadlineMs, startsAtMs, endsAtMs, now]);

  useEffect(() => {
    if (!state || state.cancellationStatus !== 'pending') return;
    if (!Number.isFinite(withdrawalDeadlineMs) || now <= withdrawalDeadlineMs) return;
    const marker = `${lessonId}:${withdrawalDeadlineMs}`;
    if (cutoffReloadedRef.current === marker) return;
    cutoffReloadedRef.current = marker;
    void loadNotices({ keepNotice: true });
  }, [state, withdrawalDeadlineMs, now, lessonId, loadNotices]);

  useEffect(() => {
    if (pendingConfirm) {
      confirmBoxRef.current?.focus();
    }
  }, [pendingConfirm]);

  if (!apiMode || !lessonId || !actorMatches) return null;

  const busy = Boolean(busyAction);
  const isLessonCancelled = Boolean(
    state && (state.lessonStatus === 'cancelled' || state.cancellationStatus === 'cancelled'),
  );
  const isLessonPendingCancel = Boolean(state && state.cancellationStatus === 'pending' && !isLessonCancelled);
  const reportWindowOpen = Number.isFinite(endsAtMs) && now <= endsAtMs;
  const reportWindowClosed = Number.isFinite(endsAtMs) && now > endsAtMs;
  const withdrawalWindowOpen = Number.isFinite(withdrawalDeadlineMs) && now <= withdrawalDeadlineMs;
  const isLateReport = Number.isFinite(withdrawalDeadlineMs) && now > withdrawalDeadlineMs;
  const responseWindowOpen = Number.isFinite(startsAtMs) && now <= startsAtMs;
  const responseWindowClosed = Number.isFinite(startsAtMs) && now > startsAtMs;

  const hasOwnActiveNotice = Boolean(
    state?.notices.some(item => item.actorRole === resolvedRole && item.status === 'reported'),
  );

  const canReport = Boolean(
    state
    && ['scheduled', 'in_progress'].includes(state.lessonStatus)
    && !isLessonCancelled
    && reportWindowOpen
    && !hasOwnActiveNotice,
  );

  const canWithdrawNotice = notice => Boolean(
    state
    && notice.actorRole === resolvedRole
    && notice.status === 'reported'
    && notice.isTimely === true
    && isLessonPendingCancel
    && ['scheduled', 'in_progress'].includes(state.lessonStatus)
    && withdrawalWindowOpen
    && validRevision(notice.revision),
  );

  const canRespondNotice = notice => Boolean(
    state
    && notice.actorRole !== resolvedRole
    && notice.status === 'reported'
    && notice.response === null
    && ['scheduled', 'in_progress', 'cancelled'].includes(state.lessonStatus)
    && responseWindowOpen
    && validRevision(notice.revision),
  );

  const dismissPendingConfirm = () => {
    setPendingConfirm(null);
    lastTriggerRef.current?.focus?.();
  };

  const runMutation = async ({ action, actionKey, endpoint, buildBody, buildSuccess }) => {
    if (inFlightRef.current) return;
    const seq = seqRef.current;
    const snapshot = contextSnapshot();
    if (operationRef.current?.key !== actionKey) {
      operationRef.current = { key: actionKey, id: crypto.randomUUID() };
    }

    inFlightRef.current = true;
    setBusyAction(action);
    setError(null);
    setStatusMessage('');

    try {
      const result = await apiClient(endpoint, {
        method: 'POST',
        body: buildBody(operationRef.current.id),
      });
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;

      if (!result.ok) {
        const definiteClientReject = result.status >= 400 && result.status < 500 && result.status !== 429;
        if (definiteClientReject) operationRef.current = null;
        setError({
          text: absenceErrorMessage(result, 'Chưa thực hiện được thao tác báo vắng.'),
          status: result.status,
          code: result.code || result.data?.code || '',
        });
        if (result.status === 409) {
          setPendingConfirm(null);
          setConfirmLateReport(false);
          await loadNotices({ keepNotice: false, keepError: true });
          if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
          await refresh?.();
          await onChanged?.();
        }
        return;
      }

      if (!validAbsencePayload(result.data, lessonId)) {
        setError({
          text: 'Máy chủ trả về trạng thái báo vắng không hợp lệ. Vui lòng tải lại trạng thái.',
          status: 502,
          code: 'INVALID_RESPONSE',
        });
        return;
      }

      operationRef.current = null;
      setState(result.data);
      setNow(Date.now());
      if (action === 'withdraw' && result.data.withdrawal) {
        setLastWithdrawal(result.data.withdrawal);
      }
      if (action === 'report') {
        setExpanded(false);
        setNote('');
        setReasonCode('other');
        setConfirmLateReport(false);
      }
      setPendingConfirm(null);
      setStatusMessage(buildSuccess(result.data));

      if (!onChanged) {
        await loadNotices({ keepNotice: true });
        if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
      }
      await refresh?.();
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
      await onChanged?.();
    } finally {
      inFlightRef.current = false;
      if (seq === seqRef.current) setBusyAction('');
    }
  };

  const handleReportSubmit = event => {
    event.preventDefault();
    if (!canReport || busy) return;
    const submitNow = Date.now();
    if (!Number.isFinite(endsAtMs) || submitNow > endsAtMs) {
      setNow(submitNow);
      setError({
        text: 'Đã qua giờ kết thúc buổi học nên không thể gửi báo vắng mới.',
        status: 409,
        code: 'ABSENCE_REPORT_WINDOW_CLOSED',
      });
      return;
    }
    if (!REASON_CODE_PATTERN.test(reasonCode)) {
      setError({ text: 'Vui lòng chọn phân loại lý do báo vắng hợp lệ.', status: 400, code: 'INVALID_REASON_CODE' });
      return;
    }
    const trimmedNote = note.trim();
    if (trimmedNote.length > 2000) {
      setError({ text: 'Ghi chú báo vắng tối đa 2.000 ký tự.', status: 400, code: 'NOTE_TOO_LONG' });
      return;
    }
    const lateAtSubmit = Number.isFinite(withdrawalDeadlineMs) && submitNow > withdrawalDeadlineMs;
    if (lateAtSubmit && !confirmLateReport) {
      setNow(submitNow);
      setError({
        text: 'Vui lòng xác nhận bạn hiểu việc gửi báo vắng sau mốc thu hồi sẽ hủy ngay buổi học này.',
        status: 400,
        code: 'CONFIRMATION_REQUIRED',
      });
      return;
    }
    const key = JSON.stringify(['report', lessonId, resolvedRole, reasonCode, trimmedNote]);
    void runMutation({
      action: 'report',
      actionKey: key,
      endpoint: path,
      buildBody: operationId => ({
        operationId,
        reasonCode,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      }),
      buildSuccess: next => (
        next.cancellationStatus === 'cancelled' || next.lessonStatus === 'cancelled'
          ? 'Đã gửi báo vắng sau mốc thu hồi. Buổi học đã được hủy ngay và không thể thu hồi hay khôi phục.'
          : 'Đã gửi báo vắng đúng hạn. Buổi học chuyển sang chờ hủy và giữ lịch của hai bên cho tới mốc thu hồi.'
      ),
    });
  };

  const handleConfirmRespond = (notice, agreed) => {
    if (!canRespondNotice(notice) || busy) return;
    const submitNow = Date.now();
    if (!Number.isFinite(startsAtMs) || submitNow > startsAtMs) {
      setNow(submitNow);
      setPendingConfirm(null);
      setError({
        text: 'Đã hết hạn phản hồi báo vắng tại giờ bắt đầu buổi học.',
        status: 409,
        code: 'ABSENCE_RESPONSE_WINDOW_CLOSED',
      });
      void loadNotices({ keepNotice: false, keepError: true });
      return;
    }
    const key = JSON.stringify(['respond', lessonId, resolvedRole, notice.noticeId, notice.revision, agreed]);
    void runMutation({
      action: 'respond',
      actionKey: key,
      endpoint: `${path}/${encodeURIComponent(notice.noticeId)}/respond`,
      buildBody: operationId => ({
        operationId,
        expectedRevision: notice.revision,
        agreed,
      }),
      buildSuccess: next => {
        if (agreed && (next.cancellationStatus === 'cancelled' || next.lessonStatus === 'cancelled')) {
          return isLessonCancelled
            ? 'Đã ghi nhận phản hồi đồng ý trên báo vắng hiện có để làm căn cứ xét trách nhiệm.'
            : 'Đã đồng ý nghỉ. Buổi học đã được hủy ngay trên máy chủ.';
        }
        if (agreed) return 'Đã ghi nhận phản hồi đồng ý cho báo vắng.';
        return next.cancellationStatus === 'pending'
          ? 'Đã ghi nhận phản hồi không đồng ý. Buổi học tiếp tục chờ hủy tới mốc thu hồi nếu báo vắng vẫn còn hiệu lực.'
          : 'Đã ghi nhận phản hồi không đồng ý trên báo vắng hiện có.';
      },
    });
  };

  const handleConfirmWithdraw = notice => {
    if (!canWithdrawNotice(notice) || busy) return;
    const submitNow = Date.now();
    if (!Number.isFinite(withdrawalDeadlineMs) || submitNow > withdrawalDeadlineMs) {
      setNow(submitNow);
      setPendingConfirm(null);
      setError({
        text: 'Đã qua mốc thu hồi (24 giờ trước giờ bắt đầu buổi học) nên không thể thu hồi báo vắng này.',
        status: 409,
        code: 'ABSENCE_WITHDRAWAL_WINDOW_CLOSED',
      });
      void loadNotices({ keepNotice: false, keepError: true });
      return;
    }
    const key = JSON.stringify(['withdraw', lessonId, resolvedRole, notice.noticeId, notice.revision]);
    void runMutation({
      action: 'withdraw',
      actionKey: key,
      endpoint: `${path}/${encodeURIComponent(notice.noticeId)}/withdraw`,
      buildBody: operationId => ({
        operationId,
        expectedRevision: notice.revision,
      }),
      buildSuccess: next => {
        const quota = next.withdrawal?.quota;
        const quotaText = quota
          ? ` Hạn mức thu hồi trong cửa sổ hiện tại: ${quota.withdrawals}/${MAX_WITHDRAWALS_PER_WINDOW} lần (đến ${formatViDateTime(quota.windowEndsAt)}).`
          : '';
        if (next.cancellationStatus === 'none') {
          return `Đã thu hồi báo vắng. Buổi học tiếp tục theo lịch đã giữ.${quotaText}`;
        }
        return `Đã thu hồi báo vắng của bạn. Buổi học vẫn đang chờ hủy do còn căn cứ hủy hoặc báo vắng khác.${quotaText}`;
      },
    });
  };

  const statusBadge = lessonCancellationBadge(state);
  const orderedNotices = state ? [...state.notices] : [];

  return (
    <section
      aria-label="Báo vắng buổi học"
      style={panelStyle}
      data-absence-panel="true"
      data-absence-role={resolvedRole}
      data-absence-lesson-status={state?.lessonStatus || ''}
      data-absence-cancellation-status={state?.cancellationStatus || ''}
    >
      <div style={headerStyle}>
        <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 600, lineHeight: 1.4 }}>Báo vắng buổi học</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          {statusBadge && <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy || loading}
            onClick={() => void loadNotices()}
          >
            {loading ? 'Đang tải…' : 'Tải lại trạng thái'}
          </Button>
        </div>
      </div>

      <p style={{ margin: '8px 0 0', fontSize: '0.92rem' }}>
        Thao tác tại mục này chỉ áp dụng cho riêng buổi học đang chọn.
        {withdrawalDeadlineIso && (
          <>
            {' '}Mốc thu hồi là <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{formatViDateTime(withdrawalDeadlineIso)}</strong> (24 giờ trước giờ bắt đầu).
          </>
        )}
      </p>

      {loading && !state && <p role="status" style={{ marginTop: 12 }}>Đang tải trạng thái báo vắng từ máy chủ…</p>}

      {error && (
        <div
          role="alert"
          style={errorStyle}
          data-error-status={error.status ?? ''}
          data-error-code={error.code || ''}
        >
          <p style={{ margin: 0 }}>{error.text}</p>
        </div>
      )}

      {statusMessage && (
        <div role="status" style={statusStyle}>
          <p style={{ margin: 0 }}>{statusMessage}</p>
        </div>
      )}

      {lastWithdrawal?.quota && (
        <div style={cardStyle} data-withdrawal-quota="true">
          <p style={{ margin: 0, fontWeight: 600 }}>Thông tin hạn mức thu hồi gần nhất</p>
          <dl style={metaListStyle}>
            <dt>Số lần đã dùng</dt>
            <dd style={ddStyle}>{lastWithdrawal.quota.withdrawals}/{MAX_WITHDRAWALS_PER_WINDOW} lần trong 1 tháng lịch</dd>
            <dt>Mở cửa sổ</dt>
            <dd style={ddStyle}>
              <time dateTime={lastWithdrawal.quota.windowOpenedAt}>
                {formatViDateTime(lastWithdrawal.quota.windowOpenedAt)}
              </time>
            </dd>
            <dt>Kết thúc cửa sổ</dt>
            <dd style={ddStyle}>
              <time dateTime={lastWithdrawal.quota.windowEndsAt}>
                {formatViDateTime(lastWithdrawal.quota.windowEndsAt)}
              </time>
            </dd>
          </dl>
        </div>
      )}

      {state && orderedNotices.length === 0 && (
        <p style={{ margin: '12px 0 0', fontSize: '0.92rem' }}>
          Chưa có thông báo báo vắng nào cho buổi học này.
        </p>
      )}

      {orderedNotices.map(item => {
        const isOwner = item.actorRole === resolvedRole;
        const canWithdraw = canWithdrawNotice(item);
        const canRespond = canRespondNotice(item);
        const isConfirmingThis = pendingConfirm?.noticeId === item.noticeId;
        const noticeStatusText = item.status === 'withdrawn' ? 'Đã rút' : 'Đã gửi';

        return (
          <article
            key={item.noticeId}
            style={cardStyle}
            data-notice-id={item.noticeId}
            data-notice-role={item.actorRole}
            data-notice-status={item.status}
            data-notice-revision={item.revision}
          >
            <div style={headerStyle}>
              <p style={{ margin: 0, fontWeight: 600 }}>
                Báo vắng: {noticeStatusText}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <Badge tone="neutral">{roleLabel(item.actorRole)}{isOwner ? ' (Bạn)' : ''}</Badge>
                <Badge tone={item.status === 'withdrawn' ? 'neutral' : item.isTimely ? 'warning' : 'danger'}>
                  {item.status === 'withdrawn' ? 'Đã thu hồi' : item.isTimely ? 'Báo đúng hạn' : 'Báo sau mốc thu hồi'}
                </Badge>
              </div>
            </div>

            <dl style={metaListStyle}>
              <dt>Phân loại lý do</dt>
              <dd style={ddStyle}>{reasonLabel(item.reasonCode)}</dd>
              {item.note && (
                <>
                  <dt>Chi tiết lý do</dt>
                  <dd style={{ ...ddStyle, whiteSpace: 'pre-wrap' }}>{item.note}</dd>
                </>
              )}
              <dt>Thời điểm máy chủ ghi nhận</dt>
              <dd style={ddStyle}>
                <time dateTime={item.serverReportedAt}>{formatViDateTime(item.serverReportedAt)}</time>
              </dd>
              <dt>Phản hồi bên còn lại</dt>
              <dd style={ddStyle}>
                {item.response ? (
                  <>
                    {item.response.agreed ? 'Đồng ý nghỉ' : 'Không đồng ý'}
                    {item.response.respondedAt ? ` (${formatViDateTime(item.response.respondedAt)})` : ''}
                  </>
                ) : item.status === 'withdrawn' ? (
                  'Không cần phản hồi (đã thu hồi)'
                ) : responseWindowClosed ? (
                  'Hết hạn phản hồi (tính là không đồng ý)'
                ) : (
                  startsAt ? `Chờ phản hồi (hạn chót ${formatViDateTime(startsAt)})` : 'Chờ phản hồi'
                )}
              </dd>
              {item.withdrawnAt && (
                <>
                  <dt>Thời điểm thu hồi</dt>
                  <dd style={ddStyle}>
                    <time dateTime={item.withdrawnAt}>{formatViDateTime(item.withdrawnAt)}</time>
                  </dd>
                </>
              )}
              {Array.isArray(item.evidenceRefs) && item.evidenceRefs.length > 0 && (
                <>
                  <dt>Minh chứng đính kèm</dt>
                  <dd style={ddStyle}>{item.evidenceRefs.length} tệp đã liên kết</dd>
                </>
              )}
            </dl>

            {item.status === 'reported' && !item.response && isLessonPendingCancel && isOwner && (
              <p style={{ margin: '8px 0 0', fontSize: '0.9rem' }}>
                {withdrawalWindowOpen
                  ? 'Buổi học đang chờ hủy và giữ lịch của hai bên. Nếu bên còn lại đồng ý nghỉ, buổi sẽ hủy ngay; nếu không đồng ý hoặc chưa phản hồi, buổi sẽ tự hủy khi vượt mốc thu hồi.'
                  : 'Mốc thu hồi đã qua; bấm Tải lại trạng thái để đồng bộ kết quả cập nhật từ máy chủ.'}
              </p>
            )}

            {item.status === 'reported' && item.response?.agreed === false && isLessonPendingCancel && (
              <p style={{ margin: '8px 0 0', fontSize: '0.9rem' }}>
                Bên còn lại đã không đồng ý. Buổi học tiếp tục chờ hủy tới mốc thu hồi và sẽ tự động hủy khi vượt mốc nếu báo vắng vẫn còn hiệu lực.
              </p>
            )}

            {canWithdraw && !isConfirmingThis && (
              <div style={actionRowStyle}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={event => {
                    lastTriggerRef.current = event.currentTarget;
                    setError(null);
                    setPendingConfirm({ type: 'withdraw', noticeId: item.noticeId });
                  }}
                >
                  Thu hồi báo vắng
                </Button>
              </div>
            )}

            {canRespond && !isConfirmingThis && (
              <div style={{ marginTop: 12 }}>
                <p style={{ margin: 0, fontSize: '0.9rem' }}>
                  {isLessonCancelled
                    ? `Buổi học đã bị hủy. Bạn vẫn có thể gửi phản hồi một lần duy nhất trước ${formatViDateTime(startsAt)} để làm căn cứ xét trách nhiệm, miễn trừ hoặc phạt.`
                    : `Bạn chỉ được phản hồi một lần duy nhất trước ${formatViDateTime(startsAt)}. Đồng ý nghỉ khi buổi đang chờ hủy sẽ hủy ngay buổi học này.`}
                </p>
                <div style={actionRowStyle}>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={event => {
                      lastTriggerRef.current = event.currentTarget;
                      setError(null);
                      setPendingConfirm({ type: 'respond', noticeId: item.noticeId, agreed: true });
                    }}
                  >
                    {isLessonCancelled ? 'Đồng ý với báo vắng' : 'Đồng ý nghỉ & hủy buổi'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={event => {
                      lastTriggerRef.current = event.currentTarget;
                      setError(null);
                      setPendingConfirm({ type: 'respond', noticeId: item.noticeId, agreed: false });
                    }}
                  >
                    Không đồng ý
                  </Button>
                </div>
              </div>
            )}

            {isConfirmingThis && (
              <div
                ref={confirmBoxRef}
                tabIndex={-1}
                style={confirmBoxStyle}
                onKeyDown={event => {
                  if (event.key === 'Escape' && !busy) {
                    event.preventDefault();
                    dismissPendingConfirm();
                  }
                }}
              >
                {pendingConfirm.type === 'withdraw' ? (
                  <>
                    <p style={{ margin: 0, fontWeight: 600 }}>Xác nhận thu hồi báo vắng</p>
                    <p style={{ margin: '8px 0 0', fontSize: '0.9rem' }}>
                      Mỗi vai trò được thu hồi thành công tối đa 3 lần trong cửa sổ 1 tháng lịch. Nếu không còn báo vắng
                      hoặc căn cứ hủy nào khác, buổi học sẽ tiếp tục theo lịch đã giữ. Lịch sử báo vắng vẫn được lưu.
                    </p>
                    <div style={actionRowStyle}>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => handleConfirmWithdraw(item)}
                      >
                        {busyAction === 'withdraw' ? 'Đang thu hồi…' : 'Xác nhận thu hồi'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={dismissPendingConfirm}
                      >
                        Quay lại
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p style={{ margin: 0, fontWeight: 600 }}>
                      {pendingConfirm.agreed ? 'Xác nhận đồng ý nghỉ' : 'Xác nhận không đồng ý'}
                    </p>
                    <p style={{ margin: '8px 0 0', fontSize: '0.9rem' }}>
                      {pendingConfirm.agreed && !isLessonCancelled
                        ? 'Quyết định này không thể hoàn tác. Buổi học sẽ bị hủy ngay trên máy chủ, không thể khôi phục hoặc đặt lại lịch, và bạn chỉ được phản hồi một lần.'
                        : pendingConfirm.agreed
                          ? 'Bạn chỉ được phản hồi một lần duy nhất. Phản hồi đồng ý sẽ được ghi nhận trên báo vắng hiện có để làm căn cứ xét trách nhiệm, miễn trừ hoặc phạt.'
                          : !isLessonCancelled
                            ? 'Bạn chỉ được phản hồi một lần duy nhất. Buổi học tiếp tục chờ hủy tới mốc thu hồi và sẽ tự động hủy khi vượt mốc nếu báo vắng vẫn còn hiệu lực.'
                            : 'Bạn chỉ được phản hồi một lần duy nhất. Phản hồi không đồng ý sẽ được ghi nhận trên báo vắng hiện có để làm căn cứ xét trách nhiệm, miễn trừ hoặc phạt.'}
                    </p>
                    <div style={actionRowStyle}>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => handleConfirmRespond(item, Boolean(pendingConfirm.agreed))}
                      >
                        {busyAction === 'respond'
                          ? 'Đang gửi phản hồi…'
                          : pendingConfirm.agreed && !isLessonCancelled
                            ? 'Xác nhận đồng ý & hủy buổi'
                            : pendingConfirm.agreed
                              ? 'Xác nhận đồng ý'
                              : 'Xác nhận không đồng ý'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={dismissPendingConfirm}
                      >
                        Quay lại
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}

      {state && isLessonCancelled && (
        <p style={{ margin: '12px 0 0', fontSize: '0.9rem' }}>
          Buổi học đã bị hủy nên không còn tiếp nhận báo vắng mới hay thu hồi. Bạn vẫn có thể xem lịch sử hoặc gửi khiếu nại qua{' '}
          <Link to="/appeals">Hỗ trợ &amp; Kháng cáo</Link>.
        </p>
      )}

      {state && !isLessonCancelled && reportWindowClosed && !hasOwnActiveNotice && (
        <p style={{ margin: '12px 0 0', fontSize: '0.9rem' }}>
          Đã qua giờ kết thúc buổi học nên không thể gửi báo vắng mới. Nếu đủ điều kiện, bạn có thể gửi khiếu nại kèm minh chứng tại{' '}
          <Link to="/appeals">Hỗ trợ &amp; Kháng cáo</Link>.
        </p>
      )}

      {canReport && (
        <div style={{ marginTop: 12 }}>
          <p style={{ margin: 0 }}>Bạn có thể báo vắng cho buổi này. Website hiện chưa hỗ trợ đổi lịch đã chốt.</p>
          <div style={actionRowStyle}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-expanded={expanded}
              aria-controls={reportFormId}
              disabled={busy}
              onClick={() => {
                setExpanded(prev => !prev);
                setError(null);
              }}
            >
              {expanded ? 'Thu gọn' : 'Báo vắng'}
            </Button>
          </div>
        </div>
      )}

      {canReport && expanded && (
        <form id={reportFormId} onSubmit={handleReportSubmit} style={cardStyle}>
          {isLateReport ? (
            <div style={{ ...confirmBoxStyle, marginTop: 0 }}>
              <p style={{ margin: 0, fontWeight: 600 }}>Cảnh báo hủy ngay không thể thu hồi</p>
              <p style={{ margin: '8px 0 0', fontSize: '0.9rem' }}>
                Đã qua mốc thu hồi 24 giờ trước giờ bắt đầu. Gửi báo vắng lúc này sẽ hủy ngay buổi học (kể cả khi đang diễn ra), không có quyền thu hồi và không thể khôi phục buổi học.
              </p>
            </div>
          ) : withdrawalDeadlineIso ? (
            <p style={{ margin: 0, fontSize: '0.9rem' }}>
              Báo vắng trước mốc <strong>{formatViDateTime(withdrawalDeadlineIso)}</strong> là đúng hạn: buổi học chuyển sang chờ hủy và giữ lịch của hai bên. Bạn có thể thu hồi trước mốc này (tối đa 3 lần thành công trong cửa sổ 1 tháng lịch).
            </p>
          ) : null}

          <label htmlFor={reasonSelectId} style={fieldStyle}>
            <span>Phân loại lý do</span>
            <select
              id={reasonSelectId}
              style={controlStyle}
              value={reasonCode}
              disabled={busy}
              onChange={event => setReasonCode(event.target.value)}
            >
              {REASON_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor={noteInputId} style={fieldStyle}>
            <span>Lý do báo vắng</span>
            <textarea
              id={noteInputId}
              rows={3}
              maxLength={2000}
              style={{ ...controlStyle, resize: 'vertical' }}
              value={note}
              disabled={busy}
              onChange={event => setNote(event.target.value)}
              placeholder="Mô tả ngắn gọn lý do báo vắng cho bên còn lại (không bắt buộc)"
            />
          </label>

          {isLateReport && (
            <label style={checkboxLabelStyle}>
              <input
                type="checkbox"
                style={checkboxStyle}
                checked={confirmLateReport}
                disabled={busy}
                onChange={event => setConfirmLateReport(event.target.checked)}
              />
              <span>
                Tôi hiểu gửi báo vắng sau mốc thu hồi sẽ hủy ngay buổi học này và không thể thu hồi hay khôi phục.
              </span>
            </label>
          )}

          <div style={actionRowStyle}>
            <Button
              type="submit"
              size="sm"
              disabled={busy || (isLateReport && !confirmLateReport)}
            >
              {busyAction === 'report' ? 'Đang gửi báo vắng…' : 'Gửi báo vắng'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                setExpanded(false);
                setConfirmLateReport(false);
                setError(null);
              }}
            >
              Hủy
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
