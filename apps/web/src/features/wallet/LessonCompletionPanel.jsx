import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  attachLessonDisputeEvidence,
  completeLessonApi,
  createLessonDispute,
  createLessonEvidenceUploadIntent,
  fetchAdminDispute,
  fetchAdminDisputeEvidence,
  fetchLessonCompletion,
  fetchLessonDetail,
  fetchLessonDisputes,
  fetchLessonEvidence,
  reviewLessonCompletion,
  uploadLessonEvidenceContent,
} from '../../api/lessons.js';
import { financialError, financialMoney } from '../../api/payments.js';
import { contextSnapshot, snapshotCurrent } from '../../api/session-context.js';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import AttendanceCapture from './AttendanceCapture.jsx';
import LessonAdjudicationPanel from './LessonAdjudicationPanel.jsx';
import LessonRatingPanel from './LessonRatingPanel.jsx';
import { attendanceAnomalyLabel } from './attendanceCopy.js';
import './wallet-sandbox.css';

const labels = {
  scheduled: 'Chưa có thông tin về thời hạn phản hồi',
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

const escrowStatusLabel = {
  held: 'Đang giữ',
  disputed: 'Bị khóa do tranh chấp',
  settled: 'Đã quyết toán',
  refunded: 'Đã hoàn tiền',
};

const appealStatusLabels = {
  queued: 'Đang chờ xem xét',
  under_review: 'Đang xem xét',
  in_review: 'Đang xem xét',
  pending: 'Đang chờ xem xét',
  reopened: 'Đang xem xét lại',
  reconsideration_requested: 'Chờ xem xét lại',
  decided: 'Đã có phán quyết',
  awaiting_acceptance: 'Chờ hai bên xác nhận',
  published: 'Đã công bố phán quyết',
  overturned: 'Chấp nhận khiếu nại',
  accepted: 'Chấp nhận khiếu nại',
  upheld: 'Giữ nguyên quyết định',
  rejected: 'Không chấp nhận khiếu nại',
  closed: 'Đã đóng hồ sơ',
  finalized: 'Đã chốt quyết định cuối',
};

const legacyDisputeStatusLabels = {
  open: 'Đang chờ Admin xem xét',
  release: 'Đã giải ngân cho gia sư',
  refund: 'Đã hoàn học phí cho học viên',
  resolved: 'Đã giải quyết',
};

const decisionOutcomeLabels = {
  release: 'Giải ngân Tutor',
  completed: 'Xác nhận hoàn thành · Giải ngân Tutor',
  refund: 'Hoàn Learner',
  not_completed: 'Chưa hoàn thành · Hoàn Learner',
  verified: 'Đã xác minh hợp lệ',
  attendance_verified: 'Xác nhận điểm danh hợp lệ',
  rejected: 'Không chấp nhận',
  attendance_rejected: 'Không xác nhận điểm danh',
  upheld: 'Giữ nguyên quyết định',
  overturned: 'Chấp nhận khiếu nại',
  accepted: 'Chấp nhận khiếu nại',
};

const CLOSED_APPEAL_STATUSES = ['accepted', 'rejected', 'upheld', 'overturned', 'closed', 'finalized'];

const answered = value => value === 'yes' || value === 'no';

const formatViDateTime = value => {
  if (!value) return '';
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
};

const evidencePurposeLabel = purpose => ({
  completion: 'Ảnh minh chứng buổi học',
  attendance: 'Ảnh điểm danh',
  no_show: 'Ảnh phản ánh vắng mặt',
})[purpose] || 'Ảnh minh chứng';

function panelError(result) {
  if (!result) return 'Chưa xác nhận được kết quả từ máy chủ. Vui lòng thử lại.';
  const overrides = {
    COMPLETION_WINDOW_UNAVAILABLE: 'Buổi học chưa có cửa sổ xác nhận hợp lệ để thực hiện thao tác này.',
    EVIDENCE_FROZEN: 'Trạng thái buổi học hiện tại không còn cho phép tải thêm ảnh minh chứng mới.',
    CLASS_APPEAL_STATE_CHANGED: 'Trạng thái tranh chấp hoặc xác nhận đã thay đổi trên máy chủ. Đã tải lại dữ liệu mới nhất.',
    APPEAL_CONFLICT: 'Tranh chấp đã tồn tại hoặc phiên bản hồ sơ đã thay đổi. Đã tải lại dữ liệu mới nhất.',
    AUTH_ACCOUNT_CONTEXT_CHANGED: 'Tài khoản đang mở đã thay đổi. Vui lòng tải lại trang trước khi tiếp tục.',
  };
  if (result.code && Object.hasOwn(overrides, result.code)) {
    return `${overrides[result.code]}${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`;
  }
  if (result.status === 409 && !['DISPUTE_NOT_ALLOWED', 'DISPUTE_WINDOW_CLOSED', 'EVIDENCE_IMMUTABLE', 'LESSON_FUNDING_REQUIRED', 'ATTENDANCE_REVIEW_REQUIRED', 'ATTENDANCE_REQUIRED'].includes(result.code)) {
    return `Trạng thái xác nhận hoặc tranh chấp đã thay đổi trên máy chủ. Vui lòng kiểm tra lại dữ liệu mới nhất.${result.requestId ? ` Mã yêu cầu: ${result.requestId}` : ''}`;
  }
  return financialError(result);
}

function extractCanonicalAppeal(appeal) {
  if (!appeal || typeof appeal !== 'object') return null;
  const id = appeal.canonicalCaseId || appeal.id || null;
  const revision = Number.isSafeInteger(appeal.revision)
    ? appeal.revision
    : (Number.isSafeInteger(appeal.expectedRevision) ? appeal.expectedRevision : null);
  const status = appeal.status || null;
  const rawDecision = appeal.currentDecision && typeof appeal.currentDecision === 'object'
    ? appeal.currentDecision
    : (appeal.decision && typeof appeal.decision === 'object' ? appeal.decision : null);
  const listedDecision = !rawDecision && Array.isArray(appeal.decisions) && appeal.decisions.length > 0
    ? (appeal.decisions.find(item => item?.isCurrent || item?.current) || appeal.decisions.at(-1))
    : null;
  const decisionObj = rawDecision || listedDecision;
  const decisionOutcome = decisionObj?.outcome || appeal.outcome || appeal.decisionOutcome || null;
  const decisionReason = decisionObj?.reason || decisionObj?.note || decisionObj?.reviewNote || appeal.reviewNote || appeal.decisionNote || null;
  const decisionPublishedAt = decisionObj?.publishedAt || decisionObj?.createdAt || appeal.decisionPublishedAt || appeal.reviewedAt || null;
  const hasPublishedDecision = Boolean(
    decisionObj?.decisionId || decisionObj?.id || appeal.currentDecisionId || appeal.decisionId
    || decisionOutcome || decisionPublishedAt || ['decided', 'awaiting_acceptance', 'published'].includes(status)
  );
  const isClosed = Boolean(appeal.closedAt || CLOSED_APPEAL_STATUSES.includes(status));
  const responses = Array.isArray(appeal.responses)
    ? appeal.responses
    : (Array.isArray(appeal.submissions) ? appeal.submissions : []);
  return {
    id,
    revision,
    status,
    initialReason: appeal.initialReason ?? appeal.content ?? appeal.reason ?? null,
    queuedAt: appeal.queuedAt ?? appeal.createdAt ?? null,
    reviewDeadlineAt: appeal.reviewDeadlineAt ?? null,
    reopenedAt: appeal.reopenedAt ?? null,
    closedAt: appeal.closedAt ?? null,
    isClosed,
    decisionOutcome,
    decisionReason,
    decisionPublishedAt,
    hasPublishedDecision,
    responses,
    canRespond: !isClosed && appeal.canRespond !== false,
    canReconsider: !isClosed && hasPublishedDecision && appeal.canReconsider !== false && !appeal.reopenedAt,
  };
}

async function normalizeEvidenceBlob(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5242880) {
    throw new Error('Chọn ảnh PNG/JPEG/WebP tối đa 5 MiB.');
  }
  // Decode/re-encode strips EXIF and normalizes photos to the backend's bounded PNG format.
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob || blob.size > 5242880) throw new Error('Ảnh sau xử lý vượt 5 MiB. Hãy chọn ảnh nhỏ hơn.');
    return blob;
  } finally {
    bitmap.close();
  }
}

async function readAttendanceGroup(lessonId, completion, signal) {
  const detail = await fetchLessonDetail(lessonId, signal);
  if (!detail.ok) return { error: panelError(detail) };
  const group = detail.data?.attendanceGroup;
  if (!group) return { group: null, attendance: completion.attendance };
  if (!Array.isArray(group.groupLessonIds) || !group.groupLessonIds.includes(lessonId) || !group.groupRevision) {
    return { error: 'Chưa đọc được nhóm buổi học. Hãy tải lại trước khi điểm danh.' };
  }
  const first = group.groupLessonIds[0];
  const last = group.groupLessonIds.at(-1);
  const boundary = async (id, eventType) => {
    const result = id === lessonId ? { ok: true, data: completion } : await fetchLessonCompletion(id, signal);
    if (!result.ok) return { error: panelError(result) };
    return { events: (result.data?.attendance?.events ?? [])
      .filter(event => event.eventType === eventType).map(event => ({ ...event, lessonId: id })) };
  };
  const [checkIn, checkOut] = await Promise.all([boundary(first, 'check_in'), boundary(last, 'check_out')]);
  const error = checkIn.error || checkOut.error;
  if (error) return { error };
  return { group, attendance: { ...completion.attendance, events: [...checkIn.events, ...checkOut.events] } };
}

function DisputePhotoUpload({ busy, label, onSelect }) {
  return (
    <label className="wallet-sandbox__field">
      {label}
      <input
        className="wallet-sandbox__file"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={busy}
        onChange={e => {
          const nextFile = e.target.files?.[0];
          e.target.value = '';
          onSelect(nextFile);
        }}
      />
    </label>
  );
}

function DisputeEvidenceCheckboxes({ items, selectedIds, busy, onToggle, legend }) {
  if (!items.length) return null;
  return (
    <fieldset className="wallet-sandbox__evidence-fieldset">
      <legend>{legend}</legend>
      {items.map((item, idx) => (
        <label key={item.id} className="wallet-sandbox__check">
          <input
            type="checkbox"
            disabled={busy || (selectedIds.length >= 10 && !selectedIds.includes(item.id))}
            checked={selectedIds.includes(item.id)}
            onChange={() => onToggle(item.id)}
          />
          <span>{evidencePurposeLabel(item.purpose)} #{idx + 1}</span>
        </label>
      ))}
    </fieldset>
  );
}

export default function LessonCompletionPanel({ lessonId, role = 'learner', adminDisputeId, enableRating = false }) {
  const disputeDetailId = useId();
  const { refresh } = useDemoDomain();
  const [data, setData] = useState(null);
  const [attendanceState, setAttendanceState] = useState(null);
  const [error, setError] = useState('');
  const [disputeNotice, setDisputeNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [disputeLoading, setDisputeLoading] = useState(false);
  const [disputeDetailOpen, setDisputeDetailOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [report, setReport] = useState('');
  const [assessment, setAssessment] = useState('');
  const [rating, setRating] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [punctual, setPunctual] = useState('');
  const [fullDuration, setFullDuration] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeResponseAction, setDisputeResponseAction] = useState('respond');
  const [disputeResponseReason, setDisputeResponseReason] = useState('');
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState([]);
  const [images, setImages] = useState({});

  const operation = useRef(null);
  const inFlight = useRef(false);
  const uploadState = useRef(null);
  const fetchControllerRef = useRef(null);
  const seqRef = useRef(0);

  const isParticipant = role === 'learner' || role === 'tutor';

  const resetScope = useCallback(() => {
    fetchControllerRef.current?.abort();
    fetchControllerRef.current = null;
    seqRef.current += 1;
    inFlight.current = false;
    operation.current = null;
    uploadState.current = null;
    setData(null);
    setAttendanceState(null);
    setError('');
    setDisputeNotice('');
    setBusy(false);
    setDisputeLoading(false);
    setDisputeDetailOpen(false);
    setReport('');
    setAssessment('');
    setRating('');
    setConfirmed(false);
    setPunctual('');
    setFullDuration('');
    setDisputeReason('');
    setDisputeResponseAction('respond');
    setDisputeResponseReason('');
    setSelectedEvidenceIds([]);
    setImages({});
  }, []);

  useEffect(() => {
    resetScope();
  }, [lessonId, adminDisputeId, role, resetScope]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleSessionChange = () => resetScope();
    window.addEventListener('tnm:account-context', handleSessionChange);
    window.addEventListener('tnm:context-stale', handleSessionChange);
    window.addEventListener('tnm:unauthorized', handleSessionChange);
    return () => {
      window.removeEventListener('tnm:account-context', handleSessionChange);
      window.removeEventListener('tnm:context-stale', handleSessionChange);
      window.removeEventListener('tnm:unauthorized', handleSessionChange);
    };
  }, [resetScope]);

  const [now, setNow] = useState(() => Date.now());
  const completionWindow = data?.completionWindow;
  const opensAt = Date.parse(completionWindow?.opensAt);
  const completionDeadline = Date.parse(completionWindow?.deadlineAt);
  const hasValidCompletionWindow = Number.isFinite(opensAt) && Number.isFinite(completionDeadline) && opensAt < completionDeadline;
  const classCloseout = Date.parse(data?.financialWindow?.classTeachingEndedAt);
  const disputeDeadline = Date.parse(data?.financialWindow?.disputeDeadline);

  useEffect(() => {
    const future = [opensAt, completionDeadline, classCloseout, disputeDeadline].filter(time => time > now);
    if (!future.length) return undefined;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(1, Math.min(...future) - Date.now())));
    return () => window.clearTimeout(timer);
  }, [opensAt, completionDeadline, classCloseout, disputeDeadline, now]);

  useEffect(() => {
    if (!lessonId && !adminDisputeId) {
      setError('Chưa có mã buổi học hợp lệ.');
      return undefined;
    }
    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;
    const seq = ++seqRef.current;
    const snapshot = contextSnapshot();
    setData(null);
    setAttendanceState(null);
    setError('');
    async function load() {
      const result = await (adminDisputeId
        ? fetchAdminDispute(adminDisputeId, controller.signal)
        : fetchLessonCompletion(lessonId, controller.signal));
      if (controller.signal.aborted || seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
      if (!result.ok) {
        setError(panelError(result));
        return;
      }
      if (!Array.isArray(result.data?.evidence)) {
        setError('Máy chủ trả về dữ liệu xác nhận buổi học không hợp lệ.');
        return;
      }
      setData(result.data);
      setNow(Date.now());
      if (!result.data.attendance) return;
      if (adminDisputeId) {
        setAttendanceState({ group: null, attendance: result.data.attendance });
        return;
      }
      const group = await readAttendanceGroup(lessonId, result.data, controller.signal);
      if (!controller.signal.aborted && seq === seqRef.current && snapshotCurrent(snapshot)) {
        setAttendanceState(group);
      }
    }
    load();
    return () => controller.abort();
  }, [lessonId, adminDisputeId, version]);

  const readDisputeState = useCallback(async ({ openPanel = false, keepNotice = false, keepError = false } = {}) => {
    if (!isParticipant || adminDisputeId || !lessonId) return null;
    fetchControllerRef.current?.abort();
    const controller = new AbortController();
    fetchControllerRef.current = controller;
    const seq = ++seqRef.current;
    const snapshot = contextSnapshot();

    setDisputeLoading(true);
    if (!keepError) setError('');
    if (!keepNotice) setDisputeNotice('');
    if (openPanel) setDisputeDetailOpen(true);

    const result = await fetchLessonDisputes(lessonId, controller.signal);
    if (controller.signal.aborted || seq !== seqRef.current || !snapshotCurrent(snapshot)) return null;

    setDisputeLoading(false);
    if (!result.ok) {
      setError(panelError(result));
      return null;
    }
    if (!Array.isArray(result.data?.evidence)) {
      setError('Máy chủ trả về dữ liệu tranh chấp buổi học không hợp lệ.');
      return null;
    }
    setData(result.data);
    setNow(Date.now());
    const validIds = new Set(result.data.evidence.filter(item => item.status === 'ready').map(item => item.id));
    setSelectedEvidenceIds(prev => prev.filter(id => validIds.has(id)));
    if (result.data.attendance) {
      const group = await readAttendanceGroup(lessonId, result.data, controller.signal);
      if (!controller.signal.aborted && seq === seqRef.current && snapshotCurrent(snapshot)) {
        setAttendanceState(group);
      }
    }
    return result.data;
  }, [isParticipant, adminDisputeId, lessonId]);

  const mutate = async (action, payload, options = {}) => {
    if (inFlight.current || !lessonId) return false;
    const seq = seqRef.current;
    const snapshot = contextSnapshot();
    const key = JSON.stringify([lessonId, action, payload]);
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
    inFlight.current = true;
    setBusy(true);
    setError('');
    setDisputeNotice('');
    try {
      const body = { ...payload, operationId: operation.current.id };
      const r = action === 'completion-submit'
        ? await completeLessonApi(lessonId, body)
        : action === 'completion-review'
          ? await reviewLessonCompletion(lessonId, body)
          : action === 'disputes'
            ? await createLessonDispute(lessonId, body)
            : await attachLessonDisputeEvidence(lessonId, body);
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return false;
      if (!r.ok) {
        setError(panelError(r));
        if (r.status > 0 && r.status < 500 && r.status !== 429) {
          operation.current = null;
        }
        if (r.status === 409 && options.disputeReadback) {
          await readDisputeState({ openPanel: true, keepNotice: false, keepError: true });
        }
        return false;
      }
      operation.current = null;
      options.onSuccess?.();
      if (options.disputeReadback) {
        if (options.successNotice) setDisputeNotice(options.successNotice);
        await readDisputeState({ openPanel: true, keepNotice: true });
      } else {
        setVersion(v => v + 1);
      }
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return true;
      if (role !== 'admin') await refresh?.();
      return true;
    } finally {
      inFlight.current = false;
      if (seq === seqRef.current) setBusy(false);
    }
  };

  const upload = async (file, { forDispute = false } = {}) => {
    if (!file || inFlight.current || !lessonId) return;
    const seq = seqRef.current;
    const snapshot = contextSnapshot();
    inFlight.current = true;
    setBusy(true);
    setError('');
    setDisputeNotice('');
    try {
      const blob = await normalizeEvidenceBlob(file);
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
      const scopeKey = `${lessonId}:${role}:${forDispute ? 'dispute' : 'completion'}`;
      const key = `${scopeKey}:${file.name}:${file.size}:${file.lastModified}`;
      if (uploadState.current?.key !== key) {
        uploadState.current = { key, operationId: crypto.randomUUID(), attachOperationId: crypto.randomUUID(), id: null };
      }
      if (!uploadState.current.id) {
        const r = await createLessonEvidenceUploadIntent(lessonId, { operationId: uploadState.current.operationId });
        if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
        if (!r.ok) {
          setError(panelError(r));
          if (r.status > 0 && r.status < 500 && r.status !== 429) uploadState.current = null;
          return;
        }
        uploadState.current.id = r.data?.evidenceId;
      }
      const id = uploadState.current.id;
      const form = new FormData();
      form.append('file', blob, 'evidence.png');
      const r = await uploadLessonEvidenceContent(lessonId, id, form);
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
      if (!r.ok) {
        setError(panelError(r));
        if (r.status > 0 && r.status < 500 && r.status !== 429) uploadState.current = null;
        return;
      }
      const attachLegacyDispute = forDispute && !completionWindow && role === 'learner' && data?.status === 'disputed';
      if (attachLegacyDispute) {
        const linked = await attachLessonDisputeEvidence(lessonId, {
          operationId: uploadState.current.attachOperationId,
          evidenceId: id,
        });
        if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
        if (!linked.ok) {
          setError(panelError(linked));
          if (linked.status > 0 && linked.status < 500 && linked.status !== 429) {
            uploadState.current = null;
            await readDisputeState({ openPanel: true, keepNotice: false, keepError: true });
          }
          return;
        }
        uploadState.current = null;
        setDisputeNotice('Đã tải và đính kèm ảnh phản hồi vào hồ sơ tranh chấp.');
        await readDisputeState({ openPanel: true, keepNotice: true });
        await refresh?.();
        return;
      }
      uploadState.current = null;
      if (forDispute) {
        setSelectedEvidenceIds(prev => (prev.includes(id) || prev.length >= 10 ? prev : [...prev, id]));
        setDisputeNotice('Đã tải ảnh minh chứng lên máy chủ. Ảnh đã được chọn để gửi kèm nội dung tranh chấp.');
        await readDisputeState({ openPanel: Boolean(data?.canonicalAppeal || disputeDetailOpen), keepNotice: true });
      } else {
        setVersion(v => v + 1);
      }
    } catch (e) {
      if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
      setError(
        e instanceof DOMException
          ? 'Không thể đọc ảnh. Hãy chọn ảnh PNG/JPEG/WebP hợp lệ, tối đa 5 MiB và thử lại.'
          : e instanceof Error ? e.message : 'Không thể đọc ảnh.'
      );
    } finally {
      inFlight.current = false;
      if (seq === seqRef.current) setBusy(false);
    }
  };

  const showImage = async (id, variant, evidenceLessonId = lessonId) => {
    const seq = seqRef.current;
    const snapshot = contextSnapshot();
    setError('');
    const r = adminDisputeId
      ? await fetchAdminDisputeEvidence(adminDisputeId, id)
      : await fetchLessonEvidence(evidenceLessonId, id, variant);
    if (seq !== seqRef.current || !snapshotCurrent(snapshot)) return;
    const cacheKey = variant ? `${id}:${variant}` : id;
    if (!r.ok) setError(panelError(r));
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
  const selectableDisputeEvidence = (data?.evidence ?? []).filter(item => item.status === 'ready');

  const disputeWindowClosed = Number.isFinite(disputeDeadline) && now >= disputeDeadline;
  const teachingOpen = Boolean(completionWindow) && now >= opensAt && now < completionDeadline;
  const outcome = data?.teachingOutcome?.outcome;
  const completionStatus = outcome === 'completed' ? 'Đã xác nhận hoàn thành'
    : outcome === 'not_completed' ? 'Đã ghi nhận chưa hoàn thành'
      : data?.status === 'scheduled' && hasValidCompletionWindow
        ? now < opensAt ? 'Chưa đến thời gian xác nhận kết quả'
          : now < completionDeadline ? 'Đang chờ xác nhận kết quả buổi học'
            : 'Đang cập nhật kết quả buổi học'
        : labels[data?.status] || 'Đang cập nhật trạng thái';
  const canonical = extractCanonicalAppeal(data?.canonicalAppeal);
  const hasExistingDispute = Boolean(canonical || data?.dispute);

  const canConfirm = role === 'learner' && (completionWindow
    ? teachingOpen && data?.escrow?.status === 'held' && !outcome && ['scheduled', 'awaiting_learner_confirmation'].includes(data.status)
    : data?.status === 'awaiting_learner_confirmation');

  const canDispute = isParticipant && !adminDisputeId && data?.escrow?.status === 'held' && !hasExistingDispute && !disputeWindowClosed && (completionWindow
    ? teachingOpen || (Number.isFinite(classCloseout) && now >= classCloseout && Number.isFinite(disputeDeadline))
    : data?.status === 'completion_confirmed');

  const disputeResolved = Boolean(canonical?.isClosed || data?.dispute?.decision || ['resolved_release', 'resolved_refund'].includes(data?.status));
  const canUploadDisputePhoto = isParticipant && !adminDisputeId && !disputeResolved && !disputeWindowClosed
    && ['held', 'disputed'].includes(data?.escrow?.status)
    && (role === 'learner'
      ? ['awaiting_learner_confirmation', 'disputed'].includes(data?.status)
      : data?.status === 'scheduled');

  const canCanonicalRespond = Boolean(canonical?.canRespond);
  const canCanonicalReconsider = Boolean(canonical?.canReconsider);
  const canCanonicalMutate = Boolean(isParticipant && !adminDisputeId && completionWindow && canonical && !canonical.isClosed && (canCanonicalRespond || canCanonicalReconsider));
  const effectiveResponseAction = canCanonicalRespond && canCanonicalReconsider
    ? disputeResponseAction
    : (canCanonicalReconsider ? 'reconsider' : 'respond');

  const attendanceRequired = Boolean(completionWindow && data?.teachingOutcome?.attendanceQuestionsRequired);
  const attendanceAnswered = !attendanceRequired || (answered(punctual) && answered(fullDuration));
  const displayedAssessment = (outcome ? data.teachingOutcome : data?.assessment);
  const ratingVisible = enableRating && role === 'learner' && (data?.lessonRating === undefined
    ? outcome === 'completed' || data?.status === 'completion_confirmed'
    : Boolean(data.lessonRating?.canWrite || data.lessonRating?.review));

  const toggleEvidenceId = id => {
    setSelectedEvidenceIds(prev => (
      prev.includes(id) ? prev.filter(item => item !== id) : (prev.length < 10 ? [...prev, id] : prev)
    ));
  };

  const submitTeachingReview = decision => {
    const fields = { decision, assessment: assessment.trim(), ...(rating && decision !== 'decline' ? { rating: Number(rating) } : {}) };
    if (completionWindow) fields.expectedRevision = completionWindow.revision;
    if (decision === 'approve' && attendanceRequired) {
      fields.tutorOnTime = punctual === 'yes';
      fields.tutorTaughtFullDuration = fullDuration === 'yes';
    }
    return mutate('completion-review', fields, decision === 'dispute' ? {
      disputeReadback: true,
      successNotice: 'Đã ghi nhận phản đối và khóa học phí chờ Admin xem xét.',
    } : undefined);
  };

  const submitOpenDispute = event => {
    event.preventDefault();
    const trimmed = disputeReason.trim();
    if (trimmed.length < 10 || trimmed.length > 2000) return;
    if (completionWindow && !Number.isSafeInteger(completionWindow.revision)) {
      setError('Chưa có phiên bản xác nhận hợp lệ từ máy chủ. Hãy tải lại trạng thái trước khi gửi.');
      return;
    }
    const payload = {
      reason: trimmed,
      ...(completionWindow ? { expectedRevision: completionWindow.revision } : {}),
      ...(selectedEvidenceIds.length > 0 ? { evidenceIds: selectedEvidenceIds.slice(0, 10) } : {}),
    };
    void mutate('disputes', payload, {
      disputeReadback: true,
      successNotice: 'Đã gửi tranh chấp lên máy chủ và đồng bộ trạng thái hồ sơ.',
      onSuccess: () => {
        setDisputeReason('');
        setSelectedEvidenceIds([]);
      },
    });
  };

  const submitCanonicalResponse = event => {
    event.preventDefault();
    const trimmed = disputeResponseReason.trim();
    if (trimmed.length < 10 || trimmed.length > 2000) return;
    if (!Number.isSafeInteger(canonical?.revision) || canonical.revision < 1) {
      setError('Chưa có phiên bản hồ sơ tranh chấp hợp lệ. Hãy bấm tải lại chi tiết tranh chấp.');
      return;
    }
    const payload = {
      action: effectiveResponseAction,
      expectedRevision: canonical.revision,
      reason: trimmed,
      ...(selectedEvidenceIds.length > 0 ? { evidenceIds: selectedEvidenceIds.slice(0, 10) } : {}),
    };
    void mutate('disputes/evidence', payload, {
      disputeReadback: true,
      successNotice: effectiveResponseAction === 'reconsider'
        ? 'Đã gửi yêu cầu xem xét lại phán quyết.'
        : 'Đã bổ sung giải trình và minh chứng cho hồ sơ tranh chấp.',
      onSuccess: () => {
        setDisputeResponseReason('');
        setSelectedEvidenceIds([]);
      },
    });
  };

  const canonicalStatusCopy = canonical
    ? (appealStatusLabels[canonical.status] || 'Đang xử lý tranh chấp')
    : null;
  const legacyDisputeStatusCopy = data?.dispute
    ? (legacyDisputeStatusLabels[data.dispute.status] || 'Đang chờ Admin xem xét')
    : null;

  return (
    <>
      <section className="lesson-section-box" aria-label="Xác nhận hoàn thành và minh chứng">
        <div className="wallet-sandbox__panel-heading">
          <TNMIcon name="completion_review" size={32} confirmed={true} />
          <h3>Xác nhận hoàn thành &amp; minh chứng</h3>
        </div>
        {error && <p role="alert" className="wallet-sandbox__alert">{error}</p>}
        {disputeNotice && <p role="status" className="wallet-sandbox__status">{disputeNotice}</p>}
        {!data ? (
          <p role="status" className="wallet-sandbox__status">{error ? 'Chưa tải được trạng thái. Bạn có thể bấm tải lại bên dưới.' : 'Đang tải trạng thái xác nhận…'}</p>
        ) : (
          <>
            <p role="status" className="wallet-sandbox__status">{completionStatus}</p>
            {!outcome && data.status === 'scheduled' && hasValidCompletionWindow && (
              <p>Thời gian xác nhận: {formatViDateTime(completionWindow.opensAt)} – {formatViDateTime(completionWindow.deadlineAt)} (giờ Việt Nam).</p>
            )}

            {attendanceState?.error && <p role="status" className="wallet-sandbox__status">{attendanceState.error}</p>}
            {['in_person', 'online'].includes(attendanceState?.attendance?.format) && (
              <>
                <h4>Điểm danh buổi học</h4>
                <ul className="wallet-sandbox__list-compact">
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
              <p className="wallet-sandbox__escrow-line">
                <TNMIcon name="escrow_held" size={20} />
                <span>Escrow: {financialMoney(data.escrow.amount_minor)}</span> · {escrowStatusLabel[data.escrow.status] || 'Đang cập nhật'}
              </p>
            )}

            {data.report && (
              <>
                <h4>Báo cáo Tutor</h4>
                <p className="wallet-sandbox__prewrap">{data.report}</p>
              </>
            )}

            <ul className="wallet-sandbox__evidence-list">
              {Array.from(readyEvidence.values(), e => {
                const isAttendance = e.purpose === 'attendance' && !adminDisputeId;
                const defaultKey = isAttendance ? `${e.id}:watermark` : e.id;
                const originalKey = `${e.id}:original`;
                return (
                  <li key={e.id}>
                    <div className="wallet-sandbox__action-row">
                      <Button variant="secondary" onClick={() => showImage(e.id, isAttendance ? 'watermark' : undefined, e.lessonId)}>
                        {isAttendance ? `Xem ảnh điểm danh đóng dấu ${e.id.slice(0, 8)}` : `Xem ảnh minh chứng ${e.id.slice(0, 8)}`}
                      </Button>
                      {isAttendance && (
                        <Button variant="secondary" size="sm" className="wallet-sandbox__outline-btn" onClick={() => showImage(e.id, 'original', e.lessonId)}>
                          Xem ảnh gốc {e.id.slice(0, 8)}
                        </Button>
                      )}
                    </div>
                    {images[defaultKey] && (
                      <img
                        className="wallet-sandbox__media-img"
                        src={images[defaultKey]}
                        alt={isAttendance ? 'Minh chứng điểm danh có đóng dấu' : 'Minh chứng kết quả buổi học'}
                        onError={() => {
                          setImages(p => ({ ...p, [defaultKey]: null }));
                          setError('Quyền xem ảnh đã hết hạn. Bấm xem ảnh để lấy quyền mới.');
                        }}
                      />
                    )}
                    {isAttendance && images[originalKey] && (
                      <img
                        className="wallet-sandbox__media-img"
                        src={images[originalKey]}
                        alt="Minh chứng điểm danh gốc"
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
              <form
                className="wallet-sandbox__form-stack"
                onSubmit={e => {
                  e.preventDefault();
                  mutate('completion-submit', {
                    report,
                    evidenceIds: readyCompletionEvidence.slice(0, 5).map(item => item.id),
                  });
                }}
              >
                <label className="wallet-sandbox__field">
                  Báo cáo kết quả buổi học
                  <textarea className="wallet-sandbox__control" required minLength={20} maxLength={5000} disabled={busy} value={report} onChange={e => setReport(e.target.value)} />
                </label>
                <label className="wallet-sandbox__field">
                  Ảnh minh chứng cuối buổi
                  <input className="wallet-sandbox__file" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e => {
                    const nextFile = e.target.files?.[0];
                    e.target.value = '';
                    void upload(nextFile);
                  }} />
                </label>
                <p>Ít nhất 1, tối đa 5 ảnh. Không yêu cầu ảnh khuôn mặt hoặc giấy tờ cá nhân. Thời gian nhận ảnh do máy chủ ghi nhận; không xác nhận giờ chụp bằng EXIF.</p>
                <div className="wallet-sandbox__action-row">
                  <Button type="submit" disabled={busy || !readyCompletionEvidence.length}>
                    Gửi Learner xác nhận
                  </Button>
                </div>
              </form>
            )}

            {canConfirm && (
              <form
                className="wallet-sandbox__form-stack"
                onSubmit={e => {
                  e.preventDefault();
                  if (confirmed && attendanceAnswered && assessment.trim().length >= 10) submitTeachingReview('approve');
                }}
              >
                <label className="wallet-sandbox__field">
                  Đánh giá việc hoàn thành
                  <textarea className="wallet-sandbox__control" required minLength={10} maxLength={2000} disabled={busy} value={assessment} onChange={e => setAssessment(e.target.value)} />
                </label>
                <label className="wallet-sandbox__field">
                  <span className="wallet-sandbox__field-icon-label">
                    <TNMIcon name="lesson_rating" size={18} /> Điểm chất lượng (không bắt buộc)
                  </span>
                  <select className="wallet-sandbox__control" disabled={busy} value={rating} onChange={e => setRating(e.target.value)}>
                    <option value="">Chưa chấm điểm</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => <option key={n} value={n}>{n} / 10</option>)}
                  </select>
                </label>
                <label className="wallet-sandbox__check">
                  <input type="checkbox" disabled={busy} checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
                  <span>{completionWindow ? 'Tôi xác nhận buổi học đã hoàn thành.' : 'Tôi đã xem báo cáo, minh chứng và xác nhận buổi học đã hoàn thành.'}</span>
                </label>
                {attendanceRequired && [
                  ['Gia sư có đi dạy đúng giờ không?', 'punctual', punctual, setPunctual],
                  ['Gia sư có dạy đủ thời lượng buổi học không?', 'full-duration', fullDuration, setFullDuration],
                ].map(([question, name, value, setValue]) => (
                  <fieldset key={name} className="wallet-sandbox__radio-group">
                    <legend>{question}</legend>
                    <div className="wallet-sandbox__radio-options">
                      {[['yes', 'Có'], ['no', 'Không']].map(([answer, label]) => (
                        <label key={answer} className="wallet-sandbox__radio">
                          <input type="radio" disabled={busy} name={`${lessonId}-${name}`} value={answer} checked={value === answer} onChange={() => setValue(answer)} />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
                <div className="wallet-sandbox__action-row">
                  <Button type="submit" disabled={busy || !confirmed || !attendanceAnswered || assessment.trim().length < 10}>
                    Xác nhận hoàn thành
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy || assessment.trim().length < 10}
                    onClick={() => submitTeachingReview(completionWindow ? 'decline' : 'dispute')}>
                    {completionWindow ? 'Xác nhận chưa hoàn thành' : 'Phản đối · Khóa escrow'}
                  </Button>
                </div>
              </form>
            )}

            {displayedAssessment?.assessment && (
              <p className="wallet-sandbox__prewrap">
                Đánh giá hoàn thành: {displayedAssessment.assessment}{displayedAssessment.rating ? ` · ${displayedAssessment.rating} / 10` : ''}
              </p>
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

            {(hasExistingDispute || canDispute) && (
              <div className="wallet-sandbox__dispute-card" aria-label="Tranh chấp và khiếu nại buổi học">
                {hasExistingDispute && (
                  <>
                    <div className="wallet-sandbox__dispute-head">
                      <div>
                        <strong>Trạng thái tranh chấp: {canonicalStatusCopy || legacyDisputeStatusCopy}</strong>
                        {canonical?.queuedAt && (
                          <span className="wallet-sandbox__dispute-meta">
                            Tiếp nhận lúc: {formatViDateTime(canonical.queuedAt)}
                          </span>
                        )}
                      </div>
                      {isParticipant && !adminDisputeId && (
                        <div className="wallet-sandbox__action-row">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            aria-expanded={disputeDetailOpen}
                            aria-controls={disputeDetailId}
                            disabled={busy || disputeLoading}
                            onClick={() => {
                              if (disputeDetailOpen) {
                                setDisputeDetailOpen(false);
                              } else {
                                void readDisputeState({ openPanel: true });
                              }
                            }}
                          >
                            {disputeDetailOpen ? 'Thu gọn chi tiết' : 'Xem chi tiết tranh chấp'}
                          </Button>
                          {disputeDetailOpen && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="wallet-sandbox__outline-btn"
                              disabled={busy || disputeLoading}
                              onClick={() => void readDisputeState({ openPanel: true })}
                            >
                              {disputeLoading ? 'Đang tải…' : 'Tải lại chi tiết tranh chấp'}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>

                    {disputeLoading && <p role="status" className="wallet-sandbox__status">Đang tải chi tiết hồ sơ tranh chấp…</p>}

                    {(disputeDetailOpen || adminDisputeId) && (
                      <div id={disputeDetailId} className="wallet-sandbox__dispute-detail">
                        {(canonical?.initialReason || data.dispute?.reason) && (
                          <p className="wallet-sandbox__prewrap">
                            <strong>Nội dung khiếu nại ban đầu:</strong> {canonical?.initialReason || data.dispute?.reason}
                          </p>
                        )}
                        {canonical?.reviewDeadlineAt && (
                          <p>
                            <strong>Hạn xem xét dự kiến:</strong> {formatViDateTime(canonical.reviewDeadlineAt)}
                          </p>
                        )}
                        {canonical?.reopenedAt && (
                          <p>
                            <strong>Đã mở xem xét lại lúc:</strong> {formatViDateTime(canonical.reopenedAt)}
                          </p>
                        )}
                        {canonical?.closedAt && (
                          <p>
                            <strong>Đã đóng hồ sơ lúc:</strong> {formatViDateTime(canonical.closedAt)}
                          </p>
                        )}
                        {canonical?.responses?.length > 0 && (
                          <div className="wallet-sandbox__dispute-detail">
                            <strong>Giải trình đã ghi nhận ({canonical.responses.length})</strong>
                            <ul className="wallet-sandbox__list-compact">
                              {canonical.responses.map((item, index) => (
                                <li key={item.id || index}>
                                  <span>{item.reason || item.content || 'Đã ghi nhận giải trình'}</span>
                                  {(item.createdAt || item.submittedAt) && (
                                    <small className="wallet-sandbox__dispute-meta">
                                      {formatViDateTime(item.createdAt || item.submittedAt)}
                                    </small>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {canonical?.hasPublishedDecision && (
                          <p className="wallet-sandbox__prewrap">
                            <strong>Phán quyết hiện hành:</strong>{' '}
                            {decisionOutcomeLabels[canonical.decisionOutcome] || 'Đã công bố kết quả'}
                            {canonical.decisionReason ? ` — ${canonical.decisionReason}` : ''}
                            {canonical.decisionPublishedAt ? ` (${formatViDateTime(canonical.decisionPublishedAt)})` : ''}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}

                {!completionWindow && role === 'learner' && data.status === 'disputed' && canUploadDisputePhoto && (
                  <DisputePhotoUpload
                    busy={busy}
                    label="Thêm ảnh phản hồi"
                    onSelect={nextFile => void upload(nextFile, { forDispute: true })}
                  />
                )}

                {!completionWindow && role === 'tutor' && data.status === 'disputed' && (
                  <p>
                    Hồ sơ đang được Admin đối soát từ báo cáo và minh chứng đã nộp.
                  </p>
                )}

                {canDispute && (
                  <form onSubmit={submitOpenDispute} className="wallet-sandbox__form-stack">
                    {canUploadDisputePhoto && (
                      <DisputePhotoUpload
                        busy={busy}
                        label="Tải ảnh minh chứng đính kèm (tùy chọn)"
                        onSelect={nextFile => void upload(nextFile, { forDispute: true })}
                      />
                    )}
                    {completionWindow && (
                      <DisputeEvidenceCheckboxes
                        items={selectableDisputeEvidence}
                        selectedIds={selectedEvidenceIds}
                        busy={busy}
                        onToggle={toggleEvidenceId}
                        legend="Minh chứng buổi học đính kèm (tối đa 10 ảnh)"
                      />
                    )}
                    <label className="wallet-sandbox__field">
                      {completionWindow ? 'Lý do tranh chấp / khiếu nại buổi học' : 'Lý do tranh chấp trong thời hạn 24 giờ'}
                      <textarea
                        className="wallet-sandbox__control"
                        required
                        minLength={10}
                        maxLength={2000}
                        disabled={busy}
                        value={disputeReason}
                        onChange={e => setDisputeReason(e.target.value)}
                      />
                    </label>
                    <div className="wallet-sandbox__action-row">
                      <Button type="submit" disabled={busy || disputeReason.trim().length < 10}>
                        Mở tranh chấp · Khóa escrow
                      </Button>
                    </div>
                  </form>
                )}

                {canCanonicalMutate && (
                  canonical.revision === null ? (
                    <p role="status" className="wallet-sandbox__status">
                      Chưa có phiên bản hồ sơ tranh chấp hiện tại. Hãy bấm tải lại chi tiết tranh chấp trước khi gửi phản hồi.
                    </p>
                  ) : (
                    <form onSubmit={submitCanonicalResponse} className="wallet-sandbox__form-stack">
                      {canCanonicalRespond && canCanonicalReconsider && (
                        <label className="wallet-sandbox__field">
                          Hình thức gửi
                          <select
                            className="wallet-sandbox__control"
                            disabled={busy}
                            value={disputeResponseAction}
                            onChange={e => setDisputeResponseAction(e.target.value)}
                          >
                            <option value="respond">Bổ sung giải trình &amp; minh chứng</option>
                            <option value="reconsider">Yêu cầu xem xét lại phán quyết</option>
                          </select>
                        </label>
                      )}
                      {canUploadDisputePhoto && (
                        <DisputePhotoUpload
                          busy={busy}
                          label="Tải thêm ảnh minh chứng (PNG/JPEG/WebP, tối đa 5 MiB)"
                          onSelect={nextFile => void upload(nextFile, { forDispute: true })}
                        />
                      )}
                      <DisputeEvidenceCheckboxes
                        items={selectableDisputeEvidence}
                        selectedIds={selectedEvidenceIds}
                        busy={busy}
                        onToggle={toggleEvidenceId}
                        legend="Chọn minh chứng đính kèm (tối đa 10 ảnh)"
                      />
                      <label className="wallet-sandbox__field">
                        {effectiveResponseAction === 'reconsider' ? 'Lý do yêu cầu xem xét lại' : 'Nội dung giải trình bổ sung'}
                        <textarea
                          className="wallet-sandbox__control"
                          required
                          minLength={10}
                          maxLength={2000}
                          disabled={busy}
                          value={disputeResponseReason}
                          onChange={e => setDisputeResponseReason(e.target.value)}
                        />
                      </label>
                      <div className="wallet-sandbox__action-row">
                        <Button type="submit" disabled={busy || disputeResponseReason.trim().length < 10}>
                          {effectiveResponseAction === 'reconsider' ? 'Gửi yêu cầu xem xét lại' : 'Gửi giải trình bổ sung'}
                        </Button>
                      </div>
                    </form>
                  )
                )}
              </div>
            )}

            {data.dispute?.decision && (
              <p className="wallet-sandbox__prewrap">
                Quyết định Admin: {decisionOutcomeLabels[data.dispute.decision.outcome] || 'Đã có kết quả'} — {data.dispute.decision.reason}
              </p>
            )}

            {['awaiting_learner_confirmation', 'disputed'].includes(data.status) && (
              <p>Tiền tiếp tục được giữ khi chưa có quyết định hợp lệ. Không tự động giải ngân nếu Learner chưa phản hồi.</p>
            )}
          </>
        )}
        <div className="wallet-sandbox__action-row">
          <Button variant="secondary" size="sm" className="wallet-sandbox__outline-btn" disabled={busy} onClick={() => setVersion(v => v + 1)}>Tải lại xác nhận</Button>
        </div>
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
