import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../api/client.js';
import { contextSnapshot, snapshotCurrent } from '../../api/session-context.js';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';

const UUID_ANY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isUuid = value => typeof value === 'string' && UUID_ANY_RE.test(value.trim());
const isUuidV4 = value => typeof value === 'string' && UUID_V4_RE.test(value.trim());

const CLOSED_APPEAL_STATUSES = ['accepted', 'rejected', 'upheld', 'overturned', 'closed', 'finalized'];

const ISSUE_KIND_LABELS = {
  teaching_outcome: 'Kết quả giảng dạy buổi học',
  absence: 'Vắng mặt buổi học',
  attendance: 'Điểm danh buổi học',
  termination: 'Chấm dứt lớp học',
  learning_material: 'Tài liệu & bài tập buổi học',
  financial_calculation: 'Tính toán học phí',
};

const APPEAL_STATUS_META = {
  open: { label: 'Đang chờ xử lý', tone: 'warning' },
  queued: { label: 'Đang chờ xử lý', tone: 'warning' },
  pending: { label: 'Đang chờ xử lý', tone: 'warning' },
  in_review: { label: 'Đang xem xét', tone: 'info' },
  under_review: { label: 'Đang xem xét', tone: 'info' },
  decided: { label: 'Đã công bố phán quyết', tone: 'info' },
  awaiting_acceptance: { label: 'Chờ hai bên xác nhận', tone: 'info' },
  published: { label: 'Đã công bố phán quyết', tone: 'info' },
  reopened: { label: 'Đang xem xét lại', tone: 'warning' },
  reconsideration_requested: { label: 'Chờ đánh giá xem xét lại', tone: 'warning' },
  finalized: { label: 'Đã chốt chung thẩm', tone: 'success' },
  closed: { label: 'Đã đóng hồ sơ', tone: 'success' },
  accepted: { label: 'Chấp nhận khiếu nại', tone: 'success' },
  overturned: { label: 'Chấp nhận khiếu nại', tone: 'success' },
  upheld: { label: 'Giữ nguyên quyết định', tone: 'neutral' },
  rejected: { label: 'Không chấp nhận khiếu nại', tone: 'neutral' },
};

const ROLE_LABELS = {
  learner: 'Học viên',
  tutor: 'Gia sư',
};

const SUBMISSION_KIND_LABELS = {
  initial: 'Khiếu nại ban đầu',
  response: 'Giải trình bổ sung',
  reconsideration: 'Yêu cầu xem xét lại',
};

const EVIDENCE_PURPOSE_LABELS = {
  completion: 'Ảnh minh chứng buổi học',
  attendance: 'Ảnh điểm danh',
  no_show: 'Ảnh phản ánh vắng mặt',
  dispute: 'Ảnh minh chứng tranh chấp',
  material: 'Minh chứng tài liệu / bài tập',
};

const OUTCOME_LABELS = {
  release: 'Xác nhận hoàn thành · Giải ngân cho gia sư',
  completed: 'Xác nhận hoàn thành · Giải ngân cho gia sư',
  refund: 'Chưa hoàn thành · Hoàn học phí cho học viên',
  not_completed: 'Chưa hoàn thành · Hoàn học phí cho học viên',
  verified_absence: 'Xác nhận vắng mặt',
  not_verified: 'Không xác nhận vắng mặt',
  force_majeure: 'Bất khả kháng (miễn trừ)',
  verified: 'Xác nhận điểm danh hợp lệ',
  attendance_verified: 'Xác nhận điểm danh hợp lệ',
  rejected: 'Không xác nhận điểm danh',
  attendance_rejected: 'Không xác nhận điểm danh',
  termination_exempt: 'Chấm dứt lớp được miễn trừ',
  termination_chargeable: 'Chấm dứt lớp có tính phí',
  material_qualified: 'Tài liệu / bài tập đạt yêu cầu',
  material_not_qualified: 'Tài liệu / bài tập chưa đạt yêu cầu',
  ledger_reconcile: 'Điều chỉnh đối soát học phí',
  ledger_no_discrepancy: 'Giữ nguyên đối soát học phí',
};

const CASE_OUTCOMES_BY_KIND = {
  teaching_outcome: [
    { value: 'release', canonicalValue: 'completed', label: OUTCOME_LABELS.release },
    { value: 'refund', canonicalValue: 'not_completed', label: OUTCOME_LABELS.refund },
  ],
  absence: [
    { value: 'verified_absence', canonicalValue: 'verified_absence', label: OUTCOME_LABELS.verified_absence },
    { value: 'not_verified', canonicalValue: 'not_verified', label: OUTCOME_LABELS.not_verified },
    { value: 'force_majeure', canonicalValue: 'force_majeure', label: OUTCOME_LABELS.force_majeure },
  ],
  attendance: [
    { value: 'verified', canonicalValue: 'attendance_verified', label: OUTCOME_LABELS.verified },
    { value: 'rejected', canonicalValue: 'attendance_rejected', label: OUTCOME_LABELS.rejected },
  ],
  termination: [
    { value: 'termination_exempt', canonicalValue: 'termination_exempt', label: OUTCOME_LABELS.termination_exempt },
    { value: 'termination_chargeable', canonicalValue: 'termination_chargeable', label: OUTCOME_LABELS.termination_chargeable },
  ],
  learning_material: [
    { value: 'material_qualified', canonicalValue: 'material_qualified', label: OUTCOME_LABELS.material_qualified },
    { value: 'material_not_qualified', canonicalValue: 'material_not_qualified', label: OUTCOME_LABELS.material_not_qualified },
  ],
  financial_calculation: [
    { value: 'ledger_reconcile', canonicalValue: 'ledger_reconcile', label: OUTCOME_LABELS.ledger_reconcile },
    { value: 'ledger_no_discrepancy', canonicalValue: 'ledger_no_discrepancy', label: OUTCOME_LABELS.ledger_no_discrepancy },
  ],
};

const vnDateTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatDateTime(value) {
  if (!value) return 'Chưa có';
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return 'Chưa rõ';
  return vnDateTime.format(new Date(ts));
}

function shortRef(value) {
  if (typeof value !== 'string' || !value) return '';
  return value.length > 13 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
}

function canonicalDecisionError(result) {
  if (!result) return 'Chưa nhận được phản hồi từ máy chủ.';
  let msg;
  if (result.status === 401) {
    msg = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  } else if (result.status === 403) {
    msg = 'Tài khoản không có quyền quản trị viên để thực hiện quyết định này.';
  } else if (result.status === 404) {
    msg = 'Không tìm thấy hồ sơ khiếu nại trên máy chủ.';
  } else if (result.status === 409) {
    msg = 'Trạng thái hồ sơ hoặc phiên bản xử lý đã thay đổi trên máy chủ. Dữ liệu mới nhất đã được tải lại.';
  } else if (result.status === 400 || result.status === 422) {
    msg = 'Dữ liệu quyết định chưa hợp lệ hoặc hồ sơ không còn ở bước thao tác này.';
  } else if (result.status === 429) {
    msg = 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.';
  } else if (result.code === 'AUTH_ACCOUNT_CONTEXT_CHANGED') {
    msg = 'Ngữ cảnh tài khoản đã thay đổi. Vui lòng tải lại trang trước khi tiếp tục.';
  } else {
    msg = 'Chưa xác nhận được kết quả từ máy chủ. Bạn có thể gửi lại cùng mã giao dịch chống trùng lặp.';
  }
  return result.requestId ? `${msg} Mã yêu cầu: ${result.requestId}` : msg;
}

function resolveAllowedOutcomes(appeal) {
  if (!appeal || typeof appeal !== 'object') return [];
  const base = CASE_OUTCOMES_BY_KIND[appeal.issueKind] || [];
  if (!base.length) return [];
  if (Array.isArray(appeal.allowedOutcomes) && appeal.allowedOutcomes.length > 0) {
    const allowedSet = new Set(appeal.allowedOutcomes);
    return base.filter(opt => allowedSet.has(opt.value) || allowedSet.has(opt.canonicalValue));
  }
  return base;
}

export default function AdminAppealDecision({ disputeId, detail, onMutated, onClose }) {
  const appeal = detail?.canonicalAppeal;
  const isValidAppeal = Boolean(appeal && typeof appeal === 'object' && appeal.id === disputeId);
  const revision = isValidAppeal && Number.isSafeInteger(appeal.revision) && appeal.revision >= 1
    ? appeal.revision
    : null;

  const decisions = useMemo(() => (Array.isArray(appeal?.decisions) ? appeal.decisions : []), [appeal]);
  const submissions = useMemo(() => {
    if (Array.isArray(appeal?.submissions)) return appeal.submissions;
    if (Array.isArray(appeal?.responses)) return appeal.responses;
    return [];
  }, [appeal]);

  const initialDecision = useMemo(() => decisions.find(d => d?.phase === 'initial') || null, [decisions]);
  const finalDecision = useMemo(() => decisions.find(d => d?.phase === 'final') || null, [decisions]);
  const hasInitialDecision = Boolean(appeal?.resolvedAt || initialDecision);
  const isReopened = Boolean(appeal?.reopenedAt || appeal?.status === 'reopened');
  const isFinalized = Boolean(appeal?.finalizedAt || CLOSED_APPEAL_STATUSES.includes(appeal?.status));

  const pendingReconsiderations = useMemo(
    () => submissions.filter(s => s && s.kind === 'reconsideration' && !s.reconsiderationReview && isUuid(String(s.id || '').trim())),
    [submissions]
  );

  const allowedOutcomes = useMemo(() => resolveAllowedOutcomes(appeal), [appeal]);

  const canAssign = Boolean(
    isValidAppeal
    && revision !== null
    && !isFinalized
    && !hasInitialDecision
    && !isReopened
    && (typeof appeal?.canAssign === 'boolean' ? appeal.canAssign : !appeal?.assignedAt)
  );
  const canInitial = Boolean(
    isValidAppeal
    && revision !== null
    && !isFinalized
    && !hasInitialDecision
    && !isReopened
    && allowedOutcomes.length > 0
  );
  const canReviewReconsideration = Boolean(
    isValidAppeal
    && revision !== null
    && !isFinalized
    && pendingReconsiderations.length > 0
  );
  const canFinal = Boolean(
    isValidAppeal
    && revision !== null
    && !isFinalized
    && isReopened
    && !finalDecision
    && pendingReconsiderations.length === 0
    && allowedOutcomes.length > 0
  );

  const readyEvidence = useMemo(() => {
    const raw = Array.isArray(detail?.evidence) ? detail.evidence : [];
    const referencedIds = new Set();
    if (isUuidV4(appeal?.originalEvidenceId)) referencedIds.add(appeal.originalEvidenceId.toLowerCase());
    for (const sub of submissions) {
      for (const eid of sub?.evidenceIds || []) {
        if (isUuidV4(eid)) referencedIds.add(eid.toLowerCase());
      }
    }
    const seen = new Set();
    return raw
      .filter(item => item && item.status === 'ready' && isUuidV4(item.id))
      .filter(item => {
        const key = item.id.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((item, idx) => ({
        id: item.id,
        purposeLabel: EVIDENCE_PURPOSE_LABELS[item.purpose] || 'Minh chứng buổi học',
        uploadedAt: item.uploaded_at || null,
        referencedInAppeal: referencedIds.has(item.id.toLowerCase()),
        index: idx + 1,
      }));
  }, [detail?.evidence, appeal?.originalEvidenceId, submissions]);

  const evidenceLabelById = useMemo(() => {
    const map = new Map();
    for (const item of readyEvidence) {
      map.set(item.id.toLowerCase(), `${item.purposeLabel} #${item.index}`);
    }
    return map;
  }, [readyEvidence]);

  const [outcome, setOutcome] = useState('');
  const [reason, setReason] = useState('');
  const [submissionId, setSubmissionId] = useState('');
  const [reconsiderDecision, setReconsiderDecision] = useState('');
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState([]);
  const [confirmation, setConfirmation] = useState(null);
  const [confirmedChecked, setConfirmedChecked] = useState(false);
  const [formError, setFormError] = useState('');
  const [retryNotice, setRetryNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const inFlightRef = useRef(false);
  const operationRef = useRef(null);
  const prevDisputeIdRef = useRef(disputeId);
  const preserveErrorRef = useRef(false);

  const clearConfirmation = useCallback(() => {
    setConfirmation(null);
    setConfirmedChecked(false);
    setFormError('');
    setRetryNotice('');
  }, []);

  useEffect(() => {
    const disputeChanged = prevDisputeIdRef.current !== disputeId;
    prevDisputeIdRef.current = disputeId;
    setOutcome('');
    setReason('');
    setSubmissionId(pendingReconsiderations.length === 1 ? pendingReconsiderations[0].id : '');
    setReconsiderDecision('');
    setSelectedEvidenceIds([]);
    setConfirmation(null);
    setConfirmedChecked(false);
    if (disputeChanged || !preserveErrorRef.current) {
      setFormError('');
    }
    preserveErrorRef.current = false;
    setRetryNotice('');
    operationRef.current = null;
  }, [disputeId, revision, pendingReconsiderations]);

  const toggleEvidence = id => {
    setSelectedEvidenceIds(prev => (
      prev.includes(id) ? prev.filter(item => item !== id) : (prev.length < 10 ? [...prev, id] : prev)
    ));
    clearConfirmation();
  };

  const prepareAssign = () => {
    if (busy || !canAssign || revision === null) return;
    setFormError('');
    setRetryNotice('');
    setConfirmedChecked(false);
    setConfirmation({
      action: 'assign',
      title: 'Nhận thụ lý hồ sơ khiếu nại',
      payload: {
        action: 'assign',
        expectedRevision: revision,
      },
      summaryRows: [
        { label: 'Thao tác', value: 'Nhận thụ lý & bắt đầu đối soát' },
        { label: 'Loại hồ sơ', value: ISSUE_KIND_LABELS[appeal.issueKind] || 'Khiếu nại buổi học' },
        { label: 'Phiên bản hồ sơ', value: `#${revision}` },
      ],
    });
  };

  const prepareDecision = (e, phaseAction) => {
    e.preventDefault();
    if (busy || revision === null) return;
    setFormError('');
    setRetryNotice('');

    const selectedOpt = allowedOutcomes.find(opt => opt.value === outcome);
    if (!selectedOpt) {
      setFormError('Vui lòng chọn kết quả phán quyết phù hợp với loại hồ sơ này.');
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
      setFormError('Lý do và căn cứ phán quyết phải từ 10 đến 2.000 ký tự.');
      return;
    }

    const validEvidenceRefs = selectedEvidenceIds.filter(id => readyEvidence.some(ev => ev.id === id)).slice(0, 10);
    const payload = {
      action: phaseAction,
      expectedRevision: revision,
      outcome: selectedOpt.value,
      reason: trimmedReason,
      ...(validEvidenceRefs.length > 0 ? { evidenceIds: validEvidenceRefs } : {}),
    };

    setConfirmedChecked(false);
    setConfirmation({
      action: phaseAction,
      title: phaseAction === 'final' ? 'Công bố phán quyết cuối cùng' : 'Công bố phán quyết ban đầu',
      payload,
      summaryRows: [
        { label: 'Thao tác', value: phaseAction === 'final' ? 'Phán quyết cuối cùng (sau xem xét lại)' : 'Phán quyết ban đầu' },
        { label: 'Loại hồ sơ', value: ISSUE_KIND_LABELS[appeal.issueKind] || 'Khiếu nại buổi học' },
        { label: 'Phiên bản hồ sơ', value: `#${revision}` },
        { label: 'Kết quả phán quyết', value: selectedOpt.label },
        { label: 'Minh chứng tham chiếu', value: validEvidenceRefs.length > 0 ? `${validEvidenceRefs.length} minh chứng` : 'Không đính kèm thêm' },
        { label: 'Căn cứ quyết định', value: trimmedReason },
      ],
    });
  };

  const prepareReconsiderationReview = e => {
    e.preventDefault();
    if (busy || !canReviewReconsideration || revision === null) return;
    setFormError('');
    setRetryNotice('');

    const targetSubmission = pendingReconsiderations.find(item => item.id === submissionId)
      || (pendingReconsiderations.length === 1 ? pendingReconsiderations[0] : null);
    if (!targetSubmission) {
      setFormError('Vui lòng chọn yêu cầu xem xét lại cần đánh giá.');
      return;
    }
    if (reconsiderDecision !== 'accept' && reconsiderDecision !== 'reject') {
      setFormError('Vui lòng chọn kết luận đánh giá yêu cầu xem xét lại.');
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
      setFormError('Lý do đánh giá yêu cầu xem xét lại phải từ 10 đến 2.000 ký tự.');
      return;
    }

    const accepted = reconsiderDecision === 'accept';
    const validEvidenceRefs = selectedEvidenceIds.filter(id => readyEvidence.some(ev => ev.id === id)).slice(0, 10);
    const payload = {
      action: 'review_reconsideration',
      expectedRevision: revision,
      submissionId: targetSubmission.id,
      accepted,
      reason: trimmedReason,
      ...(validEvidenceRefs.length > 0 ? { evidenceIds: validEvidenceRefs } : {}),
    };

    setConfirmedChecked(false);
    setConfirmation({
      action: 'review_reconsideration',
      title: 'Đánh giá yêu cầu xem xét lại',
      payload,
      summaryRows: [
        { label: 'Thao tác', value: 'Đánh giá yêu cầu xem xét lại phán quyết' },
        { label: 'Kết luận', value: accepted ? 'Đủ điều kiện — Mở xem xét lại hồ sơ' : 'Không đủ điều kiện — Giữ nguyên phán quyết ban đầu' },
        { label: 'Phiên bản hồ sơ', value: `#${revision}` },
        { label: 'Minh chứng tham chiếu', value: validEvidenceRefs.length > 0 ? `${validEvidenceRefs.length} minh chứng` : 'Không đính kèm thêm' },
        { label: 'Căn cứ đánh giá', value: trimmedReason },
      ],
    });
  };

  const executeConfirmed = async () => {
    if (!confirmation || !confirmedChecked || inFlightRef.current || busy) return;
    const snapshot = contextSnapshot();
    const opKey = JSON.stringify([snapshot?.context?.accountId || '', disputeId, confirmation.payload]);
    if (!operationRef.current || operationRef.current.key !== opKey) {
      operationRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    inFlightRef.current = true;
    setBusy(true);
    setFormError('');
    setRetryNotice('');

    try {
      const result = await apiClient(`/api/admin/finance/disputes/${encodeURIComponent(disputeId)}/resolve`, {
        method: 'POST',
        body: {
          operationId: operationRef.current.id,
          ...confirmation.payload,
        },
      });
      if (!snapshotCurrent(snapshot)) return;

      if (!result.ok) {
        const msg = canonicalDecisionError(result);
        setFormError(msg);
        if (result.status === 0 || result.status >= 500 || result.status === 429) {
          setRetryNotice('Chưa xác nhận được phản hồi từ máy chủ. Nhấn xác nhận lại để gửi tiếp cùng mã chống trùng lặp.');
        } else {
          operationRef.current = null;
          if (result.status === 409) {
            preserveErrorRef.current = true;
            setConfirmation(null);
            setConfirmedChecked(false);
            await onMutated?.('', { keepError: true, conflictOnly: true });
          }
        }
        return;
      }

      operationRef.current = null;
      const doneAction = confirmation.action;
      setConfirmation(null);
      setConfirmedChecked(false);
      setOutcome('');
      setReason('');
      setReconsiderDecision('');
      setSelectedEvidenceIds([]);

      const successNotice = doneAction === 'assign'
        ? 'Đã nhận thụ lý hồ sơ khiếu nại và đồng bộ dữ liệu mới nhất.'
        : doneAction === 'review_reconsideration'
          ? 'Đã ghi nhận kết quả đánh giá yêu cầu xem xét lại và đồng bộ hồ sơ.'
          : doneAction === 'final'
            ? 'Đã công bố phán quyết cuối cùng và đồng bộ trạng thái hồ sơ.'
            : 'Đã công bố phán quyết ban đầu và đồng bộ trạng thái hồ sơ.';

      await onMutated?.(successNotice, { keepError: false });
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  if (!isValidAppeal) {
    return (
      <div className="admin-detail-group" style={{ marginTop: 14 }}>
        <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
          Dữ liệu hồ sơ khiếu nại không khớp với tranh chấp đang chọn. Vui lòng tải lại chi tiết trước khi thao tác.
        </p>
      </div>
    );
  }

  const statusMeta = APPEAL_STATUS_META[appeal.status] || { label: 'Đang xử lý', tone: 'neutral' };
  const deadlineTs = Date.parse(appeal.reviewDeadlineAt);
  const isOverdue = Boolean(
    !isFinalized
    && !hasInitialDecision
    && (appeal.attentionRequired === true || (Number.isFinite(deadlineTs) && Date.now() > deadlineTs))
  );

  const acceptance = appeal.decisionAcceptance && typeof appeal.decisionAcceptance === 'object'
    ? appeal.decisionAcceptance
    : null;
  const acceptedRoles = Array.isArray(acceptance?.acceptedRoles)
    ? acceptance.acceptedRoles.filter(r => r === 'learner' || r === 'tutor')
    : [];

  const phaseDecisionAction = canFinal ? 'final' : canInitial ? 'initial' : null;
  const trimmedReasonLen = reason.trim().length;

  return (
    <section className="admin-detail-group" aria-label="Xử lý hồ sơ khiếu nại buổi học" style={{ marginTop: 14, display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div>
          <strong style={{ fontSize: '1.02rem', display: 'block' }}>
            {ISSUE_KIND_LABELS[appeal.issueKind] || 'Hồ sơ khiếu nại'}
            {appeal.subjectRole && ROLE_LABELS[appeal.subjectRole] ? ` · ${ROLE_LABELS[appeal.subjectRole]}` : ''}
          </strong>
          <span className="admin-api-muted">
            Phiên bản hồ sơ #{revision ?? 'Chưa xác định'}
          </span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          {isOverdue && <Badge tone="danger">Quá hạn SLA · Ưu tiên xử lý</Badge>}
        </div>
      </div>

      <dl className="admin-detail-grid" style={{ margin: 0 }}>
        {appeal.queuedAt && (
          <div>
            <dt>Tiếp nhận hàng chờ</dt>
            <dd>{formatDateTime(appeal.queuedAt)}</dd>
          </div>
        )}
        {appeal.reviewDeadlineAt && (
          <div>
            <dt>Hạn SLA Admin (24 giờ)</dt>
            <dd>{formatDateTime(appeal.reviewDeadlineAt)}</dd>
          </div>
        )}
        {appeal.assignedAt && (
          <div>
            <dt>Bắt đầu thụ lý</dt>
            <dd>{formatDateTime(appeal.assignedAt)}</dd>
          </div>
        )}
        {appeal.resolvedAt && (
          <div>
            <dt>Công bố phán quyết ban đầu</dt>
            <dd>{formatDateTime(appeal.resolvedAt)}</dd>
          </div>
        )}
        {appeal.reconsiderationDeadlineAt && !isFinalized && (
          <div>
            <dt>Hạn xác nhận / xem xét lại</dt>
            <dd>{formatDateTime(appeal.reconsiderationDeadlineAt)}</dd>
          </div>
        )}
        {appeal.reopenedAt && (
          <div>
            <dt>Mở xem xét lại</dt>
            <dd>{formatDateTime(appeal.reopenedAt)}</dd>
          </div>
        )}
        {appeal.finalizedAt && (
          <div>
            <dt>Đóng hồ sơ</dt>
            <dd>{formatDateTime(appeal.finalizedAt)}</dd>
          </div>
        )}
      </dl>

      <p className="admin-api-muted" style={{ margin: 0 }}>
        SLA 24 giờ tính từ thời điểm hồ sơ vào hàng chờ Admin; tiếp quản, bổ sung minh chứng hoặc mở xem xét lại không làm mới hạn xử lý.
      </p>

      {submissions.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong style={{ fontSize: '0.9rem' }}>Diễn biến giải trình &amp; yêu cầu ({submissions.length})</strong>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8 }}>
            {submissions.map((sub, idx) => (
              <li key={sub.id || idx} style={{ overflowWrap: 'anywhere', fontSize: '0.86rem' }}>
                <div>
                  <strong>{SUBMISSION_KIND_LABELS[sub.kind] || 'Giải trình'}</strong>
                  {sub.actorRole && ROLE_LABELS[sub.actorRole] ? ` · ${ROLE_LABELS[sub.actorRole]}` : ''}
                  {sub.submittedAt ? ` · ${formatDateTime(sub.submittedAt)}` : ''}
                </div>
                {sub.reason && <p style={{ margin: '4px 0' }}>{sub.reason}</p>}
                {Array.isArray(sub.evidenceIds) && sub.evidenceIds.length > 0 && (
                  <div className="admin-api-muted" style={{ fontSize: '0.8rem' }}>
                    Minh chứng đính kèm: {sub.evidenceIds.map(eid => evidenceLabelById.get(String(eid).toLowerCase()) || shortRef(eid)).join(', ')}
                  </div>
                )}
                {sub.kind === 'reconsideration' && (
                  <div style={{ fontSize: '0.82rem', marginTop: 4, fontWeight: 600 }}>
                    {sub.reconsiderationReview
                      ? `Kết quả đánh giá xem xét lại: ${sub.reconsiderationReview.qualifies ? 'Đủ điều kiện mở lại' : 'Không đủ điều kiện'}${sub.reconsiderationReview.reason ? ` — ${sub.reconsiderationReview.reason}` : ''}`
                      : 'Đang chờ Admin đánh giá yêu cầu xem xét lại.'}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {decisions.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong style={{ fontSize: '0.9rem' }}>Phán quyết đã công bố</strong>
          {decisions.map((dec, idx) => (
            <div key={dec.decisionId || dec.id || idx} className="admin-api-detail-card">
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 }}>
                <strong>{dec.phase === 'final' ? 'Phán quyết cuối cùng' : 'Phán quyết ban đầu'}</strong>
                {dec.decidedAt && <span className="admin-api-muted">{formatDateTime(dec.decidedAt)}</span>}
              </div>
              <div>{OUTCOME_LABELS[dec.outcome] || 'Đã ghi nhận kết quả'}</div>
              {dec.reason && <p style={{ margin: '4px 0 0', fontSize: '0.85rem', overflowWrap: 'anywhere' }}>{dec.reason}</p>}
            </div>
          ))}
          {acceptance && (
            <p className="admin-api-muted" style={{ margin: 0 }}>
              <strong>Xác nhận của hai bên:</strong>{' '}
              {acceptedRoles.length > 0
                ? acceptedRoles.map(r => ROLE_LABELS[r]).join(', ')
                : 'Chưa có bên nào xác nhận'}
              {acceptance.finalizedByAgreement ? ' · Hồ sơ đã đóng sớm theo đồng thuận.' : ''}
            </p>
          )}
        </div>
      )}

      {revision === null ? (
        <div style={{ display: 'grid', gap: 8 }}>
          <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
            Máy chủ chưa trả về phiên bản hồ sơ hợp lệ. Hãy tải lại chi tiết trước khi thực hiện thao tác quản trị.
          </p>
          <div>
            <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => onMutated?.('', { keepError: false })}>
              Tải lại chi tiết
            </Button>
          </div>
        </div>
      ) : (
        <>
          {!isFinalized && !allowedOutcomes.length && !canReviewReconsideration && (
            <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
              Loại hồ sơ này chưa được cấu hình nhóm phán quyết hợp lệ. Vui lòng tải lại hoặc kiểm tra hồ sơ trên máy chủ.
            </p>
          )}

          {canAssign && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-default-color, #e8e4dc)', background: 'var(--surface-card, #ffffff)' }}>
              <span className="admin-api-muted">
                Hồ sơ chưa có người thụ lý. Bạn có thể nhận thụ lý trước khi ra phán quyết ban đầu.
              </span>
              <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={prepareAssign}>
                Nhận thụ lý hồ sơ
              </Button>
            </div>
          )}

          {(canReviewReconsideration || phaseDecisionAction) && readyEvidence.length > 0 && (
            <fieldset style={{ display: 'grid', gap: 8, margin: 0, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-default-color, #e8e4dc)' }}>
              <legend style={{ fontWeight: 700, fontSize: '0.86rem', paddingInline: 4 }}>
                Minh chứng tham chiếu đính kèm theo quyết định (tùy chọn, tối đa 10)
              </legend>
              {readyEvidence.map(item => {
                const checked = selectedEvidenceIds.includes(item.id);
                const disableMore = !checked && selectedEvidenceIds.length >= 10;
                return (
                  <label key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, cursor: 'pointer', fontSize: '0.86rem' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={busy || disableMore}
                      onChange={() => toggleEvidence(item.id)}
                    />
                    <span>
                      {item.purposeLabel} #{item.index}
                      {item.uploadedAt ? ` · ${formatDateTime(item.uploadedAt)}` : ''}
                      {item.referencedInAppeal ? ' (đã dẫn chiếu trong khiếu nại)' : ''}
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}

          {canReviewReconsideration && (
            <form onSubmit={prepareReconsiderationReview} noValidate style={{ display: 'grid', gap: 12 }}>
              <strong style={{ fontSize: '0.94rem' }}>Đánh giá yêu cầu xem xét lại</strong>
              {pendingReconsiderations.length > 1 && (
                <label className="admin-form-field" style={{ marginTop: 0 }}>
                  <span>Yêu cầu xem xét lại cần đánh giá</span>
                  <select
                    className="admin-select"
                    disabled={busy}
                    value={submissionId}
                    onChange={e => { setSubmissionId(e.target.value); clearConfirmation(); }}
                  >
                    <option value="">Chọn yêu cầu xem xét lại</option>
                    {pendingReconsiderations.map((item, idx) => (
                      <option key={item.id} value={item.id}>
                        Yêu cầu #{idx + 1} · {ROLE_LABELS[item.actorRole] || 'Người dùng'} · {formatDateTime(item.submittedAt)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="admin-form-field" style={{ marginTop: 0 }}>
                <span>Kết luận đánh giá yêu cầu xem xét lại *</span>
                <select
                  className="admin-select"
                  required
                  disabled={busy}
                  value={reconsiderDecision}
                  onChange={e => { setReconsiderDecision(e.target.value); clearConfirmation(); }}
                >
                  <option value="">Chọn kết luận đánh giá</option>
                  <option value="accept">Chấp nhận mở xem xét lại (hồ sơ mở lại để ra phán quyết cuối)</option>
                  <option value="reject">Từ chối yêu cầu xem xét lại (giữ nguyên phán quyết ban đầu)</option>
                </select>
              </label>
              <label className="admin-form-field" style={{ marginTop: 0 }}>
                <span>Căn cứ đánh giá (10–2.000 ký tự) *</span>
                <textarea
                  className="admin-textarea"
                  rows={4}
                  required
                  minLength={10}
                  maxLength={2000}
                  disabled={busy}
                  value={reason}
                  onChange={e => { setReason(e.target.value); clearConfirmation(); }}
                  placeholder="Nêu rõ vì sao minh chứng mới đủ hoặc chưa đủ điều kiện mở xem xét lại..."
                />
                <span className="admin-blind-charcount" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {trimmedReasonLen}/2.000 ký tự
                </span>
              </label>
              <div className="finance-dispute-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button type="submit" variant="primary" disabled={busy}>
                  Xem lại &amp; xác nhận đánh giá
                </Button>
                {onClose && (
                  <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
                    Đóng chi tiết
                  </Button>
                )}
              </div>
            </form>
          )}

          {phaseDecisionAction && (
            <form onSubmit={e => prepareDecision(e, phaseDecisionAction)} noValidate style={{ display: 'grid', gap: 12 }}>
              <strong style={{ fontSize: '0.94rem' }}>
                {phaseDecisionAction === 'final' ? 'Ra phán quyết cuối cùng (sau xem xét lại)' : 'Ra phán quyết ban đầu'}
              </strong>
              <label className="admin-form-field" style={{ marginTop: 0 }}>
                <span>Kết quả phán quyết *</span>
                <select
                  className="admin-select"
                  required
                  disabled={busy}
                  value={outcome}
                  onChange={e => { setOutcome(e.target.value); clearConfirmation(); }}
                >
                  <option value="">Chọn kết quả theo hồ sơ</option>
                  {allowedOutcomes.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
              <label className="admin-form-field" style={{ marginTop: 0 }}>
                <span>Lý do &amp; căn cứ phán quyết (10–2.000 ký tự) *</span>
                <textarea
                  className="admin-textarea"
                  rows={4}
                  required
                  minLength={10}
                  maxLength={2000}
                  disabled={busy}
                  value={reason}
                  onChange={e => { setReason(e.target.value); clearConfirmation(); }}
                  placeholder="Ghi rõ căn cứ đối soát ảnh minh chứng, điểm danh/GPS, báo cáo và giải trình của hai bên..."
                />
                <span className="admin-blind-charcount" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {trimmedReasonLen}/2.000 ký tự
                </span>
              </label>
              <div className="finance-dispute-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button type="submit" variant="primary" disabled={busy}>
                  {phaseDecisionAction === 'final' ? 'Xem lại phán quyết cuối cùng' : 'Xem lại phán quyết ban đầu'}
                </Button>
                {onClose && (
                  <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
                    Đóng chi tiết
                  </Button>
                )}
              </div>
            </form>
          )}

          {!canAssign && !canReviewReconsideration && !phaseDecisionAction && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <p className="admin-api-muted" style={{ margin: 0 }}>
                {isFinalized
                  ? 'Hồ sơ đã đóng chung thẩm và không còn thao tác quyết định mới.'
                  : 'Đã công bố phán quyết ban đầu. Đang chờ hai bên xác nhận hoặc hết thời hạn xem xét lại 24 giờ.'}
              </p>
              {onClose && (
                <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                  Đóng chi tiết
                </Button>
              )}
            </div>
          )}

          {formError && (
            <p role="alert" className="auth-message auth-message--error" style={{ margin: 0 }}>
              {formError}
            </p>
          )}

          {confirmation && (
            <section
              className="admin-detail-group admin-detail-group--warning"
              aria-label="Xác nhận quyết định trên máy chủ"
              style={{ display: 'grid', gap: 10 }}
            >
              <h3 className="admin-detail-group__title" style={{ margin: 0 }}>{confirmation.title}</h3>
              <dl className="admin-detail-grid" style={{ margin: 0 }}>
                {confirmation.summaryRows.map(row => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd style={{ overflowWrap: 'anywhere' }}>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <label className="admin-blind-confirm" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={confirmedChecked}
                  disabled={busy}
                  onChange={e => setConfirmedChecked(e.target.checked)}
                />
                <span>
                  Tôi đã kiểm tra đầy đủ minh chứng, thông tin điểm danh/GPS, báo cáo liên quan và xác nhận thực hiện quyết định này.
                </span>
              </label>
              {retryNotice && (
                <p role="status" className="admin-api-muted" style={{ margin: 0 }}>
                  {retryNotice}
                </p>
              )}
              <div className="admin-blind-submit-row">
                <Button type="button" variant="primary" disabled={busy || !confirmedChecked} onClick={executeConfirmed}>
                  {busy ? 'Đang gửi…' : retryNotice ? 'Thử gửi lại cùng mã giao dịch' : 'Xác nhận gửi máy chủ'}
                </Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={clearConfirmation}>
                  Quay lại chỉnh sửa
                </Button>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}
