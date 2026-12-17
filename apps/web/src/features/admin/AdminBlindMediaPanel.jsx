import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  RefreshCw,
  ShieldAlert,
  Video,
} from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import CredentialPreview from '../../components/CredentialPreview.jsx';
import { apiClient } from '../../api/client.js';
import { contextSnapshot } from '../../api/session-context.js';
import { CREDENTIAL_MAX_BYTES, reviewVideoContent } from '../../api/tutor-credentials.js';
import useAuth from '../auth/DemoAuthContext.jsx';

const REASON_MAX = {
  credentials: 500,
  videos: 1000,
};

const ALLOWED_CREDENTIAL_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg']);

const CONTENT_STATUS_LABELS = {
  pending_review: 'Chờ duyệt nội dung',
  approved: 'Đã duyệt nội dung',
  rejected: 'Đã từ chối nội dung',
  uploaded: 'Đã tải lên',
  validated: 'Đạt kiểm tra kỹ thuật',
};

function formatBytes(bytes) {
  if (!Number.isFinite(Number(bytes)) || Number(bytes) <= 0) return 'Chưa rõ dung lượng';
  const n = Number(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function isLeaseExpired(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return true;
  const target = Date.parse(expiresAt);
  return !Number.isFinite(target) || target <= nowMs;
}

export function formatCountdown(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return { label: '00:00', expired: true, warning: false };
  const target = Date.parse(expiresAt);
  if (!Number.isFinite(target)) return { label: '00:00', expired: true, warning: false };
  const remainingMs = target - nowMs;
  if (remainingMs <= 0) return { label: '00:00', expired: true, warning: false };
  const remainingSec = Math.ceil(remainingMs / 1000);
  const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  return {
    label: `${mins}:${secs}`,
    expired: false,
    warning: remainingSec <= 120,
  };
}

function isLeaseInvalidationResponse(res) {
  return Boolean(
    res
    && (
      res.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED'
      || res.status === 401
      || res.status === 403
      || res.status === 404
      || res.status === 409
      || res.status === 410
    )
  );
}

function readContextState() {
  const snap = contextSnapshot();
  return {
    generation: snap?.generation ?? 0,
    accountId: snap?.context?.accountId || '',
    context: snap?.context?.context || '',
    stale: Boolean(snap?.stale),
  };
}

function formatBlindError(res, fallback) {
  if (res?.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED') {
    return 'Tài khoản hoặc phiên đăng nhập đã thay đổi. Đã dừng hiển thị bằng chứng; hãy tải lại trang hoặc đăng nhập lại.';
  }
  if (res?.status === 401) return 'Phiên đăng nhập không còn hiệu lực. Đã dừng hiển thị bằng chứng.';
  if (res?.status === 409 || res?.status === 410) {
    return 'Phiên giữ hồ sơ 15 phút đã hết hạn hoặc có xung đột trạng thái: bạn có thể đang giữ một tác vụ ẩn danh khác (chứng chỉ hoặc video) hoặc hồ sơ đã được cập nhật. Hãy tải lại trạng thái hiện tại.';
  }
  if (res?.status === 403) return 'Tài khoản không có quyền duyệt hàng chờ ẩn danh hoặc phiên giữ hồ sơ không còn hợp lệ.';
  if (res?.status === 404) return 'Không tìm thấy tác vụ duyệt hoặc phiên giữ hồ sơ đã hết hạn.';
  if (res?.status === 400 || res?.status === 422) {
    return res?.error || 'Dữ liệu quyết định chưa hợp lệ (kiểm tra lý do, mã phiên giữ hồ sơ hoặc xác nhận đã xem).';
  }
  return `${fallback}${res?.requestId ? ` Mã yêu cầu ${res.requestId}.` : ''}`;
}

export default function AdminBlindMediaPanel({ kind = 'credentials' }) {
  const { user } = useAuth();
  const accountId = user?.id || '';
  const userRole = user?.role || '';
  const userContext = user?.context || '';
  const isCredential = kind === 'credentials';
  const basePath = isCredential
    ? '/api/admin/tutor-credentials/reviews'
    : '/api/admin/tutor-videos/reviews';
  const maxReasonLength = REASON_MAX[kind] || 500;

  const [contextState, setContextState] = useState(readContextState);
  const [sessionBlocked, setSessionBlocked] = useState(false);
  const [task, setTask] = useState(null);
  const [loading, setLoading] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [decision, setDecision] = useState('approved');
  const [reason, setReason] = useState('');
  const [evidenceConfirmed, setEvidenceConfirmed] = useState(false);

  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const [credentialPreview, setCredentialPreview] = useState(null);
  const [videoPreview, setVideoPreview] = useState(null);
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const contextMismatch = Boolean(contextState.accountId && accountId && contextState.accountId !== accountId);
  const isSessionReady = Boolean(
    accountId
    && userRole === 'admin'
    && !contextState.stale
    && !contextMismatch
    && !sessionBlocked
  );
  const sessionKey = `${accountId}:${userRole}:${userContext}:${contextState.generation}:${contextState.accountId}:${contextState.context}:${contextState.stale ? 'stale' : 'ok'}:${sessionBlocked ? 'blocked' : 'open'}`;

  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);
  const kindRef = useRef(kind);
  const taskRef = useRef(task);
  const claimOpRef = useRef({ id: '' });
  const decideOpRef = useRef({ key: '', id: '' });
  const previewUrlRef = useRef('');
  const loadAbortRef = useRef(null);
  const evidenceAbortRef = useRef(null);
  const claimAbortRef = useRef(null);
  const loadSeqRef = useRef(0);
  const evidenceSeqRef = useRef(0);
  const claimSeqRef = useRef(0);
  const decideSeqRef = useRef(0);

  sessionKeyRef.current = sessionKey;
  kindRef.current = kind;
  taskRef.current = task;

  const closePdfViewer = useCallback(() => setPdfViewerOpen(false), []);

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setCredentialPreview(null);
    setPdfViewerOpen(false);
  }, []);

  const resetDecisionDraft = useCallback(() => {
    setDecision('approved');
    setReason('');
    setEvidenceConfirmed(false);
    decideOpRef.current = { key: '', id: '' };
  }, []);

  const abortAllRequests = useCallback(() => {
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    evidenceAbortRef.current?.abort();
    evidenceAbortRef.current = null;
    claimAbortRef.current?.abort();
    claimAbortRef.current = null;
    loadSeqRef.current += 1;
    evidenceSeqRef.current += 1;
    claimSeqRef.current += 1;
    decideSeqRef.current += 1;
  }, []);

  const invalidateActiveTask = useCallback((message = '') => {
    evidenceAbortRef.current?.abort();
    evidenceAbortRef.current = null;
    evidenceSeqRef.current += 1;
    revokePreview();
    setVideoPreview(null);
    setMediaLoading(false);
    setMediaLoaded(false);
    setMediaError('');
    setTask(null);
    resetDecisionDraft();
    if (message) setError(message);
  }, [resetDecisionDraft, revokePreview]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortAllRequests();
      revokePreview();
    };
  }, [abortAllRequests, revokePreview]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleSessionEvent = (forcedMessage = '', forceBlock = false) => {
      const next = readContextState();
      abortAllRequests();
      revokePreview();
      setVideoPreview(null);
      setMediaLoading(false);
      setMediaLoaded(false);
      setMediaError('');
      setTask(null);
      setFeedback('');
      setLoading(false);
      setClaiming(false);
      setSubmitting(false);
      claimOpRef.current = { id: '' };
      resetDecisionDraft();
      setContextState(next);
      if (forceBlock || next.stale) {
        setSessionBlocked(true);
        setError(forcedMessage || 'Tài khoản hoặc phiên đăng nhập đã thay đổi. Đã dừng hiển thị bằng chứng; vui lòng tải lại trang hoặc đăng nhập lại.');
      } else {
        setSessionBlocked(false);
        setError('');
      }
    };
    const onAccountContext = () => {
      const snap = readContextState();
      if (snap.stale) {
        handleSessionEvent('Tài khoản hoặc phiên đăng nhập đã thay đổi. Đã dừng hiển thị bằng chứng; vui lòng tải lại trang hoặc đăng nhập lại.', true);
      } else if (!snap.accountId) {
        handleSessionEvent('Phiên đăng nhập không còn hiệu lực. Đã dừng hiển thị bằng chứng.', true);
      } else {
        handleSessionEvent('', false);
      }
    };
    const onStale = () => handleSessionEvent('Tài khoản hoặc phiên đăng nhập đã thay đổi. Đã dừng hiển thị bằng chứng; vui lòng tải lại trang hoặc đăng nhập lại.', true);
    const onUnauthorized = () => handleSessionEvent('Phiên đăng nhập không còn hiệu lực. Đã dừng hiển thị bằng chứng.', true);

    window.addEventListener('tnm:account-context', onAccountContext);
    window.addEventListener('tnm:context-stale', onStale);
    window.addEventListener('tnm:unauthorized', onUnauthorized);
    return () => {
      window.removeEventListener('tnm:account-context', onAccountContext);
      window.removeEventListener('tnm:context-stale', onStale);
      window.removeEventListener('tnm:unauthorized', onUnauthorized);
    };
  }, [abortAllRequests, resetDecisionDraft, revokePreview]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibilityChange = () => {
      if (document.hidden) {
        setPdfViewerOpen(false);
      } else {
        setNowMs(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  const loadCurrent = useCallback(async () => {
    if (!isSessionReady) return;
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const seq = ++loadSeqRef.current;
    const activeSessionKey = sessionKeyRef.current;
    const activeKind = kindRef.current;

    setLoading(true);
    setError('');
    try {
      const res = await apiClient(`${basePath}/current`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (
        controller.signal.aborted
        || !mountedRef.current
        || seq !== loadSeqRef.current
        || sessionKeyRef.current !== activeSessionKey
        || kindRef.current !== activeKind
      ) {
        return;
      }
      if (!res.ok) {
        if (isLeaseInvalidationResponse(res)) {
          invalidateActiveTask(formatBlindError(res, 'Không kiểm tra được tác vụ duyệt hiện tại.'));
          if (res.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED' || res.status === 401) {
            setSessionBlocked(true);
          }
        } else {
          setError(formatBlindError(res, 'Không kiểm tra được tác vụ duyệt hiện tại.'));
        }
        return;
      }
      const currentTask = res.data && res.data.taskId && res.data.leaseToken ? res.data : null;
      const previousTask = taskRef.current;
      if (!currentTask) {
        invalidateActiveTask('');
        if (previousTask?.taskId) {
          setFeedback('Phiên giữ hồ sơ trước đó đã hết hạn hoặc không còn hiệu lực trên máy chủ. Bạn có thể nhận hồ sơ tiếp theo.');
        }
        return;
      }
      setNowMs(Date.now());
      const sameLease = previousTask?.taskId === currentTask.taskId && previousTask?.leaseToken === currentTask.leaseToken;
      if (!sameLease) {
        revokePreview();
        setVideoPreview(null);
        setMediaLoaded(false);
        setMediaError('');
        resetDecisionDraft();
      }
      setTask(currentTask);
    } finally {
      if (
        mountedRef.current
        && seq === loadSeqRef.current
        && sessionKeyRef.current === activeSessionKey
        && kindRef.current === activeKind
      ) {
        setLoading(false);
      }
    }
  }, [basePath, invalidateActiveTask, isSessionReady, resetDecisionDraft, revokePreview]);

  useEffect(() => {
    abortAllRequests();
    setTask(null);
    setFeedback('');
    setLoading(false);
    setClaiming(false);
    setSubmitting(false);
    setMediaLoading(false);
    setMediaLoaded(false);
    setMediaError('');
    setVideoPreview(null);
    claimOpRef.current = { id: '' };
    revokePreview();
    resetDecisionDraft();
    if (isSessionReady) {
      setError('');
      loadCurrent();
    } else if (contextState.stale || contextMismatch || sessionBlocked) {
      setError('Tài khoản hoặc phiên đăng nhập đã thay đổi. Đã dừng hiển thị bằng chứng; vui lòng tải lại trang hoặc đăng nhập lại.');
    } else {
      setError('');
    }
  }, [
    abortAllRequests,
    contextMismatch,
    contextState.stale,
    isSessionReady,
    kind,
    loadCurrent,
    resetDecisionDraft,
    revokePreview,
    sessionBlocked,
    sessionKey,
  ]);

  useEffect(() => {
    if (!task?.expiresAt) return undefined;
    const now = Date.now();
    setNowMs(now);
    const target = Date.parse(task.expiresAt);
    if (!Number.isFinite(target) || target <= now) return undefined;
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    const expiryTimer = setTimeout(() => setNowMs(Date.now()), Math.max(0, target - now) + 25);
    return () => {
      clearInterval(interval);
      clearTimeout(expiryTimer);
    };
  }, [task?.expiresAt]);

  const countdown = task
    ? formatCountdown(task.expiresAt, nowMs)
    : { label: '00:00', expired: false, warning: false };

  useEffect(() => {
    if (!task || !countdown.expired) return;
    evidenceAbortRef.current?.abort();
    evidenceAbortRef.current = null;
    evidenceSeqRef.current += 1;
    revokePreview();
    setVideoPreview(null);
    setMediaLoading(false);
    setMediaLoaded(false);
    setEvidenceConfirmed(false);
    decideOpRef.current = { key: '', id: '' };
  }, [countdown.expired, revokePreview, task]);

  const loadCredentialEvidence = useCallback(async (activeTask) => {
    if (
      !isCredential
      || !isSessionReady
      || !activeTask?.taskId
      || !activeTask?.leaseToken
      || isLeaseExpired(activeTask.expiresAt, Date.now())
    ) {
      revokePreview();
      setMediaLoading(false);
      return;
    }
    evidenceAbortRef.current?.abort();
    const controller = new AbortController();
    evidenceAbortRef.current = controller;
    const seq = ++evidenceSeqRef.current;
    const activeSessionKey = sessionKeyRef.current;
    const activeKind = kindRef.current;

    revokePreview();
    setMediaLoading(true);
    setMediaLoaded(false);
    setMediaError('');
    try {
      const endpoint = `${basePath}/${encodeURIComponent(activeTask.taskId)}/evidence?leaseToken=${encodeURIComponent(activeTask.leaseToken)}`;
      const res = await apiClient(endpoint, {
        responseType: 'blob',
        cache: 'no-store',
        maxResponseBytes: CREDENTIAL_MAX_BYTES,
        signal: controller.signal,
      });
      if (
        controller.signal.aborted
        || !mountedRef.current
        || seq !== evidenceSeqRef.current
        || sessionKeyRef.current !== activeSessionKey
        || kindRef.current !== activeKind
      ) {
        return;
      }
      if (!res.ok) {
        if (isLeaseInvalidationResponse(res)) {
          invalidateActiveTask(formatBlindError(res, 'Phiên giữ hồ sơ đã hết hạn hoặc không còn quyền xem bằng chứng.'));
          if (res.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED' || res.status === 401) {
            setSessionBlocked(true);
          }
          return;
        }
        setMediaError(formatBlindError(res, 'Không tải được bằng chứng từ kho lưu trữ riêng tư.'));
        return;
      }
      if (isLeaseExpired(activeTask.expiresAt, Date.now())) {
        setNowMs(Date.now());
        revokePreview();
        return;
      }
      const mime = res.data?.type || activeTask.document?.mimeType || '';
      if (!res.data?.size || !ALLOWED_CREDENTIAL_MIME_TYPES.has(mime)) {
        setMediaError('Nội dung bằng chứng không hợp lệ hoặc định dạng không được hỗ trợ.');
        return;
      }
      const typedBlob = res.data.type ? res.data : new Blob([res.data], { type: mime });
      let nextUrl = '';
      if (mime !== 'application/pdf') {
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        nextUrl = URL.createObjectURL(typedBlob);
        previewUrlRef.current = nextUrl;
      } else {
        setPdfViewerOpen(false);
      }
      setCredentialPreview({
        url: nextUrl,
        blob: typedBlob,
        mime,
        taskId: activeTask.taskId,
        leaseToken: activeTask.leaseToken,
        sessionKey: activeSessionKey,
      });
      setMediaLoaded(true);
    } catch {
      if (
        !controller.signal.aborted
        && mountedRef.current
        && seq === evidenceSeqRef.current
      ) {
        setMediaError('Không đọc được nội dung bằng chứng.');
      }
    } finally {
      if (
        !controller.signal.aborted
        && mountedRef.current
        && seq === evidenceSeqRef.current
      ) {
        setMediaLoading(false);
      }
    }
  }, [basePath, invalidateActiveTask, isCredential, isSessionReady, revokePreview]);

  useEffect(() => {
    setMediaLoaded(false);
    setMediaError('');
    if (isCredential && isSessionReady && task?.taskId && task?.leaseToken && !countdown.expired) {
      loadCredentialEvidence(task);
    } else {
      evidenceAbortRef.current?.abort();
      evidenceAbortRef.current = null;
      revokePreview();
    }
    return () => {
      evidenceAbortRef.current?.abort();
    };
  }, [
    countdown.expired,
    isCredential,
    isSessionReady,
    loadCredentialEvidence,
    revokePreview,
    sessionKey,
    task?.document?.mimeType,
    task?.expiresAt,
    task?.leaseToken,
    task?.taskId,
  ]);

  const handleClaimNext = async () => {
    if (claiming || !isSessionReady) return;
    claimAbortRef.current?.abort();
    const controller = new AbortController();
    claimAbortRef.current = controller;
    const seq = ++claimSeqRef.current;
    const activeSessionKey = sessionKeyRef.current;
    const activeKind = kindRef.current;

    setClaiming(true);
    setError('');
    setFeedback('');
    if (!claimOpRef.current.id) {
      claimOpRef.current = { id: crypto.randomUUID() };
    }
    try {
      const res = await apiClient(`${basePath}/claim-next`, {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
        body: { operationId: claimOpRef.current.id },
      });
      if (
        controller.signal.aborted
        || !mountedRef.current
        || seq !== claimSeqRef.current
        || sessionKeyRef.current !== activeSessionKey
        || kindRef.current !== activeKind
      ) {
        return;
      }
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
        claimOpRef.current = { id: '' };
      }
      if (!res.ok) {
        if (res.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED' || res.status === 401) {
          setSessionBlocked(true);
        }
        setError(formatBlindError(res, 'Không nhận được hồ sơ tiếp theo.'));
        return;
      }
      const nextTask = res.data && res.data.taskId && res.data.leaseToken ? res.data : null;
      setNowMs(Date.now());
      revokePreview();
      setVideoPreview(null);
      setMediaLoaded(false);
      setMediaError('');
      resetDecisionDraft();
      setTask(nextTask);
      if (!nextTask) {
        setFeedback(
          isCredential
            ? 'Hiện không còn chứng chỉ nào đang chờ duyệt nội dung.'
            : 'Hiện không còn video giới thiệu nào đang chờ duyệt nội dung.'
        );
      }
    } finally {
      if (
        mountedRef.current
        && seq === claimSeqRef.current
        && sessionKeyRef.current === activeSessionKey
        && kindRef.current === activeKind
      ) {
        setClaiming(false);
      }
    }
  };

  const mediaViewedReady = Boolean(!countdown.expired && (mediaLoaded || task?.evidenceViewed));

  const handleDecide = async (event) => {
    event.preventDefault();
    if (!isSessionReady || !task?.taskId || !task?.leaseToken || submitting) return;
    if (countdown.expired || isLeaseExpired(task.expiresAt, Date.now())) {
      setNowMs(Date.now());
      invalidateActiveTask('Phiên giữ hồ sơ (lease) đã hết hạn. Đã dừng hiển thị bằng chứng; hãy kiểm tra tác vụ hiện tại trước khi tiếp tục.');
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > maxReasonLength) {
      setError(`Lý do quyết định phải từ 10 đến ${maxReasonLength} ký tự.`);
      return;
    }
    if (!mediaViewedReady || !evidenceConfirmed) {
      setError('Cần tải xem bằng chứng và xác nhận đã xem trước khi gửi quyết định.');
      return;
    }
    const opKey = JSON.stringify([kind, task.taskId, task.leaseToken, decision, trimmedReason]);
    if (decideOpRef.current.key !== opKey || !decideOpRef.current.id) {
      decideOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }
    const payload = isCredential
      ? {
          operationId: decideOpRef.current.id,
          leaseToken: task.leaseToken,
          decision,
          reason: trimmedReason,
          evidenceReviewed: true,
        }
      : {
          operationId: decideOpRef.current.id,
          leaseToken: task.leaseToken,
          decision,
          reason: trimmedReason,
        };

    const seq = ++decideSeqRef.current;
    const activeSessionKey = sessionKeyRef.current;
    const activeKind = kindRef.current;
    const decidedTaskId = task.taskId;

    setSubmitting(true);
    setError('');
    try {
      const res = await apiClient(`${basePath}/${encodeURIComponent(decidedTaskId)}/decide`, {
        method: 'POST',
        cache: 'no-store',
        body: payload,
      });
      if (
        !mountedRef.current
        || seq !== decideSeqRef.current
        || sessionKeyRef.current !== activeSessionKey
        || kindRef.current !== activeKind
      ) {
        return;
      }
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
        decideOpRef.current = { key: '', id: '' };
      }
      if (!res.ok) {
        if (isLeaseInvalidationResponse(res)) {
          invalidateActiveTask(formatBlindError(res, 'Phiên giữ hồ sơ đã hết hạn hoặc không còn hiệu lực.'));
          if (res.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED' || res.status === 401) {
            setSessionBlocked(true);
          }
          return;
        }
        setError(formatBlindError(res, 'Không gửi được quyết định kiểm duyệt.'));
        return;
      }
      const resultStatus = res.data?.status || decision;
      const cleanupNote = res.data?.cleanupPending ? ' (Đã lên lịch dọn tệp gốc sau từ chối.)' : '';
      const authNote = isCredential && decision === 'approved'
        ? ' Chứng chỉ vẫn chưa được xác thực thật giả. Gia sư có thể tự bật công bố khi sẵn sàng.'
        : '';
      invalidateActiveTask('');
      setFeedback(`${CONTENT_STATUS_LABELS[resultStatus] || 'Đã ghi nhận quyết định'} cho tác vụ ${decidedTaskId}.${cleanupNote}${authNote}`);
    } finally {
      if (
        mountedRef.current
        && seq === decideSeqRef.current
        && sessionKeyRef.current === activeSessionKey
        && kindRef.current === activeKind
      ) {
        setSubmitting(false);
      }
    }
  };

  useEffect(() => {
    if (
      isCredential
      || !isSessionReady
      || !task?.taskId
      || !task.leaseToken
      || countdown.expired
      || isLeaseExpired(task.expiresAt, Date.now())
    ) {
      setVideoPreview(null);
      return undefined;
    }
    const controller = new AbortController();
    const activeSessionKey = sessionKeyRef.current;
    const activeKind = kindRef.current;
    const activeTask = task;
    let url;
    setMediaLoading(true);
    setMediaError('');
    void (async () => {
      try {
        const result = await reviewVideoContent(activeTask, controller.signal);
        if (
          controller.signal.aborted
          || !mountedRef.current
          || sessionKeyRef.current !== activeSessionKey
          || kindRef.current !== activeKind
        ) {
          return;
        }
        if (result.ok) {
          if (isLeaseExpired(activeTask.expiresAt, Date.now())) {
            setNowMs(Date.now());
            return;
          }
          url = URL.createObjectURL(result.data);
          setVideoPreview({
            url,
            taskId: activeTask.taskId,
            leaseToken: activeTask.leaseToken,
            sessionKey: activeSessionKey,
          });
        } else if (isLeaseInvalidationResponse(result)) {
          invalidateActiveTask(formatBlindError(result, 'Phiên giữ video đã hết hạn hoặc không còn quyền phát.'));
          if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED' || result.status === 401) {
            setSessionBlocked(true);
          }
        } else {
          setMediaError(formatBlindError(result, 'Không tải được video. Hãy kiểm tra lại tác vụ.'));
        }
      } catch {
        if (!controller.signal.aborted && mountedRef.current) {
          setMediaError('Không đọc được video. Hãy kiểm tra lại tác vụ.');
        }
      } finally {
        if (
          !controller.signal.aborted
          && mountedRef.current
          && sessionKeyRef.current === activeSessionKey
          && kindRef.current === activeKind
        ) {
          setMediaLoading(false);
        }
      }
    })();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [
    countdown.expired,
    invalidateActiveTask,
    isCredential,
    isSessionReady,
    sessionKey,
    task?.expiresAt,
    task?.leaseToken,
    task?.taskId,
    task?.video?.mimeType,
    task?.video?.sizeBytes,
  ]);

  const activeCredentialPreview = (
    isCredential
    && isSessionReady
    && !countdown.expired
    && task?.taskId
    && task?.leaseToken
    && credentialPreview?.taskId === task.taskId
    && credentialPreview?.leaseToken === task.leaseToken
    && credentialPreview?.sessionKey === sessionKey
  )
    ? credentialPreview
    : null;
  const previewUrl = activeCredentialPreview?.url || '';
  const previewBlob = activeCredentialPreview?.blob || null;
  const previewMime = activeCredentialPreview?.mime || '';

  const videoUrl = (
    !isCredential
    && isSessionReady
    && !countdown.expired
    && task?.taskId
    && task?.leaseToken
    && videoPreview?.taskId === task.taskId
    && videoPreview?.leaseToken === task.leaseToken
    && videoPreview?.sessionKey === sessionKey
  )
    ? videoPreview.url
    : '';

  const checkEntries = useMemo(() => {
    if (!task?.checks || typeof task.checks !== 'object') return [];
    return Object.entries(task.checks);
  }, [task?.checks]);

  return (
    <section className="admin-section admin-blind-queue" aria-label={isCredential ? 'Hàng chờ duyệt chứng chỉ ẩn danh' : 'Hàng chờ duyệt video ẩn danh'}>
      <div className="admin-blind-queue__header">
        <div>
          <h2>{isCredential ? 'Hàng chờ chứng chỉ (Blind Review)' : 'Hàng chờ video giới thiệu (Blind Review)'}</h2>
          <p className="admin-blind-queue__subtitle">
            Mỗi Admin giữ tối đa 1 tác vụ ẩn danh trong 15 phút. Danh tính gia sư được ẩn hoàn toàn để bảo đảm khách quan.
          </p>
        </div>
        <div className="admin-blind-queue__actions">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!isSessionReady || loading || claiming || submitting}
            onClick={loadCurrent}
          >
            <RefreshCw size={15} /> Kiểm tra tác vụ hiện tại
          </Button>
          {!task && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!isSessionReady || loading || claiming}
              onClick={handleClaimNext}
            >
              {claiming ? 'Đang nhận hồ sơ…' : 'Nhận hồ sơ tiếp theo'}
            </Button>
          )}
        </div>
      </div>

      <div className="admin-blind-policy" role="note">
        <ShieldAlert size={18} />
        <div>
          <strong>Phân tách kiểm duyệt nội dung và xác thực thật giả.</strong> Phê duyệt xác nhận nội dung phù hợp để hiển thị.
          Chứng chỉ vẫn ở trạng thái chưa xác thực thật giả. Gia sư tự quyết định công bố từng tệp.
        </div>
      </div>

      {feedback && (
        <p className="admin-blind-alert admin-blind-alert--success" role="status">
          <CheckCircle2 size={17} /> {feedback}
        </p>
      )}
      {error && (
        <p className="admin-blind-alert admin-blind-alert--error" role="alert">
          <AlertCircle size={17} /> {error}
        </p>
      )}

      {loading && !task && <p role="status">Đang kiểm tra hàng chờ ẩn danh…</p>}

      {!loading && !task && isSessionReady && (
        <div className="admin-blind-empty">
          <div className="admin-blind-empty__icon">
            {isCredential ? <FileCheck2 size={28} /> : <Video size={28} />}
          </div>
          <h3>Chưa có tác vụ đang giữ</h3>
          <p>
            Nhấn <strong>Nhận hồ sơ tiếp theo</strong> để hệ thống cấp một phiên giữ 15 phút duy nhất cho chứng chỉ hoặc video cần kiểm duyệt.
          </p>
        </div>
      )}

      {task && isSessionReady && (
        <div className="admin-blind-task-grid">
          <div className="admin-blind-preview-card">
            <div className="admin-blind-task-meta">
              <div>
                <span className="admin-blind-kicker">Tác vụ ẩn danh</span>
                <h3>{task.taskId}</h3>
              </div>
              <div className="admin-blind-badges">
                <Badge tone={countdown.expired ? 'danger' : countdown.warning ? 'warning' : 'info'}>
                  <Clock size={13} /> Lease: {countdown.label}
                </Badge>
                <Badge tone="neutral">
                  {CONTENT_STATUS_LABELS[task.contentModerationStatus] || 'Chờ duyệt'}
                </Badge>
                {isCredential && (
                  <Badge tone="warning">Chưa xác thực thật giả</Badge>
                )}
              </div>
            </div>

            <dl className="admin-blind-specs">
              {isCredential ? (
                <>
                  <div>
                    <dt>Loại tài liệu</dt>
                    <dd>{task.document?.documentType || 'Chứng chỉ / bằng cấp'}</dd>
                  </div>
                  <div>
                    <dt>Định dạng & Dung lượng</dt>
                    <dd>{task.document?.mimeType || '—'} · {formatBytes(task.document?.sizeBytes)}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt>Định dạng & Dung lượng</dt>
                    <dd>{task.video?.mimeType || '—'} · {formatBytes(task.video?.sizeBytes)}</dd>
                  </div>
                  <div>
                    <dt>Thời lượng & Kỹ thuật</dt>
                    <dd>
                      {task.video?.durationSeconds != null ? `${task.video.durationSeconds} giây` : 'Chưa rõ'} ·{' '}
                      {task.video?.technicalValidationStatus || '—'}
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt>Trạng thái đã xem trên server</dt>
                <dd>{mediaViewedReady ? 'Đã ghi nhận xem bằng chứng' : 'Chưa ghi nhận xem'}</dd>
              </div>
            </dl>

            {checkEntries.length > 0 && (
              <div className="admin-blind-checks">
                <span className="admin-blind-kicker">Kiểm tra kỹ thuật tự động</span>
                <div className="admin-blind-checks__list">
                  {checkEntries.map(([key, val]) => (
                    <Badge key={key} tone={val === true ? 'success' : val === false ? 'danger' : 'neutral'}>
                      {key}: {typeof val === 'boolean' ? (val ? 'Đạt' : 'Chưa đạt') : String(val)}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div className="admin-blind-viewer">
              <div className="admin-blind-viewer__bar">
                <span>
                  <Eye size={15} /> {isCredential ? 'Bằng chứng riêng tư (không lưu cache)' : 'Luồng phát video riêng tư (Range stream)'}
                </span>
                {isCredential && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={mediaLoading || countdown.expired || submitting}
                    onClick={() => loadCredentialEvidence(task)}
                  >
                    {mediaLoading ? 'Đang tải…' : 'Tải lại bằng chứng'}
                  </Button>
                )}
              </div>

              {mediaError && (
                <p className="admin-blind-alert admin-blind-alert--error" role="alert">
                  <AlertCircle size={16} /> {mediaError}
                </p>
              )}

              {countdown.expired ? (
                <p className="admin-blind-viewer__placeholder" role="status">
                  Phiên giữ hồ sơ (00:00) đã hết hạn. Đã dừng hiển thị bằng chứng để bảo vệ dữ liệu riêng tư; hãy nhấn “Kiểm tra tác vụ hiện tại” để làm mới.
                </p>
              ) : isCredential ? (
                mediaLoading ? (
                  <p className="admin-blind-viewer__placeholder" role="status">Đang giải mã và tải bằng chứng an toàn…</p>
                ) : previewMime === 'application/pdf' && previewBlob ? (
                  <div className="admin-blind-preview__pdf-wrap">
                    <p className="admin-blind-viewer__placeholder">
                      Đã tải tệp PDF ({formatBytes(previewBlob.size)}) qua luồng riêng tư. Mở bằng trình xem PDF cách ly (sandboxed PDF.js) để kiểm tra an toàn.
                    </p>
                    <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 12 }}>
                      <Button type="button" variant="primary" size="sm" onClick={() => setPdfViewerOpen(true)}>
                        <Eye size={15} /> Mở trình xem PDF cách ly
                      </Button>
                    </div>
                  </div>
                ) : previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Tài liệu chứng chỉ ẩn danh"
                    referrerPolicy="no-referrer"
                    className="admin-blind-preview__img"
                  />
                ) : (
                  <p className="admin-blind-viewer__placeholder">Chưa hiển thị được bằng chứng.</p>
                )
              ) : videoUrl ? (
                <div className="admin-blind-preview__video-wrap">
                  <video
                    key={videoUrl}
                    className="admin-blind-preview__video"
                    controls
                    preload="metadata"
                    src={videoUrl}
                    onLoadedData={() => setMediaLoaded(true)}
                    onPlay={() => setMediaLoaded(true)}
                    onError={() => setMediaError('Không phát được video. Hãy kiểm tra lại tác vụ.')}
                  />
                </div>
              ) : mediaLoading ? <p className="admin-blind-viewer__placeholder" role="status">Đang tải video…</p> : null}
            </div>
          </div>

          <form className="admin-blind-decision-card" onSubmit={handleDecide} noValidate>
            <h3>Quyết định kiểm duyệt nội dung</h3>
            <p className="admin-blind-decision-card__hint">
              {countdown.expired
                ? 'Phiên giữ hồ sơ đã hết hạn (00:00). Nhấn "Kiểm tra tác vụ hiện tại" trước khi tiếp tục.'
                : 'Xem kỹ bằng chứng trước khi chọn chấp nhận hoặc từ chối. Hệ thống tự động chống gửi trùng lặp quyết định.'}
            </p>

            <div className="admin-blind-decision-options" role="radiogroup" aria-label="Kết quả kiểm duyệt">
              <label className={`admin-blind-choice ${decision === 'approved' ? 'is-selected' : ''}`}>
                <input
                  type="radio"
                  name={`blind-decision-${kind}`}
                  value="approved"
                  checked={decision === 'approved'}
                  disabled={submitting || countdown.expired}
                  onChange={() => setDecision('approved')}
                />
                <span>
                  <strong>Chấp nhận nội dung (Approved)</strong>
                  <small>
                    {isCredential
                      ? 'Duyệt nội dung hiển thị. Tình trạng xác thực thật giả giữ nguyên.'
                      : 'Cho phép gia sư tự chọn công bố video này lên hồ sơ.'}
                  </small>
                </span>
              </label>

              <label className={`admin-blind-choice ${decision === 'rejected' ? 'is-selected is-danger' : ''}`}>
                <input
                  type="radio"
                  name={`blind-decision-${kind}`}
                  value="rejected"
                  checked={decision === 'rejected'}
                  disabled={submitting || countdown.expired}
                  onChange={() => setDecision('rejected')}
                />
                <span>
                  <strong>Từ chối nội dung (Rejected)</strong>
                  <small>Từ chối hiển thị và lên lịch xóa tệp gốc khỏi kho riêng tư.</small>
                </span>
              </label>
            </div>

            <label className="admin-form-field">
              Lý do quyết định (10–{maxReasonLength.toLocaleString('vi-VN')} ký tự)
              <textarea
                className="admin-textarea"
                rows={4}
                value={reason}
                maxLength={maxReasonLength}
                disabled={submitting || countdown.expired}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ghi rõ lý do đạt chuẩn hiển thị hoặc lý do từ chối (mờ, cắt góc, chứa nội dung không phù hợp)..."
              />
              <span className="admin-blind-charcount">{reason.trim().length}/{maxReasonLength} ký tự</span>
            </label>

            <label className="admin-check-row admin-blind-confirm">
              <input
                type="checkbox"
                checked={evidenceConfirmed}
                onChange={(e) => setEvidenceConfirmed(e.target.checked)}
                disabled={!mediaViewedReady || countdown.expired || submitting}
              />
              <span>
                Tôi xác nhận đã xem toàn bộ {isCredential ? 'tài liệu chứng chỉ' : 'video giới thiệu'} để đánh giá nội dung
                (không xác thực tính thật giả của văn bằng).
              </span>
            </label>

            <div className="admin-blind-submit-row">
              <Button
                type="submit"
                variant={decision === 'rejected' ? 'secondary' : 'primary'}
                disabled={
                  submitting
                  || !isSessionReady
                  || countdown.expired
                  || !mediaViewedReady
                  || !evidenceConfirmed
                  || reason.trim().length < 10
                  || reason.trim().length > maxReasonLength
                }
              >
                {submitting
                  ? 'Đang gửi quyết định…'
                  : decision === 'approved'
                    ? 'Xác nhận chấp nhận nội dung'
                    : 'Xác nhận từ chối & dọn tệp'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {!countdown.expired && isSessionReady && pdfViewerOpen && previewBlob && (
        <CredentialPreview
          blob={previewBlob}
          fileName={`chung-chi-${task?.taskId || 'an-danh'}.pdf`}
          onClose={closePdfViewer}
        />
      )}
    </section>
  );
}
