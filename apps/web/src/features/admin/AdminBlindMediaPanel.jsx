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
import { reviewVideoContent } from '../../api/tutor-credentials.js';
import useAuth from '../auth/DemoAuthContext.jsx';

const REASON_MAX = {
  credentials: 500,
  videos: 1000,
};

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

function formatCountdown(expiresAt, nowMs) {
  if (!expiresAt) return { label: '15:00', expired: false, warning: false };
  const target = Date.parse(expiresAt);
  if (Number.isNaN(target)) return { label: '—', expired: false, warning: false };
  const remainingSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  return {
    label: `${mins}:${secs}`,
    expired: remainingSec === 0,
    warning: remainingSec > 0 && remainingSec <= 120,
  };
}

function formatBlindError(res, fallback) {
  if (res?.status === 409) {
    return 'Xung đột trạng thái hoặc lease 15 phút: bạn có thể đang giữ một tác vụ ẩn danh khác (chứng chỉ hoặc video) hoặc hồ sơ đã được cập nhật. Hãy tải lại trạng thái hiện tại.';
  }
  if (res?.status === 403) return 'Tài khoản không có quyền duyệt hàng chờ ẩn danh.';
  if (res?.status === 404) return 'Không tìm thấy tác vụ duyệt hoặc bằng chứng không còn khả dụng.';
  if (res?.status === 400 || res?.status === 422) {
    return res?.error || 'Dữ liệu quyết định chưa hợp lệ (kiểm tra lý do, leaseToken hoặc xác nhận đã xem).';
  }
  return `${fallback}${res?.requestId ? ` Mã yêu cầu ${res.requestId}.` : ''}`;
}

export default function AdminBlindMediaPanel({ kind = 'credentials' }) {
  const { user } = useAuth();
  const accountId = user?.id;
  const isCredential = kind === 'credentials';
  const basePath = isCredential
    ? '/api/admin/tutor-credentials/reviews'
    : '/api/admin/tutor-videos/reviews';
  const maxReasonLength = REASON_MAX[kind] || 500;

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
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewBlob, setPreviewBlob] = useState(null);
  const [previewMime, setPreviewMime] = useState('');
  const [videoPreview, setVideoPreview] = useState(null);
  const [pdfViewerOpen, setPdfViewerOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const claimOpRef = useRef({ id: '' });
  const decideOpRef = useRef({ key: '', id: '' });
  const previewUrlRef = useRef('');
  const closePdfViewer = useCallback(() => setPdfViewerOpen(false), []);

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = '';
    }
    setPreviewUrl('');
    setPreviewBlob(null);
    setPreviewMime('');
    setPdfViewerOpen(false);
  }, []);

  const resetDecisionDraft = useCallback(() => {
    setDecision('approved');
    setReason('');
    setEvidenceConfirmed(false);
    decideOpRef.current = { key: '', id: '' };
  }, []);

  const loadCurrent = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiClient(`${basePath}/current`);
      if (!res.ok) {
        setError(formatBlindError(res, 'Không kiểm tra được tác vụ duyệt hiện tại.'));
        return;
      }
      const currentTask = res.data && res.data.taskId ? res.data : null;
      setTask(currentTask);
      if (!currentTask) {
        revokePreview();
        resetDecisionDraft();
      }
    } finally {
      setLoading(false);
    }
  }, [basePath, resetDecisionDraft, revokePreview]);

  useEffect(() => {
    setTask(null);
    setError('');
    setFeedback('');
    setMediaLoaded(false);
    setMediaError('');
    claimOpRef.current = { id: '' };
    revokePreview();
    resetDecisionDraft();
    loadCurrent();
  }, [accountId, kind, loadCurrent, resetDecisionDraft, revokePreview]);

  useEffect(() => () => revokePreview(), [revokePreview]);

  useEffect(() => {
    if (!task?.expiresAt) return undefined;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [task?.expiresAt]);

  const loadCredentialEvidence = useCallback(async (activeTask) => {
    if (!isCredential || !activeTask?.taskId || !activeTask?.leaseToken) return;
    revokePreview();
    setMediaLoading(true);
    setMediaLoaded(false);
    setMediaError('');
    try {
      const endpoint = `${basePath}/${encodeURIComponent(activeTask.taskId)}/evidence?leaseToken=${encodeURIComponent(activeTask.leaseToken)}`;
      const res = await apiClient(endpoint, {
        responseType: 'blob',
        maxResponseBytes: 12 * 1024 * 1024,
      });
      if (!res.ok) {
        setMediaError(formatBlindError(res, 'Không tải được bằng chứng từ kho lưu trữ riêng tư.'));
        return;
      }
      const mime = res.data.type || activeTask.document?.mimeType || '';
      const typedBlob = res.data.type ? res.data : new Blob([res.data], { type: mime });
      setPreviewBlob(typedBlob);
      setPreviewMime(mime);
      if (mime !== 'application/pdf') {
        const nextUrl = URL.createObjectURL(typedBlob);
        previewUrlRef.current = nextUrl;
        setPreviewUrl(nextUrl);
      } else {
        setPdfViewerOpen(false);
      }
      setMediaLoaded(true);
    } catch {
      setMediaError('Không đọc được nội dung bằng chứng.');
    } finally {
      setMediaLoading(false);
    }
  }, [basePath, isCredential, revokePreview]);

  useEffect(() => {
    setMediaLoaded(false);
    setMediaError('');
    if (isCredential && task?.taskId && task?.leaseToken) {
      loadCredentialEvidence(task);
    } else {
      revokePreview();
    }
  }, [isCredential, loadCredentialEvidence, revokePreview, task?.taskId, task?.leaseToken]);

  const handleClaimNext = async () => {
    if (claiming) return;
    setClaiming(true);
    setError('');
    setFeedback('');
    if (!claimOpRef.current.id) {
      claimOpRef.current = { id: crypto.randomUUID() };
    }
    try {
      const res = await apiClient(`${basePath}/claim-next`, {
        method: 'POST',
        body: { operationId: claimOpRef.current.id },
      });
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        claimOpRef.current = { id: '' };
      }
      if (!res.ok) {
        setError(formatBlindError(res, 'Không nhận được hồ sơ tiếp theo.'));
        return;
      }
      const nextTask = res.data && res.data.taskId ? res.data : null;
      setTask(nextTask);
      resetDecisionDraft();
      if (!nextTask) {
        setFeedback(
          isCredential
            ? 'Hiện không còn chứng chỉ nào đang chờ duyệt nội dung.'
            : 'Hiện không còn video giới thiệu nào đang chờ duyệt nội dung.'
        );
      }
    } finally {
      setClaiming(false);
    }
  };

  const handleDecide = async (event) => {
    event.preventDefault();
    if (!task?.taskId || !task?.leaseToken || submitting) return;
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

    setSubmitting(true);
    setError('');
    try {
      const res = await apiClient(`${basePath}/${encodeURIComponent(task.taskId)}/decide`, {
        method: 'POST',
        body: payload,
      });
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        decideOpRef.current = { key: '', id: '' };
      }
      if (!res.ok) {
        setError(formatBlindError(res, 'Không gửi được quyết định kiểm duyệt.'));
        return;
      }
      const resultStatus = res.data?.status || decision;
      const cleanupNote = res.data?.cleanupPending ? ' (Đã lên lịch dọn tệp gốc sau từ chối.)' : '';
      const authNote = isCredential && decision === 'approved'
        ? ' Chứng chỉ vẫn chưa được xác thực thật giả. Gia sư có thể tự bật công bố khi sẵn sàng.'
        : '';
      setFeedback(`${CONTENT_STATUS_LABELS[resultStatus] || 'Đã ghi nhận quyết định'} cho tác vụ ${task.taskId}.${cleanupNote}${authNote}`);
      setTask(null);
      revokePreview();
      resetDecisionDraft();
    } finally {
      setSubmitting(false);
    }
  };

  const countdown = formatCountdown(task?.expiresAt, nowMs);
  const mediaViewedReady = Boolean(mediaLoaded || task?.evidenceViewed);
  useEffect(() => {
    if (isCredential || !task?.taskId || !task.leaseToken || countdown.expired) return;
    const controller = new AbortController();
    let url;
    setMediaLoading(true);
    setMediaError('');
    void (async () => {
      try {
        const result = await reviewVideoContent(task, controller.signal);
        if (controller.signal.aborted) return;
        if (result.ok) {
          url = URL.createObjectURL(result.data);
          setVideoPreview({ url, task, accountId });
        } else {
          setMediaError(formatBlindError(result, 'Không tải được video. Hãy kiểm tra lại tác vụ.'));
        }
      } catch {
        if (!controller.signal.aborted) setMediaError('Không đọc được video. Hãy kiểm tra lại tác vụ.');
      } finally {
        if (!controller.signal.aborted) setMediaLoading(false);
      }
    })();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [accountId, countdown.expired, isCredential, task]);
  const videoUrl = !countdown.expired && videoPreview?.task === task && videoPreview?.accountId === accountId
    ? videoPreview.url : '';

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
            disabled={loading || claiming || submitting}
            onClick={loadCurrent}
          >
            <RefreshCw size={15} /> Kiểm tra tác vụ hiện tại
          </Button>
          {!task && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={loading || claiming}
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

      {!loading && !task && (
        <div className="admin-blind-empty">
          <div className="admin-blind-empty__icon">
            {isCredential ? <FileCheck2 size={28} /> : <Video size={28} />}
          </div>
          <h3>Chưa có tác vụ đang giữ</h3>
          <p>
            Nhấn <strong>Nhận hồ sơ tiếp theo</strong> để hệ thống cấp một lease 15 phút duy nhất cho chứng chỉ hoặc video cần kiểm duyệt.
          </p>
        </div>
      )}

      {task && (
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
                    disabled={mediaLoading}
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

              {isCredential ? (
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
              ) : !countdown.expired && mediaLoading ? <p role="status">Đang tải video…</p> : null}
            </div>
          </div>

          <form className="admin-blind-decision-card" onSubmit={handleDecide} noValidate>
            <h3>Quyết định kiểm duyệt nội dung</h3>
            <p className="admin-blind-decision-card__hint">
              {countdown.expired
                ? 'Lease đã hết hạn (00:00). Nhấn "Kiểm tra tác vụ hiện tại" trước khi gửi quyết định.'
                : 'Xem kỹ bằng chứng trước khi chọn chấp nhận hoặc từ chối. Quyết định ghi nhận theo operationId chống gửi trùng.'}
            </p>

            <div className="admin-blind-decision-options" role="radiogroup" aria-label="Kết quả kiểm duyệt">
              <label className={`admin-blind-choice ${decision === 'approved' ? 'is-selected' : ''}`}>
                <input
                  type="radio"
                  name={`blind-decision-${kind}`}
                  value="approved"
                  checked={decision === 'approved'}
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
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ghi rõ lý do đạt chuẩn hiển thị hoặc lý do từ chối (mờ, cắt góc, chứa nội dung không phù hợp)..."
              />
              <span className="admin-blind-charcount">{reason.trim().length}/{maxReasonLength} ký tự</span>
            </label>

            <label className="admin-blind-confirm">
              <input
                type="checkbox"
                checked={evidenceConfirmed}
                onChange={(e) => setEvidenceConfirmed(e.target.checked)}
                disabled={!mediaViewedReady}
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

      {pdfViewerOpen && previewBlob && (
        <CredentialPreview
          blob={previewBlob}
          fileName={`chung-chi-${task?.taskId || 'an-danh'}.pdf`}
          onClose={closePdfViewer}
        />
      )}
    </section>
  );
}
