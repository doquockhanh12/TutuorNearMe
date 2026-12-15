import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  LogOut,
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import { isApiMode } from '../../api/mode.js';
import { createLessonEvidenceUploadIntent, uploadLessonEvidenceContent } from '../../api/lessons.js';
import {
  acceptAppealDecision,
  createAppeal as createAppealApi,
  fetchAppealDetail,
  fetchAppealLessonEvidence,
  loadAppeals,
  loadAttendanceAppealTargets,
  respondToAppeal,
  selectNewAppealEvidence,
  submitAttendanceEventAppeal,
  submitNoShowAppeal,
} from '../../api/appeals.js';
import { appealLabels, appealTones, appealReasons, issueTargetId, selectAppeals } from '../domain/appeals.js';
import { defaultDestination } from '../auth/authUtils.js';
import LearnerHeader from '../learner/LearnerHeader.jsx';
import { TutorShell } from '../tutor/TutorPages.jsx';
import { PublicHeader } from '../public/PublicChrome.jsx';
import ApiPagination from '../../components/ApiPagination.jsx';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import AppealForm from './AppealForm.jsx';
import AppealEvidence from './AppealEvidence.jsx';
import AccountDisciplineHistory from './AccountDisciplineHistory.jsx';
import UserSupportPanel from './UserSupportPanel.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import { PasswordEyeToggle } from '../../components/PasswordStrengthInput.jsx';
import { ScrollReveal, StaggerGroup, StaggerItem } from '../../design-system/motion/MotionSystem.jsx';
import './appeals.css';
import '../learner/learner-stitch-workspace.css';

function AppealAccess() {
  const { loginForAppeal } = useDemoAuth();
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  return (
    <div className="appeal-access-container">
      <ScrollReveal variant="scale-up">
        <form
          className="appeal-form appeal-access-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError(loginForAppeal(identity, password).error || '');
          }}
        >
          <div className="appeal-access-icon-badge">
            <TNMIcon name="account_locked" size={84} animated />
          </div>
          <h2>Xác thực tài khoản</h2>
          <p>
            Tài khoản bị tạm khóa vẫn có thể xác thực tại đây để gửi kháng cáo. Phiên này không mở quyền sử dụng các khu vực khác.
          </p>
          <label>
            Tài khoản
            <input
              autoComplete="username"
              value={identity}
              onChange={(e) => setIdentity(e.target.value)}
              required
              placeholder="Username / Email / SĐT"
            />
          </label>
          <label>
            Mật khẩu
            <div className="auth-password">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                placeholder="••••••••"
              />
              <PasswordEyeToggle
                visible={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
              />
            </div>
          </label>
          {error && <p className="appeal-error" role="alert">{error}</p>}
          <div className="appeal-access-buttons">
            <Button type="submit">Xác thực để kháng cáo</Button>
            <Link className="appeal-login-alt-link" to="/login?redirect=%2Fappeals">
              Đăng nhập thông thường
            </Link>
          </div>
        </form>
      </ScrollReveal>
    </div>
  );
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim()) ? value.trim() : null;
}

const API_APPEAL_LABELS = {
  ...appealLabels,
  open: 'Đang xem xét',
  decided: 'Đã công bố phán quyết',
  reopened: 'Đang xem xét lại',
  finalized: 'Đã chốt chung thẩm',
};

const API_APPEAL_TONES = {
  ...appealTones,
  open: 'info',
  decided: 'info',
  reopened: 'warning',
  finalized: 'success',
};

const PARTY_ROLE_LABELS = {
  learner: 'Học viên',
  tutor: 'Gia sư',
};

const SUBMISSION_KIND_LABELS = {
  initial: 'Kháng cáo ban đầu',
  response: 'Giải trình bổ sung',
  reconsideration: 'Yêu cầu xem xét lại',
};

const EVIDENCE_PURPOSE_LABELS = {
  attendance: 'Ảnh điểm danh',
  completion: 'Minh chứng hoàn thành buổi học',
  dispute: 'Minh chứng tranh chấp',
  no_show: 'Minh chứng vắng mặt',
  material: 'Minh chứng tài liệu / bài tập',
};

const API_APPEAL_REASONS = {
  ...appealReasons,
  other: 'Lý do khác',
};

const ISSUE_KIND_LABELS = {
  teaching_outcome: 'Kết quả giảng dạy buổi học',
  absence: 'Vắng mặt buổi học',
  attendance: 'Điểm danh buổi học',
  termination: 'Chấm dứt lớp học',
  learning_material: 'Tài liệu & bài tập buổi học',
  financial_calculation: 'Tính toán học phí',
  conduct: 'Ứng xử & quy chuẩn',
};

const DECISION_OUTCOME_LABELS = {
  completed: 'Xác nhận hoàn thành buổi học',
  release: 'Giải ngân cho gia sư',
  not_completed: 'Ghi nhận chưa hoàn thành buổi học',
  refund: 'Hoàn học phí cho người học',
  verified_absence: 'Xác nhận vắng mặt',
  not_verified: 'Không xác nhận vắng mặt',
  force_majeure: 'Bất khả kháng',
  verified: 'Xác nhận điểm danh hợp lệ',
  attendance_verified: 'Xác nhận điểm danh hợp lệ',
  rejected: 'Không chấp nhận',
  attendance_rejected: 'Không xác nhận điểm danh',
  termination_exempt: 'Chấm dứt lớp được miễn trừ',
  termination_chargeable: 'Chấm dứt lớp có tính phí',
  material_qualified: 'Tài liệu / bài tập đạt yêu cầu',
  material_not_qualified: 'Tài liệu / bài tập chưa đạt yêu cầu',
  ledger_reconcile: 'Điều chỉnh đối soát học phí',
  ledger_no_discrepancy: 'Giữ nguyên đối soát học phí',
  accepted: 'Chấp nhận kháng cáo',
  upheld: 'Giữ nguyên quyết định',
  overturned: 'Chấp nhận kháng cáo',
};

const RESOLVED_APPEAL_STATUSES = ['accepted', 'rejected', 'finalized'];
const CANONICAL_ISSUE_KINDS = ['teaching_outcome', 'absence', 'attendance', 'termination', 'learning_material', 'financial_calculation'];
const emptyAttendance = { ok: true, targets: [] };
const EMPTY_API_STATE = {
  loading: false,
  error: '',
  appeals: [],
  issues: [],
  meta: null,
  issuesMeta: null,
  attendanceTargets: [],
  attendanceError: '',
};

function isResolvedAppeal(appeal) {
  if (!appeal) return false;
  if (appeal.finalizedAt) return true;
  return RESOLVED_APPEAL_STATUSES.includes(appeal.status);
}

function isPendingAppeal(appeal) {
  return !isResolvedAppeal(appeal);
}

function formatAppealDateTime(value) {
  if (!value) return '';
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? new Date(ts).toLocaleString('vi-VN') : '';
}

function humanizeAppealError(resultOrError, fallback = 'Không thực hiện được thao tác kháng cáo. Vui lòng thử lại.') {
  const result = typeof resultOrError === 'string' ? { error: resultOrError } : (resultOrError || {});
  const raw = String(result.error || result.message || '').trim();
  const status = result.status;
  const code = result.code;

  if (status === 401 || code === 'UNAUTHENTICATED' || code === 'AUTH_SESSION_INVALID') {
    return 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.';
  }
  if (status === 403 || code === 'FORBIDDEN' || code === 'TF002') {
    return 'Bạn không có quyền thực hiện thao tác trên hồ sơ kháng cáo này.';
  }
  if (status === 404 || code === 'NOT_FOUND' || code === 'TF003') {
    return 'Không tìm thấy hồ sơ kháng cáo hoặc sự cố phù hợp.';
  }
  if (status === 409 || code === 'CLASS_APPEAL_STATE_CHANGED' || code === 'APPEAL_CONFLICT' || code === 'CONFLICT') {
    return 'Trạng thái hồ sơ hoặc phán quyết đã thay đổi, hoặc thao tác này đã được ghi nhận trước đó. Vui lòng xem thông tin mới nhất.';
  }
  if (status === 429 || code === 'RATE_LIMITED') {
    return 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lát rồi thử lại.';
  }
  if (status === 400 || status === 422 || code === 'INVALID_INPUT') {
    if (/[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(raw)) {
      return raw;
    }
    return fallback !== 'Không thực hiện được thao tác kháng cáo. Vui lòng thử lại.'
      ? fallback
      : 'Thông tin gửi lên chưa đầy đủ hoặc chưa đúng điều kiện hiện hành. Vui lòng kiểm tra lại.';
  }
  if (status === 0 || status >= 500 || code === 'APPEAL_DATABASE_CAPABILITY_UNAVAILABLE' || code === 'NETWORK_ERROR') {
    return 'Dịch vụ kháng cáo tạm thời gián đoạn. Vui lòng giữ nguyên thông tin và thử lại sau.';
  }
  if (raw && /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(raw)) {
    return raw;
  }
  return fallback;
}

function getCanonicalAppealState(appeal, user) {
  if (!appeal?.isCanonical) return null;

  const decisions = Array.isArray(appeal.decisions) ? appeal.decisions : [];
  const submissions = Array.isArray(appeal.submissions) ? appeal.submissions : [];
  const initialDecision = decisions.find((d) => d?.phase === 'initial') || null;
  const finalDecision = decisions.find((d) => d?.phase === 'final') || null;
  const activeDecision = finalDecision || initialDecision || (decisions.length ? decisions[decisions.length - 1] : null);

  const da = appeal.decisionAcceptance && typeof appeal.decisionAcceptance === 'object'
    ? appeal.decisionAcceptance
    : null;
  const decisionId = validUuid(da?.decisionId);
  const acceptedRoles = Array.isArray(da?.acceptedRoles)
    ? da.acceptedRoles.filter((role) => role === 'learner' || role === 'tutor')
    : [];
  const finalizedByAgreement = da?.finalizedByAgreement === true;

  const currentRole = user?.role === 'learner' || user?.role === 'tutor' ? user.role : null;
  const otherRole = currentRole === 'learner' ? 'tutor' : currentRole === 'tutor' ? 'learner' : null;
  const acceptedByCurrentUser = Boolean(currentRole && acceptedRoles.includes(currentRole));
  const otherPartyAccepted = Boolean(otherRole && acceptedRoles.includes(otherRole));

  const isFinalized = Boolean(appeal.finalizedAt || appeal.status === 'finalized');
  const isReopened = Boolean(appeal.reopenedAt || appeal.status === 'reopened');
  const hasInitialDecision = Boolean(appeal.resolvedAt || initialDecision);
  const hasPendingReconsideration = submissions.some(
    (s) => s?.kind === 'reconsideration' && !s.reconsiderationReview
  );

  const deadlineMs = appeal.reconsiderationDeadlineAt ? Date.parse(appeal.reconsiderationDeadlineAt) : NaN;
  const withinReconsiderationWindow = Number.isFinite(deadlineMs) ? Date.now() < deadlineMs : false;

  const canCurrentUserAccept = Boolean(
    currentRole
    && da
    && da.canAccept === true
    && decisionId
    && !acceptedByCurrentUser
    && !isFinalized
    && !isReopened
  );

  const canRespond = Boolean(currentRole && !isFinalized && !hasInitialDecision);
  const canReconsider = Boolean(currentRole && !isFinalized && hasInitialDecision && withinReconsiderationWindow);

  return {
    decisions,
    submissions,
    initialDecision,
    finalDecision,
    activeDecision,
    decisionAcceptance: da,
    decisionId,
    acceptedRoles,
    finalizedByAgreement,
    currentRole,
    otherRole,
    acceptedByCurrentUser,
    otherPartyAccepted,
    isFinalized,
    isReopened,
    hasInitialDecision,
    hasPendingReconsideration,
    withinReconsiderationWindow,
    canCurrentUserAccept,
    canRespond,
    canReconsider,
  };
}

function appealCardTitle(appeal, apiMode) {
  if (!apiMode) return `${appeal.issueId} · ${appeal.id}`;
  if (appeal.isCanonical && appeal.issueKind) {
    const base = ISSUE_KIND_LABELS[appeal.issueKind] || 'Kháng cáo lớp học';
    if (appeal.issueKind === 'absence' && appeal.subjectRole && PARTY_ROLE_LABELS[appeal.subjectRole]) {
      return `${base} · ${PARTY_ROLE_LABELS[appeal.subjectRole]}`;
    }
    return base;
  }
  if (appeal.issueCategory) return ISSUE_KIND_LABELS[appeal.issueCategory] || 'Kháng cáo sự cố';
  if (appeal.issueCode && !UUID_PATTERN.test(appeal.issueCode)) return appeal.issueCode;
  return 'Hồ sơ kháng cáo';
}

function CanonicalResponseForm({ appeal, canonical, lessonEvidence = [], detailLoading, onEvidenceUploaded, onSubmit }) {
  const actionMode = canonical.canRespond ? 'respond' : 'reconsider';
  const [content, setContent] = useState('');
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState([]);
  const [truthful, setTruthful] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlightRef = useRef(false);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadNotice, setUploadNotice] = useState('');
  const uploadRef = useRef(null);
  const uploadInFlightRef = useRef(false);
  const canUpload = Boolean(onEvidenceUploaded && validUuid(appeal.lessonId) && validUuid(appeal.canonicalCaseId));

  const expectedRevision = Number.isSafeInteger(appeal.revision) && appeal.revision >= 1
    ? appeal.revision
    : null;

  const usedEvidenceIds = useMemo(() => {
    const used = new Set();
    if (validUuid(appeal.originalEvidenceId)) used.add(appeal.originalEvidenceId);
    for (const s of canonical.submissions) {
      for (const id of s.evidenceIds || []) used.add(id);
    }
    for (const d of canonical.decisions) {
      for (const id of d.evidenceIds || []) used.add(id);
    }
    return used;
  }, [appeal.originalEvidenceId, canonical.submissions, canonical.decisions]);

  const evidencePool = useMemo(() => {
    const seen = new Set();
    const availableEvidence = actionMode === 'reconsider' ? selectNewAppealEvidence(appeal, lessonEvidence) : lessonEvidence;
    return availableEvidence
      .filter((item) => {
        const id = validUuid(item?.id);
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((item) => ({
        id: validUuid(item.id),
        purposeLabel: item.purpose === 'appeal' ? 'Minh chứng đã tải' : EVIDENCE_PURPOSE_LABELS[item.purpose] || 'Minh chứng buổi học',
        uploadedAt: formatAppealDateTime(item.uploaded_at),
        alreadyUsed: usedEvidenceIds.has(validUuid(item.id)),
      }));
  }, [actionMode, appeal, lessonEvidence, usedEvidenceIds]);

  const eligibleSelection = selectedEvidenceIds.filter((id) => evidencePool.some((item) => item.id === id));

  const toggleEvidence = (id) => {
    setSelectedEvidenceIds((prev) => (
      prev.includes(id) ? prev.filter((item) => item !== id) : (prev.length < 10 ? [...prev, id] : prev)
    ));
    setError('');
  };

  const chooseFile = (event) => {
    const next = event.target.files?.[0];
    event.target.value = '';
    if (!next) return;
    setFile(null);
    setUploadNotice('');
    uploadRef.current = null;
    if (next.type !== 'image/png' || next.size < 1 || next.size > 5 * 1024 * 1024) {
      setUploadError('Chọn ảnh PNG có dung lượng tối đa 5 MiB.');
      return;
    }
    setUploadError('');
    uploadRef.current = { operationId: crypto.randomUUID(), evidenceId: null };
    setFile(next);
  };

  const uploadEvidence = async () => {
    const attempt = uploadRef.current;
    if (!canUpload || !file || !attempt || detailLoading || inFlightRef.current || uploadInFlightRef.current) return;
    if (actionMode === 'reconsider' && Date.now() >= Date.parse(appeal.reconsiderationDeadlineAt)) {
      setUploadError('Đã hết hạn gửi yêu cầu xem xét lại.');
      return;
    }
    uploadInFlightRef.current = true;
    setUploading(true);
    setUploadError('');
    setUploadNotice('');
    try {
      const result = await onEvidenceUploaded(file, attempt);
      if (result?.error) {
        setUploadError(result.error);
        return;
      }
      if (!result?.evidenceId) return;
      setFile(null);
      uploadRef.current = null;
      setUploadNotice('Đã tải minh chứng. Hãy chọn tệp để đính kèm vào giải trình.');
    } finally {
      uploadInFlightRef.current = false;
      setUploading(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (inFlightRef.current || busy || detailLoading || uploadInFlightRef.current) return;
    if (expectedRevision === null) {
      setError('Chưa có thông tin cập nhật mới nhất của hồ sơ. Vui lòng tải lại chi tiết trước khi gửi.');
      return;
    }
    const trimmed = content.trim();
    if (trimmed.length < 20 || trimmed.length > 2000) {
      setError('Nội dung giải trình phải từ 20 đến 2.000 ký tự.');
      return;
    }
    if (actionMode === 'reconsider') {
      if (Date.now() >= Date.parse(appeal.reconsiderationDeadlineAt)) {
        setError('Đã hết hạn gửi yêu cầu xem xét lại.');
        return;
      }
      if (eligibleSelection.length === 0) {
        setError('Yêu cầu xem xét lại bắt buộc đính kèm ít nhất 1 minh chứng mới liên quan trực tiếp.');
        return;
      }
    }
    if (!truthful) {
      setError('Vui lòng cam kết nội dung giải trình trung thực.');
      return;
    }
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await onSubmit({
        canonicalAction: actionMode,
        expectedRevision,
        content: trimmed,
        truthful: true,
        evidenceIds: eligibleSelection,
      });
      if (result?.error) {
        setError(result.error);
      } else {
        setContent('');
        setSelectedEvidenceIds([]);
        setTruthful(false);
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  if (expectedRevision === null) {
    return null;
  }

  const heading = actionMode === 'respond'
    ? 'Bổ sung giải trình cho hồ sơ'
    : canonical.isReopened
      ? 'Bổ sung lập luận và minh chứng cho lần xem xét lại'
      : 'Yêu cầu xem xét lại phán quyết';

  const subtitle = actionMode === 'respond'
    ? 'Giải trình và minh chứng hợp lệ sẽ được ghi nhận vào cùng hồ sơ để Quản trị viên đối chiếu.'
    : canonical.isReopened
      ? 'Gửi thêm lập luận và minh chứng mới hợp lệ trong cửa sổ 24 giờ gốc vào cùng hồ sơ đang xem xét lại.'
      : 'Áp dụng trong 24 giờ kể từ khi công bố phán quyết ban đầu, tối đa một lần mở lại và bắt buộc có minh chứng mới liên quan trực tiếp.';

  return (
    <form className="appeal-form" onSubmit={submit} noValidate style={{ marginTop: '12px' }}>
      <div className="appeal-form-header">
        <h3>{heading}</h3>
        <p>{subtitle}</p>
      </div>

      {canUpload && (
        <fieldset className="appeal-fieldset" disabled={busy || uploading || detailLoading}>
          <legend>Thêm minh chứng liên quan trực tiếp</legend>
          <label>
            Chọn ảnh PNG (tối đa 5 MiB)
            <input type="file" accept="image/png,.png" onChange={chooseFile} />
          </label>
          {file && <p className="appeal-field-hint">{file.name}</p>}
          <Button type="button" variant="secondary" disabled={!file} onClick={uploadEvidence}>
            {uploading ? 'Đang tải ảnh…' : 'Tải ảnh minh chứng'}
          </Button>
          {uploadNotice && <p role="status" className="appeal-field-hint">{uploadNotice}</p>}
          {uploadError && <p role="alert" className="appeal-error">{uploadError}</p>}
        </fieldset>
      )}

      {evidencePool.length > 0 ? (
        <fieldset className="appeal-fieldset">
          <legend>
            {actionMode === 'reconsider' ? 'Minh chứng buổi học mới (bắt buộc)' : 'Minh chứng buổi học liên quan (tùy chọn)'}
          </legend>
          {evidencePool.map((item, idx) => (
            <label key={item.id} className="appeal-check">
              <input
                type="checkbox"
                checked={eligibleSelection.includes(item.id)}
                onChange={() => toggleEvidence(item.id)}
              />
              <span>
                {item.purposeLabel} #{idx + 1}
                {item.uploadedAt ? ` · ${item.uploadedAt}` : ''}
                {item.alreadyUsed ? ' (đã nộp trong hồ sơ)' : ''}
              </span>
            </label>
          ))}
        </fieldset>
      ) : actionMode === 'reconsider' ? (
        <p className="appeal-field-hint">
          Chưa có minh chứng mới do bạn tải lên cho hồ sơ này.
        </p>
      ) : null}

      <div className="appeal-textarea-wrapper">
        <label>
          Nội dung giải trình
          <textarea
            rows={4}
            required
            minLength={20}
            maxLength={2000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Trình bày rõ căn cứ, diễn biến và nội dung cần đối chiếu..."
          />
        </label>
        <div className="appeal-textarea-meta">
          <span>Từ 20 đến 2.000 ký tự</span>
          <span>{content.trim().length}/2.000 ký tự</span>
        </div>
      </div>

      <label className="appeal-check">
        <input type="checkbox" checked={truthful} onChange={(e) => setTruthful(e.target.checked)} />
        Tôi cam kết nội dung giải trình trung thực, không chỉnh sửa gây hiểu nhầm.
      </label>

      {error && <p className="appeal-error" role="alert">{error}</p>}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <Button type="submit" disabled={busy || uploading || detailLoading || (actionMode === 'reconsider' && evidencePool.length === 0)}>
          {busy
            ? 'Đang gửi…'
            : actionMode === 'respond'
              ? 'Gửi giải trình bổ sung'
              : canonical.isReopened
                ? 'Gửi bổ sung xem xét lại'
                : 'Gửi yêu cầu xem xét lại'}
        </Button>
      </div>
    </form>
  );
}

function LessonAppealForm({ issues, lessonId, requestId, targetTitle, initialReason, onSubmit }) {
  const eligible = issues.filter(issue => {
    const scopeMatch = lessonId
      ? issue.lessonId === lessonId
      : requestId
        ? (!issue.requestId || issue.requestId === requestId)
        : false;
    return scopeMatch
      && Number.isSafeInteger(issue.expectedRevision)
      && CANONICAL_ISSUE_KINDS.includes(issue.issueKind || issue.category);
  });
  const [selected, setSelected] = useState('0');
  const [reason, setReason] = useState('other');
  const [content, setContent] = useState(initialReason);
  const [truthful, setTruthful] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlightRef = useRef(false);

  const submit = async event => {
    event.preventDefault();
    if (inFlightRef.current || busy) return;
    const issue = eligible[Number(selected)];
    const trimmed = content.trim();
    if (!issue || trimmed.length < 20 || trimmed.length > 2000 || !truthful) {
      setError('Chọn sự cố, nhập giải trình từ 20 đến 2.000 ký tự và xác nhận nội dung trung thực.');
      return;
    }
    inFlightRef.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await onSubmit({
        issueId: issue.id,
        reason,
        content: trimmed,
        truthful: true,
        kind: issue.issueKind || issue.category,
        expectedRevision: issue.expectedRevision,
        subjectRole: issue.subjectRole,
        sourceId: issue.sourceId,
      });
      if (result.error) {
        setError(result.error);
      } else {
        setContent('');
        setTruthful(false);
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  return (
    <form className="appeal-form" onSubmit={submit} noValidate>
      <div className="appeal-form-header">
        <div className="appeal-form-header__top">
          <TNMIcon name="user_appeal" size={38} animated />
          <h2>{requestId ? 'Gửi kháng cáo lớp học' : 'Gửi kháng cáo buổi học'}</h2>
        </div>
        <p data-testid="appeal-target-context">
          {targetTitle || (requestId ? 'Phạm vi lớp học đã chọn' : 'Phạm vi buổi học đã chọn')}
        </p>
      </div>
      {eligible.length ? (
        <label>
          Sự cố đủ điều kiện
          <select value={selected} onChange={event => setSelected(event.target.value)}>
            {eligible.map((issue, index) => (
              <option key={`${issue.id}-${index}`} value={index}>
                {ISSUE_KIND_LABELS[issue.issueKind || issue.category] || issue.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="appeal-field-hint">Chưa có sự cố đủ điều kiện để kháng cáo trong phạm vi này.</p>
      )}
      <label>
        Lý do kháng cáo
        <select value={reason} onChange={event => setReason(event.target.value)}>
          {Object.entries(API_APPEAL_REASONS).map(([code, label]) => (
            <option key={code} value={code}>{label}</option>
          ))}
        </select>
      </label>
      <div className="appeal-textarea-wrapper">
        <label>
          Nội dung giải trình
          <textarea
            rows={5}
            minLength={20}
            maxLength={2000}
            value={content}
            onChange={event => setContent(event.target.value)}
            placeholder="Trình bày rõ diễn biến, mốc thời gian và căn cứ cần xem xét..."
          />
        </label>
        <div className="appeal-textarea-meta">
          <span>Từ 20 đến 2.000 ký tự</span>
          <span>{content.trim().length}/2.000 ký tự</span>
        </div>
      </div>
      <label className="appeal-check">
        <input type="checkbox" checked={truthful} onChange={event => setTruthful(event.target.checked)} />
        Tôi xác nhận nội dung trung thực
      </label>
      {error && <p className="appeal-error" role="alert">{error}</p>}
      <Button type="submit" disabled={!eligible.length || busy}>
        {busy ? 'Đang gửi...' : 'Gửi kháng cáo'}
      </Button>
    </form>
  );
}

export default function UserAppealsPage() {
  const { user, logout } = useDemoAuth();
  const domain = useDemoDomain();
  const apiMode = isApiMode();
  const attendanceAvailable = user?.accessScope !== 'limited';
  const [searchParams] = useSearchParams();
  const paramSource = (searchParams.get('source') || '').trim();
  const paramTargetType = (searchParams.get('targetType') || '').trim();
  const paramTargetId = (searchParams.get('targetId') || '').trim();
  const paramTitle = (searchParams.get('title') || '').trim();
  const paramReason = (searchParams.get('reason') || '').trim();
  const scopedLessonId = paramTargetType === 'lesson' ? paramTargetId : '';
  const scopedRequestId = paramTargetType === 'request' ? paramTargetId : '';
  const [feedback, setFeedback] = useState('');
  const [responseId, setResponseId] = useState(null);
  const [selectedAppealId, setSelectedAppealId] = useState(null);
  const [detailState, setDetailState] = useState({ id: null, loading: false, error: '', data: null });
  const [acceptConfirmTarget, setAcceptConfirmTarget] = useState(null);
  const [acceptChecked, setAcceptChecked] = useState(false);
  const [acceptBusy, setAcceptBusy] = useState(false);
  const [acceptError, setAcceptError] = useState('');
  const [filterTab, setFilterTab] = useState('all');
  const [appealKindTab, setAppealKindTab] = useState('issue');
  const [appealPage, setAppealPage] = useState(1);
  const [issuePage, setIssuePage] = useState(1);
  const [apiState, setApiState] = useState(EMPTY_API_STATE);
  const [lessonEvidenceByCase, setLessonEvidenceByCase] = useState({});
  const [selectedLessonId, setSelectedLessonId] = useState('');
  const [attendanceType, setAttendanceType] = useState('event');
  const [selectedEventId, setSelectedEventId] = useState('');
  const [attendanceEvidenceIds, setAttendanceEvidenceIds] = useState([]);
  const [attendanceReason, setAttendanceReason] = useState('');
  const [attendanceFormError, setAttendanceFormError] = useState('');
  const [attendanceSubmitting, setAttendanceSubmitting] = useState(false);

  const issueOpRef = useRef({ key: '', id: '' });
  const responseOpRef = useRef({ key: '', id: '' });
  const attendanceOpRef = useRef({ key: '', id: '' });
  const acceptOpRef = useRef({ key: '', id: '' });
  const acceptConfirmRef = useRef(null);
  const attendanceInFlightRef = useRef(false);
  const acceptInFlightRef = useRef(false);
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const actorKeyRef = useRef('');
  const actorKey = `${user?.id || ''}:${user?.context || ''}:${user?.role || ''}`;
  actorKeyRef.current = actorKey;

  const resolveOpId = (ref, key) => {
    if (ref.current.key !== key || !ref.current.id) {
      ref.current = { key, id: crypto.randomUUID() };
    }
    return ref.current.id;
  };

  const resetOpOnSettled = (ref, result) => {
    if (result?.ok || (result?.status && result.status >= 400 && result.status < 500)) {
      ref.current = { key: '', id: '' };
    }
  };

  const resetApiWorkspaceState = useCallback(() => {
    listRequestRef.current += 1;
    detailRequestRef.current += 1;
    setApiState(EMPTY_API_STATE);
    setLessonEvidenceByCase({});
    setSelectedAppealId(null);
    setDetailState({ id: null, loading: false, error: '', data: null });
    setResponseId(null);
    setAcceptConfirmTarget(null);
    setAcceptChecked(false);
    setAcceptError('');
    setFeedback('');
    setFilterTab('all');
    setAppealKindTab('issue');
    setAppealPage(1);
    setIssuePage(1);
    setSelectedLessonId('');
    setSelectedEventId('');
    setAttendanceEvidenceIds([]);
    setAttendanceReason('');
    setAttendanceFormError('');
    issueOpRef.current = { key: '', id: '' };
    responseOpRef.current = { key: '', id: '' };
    attendanceOpRef.current = { key: '', id: '' };
    acceptOpRef.current = { key: '', id: '' };
  }, []);

  useEffect(() => {
    resetApiWorkspaceState();
  }, [actorKey, resetApiWorkspaceState]);

  useEffect(() => {
    if (!apiMode || typeof window === 'undefined') return undefined;
    const onSessionInvalid = () => {
      resetApiWorkspaceState();
    };
    window.addEventListener('tnm:unauthorized', onSessionInvalid);
    window.addEventListener('tnm:context-stale', onSessionInvalid);
    return () => {
      window.removeEventListener('tnm:unauthorized', onSessionInvalid);
      window.removeEventListener('tnm:context-stale', onSessionInvalid);
    };
  }, [apiMode, resetApiWorkspaceState]);

  useEffect(() => {
    if (acceptConfirmTarget && acceptConfirmRef.current) {
      acceptConfirmRef.current.focus();
    }
  }, [acceptConfirmTarget]);

  const loadAppealDetail = useCallback(async (id) => {
    if (!apiMode || !id) return null;
    const reqId = ++detailRequestRef.current;
    const requestActor = actorKeyRef.current;
    setDetailState((prev) => ({
      id,
      loading: true,
      error: '',
      data: prev.id === id ? prev.data : null,
    }));
    const result = await fetchAppealDetail(id);
    if (reqId !== detailRequestRef.current || requestActor !== actorKeyRef.current) return null;
    if (!result.ok) {
      setDetailState((prev) => ({
        id,
        loading: false,
        error: humanizeAppealError(result, 'Không tải được chi tiết hồ sơ kháng cáo.'),
        data: prev.id === id ? prev.data : null,
      }));
      return result;
    }
    if (result.data.isCanonical && !isResolvedAppeal(result.data) && attendanceAvailable && validUuid(result.data.lessonId)) {
      const lessonId = result.data.lessonId;
      const evidenceResult = await fetchAppealLessonEvidence(lessonId, result.data.canonicalCaseId);
      if (reqId !== detailRequestRef.current || requestActor !== actorKeyRef.current) return null;
      setLessonEvidenceByCase((prev) => ({ ...prev, [result.data.canonicalCaseId]: evidenceResult.evidence }));
    }
    setDetailState({ id, loading: false, error: '', data: result.data });
    setApiState((current) => ({
      ...current,
      appeals: current.appeals.map((item) => (item.id === result.data.id ? result.data : item)),
    }));
    if (result.data.decisionAcceptance?.canAccept !== true || result.data.finalizedAt || result.data.reopenedAt) {
      setAcceptConfirmTarget((prev) => (prev === result.data.id ? null : prev));
    }
    return result;
  }, [apiMode, attendanceAvailable]);

  const uploadAppealEvidence = async (appeal, file, attempt) => {
    const requestActor = actorKeyRef.current;
    const requestDetail = detailRequestRef.current;
    const lessonId = appeal.lessonId;
    const caseId = appeal.canonicalCaseId;
    const stillCurrent = () => requestActor === actorKeyRef.current && requestDetail === detailRequestRef.current;
    const uploadError = (result) => ({ error: humanizeAppealError(result, 'Không tải được ảnh minh chứng mới. Vui lòng kiểm tra ảnh và thử lại.') });

    if (!attempt.evidenceId) {
      const intent = await createLessonEvidenceUploadIntent(lessonId, { operationId: attempt.operationId, appealCaseId: caseId });
      if (!stillCurrent()) return null;
      if (!intent.ok || !validUuid(intent.data?.evidenceId)) return uploadError(intent);
      attempt.evidenceId = intent.data.evidenceId;
    }

    const body = new FormData();
    body.append('file', file, 'evidence.png');
    const uploaded = await uploadLessonEvidenceContent(lessonId, attempt.evidenceId, body, caseId);
    if (!stillCurrent()) return null;
    if (!uploaded.ok || uploaded.data?.evidenceStatus !== 'ready' || uploaded.data?.evidenceId !== attempt.evidenceId) return uploadError(uploaded);
    const refreshed = await fetchAppealLessonEvidence(lessonId, caseId);
    if (!stillCurrent()) return null;
    if (!refreshed.ok) return uploadError(refreshed);
    setLessonEvidenceByCase((prev) => ({ ...prev, [caseId]: refreshed.evidence }));
    return { evidenceId: attempt.evidenceId };
  };

  const refreshApi = useCallback(async (targetAppealId = selectedAppealId) => {
    if (!apiMode || !user || !['learner', 'tutor'].includes(user.role) || user.accessScope === 'onboarding') {
      return { ok: false, error: 'Tài khoản chưa sẵn sàng.' };
    }
    const reqId = ++listRequestRef.current;
    const requestActor = actorKeyRef.current;
    setApiState((current) => ({ ...current, loading: true, error: '' }));
    const issueFilter = scopedLessonId
      ? { lessonId: scopedLessonId }
      : scopedRequestId
        ? { requestId: scopedRequestId }
        : {};
    const [appealsResult, targetsResult] = await Promise.all([
      loadAppeals({ ...issueFilter, page: appealPage, issuePage, includeErrorDetails: true }),
      attendanceAvailable ? loadAttendanceAppealTargets() : emptyAttendance,
    ]);
    if (reqId !== listRequestRef.current || requestActor !== actorKeyRef.current) return appealsResult;
    setApiState((current) => ({
      loading: false,
      error: appealsResult.ok ? '' : humanizeAppealError(appealsResult, 'Không tải được dữ liệu kháng cáo.'),
      appeals: appealsResult.ok ? appealsResult.appeals : current.appeals,
      issues: appealsResult.ok ? appealsResult.issues : current.issues,
      meta: appealsResult.ok ? appealsResult.meta : current.meta,
      issuesMeta: appealsResult.ok ? appealsResult.issuesMeta : current.issuesMeta,
      attendanceTargets: targetsResult.ok ? targetsResult.targets : current.attendanceTargets,
      attendanceError: targetsResult.ok ? '' : humanizeAppealError(targetsResult, 'Không tải được danh sách buổi học.'),
    }));
    if (targetAppealId) {
      await loadAppealDetail(targetAppealId);
    }
    return appealsResult;
  }, [apiMode, user, attendanceAvailable, scopedLessonId, scopedRequestId, appealPage, issuePage, selectedAppealId, loadAppealDetail]);

  useEffect(() => {
    if (!apiMode || !user || !['learner', 'tutor'].includes(user.role) || user.accessScope === 'onboarding') return undefined;
    let active = true;
    const reqId = ++listRequestRef.current;
    const requestActor = actorKeyRef.current;
    setApiState((current) => ({ ...current, loading: true, error: '' }));
    const issueFilter = scopedLessonId
      ? { lessonId: scopedLessonId }
      : scopedRequestId
        ? { requestId: scopedRequestId }
        : {};
    Promise.all([
      loadAppeals({ ...issueFilter, page: appealPage, issuePage, includeErrorDetails: true }),
      attendanceAvailable ? loadAttendanceAppealTargets() : emptyAttendance,
    ])
      .then(([appealsResult, targetsResult]) => {
        if (!active || reqId !== listRequestRef.current || requestActor !== actorKeyRef.current) return;
        setApiState((current) => ({
          loading: false,
          error: appealsResult.ok ? '' : humanizeAppealError(appealsResult, 'Không tải được dữ liệu kháng cáo.'),
          appeals: appealsResult.ok ? appealsResult.appeals : current.appeals,
          issues: appealsResult.ok ? appealsResult.issues : current.issues,
          meta: appealsResult.ok ? appealsResult.meta : current.meta,
          issuesMeta: appealsResult.ok ? appealsResult.issuesMeta : current.issuesMeta,
          attendanceTargets: targetsResult.ok ? targetsResult.targets : current.attendanceTargets,
          attendanceError: targetsResult.ok ? '' : humanizeAppealError(targetsResult, 'Không tải được danh sách buổi học.'),
        }));
      })
      .catch((error) => {
        if (active && reqId === listRequestRef.current && requestActor === actorKeyRef.current) {
          setApiState((current) => ({ ...current, loading: false, error: humanizeAppealError(error) }));
        }
      });
    return () => {
      active = false;
    };
  }, [apiMode, user?.id, user?.role, user?.context, user?.accessScope, attendanceAvailable, scopedLessonId, scopedRequestId, appealPage, issuePage]);

  const attendanceTargets = attendanceAvailable ? apiState.attendanceTargets : emptyAttendance.targets;
  useEffect(() => {
    if (paramTargetType !== 'lesson' || !paramTargetId || !attendanceTargets.length) return;
    if (attendanceTargets.some((item) => item.lessonId === paramTargetId)) {
      setSelectedLessonId((prev) => prev || paramTargetId);
      setAppealKindTab('attendance');
    }
  }, [paramTargetType, paramTargetId, attendanceTargets]);
  const selectedAttendanceTarget = useMemo(
    () => attendanceTargets.find((item) => item.lessonId === selectedLessonId) || attendanceTargets[0] || null,
    [attendanceTargets, selectedLessonId]
  );

  const effectiveAttendanceType = useMemo(() => {
    if (!selectedAttendanceTarget) return 'event';
    if (attendanceType === 'event' && selectedAttendanceTarget.events?.length) return 'event';
    if (attendanceType === 'no-show' && selectedAttendanceTarget.noShowDecisions?.length) return 'no-show';
    return selectedAttendanceTarget.events?.length ? 'event' : 'no-show';
  }, [selectedAttendanceTarget, attendanceType]);

  const effectiveEventId = useMemo(() => {
    const events = selectedAttendanceTarget?.events || [];
    if (!events.length) return '';
    const matched = events.find((ev) => (ev.attendanceId || ev.id) === selectedEventId);
    return matched ? (matched.attendanceId || matched.id) : (events[0].attendanceId || events[0].id || '');
  }, [selectedAttendanceTarget, selectedEventId]);

  const latestNoShowRevision = useMemo(
    () => Math.max(0, ...(selectedAttendanceTarget?.noShowDecisions || []).map((item) => Number(item.revision) || 0)),
    [selectedAttendanceTarget]
  );

  const selectedEventRevision = useMemo(() => {
    const events = selectedAttendanceTarget?.events || [];
    const ev = events.find((item) => (item.attendanceId || item.id) === effectiveEventId);
    const rev = Math.max(0, ...(ev?.decisions || []).map((d) => Number(d.revision) || 0));
    return rev >= 1 ? rev : undefined;
  }, [selectedAttendanceTarget, effectiveEventId]);

  const handleAttendanceSubmit = async (event) => {
    event.preventDefault();
    if (attendanceInFlightRef.current || attendanceSubmitting) return;
    if (!selectedAttendanceTarget) {
      setAttendanceFormError('Chưa có buổi học phù hợp để gửi kháng cáo.');
      return;
    }
    const trimmed = attendanceReason.trim();
    if (trimmed.length < 10 || trimmed.length > 2000) {
      setAttendanceFormError('Nội dung kháng cáo phải từ 10 đến 2.000 ký tự.');
      return;
    }
    if (effectiveAttendanceType === 'event' && !effectiveEventId) {
      setAttendanceFormError('Chọn sự kiện điểm danh cần kháng cáo.');
      return;
    }
    if (effectiveAttendanceType === 'no-show') {
      if (latestNoShowRevision < 1) {
        setAttendanceFormError('Chưa có quyết định vắng mặt hợp lệ để kháng cáo.');
        return;
      }
      if (!attendanceEvidenceIds.length) {
        setAttendanceFormError('Cần chọn ít nhất 1 minh chứng buổi học sẵn sàng cho kháng cáo vắng mặt.');
        return;
      }
    }
    const requestActor = actorKeyRef.current;
    const key = JSON.stringify([
      requestActor,
      effectiveAttendanceType,
      selectedAttendanceTarget.lessonId,
      effectiveEventId,
      latestNoShowRevision,
      attendanceEvidenceIds,
      trimmed,
    ]);
    const operationId = resolveOpId(attendanceOpRef, key);
    attendanceInFlightRef.current = true;
    setAttendanceSubmitting(true);
    setAttendanceFormError('');
    try {
      const result = effectiveAttendanceType === 'event'
        ? await submitAttendanceEventAppeal(selectedAttendanceTarget.lessonId, effectiveEventId, {
            operationId,
            reason: trimmed,
            ...(selectedEventRevision ? { expectedRevision: selectedEventRevision } : {}),
            ...(attendanceEvidenceIds.length ? { evidenceIds: attendanceEvidenceIds } : {}),
          })
        : await submitNoShowAppeal(selectedAttendanceTarget.lessonId, {
            operationId,
            reason: trimmed,
            expectedRevision: latestNoShowRevision,
            evidenceIds: attendanceEvidenceIds,
          });
      if (requestActor !== actorKeyRef.current) return;
      resetOpOnSettled(attendanceOpRef, result);
      if (!result.ok) {
        setAttendanceFormError(humanizeAppealError(result, 'Không gửi được kháng cáo điểm danh hoặc vắng mặt.'));
        return;
      }
      setAttendanceReason('');
      setAttendanceEvidenceIds([]);
      setFeedback(
        effectiveAttendanceType === 'event'
          ? `Đã gửi kháng cáo sự kiện điểm danh cho buổi ${selectedAttendanceTarget.subject}.`
          : `Đã gửi kháng cáo quyết định vắng mặt cho buổi ${selectedAttendanceTarget.subject}.`
      );
      await refreshApi();
    } catch (failure) {
      setAttendanceFormError(humanizeAppealError(failure, 'Không gửi được kháng cáo.'));
    } finally {
      attendanceInFlightRef.current = false;
      setAttendanceSubmitting(false);
    }
  };

  const handleToggleAppealDetail = async (id) => {
    if (selectedAppealId === id) {
      detailRequestRef.current += 1;
      setSelectedAppealId(null);
      setDetailState({ id: null, loading: false, error: '', data: null });
      setAcceptConfirmTarget(null);
      setAcceptChecked(false);
      setAcceptError('');
      return;
    }
    setSelectedAppealId(id);
    setAcceptConfirmTarget(null);
    setAcceptChecked(false);
    setAcceptError('');
    await loadAppealDetail(id);
  };

  const handleConfirmAcceptDecision = async (appeal, canonical) => {
    if (acceptInFlightRef.current || acceptBusy) return;
    const appealId = validUuid(appeal?.canonicalCaseId || appeal?.id);
    const decisionId = canonical?.canCurrentUserAccept ? validUuid(canonical.decisionId) : null;
    if (!appeal?.isCanonical || !appealId || !decisionId) {
      setAcceptError('Hồ sơ hiện không đủ điều kiện để xác nhận phán quyết.');
      return;
    }
    if (!acceptChecked) {
      setAcceptError('Vui lòng đánh dấu xác nhận trước khi chấp nhận phán quyết.');
      return;
    }
    const requestActor = actorKeyRef.current;
    const opKey = JSON.stringify([requestActor, appealId, decisionId]);
    const operationId = resolveOpId(acceptOpRef, opKey);
    acceptInFlightRef.current = true;
    setAcceptBusy(true);
    setAcceptError('');
    try {
      const result = await acceptAppealDecision(appealId, { operationId, decisionId });
      if (requestActor !== actorKeyRef.current) return;
      resetOpOnSettled(acceptOpRef, result);
      if (!result.ok) {
        setAcceptError(humanizeAppealError(result, 'Không thể xác nhận phán quyết hiện hành. Vui lòng thử lại.'));
        if (result.status === 409) {
          await refreshApi(appealId);
        }
        return;
      }
      const nextAcceptance = result.data?.decisionAcceptance || null;
      const nextFinalizedAt = result.data?.finalizedAt ?? null;
      const patchAppeal = (item) => {
        if (!item || item.id !== appealId) return item;
        return {
          ...item,
          finalizedAt: nextFinalizedAt ?? item.finalizedAt,
          status: nextFinalizedAt ? 'finalized' : item.status,
          decisionAcceptance: nextAcceptance || item.decisionAcceptance,
        };
      };
      setDetailState((prev) => (prev.id === appealId && prev.data ? { ...prev, data: patchAppeal(prev.data) } : prev));
      setApiState((current) => ({
        ...current,
        appeals: current.appeals.map(patchAppeal),
      }));
      setAcceptConfirmTarget(null);
      setAcceptChecked(false);
      setFeedback(
        nextAcceptance?.finalizedByAgreement || nextFinalizedAt
          ? 'Đã xác nhận phán quyết. Cả hai bên đã đồng thuận nên hồ sơ được đóng sớm.'
          : 'Đã ghi nhận xác nhận phán quyết hiện hành. Đang chờ bên còn lại hoặc hết thời hạn 24 giờ.'
      );
      await refreshApi(appealId);
    } finally {
      acceptInFlightRef.current = false;
      setAcceptBusy(false);
    }
  };

  const issues = apiMode ? apiState.issues : domain.issues.filter((i) => issueTargetId(domain, i) === user?.id);
  const appeals = apiMode ? apiState.appeals : selectAppeals(domain, user);

  const pendingCount = appeals.filter((a) => isPendingAppeal(a)).length;
  const resolvedCount = appeals.filter((a) => isResolvedAppeal(a)).length;

  const visibleAppeals = appeals.filter((a) => {
    if (filterTab === 'pending') return isPendingAppeal(a);
    if (filterTab === 'resolved') return isResolvedAppeal(a);
    return true;
  });

  const actions = user && (
    <>
      <span>@{user.username}</span>
      {!user.appealOnly && <Link to={defaultDestination(user.role)}>Về khu vực của tôi</Link>}
      <button className="learner-logout" onClick={logout} type="button">
        <LogOut size={17} /> Đăng xuất
      </button>
    </>
  );

  const content = (
    <>
      {user?.appealOnly && (
        <p className="appeal-notice">
          <ShieldAlert size={18} /> Bạn có thể xem lịch sử vi phạm, gửi và theo dõi kháng cáo tại đây.
        </p>
      )}

      {apiMode && ['learner', 'tutor'].includes(user?.role) && user.accessScope !== 'onboarding' &&
        <AccountDisciplineHistory key={user.context} />}

      {!user ? (
        apiMode ? (
          <p className="appeal-notice" role="status">
            Đăng nhập bằng tài khoản đã xác thực để xem và gửi kháng cáo. Tài khoản bị khóa cần quy trình truy cập kháng cáo riêng.
          </p>
        ) : (
          <AppealAccess />
        )
      ) : user.role === 'admin' ? (
        <div style={{ padding: '32px 0' }}>
          <Link to="/admin/appeals" className="button button--primary">
            Mở trang xét duyệt kháng cáo
          </Link>
        </div>
      ) : apiMode && user.accessScope === 'onboarding' ? (
        <p className="appeal-notice" role="status">
          Vui lòng hoàn tất hồ sơ tài khoản trước khi sử dụng tính năng kháng cáo và hỗ trợ.
        </p>
      ) : (
        <>
          {/* Summary Metric Cards with Coral Bloom Icons */}
          <StaggerGroup as="section" stagger={0.06} className="appeal-stats-grid" aria-label="Thống kê kháng cáo">
            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="report_issue" size={44} animated />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Sự cố liên quan</div>
                  <div className="appeal-stat-value">{issues.length}</div>
                  <div className="appeal-stat-desc">Sự cố cần giải trình</div>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="user_appeal" size={44} animated />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Kháng cáo đã gửi</div>
                  <div className="appeal-stat-value">{appeals.length}</div>
                  <div className="appeal-stat-desc">Tổng số hồ sơ</div>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="schedule" size={44} animated />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Đang chờ xử lý</div>
                  <div className="appeal-stat-value">{pendingCount}</div>
                  <div className="appeal-stat-desc">Admin đang đối soát</div>
                </div>
              </div>
            </StaggerItem>

            <StaggerItem as="div">
              <div className="appeal-stat-card">
                <div className="appeal-stat-icon-wrap">
                  <TNMIcon name="success_badge" size={44} animated confirmed={true} />
                </div>
                <div className="appeal-stat-content">
                  <div className="appeal-stat-label">Đã có kết quả</div>
                  <div className="appeal-stat-value">{resolvedCount}</div>
                  <div className="appeal-stat-desc">Đã xử lý xong</div>
                </div>
              </div>
            </StaggerItem>
          </StaggerGroup>

          {/* 2-Column Working Area */}
          <ScrollReveal variant="fade-up">
            {apiMode && apiState.loading && <p role="status">Đang tải kháng cáo…</p>}
            {apiMode && apiState.error && (
              <div className="appeal-error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '16px' }}>
                <span>{apiState.error}</span>
                <Button type="button" size="sm" variant="secondary" disabled={apiState.loading} onClick={() => refreshApi()}>
                  Thử lại
                </Button>
              </div>
            )}
            <div className="appeal-page-grid">
              <div className="appeal-form-column">
                {apiMode && attendanceAvailable && (
                  <div className="appeal-mode-tabs" role="tablist" aria-label="Loại kháng cáo">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={appealKindTab === 'issue'}
                      className={`appeal-filter-btn ${appealKindTab === 'issue' ? 'is-active' : ''}`}
                      onClick={() => setAppealKindTab('issue')}
                    >
                      Kháng cáo sự cố ({issues.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={appealKindTab === 'attendance'}
                      className={`appeal-filter-btn ${appealKindTab === 'attendance' ? 'is-active' : ''}`}
                      onClick={() => setAppealKindTab('attendance')}
                    >
                      Điểm danh / Vắng mặt ({attendanceTargets.length})
                    </button>
                  </div>
                )}

                {apiMode && (scopedLessonId || scopedRequestId) ? (
                  <LessonAppealForm
                    key={scopedLessonId || scopedRequestId}
                    issues={issues}
                    lessonId={scopedLessonId}
                    requestId={scopedRequestId}
                    targetTitle={paramTitle}
                    initialReason={paramReason}
                    onSubmit={async values => {
                      const issue = apiState.issues.find(item => item.id === values.issueId
                        && (scopedLessonId ? item.lessonId === scopedLessonId : (!item.requestId || item.requestId === scopedRequestId))
                        && item.expectedRevision === values.expectedRevision
                        && (item.issueKind || item.category) === values.kind);
                      if (!issue) return { error: 'Sự cố không còn đủ điều kiện.' };
                      const operationId = resolveOpId(issueOpRef, JSON.stringify([actorKey, values]));
                      const result = await createAppealApi({ ...values, operationId });
                      resetOpOnSettled(issueOpRef, result);
                      if (!result.ok) return { error: humanizeAppealError(result) };
                      setFeedback('Đã gửi kháng cáo thành công.');
                      const createdId = validUuid(result.data?.canonicalCaseId || result.data?.id);
                      if (createdId) setSelectedAppealId(createdId);
                      await refreshApi(createdId || selectedAppealId);
                      return {};
                    }}
                  />
                ) : (!apiMode || !attendanceAvailable || appealKindTab === 'issue') ? (
                  <AppealForm
                    issues={issues}
                    allowFiles={!apiMode}
                    initialReason={paramReason}
                    initialTargetId={paramTargetId}
                    initialTargetTitle={paramTitle}
                    initialTargetType={paramTargetType}
                    initialSource={paramSource}
                    onSubmit={async (values) => {
                      const targetType = values.targetType || paramTargetType || undefined;
                      const targetId = values.targetId || paramTargetId || undefined;
                      const targetTitle = values.targetTitle || paramTitle || undefined;
                      const source = values.source || paramSource || undefined;
                      if (!apiMode) {
                        if (
                          !values.issueId &&
                          targetType === 'class_post' &&
                          targetId &&
                          typeof domain.reportSuspiciousClass === 'function'
                        ) {
                          const reportResult = domain.reportSuspiciousClass({
                            classPostId: targetId,
                            reason: values.content,
                          });
                          if (reportResult?.error) return { error: reportResult.error };
                          setFeedback(`Đã gửi báo cáo tin lớp ${targetId} (${reportResult.issueId}) đến Admin.`);
                          return {};
                        }
                        const result = domain.createAppeal({
                          ...values,
                          ...(targetType ? { targetType } : {}),
                          ...(targetId ? { targetId } : {}),
                          ...(targetTitle ? { targetTitle } : {}),
                          ...(source ? { source } : {}),
                        });
                        if (result.id) setFeedback(`Đã gửi kháng cáo ${result.id}.`);
                        return result;
                      }
                      const opKey = JSON.stringify([
                        actorKey,
                        values.issueId,
                        targetType || '',
                        targetId || '',
                        values.reason,
                        values.content,
                      ]);
                      const selectedIssue = apiState.issues.find(issue => issue.id === values.issueId);
                      const isCanonicalIssue = Boolean(selectedIssue?.issueKind && Number.isSafeInteger(selectedIssue?.expectedRevision));
                      if (scopedLessonId && (!selectedIssue || !Number.isSafeInteger(selectedIssue.expectedRevision))) {
                        return { error: 'Chọn sự cố đủ điều kiện của buổi học này.' };
                      }
                      const operationId = resolveOpId(issueOpRef, opKey);
                      const result = await createAppealApi({
                        ...values,
                        ...(isCanonicalIssue ? {
                          kind: selectedIssue.issueKind || selectedIssue.category,
                          expectedRevision: selectedIssue.expectedRevision,
                          subjectRole: selectedIssue.subjectRole,
                          sourceId: selectedIssue.sourceId,
                          evidenceIds: [],
                        } : {}),
                        ...(targetType ? { targetType } : {}),
                        ...(targetId ? { targetId } : {}),
                        ...(targetTitle ? { targetTitle } : {}),
                        ...(source ? { source } : {}),
                        operationId,
                      });
                      resetOpOnSettled(issueOpRef, result);
                      if (!result.ok) return { error: humanizeAppealError(result) };
                      setFeedback('Đã gửi kháng cáo thành công.');
                      const createdId = validUuid(result.data?.canonicalCaseId || result.data?.id);
                      if (createdId) setSelectedAppealId(createdId);
                      await refreshApi(createdId || selectedAppealId);
                      return {};
                    }}
                  />
                ) : (
                  <form className="appeal-form" onSubmit={handleAttendanceSubmit} noValidate>
                    <div className="appeal-form-header">
                      <div className="appeal-form-header__top">
                        <TNMIcon name="schedule" size={38} animated />
                        <h2>Kháng cáo điểm danh & Vắng mặt</h2>
                      </div>
                      <p>
                        Gửi giải trình khi ảnh hoặc vị trí điểm danh bị từ chối hoặc có quyết định vắng mặt cần Admin xem xét lại.
                      </p>
                    </div>

                    {apiState.attendanceError && (
                      <p className="appeal-error" role="alert">{apiState.attendanceError}</p>
                    )}

                    {!attendanceTargets.length ? (
                      <p className="appeal-field-hint">
                        Chưa có buổi học nào có sự kiện điểm danh hoặc quyết định vắng mặt để kháng cáo.
                      </p>
                    ) : (
                      <>
                        <label>
                          Buổi học liên quan
                          <select
                            value={selectedAttendanceTarget?.lessonId || ''}
                            onChange={(e) => {
                              setSelectedLessonId(e.target.value);
                              setSelectedEventId('');
                              setAttendanceEvidenceIds([]);
                              setAttendanceFormError('');
                            }}
                          >
                            {attendanceTargets.map((target) => (
                              <option key={target.lessonId} value={target.lessonId}>
                                {target.subject} · {target.startsAt ? new Date(target.startsAt).toLocaleString('vi-VN') : 'Buổi học'}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label>
                          Hạng mục kháng cáo
                          <select
                            value={effectiveAttendanceType}
                            onChange={(e) => {
                              setAttendanceType(e.target.value);
                              setAttendanceFormError('');
                            }}
                          >
                            {selectedAttendanceTarget?.events?.length > 0 && (
                              <option value="event">
                                Sự kiện điểm danh ({selectedAttendanceTarget.events.length})
                              </option>
                            )}
                            {selectedAttendanceTarget?.noShowDecisions?.length > 0 && (
                              <option value="no-show">
                                Quyết định vắng mặt ({selectedAttendanceTarget.noShowDecisions.length})
                              </option>
                            )}
                          </select>
                        </label>

                        {effectiveAttendanceType === 'event' && (
                          <label>
                            Sự kiện điểm danh
                            <select
                              value={effectiveEventId}
                              onChange={(e) => {
                                setSelectedEventId(e.target.value);
                                setAttendanceFormError('');
                              }}
                            >
                              {(selectedAttendanceTarget?.events || []).map((ev) => {
                                const evId = ev.attendanceId || ev.id;
                                const verLabel = DECISION_OUTCOME_LABELS[ev.verificationResult] || (ev.verificationResult === 'review_required' ? 'Chờ xem xét' : 'Đã ghi nhận');
                                return (
                                  <option key={evId} value={evId}>
                                    {ev.eventType === 'check_out' ? 'Check-out' : 'Check-in'} · {verLabel} · {ev.recordedAt ? new Date(ev.recordedAt).toLocaleString('vi-VN') : 'Buổi học'}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                        )}

                        {effectiveAttendanceType === 'no-show' && selectedAttendanceTarget?.noShowDecisions?.length > 0 && (
                          <>
                            <div className="appeal-admin-response">
                              <p>
                                <strong>Quyết định mới nhất:</strong>{' '}
                                {DECISION_OUTCOME_LABELS[selectedAttendanceTarget.noShowDecisions[0].decision] || 'Đã ghi nhận'} (Lần {selectedAttendanceTarget.noShowDecisions[0].revision})
                                {selectedAttendanceTarget.noShowDecisions[0].reason
                                  ? ` — ${selectedAttendanceTarget.noShowDecisions[0].reason}`
                                  : ''}
                              </p>
                            </div>
                            {selectedAttendanceTarget.readyEvidence?.length > 0 ? (
                              <fieldset className="appeal-fieldset">
                                <legend>Minh chứng buổi học đính kèm (bắt buộc)</legend>
                                {selectedAttendanceTarget.readyEvidence.map((item, idx) => (
                                  <label key={item.id} className="appeal-check">
                                    <input
                                      type="checkbox"
                                      checked={attendanceEvidenceIds.includes(item.id)}
                                      onChange={(e) => {
                                        setAttendanceEvidenceIds((prev) => (
                                          e.target.checked
                                            ? (prev.length < 10 ? [...prev, item.id] : prev)
                                            : prev.filter((id) => id !== item.id)
                                        ));
                                      }}
                                    />
                                    <span>Minh chứng buổi học #{idx + 1}</span>
                                  </label>
                                ))}
                              </fieldset>
                            ) : (
                              <p className="appeal-field-hint">
                                Buổi học chưa có ảnh minh chứng sẵn sàng để đính kèm khi gửi kháng cáo vắng mặt. Hãy tải minh chứng tại trang chi tiết lớp học trước.
                              </p>
                            )}
                          </>
                        )}

                        <div className="appeal-textarea-wrapper">
                          <label>
                            Nội dung giải trình điểm danh / vắng mặt
                            <textarea
                              value={attendanceReason}
                              onChange={(e) => setAttendanceReason(e.target.value)}
                              rows={5}
                              minLength={10}
                              maxLength={2000}
                              placeholder="Mô tả lý do, thời điểm tại lớp, lỗi thiết bị/vị trí hoặc hoàn cảnh cần đối chiếu..."
                            />
                          </label>
                          <div className="appeal-textarea-meta">
                            <span>Từ 10 đến 2.000 ký tự</span>
                            <span>{attendanceReason.trim().length}/2.000 ký tự</span>
                          </div>
                        </div>

                        {attendanceFormError && (
                          <p className="appeal-error" role="alert">{attendanceFormError}</p>
                        )}

                        <Button type="submit" disabled={attendanceSubmitting || !selectedAttendanceTarget}>
                          {attendanceSubmitting
                            ? 'Đang gửi...'
                            : effectiveAttendanceType === 'no-show'
                              ? 'Gửi kháng cáo vắng mặt'
                              : 'Gửi kháng cáo điểm danh'}
                        </Button>
                      </>
                    )}
                  </form>
                )}

                {apiMode && (apiState.issuesMeta?.hasMore || issuePage > 1) && (
                  <ApiPagination
                    meta={apiState.issuesMeta}
                    disabled={apiState.loading}
                    onPageChange={(nextPage) => setIssuePage(nextPage)}
                    label="Phân trang sự cố đủ điều kiện"
                  />
                )}
              </div>

              <section className="appeal-history">
                <div className="appeal-history-top">
                  <h2>Kháng cáo của tôi</h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    {apiMode && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={apiState.loading}
                        onClick={() => refreshApi()}
                      >
                        {apiState.loading ? 'Đang tải…' : 'Tải lại'}
                      </Button>
                    )}
                    {appeals.length > 0 && (
                      <div className="appeal-history-filter-tabs" role="group" aria-label="Lọc danh sách kháng cáo">
                        <button
                          type="button"
                          aria-pressed={filterTab === 'all'}
                          className={`appeal-filter-btn ${filterTab === 'all' ? 'is-active' : ''}`}
                          onClick={() => setFilterTab('all')}
                        >
                          Tất cả ({appeals.length})
                        </button>
                        <button
                          type="button"
                          aria-pressed={filterTab === 'pending'}
                          className={`appeal-filter-btn ${filterTab === 'pending' ? 'is-active' : ''}`}
                          onClick={() => setFilterTab('pending')}
                        >
                          Đang xử lý ({pendingCount})
                        </button>
                        <button
                          type="button"
                          aria-pressed={filterTab === 'resolved'}
                          className={`appeal-filter-btn ${filterTab === 'resolved' ? 'is-active' : ''}`}
                          onClick={() => setFilterTab('resolved')}
                        >
                          Đã xong ({resolvedCount})
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {feedback && (
                  <p role="status" className="appeal-feedback-banner">
                    {feedback}
                  </p>
                )}

                {!apiState.loading && !appeals.length && (
                  <div className="appeal-history-empty-wrap">
                    <TNMIcon name="trusted_support" size={76} animated />
                    <p className="appeal-history-empty">Bạn chưa gửi kháng cáo.</p>
                  </div>
                )}

                {appeals.length > 0 && visibleAppeals.length === 0 && (
                  <p className="appeal-history-empty">Không có hồ sơ kháng cáo nào trong mục này.</p>
                )}

                <StaggerGroup as="div" stagger={0.05} className="appeal-records-list">
                  {visibleAppeals.map((a) => {
                    const isExpanded = apiMode && selectedAppealId === a.id;
                    const detail = isExpanded && detailState.id === a.id && detailState.data ? detailState.data : a;
                    const canonical = apiMode ? getCanonicalAppealState(detail, user) : null;
                    const isCompletedStep = isResolvedAppeal(detail);
                    const isReviewCompleted = isCompletedStep
                      || Boolean(canonical?.hasInitialDecision)
                      || Boolean(detail.assignedAt)
                      || detail.status === 'in_review';
                    const showLegacyRespondBtn = !apiMode
                      ? isPendingAppeal(a)
                      : (!detail.isCanonical && isPendingAppeal(detail) && !detail.responses.some((r) => r.accountId === user?.id));
                    const detailRegionId = `appeal-detail-${a.id}`;
                    const acceptedRolesText = canonical?.acceptedRoles?.length
                      ? canonical.acceptedRoles.map((role) => PARTY_ROLE_LABELS[role]).join(', ')
                      : '';
                    const lessonEvidenceForCase = canonical && detail.canonicalCaseId
                      ? (lessonEvidenceByCase[detail.canonicalCaseId] || [])
                      : [];

                    return (
                      <StaggerItem key={a.id} as="div">
                        <article className="appeal-record" data-appeal-id={a.id}>
                          <header>
                            <strong>
                              {appealCardTitle(detail, apiMode)}
                            </strong>
                            <Badge tone={API_APPEAL_TONES[detail.status] || 'neutral'}>
                              {API_APPEAL_LABELS[detail.status] || 'Đang xử lý'}
                            </Badge>
                          </header>

                          <div className="appeal-stepper">
                            <div className="appeal-step is-completed">
                              <CheckCircle2 size={13} aria-hidden="true" /> Gửi hồ sơ
                            </div>
                            <div className={`appeal-step-line ${isReviewCompleted ? 'is-completed' : ''}`} />
                            <div className={`appeal-step ${isReviewCompleted ? 'is-completed' : 'is-active'}`}>
                              <Clock size={13} aria-hidden="true" /> Thụ lý đối soát
                            </div>
                            <div className={`appeal-step-line ${(isCompletedStep || canonical?.hasInitialDecision) ? 'is-completed' : ''}`} />
                            <div className={`appeal-step ${isCompletedStep ? 'is-completed' : canonical?.hasInitialDecision ? 'is-active' : ''}`}>
                              <ShieldCheck size={13} aria-hidden="true" /> Kết luận
                            </div>
                          </div>

                          {(detail.reason || !apiMode) && !detail.isCanonical && (
                            <div className="appeal-record-reason-tag">
                              {API_APPEAL_REASONS[detail.reason] || detail.reason || 'Kháng cáo'}
                            </div>
                          )}

                          <div className="appeal-record-body">
                            <p className="appeal-prose">{detail.content || 'Hồ sơ kháng cáo đang được hệ thống ghi nhận.'}</p>
                          </div>

                          {detail.createdAt && (
                            <small className="appeal-record-time">
                              <Clock size={13} aria-hidden="true" /> {formatAppealDateTime(detail.createdAt)}
                            </small>
                          )}

                          {!detail.isCanonical && (
                            <details>
                              <summary>Xem bằng chứng đã gửi</summary>
                              <AppealEvidence evidence={detail.evidence} />
                              {(detail.responses || []).map((r, index) => (
                                <section key={r.id || index} style={{ marginTop: '12px' }}>
                                  <p className="appeal-prose">{r.content}</p>
                                  <AppealEvidence evidence={r.evidence || []} />
                                </section>
                              ))}
                            </details>
                          )}

                          {!detail.isCanonical && detail.reviewNote && (
                            <div className="appeal-admin-response">
                              <p>
                                <strong>Phản hồi Admin:</strong> {detail.reviewNote}
                              </p>
                            </div>
                          )}

                          {canonical?.activeDecision && !isExpanded && (
                            <div className="appeal-admin-response">
                              <p>
                                <strong>{canonical.finalDecision ? 'Phán quyết cuối cùng:' : 'Phán quyết hiện hành:'}</strong>{' '}
                                {DECISION_OUTCOME_LABELS[canonical.activeDecision.outcome] || 'Đã công bố kết quả'}
                              </p>
                              {canonical.finalizedByAgreement && (
                                <p style={{ marginTop: '4px' }}>Đã đóng sớm theo đồng thuận của cả hai bên.</p>
                              )}
                              {!canonical.isFinalized && canonical.acceptedByCurrentUser && (
                                <p style={{ marginTop: '4px' }}>Bạn đã xác nhận phán quyết hiện hành.</p>
                              )}
                              {!canonical.isFinalized && !canonical.acceptedByCurrentUser && canonical.otherPartyAccepted && canonical.otherRole && (
                                <p style={{ marginTop: '4px' }}>{PARTY_ROLE_LABELS[canonical.otherRole]} đã xác nhận phán quyết hiện hành.</p>
                              )}
                            </div>
                          )}

                          {apiMode && (
                            <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                aria-expanded={isExpanded}
                                aria-controls={detailRegionId}
                                onClick={() => handleToggleAppealDetail(a.id)}
                              >
                                {isExpanded
                                  ? 'Thu gọn chi tiết'
                                  : detail.isCanonical
                                    ? 'Xem chi tiết & phán quyết'
                                    : 'Xem chi tiết'}
                              </Button>
                              {isExpanded && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="quiet"
                                  disabled={detailState.loading}
                                  onClick={() => loadAppealDetail(a.id)}
                                >
                                  {detailState.loading ? 'Đang tải…' : 'Tải lại chi tiết'}
                                </Button>
                              )}
                            </div>
                          )}

                          {isExpanded && (
                            <div id={detailRegionId} className="appeal-response-form-wrap" aria-label="Chi tiết hồ sơ kháng cáo">
                              {detailState.loading && !detailState.data && (
                                <p role="status">Đang tải chi tiết hồ sơ…</p>
                              )}
                              {detailState.error && (
                                <p className="appeal-error" role="alert">{detailState.error}</p>
                              )}

                              {!detail.isCanonical && detail.reviewedAt && (
                                <p style={{ fontSize: '13px', marginBottom: '8px' }}>
                                  <strong>Thời điểm xét duyệt:</strong> {formatAppealDateTime(detail.reviewedAt)}
                                </p>
                              )}

                              {canonical && (
                                <>
                                  <div style={{ display: 'grid', gap: '4px', marginBottom: '12px', fontSize: '13px' }}>
                                    {detail.queuedAt && (
                                      <span><strong>Tiếp nhận hồ sơ:</strong> {formatAppealDateTime(detail.queuedAt)}</span>
                                    )}
                                    {detail.reviewDeadlineAt && (
                                      <span><strong>Hạn xử lý dự kiến:</strong> {formatAppealDateTime(detail.reviewDeadlineAt)}</span>
                                    )}
                                    {detail.assignedAt && (
                                      <span><strong>Bắt đầu đối soát:</strong> {formatAppealDateTime(detail.assignedAt)}</span>
                                    )}
                                    {(canonical.initialDecision?.decidedAt || detail.resolvedAt) && (
                                      <span><strong>Công bố phán quyết ban đầu:</strong> {formatAppealDateTime(canonical.initialDecision?.decidedAt || detail.resolvedAt)}</span>
                                    )}
                                    {detail.reconsiderationDeadlineAt && !canonical.isFinalized && (
                                      <span><strong>Hạn xác nhận / xem xét lại (24 giờ):</strong> {formatAppealDateTime(detail.reconsiderationDeadlineAt)}</span>
                                    )}
                                    {detail.reopenedAt && (
                                      <span><strong>Mở xem xét lại:</strong> {formatAppealDateTime(detail.reopenedAt)}</span>
                                    )}
                                    {detail.finalizedAt && (
                                      <span><strong>Chốt chung thẩm:</strong> {formatAppealDateTime(detail.finalizedAt)}</span>
                                    )}
                                  </div>

                                  {canonical.activeDecision && (
                                    <section className="appeal-admin-response" aria-label="Phán quyết hiện hành" style={{ marginBottom: '12px' }}>
                                      <p>
                                        <strong>{canonical.finalDecision ? 'Phán quyết cuối cùng:' : 'Phán quyết hiện hành:'}</strong>{' '}
                                        {DECISION_OUTCOME_LABELS[canonical.activeDecision.outcome] || 'Đã công bố kết quả'}
                                      </p>
                                      {canonical.activeDecision.reason && (
                                        <p style={{ marginTop: '8px' }}>{canonical.activeDecision.reason}</p>
                                      )}
                                      {canonical.activeDecision.decidedAt && (
                                        <p style={{ marginTop: '4px', fontSize: '12.5px' }}>
                                          Thời điểm công bố: {formatAppealDateTime(canonical.activeDecision.decidedAt)}
                                        </p>
                                      )}
                                      {canonical.finalDecision && canonical.initialDecision && (
                                        <p style={{ marginTop: '8px', fontSize: '12.5px' }}>
                                          <strong>Phán quyết ban đầu trước khi xem xét lại:</strong>{' '}
                                          {DECISION_OUTCOME_LABELS[canonical.initialDecision.outcome] || 'Đã công bố'}
                                          {canonical.initialDecision.reason ? ` — ${canonical.initialDecision.reason}` : ''}
                                        </p>
                                      )}
                                    </section>
                                  )}

                                  {canonical.decisionAcceptance && (
                                    <div style={{ display: 'grid', gap: '8px', marginBottom: '12px', fontSize: '13px' }}>
                                      <div>
                                        <strong>Xác nhận phán quyết:</strong>{' '}
                                        {acceptedRolesText || 'Chưa có bên nào xác nhận'}
                                      </div>

                                      {canonical.finalizedByAgreement ? (
                                        <p role="status" className="appeal-feedback-banner" style={{ margin: 0 }}>
                                          Hồ sơ đã đóng sớm do cả Học viên và Gia sư cùng xác nhận phán quyết.
                                        </p>
                                      ) : canonical.isFinalized ? (
                                        <p className="appeal-prose" style={{ margin: 0 }}>
                                          {canonical.isReopened
                                            ? 'Hồ sơ đã chốt phán quyết cuối cùng sau lần xem xét lại.'
                                            : 'Hồ sơ đã chốt chung thẩm sau khi kết thúc thời hạn xem xét lại.'}
                                        </p>
                                      ) : canonical.isReopened ? (
                                        <p className="appeal-field-hint" style={{ margin: 0 }}>
                                          Hồ sơ đang được xem xét lại trong cửa sổ 24 giờ gốc. Phán quyết ban đầu không còn hiệu lực xác nhận đóng sớm.
                                        </p>
                                      ) : canonical.acceptedByCurrentUser ? (
                                        <p role="status" className="appeal-feedback-banner" style={{ margin: 0 }}>
                                          Bạn đã xác nhận phán quyết hiện hành.
                                          {!canonical.otherPartyAccepted && canonical.otherRole
                                            ? ` Hồ sơ sẽ đóng sớm khi ${PARTY_ROLE_LABELS[canonical.otherRole]} cũng xác nhận trước hạn, hoặc tự động chốt sau 24 giờ nếu không có yêu cầu xem xét lại hợp lệ.`
                                            : ''}
                                        </p>
                                      ) : canonical.hasPendingReconsideration ? (
                                        <p className="appeal-field-hint" style={{ margin: 0 }}>
                                          Đang có yêu cầu xem xét lại chờ Quản trị viên đánh giá nên chưa thể xác nhận đóng sớm phán quyết.
                                        </p>
                                      ) : !canonical.withinReconsiderationWindow && detail.reconsiderationDeadlineAt ? (
                                        <p className="appeal-field-hint" style={{ margin: 0 }}>
                                          Thời hạn 24 giờ xác nhận phán quyết đã kết thúc. Hồ sơ đang chờ hệ thống tự động chốt.
                                        </p>
                                      ) : canonical.otherPartyAccepted && canonical.otherRole ? (
                                        <p className="appeal-prose" style={{ margin: 0 }}>
                                          {PARTY_ROLE_LABELS[canonical.otherRole]} đã xác nhận phán quyết hiện hành.
                                        </p>
                                      ) : null}
                                    </div>
                                  )}

                                  {canonical.canCurrentUserAccept && (
                                    <div style={{ marginBottom: '12px' }}>
                                      {acceptConfirmTarget !== a.id ? (
                                        <Button
                                          type="button"
                                          variant="primary"
                                          size="sm"
                                          disabled={detailState.loading}
                                          onClick={() => {
                                            setAcceptConfirmTarget(a.id);
                                            setAcceptChecked(false);
                                            setAcceptError('');
                                          }}
                                        >
                                          Chấp nhận phán quyết hiện hành
                                        </Button>
                                      ) : (
                                        <div
                                          ref={acceptConfirmRef}
                                          tabIndex={-1}
                                          className="appeal-confirmation"
                                          role="region"
                                          aria-label="Xác nhận chấp nhận phán quyết hiện hành"
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape' && !acceptBusy) {
                                              setAcceptConfirmTarget(null);
                                              setAcceptChecked(false);
                                              setAcceptError('');
                                            }
                                          }}
                                        >
                                          <h3 style={{ marginTop: 0 }}>Xác nhận chấp nhận phán quyết</h3>
                                          <p>
                                            Mỗi bên xác nhận riêng trên phán quyết hiện hành. Khi cả Học viên và Gia sư cùng xác nhận trước hạn và không còn yêu cầu xem xét lại chờ xử lý, hồ sơ sẽ đóng sớm.
                                          </p>
                                          <label className="appeal-check" style={{ marginBottom: '12px' }}>
                                            <input
                                              type="checkbox"
                                              checked={acceptChecked}
                                              disabled={acceptBusy}
                                              onChange={(e) => {
                                                setAcceptChecked(e.target.checked);
                                                setAcceptError('');
                                              }}
                                            />
                                            Tôi đã xem kỹ phán quyết hiện hành và đồng ý xác nhận kết quả này.
                                          </label>
                                          {acceptError && (
                                            <p className="appeal-error" role="alert" style={{ marginBottom: '12px' }}>{acceptError}</p>
                                          )}
                                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                            <Button
                                              type="button"
                                              size="sm"
                                              disabled={acceptBusy || !acceptChecked}
                                              onClick={() => handleConfirmAcceptDecision(detail, canonical)}
                                            >
                                              {acceptBusy ? 'Đang xác nhận…' : 'Xác nhận chấp nhận'}
                                            </Button>
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="secondary"
                                              disabled={acceptBusy}
                                              onClick={() => {
                                                setAcceptConfirmTarget(null);
                                                setAcceptChecked(false);
                                                setAcceptError('');
                                              }}
                                            >
                                              Hủy
                                            </Button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {canonical.submissions.length > 0 && (
                                    <details style={{ marginBottom: '12px' }}>
                                      <summary>Diễn biến giải trình & xem xét lại ({canonical.submissions.length})</summary>
                                      <div style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
                                        {canonical.submissions.map((sub, index) => (
                                          <section key={sub.id || index} style={{ paddingTop: index > 0 ? '12px' : 0, borderTop: index > 0 ? '1px solid #e2e8f0' : 'none' }}>
                                            <p style={{ margin: '0 0 4px', fontSize: '12.5px', fontWeight: 700 }}>
                                              {SUBMISSION_KIND_LABELS[sub.kind] || 'Giải trình'}
                                              {sub.actorRole && PARTY_ROLE_LABELS[sub.actorRole] ? ` · ${PARTY_ROLE_LABELS[sub.actorRole]}` : ''}
                                              {sub.submittedAt ? ` · ${formatAppealDateTime(sub.submittedAt)}` : ''}
                                            </p>
                                            <p className="appeal-prose" style={{ margin: '0 0 4px' }}>{sub.reason}</p>
                                            {sub.evidenceIds.length > 0 && (
                                              <p style={{ margin: '0 0 4px', fontSize: '12px', color: '#64748b' }}>
                                                Đính kèm {sub.evidenceIds.length} minh chứng buổi học
                                              </p>
                                            )}
                                            {sub.kind === 'reconsideration' && (
                                              <p style={{ margin: 0, fontSize: '12.5px', color: sub.reconsiderationReview ? '#334155' : '#92400e' }}>
                                                {sub.reconsiderationReview
                                                  ? `Đánh giá xem xét lại: ${sub.reconsiderationReview.qualifies ? 'Đủ điều kiện mở xem xét lại' : 'Không đủ điều kiện'}${sub.reconsiderationReview.reason ? ` — ${sub.reconsiderationReview.reason}` : ''}`
                                                  : 'Đang chờ Quản trị viên đánh giá yêu cầu xem xét lại.'}
                                              </p>
                                            )}
                                          </section>
                                        ))}
                                      </div>
                                    </details>
                                  )}

                                  {detailState.data?.id === a.id && !detailState.error && (canonical.canRespond || canonical.canReconsider) && (
                                    <CanonicalResponseForm
                                      key={`${detail.id}-${detail.revision ?? 0}-${canonical.canRespond ? 'respond' : 'reconsider'}`}
                                      appeal={detail}
                                      canonical={canonical}
                                      lessonEvidence={lessonEvidenceForCase}
                                      detailLoading={detailState.loading}
                                      onEvidenceUploaded={attendanceAvailable ? (file, attempt) => uploadAppealEvidence(detail, file, attempt) : undefined}
                                      onSubmit={async (values) => {
                                        const requestActor = actorKeyRef.current;
                                        const opKey = JSON.stringify([requestActor, a.id, values.canonicalAction, values.expectedRevision, values.content, values.evidenceIds]);
                                        const operationId = resolveOpId(responseOpRef, opKey);
                                        const result = await respondToAppeal(a.id, { ...values, operationId });
                                        if (requestActor !== actorKeyRef.current) return {};
                                        resetOpOnSettled(responseOpRef, result);
                                        if (!result.ok) {
                                          const fallback = values.canonicalAction === 'reconsider'
                                            ? 'Nội dung hoặc minh chứng chưa hợp lệ. Yêu cầu xem xét lại cần minh chứng mới liên quan trực tiếp do bạn tải lên cho buổi học này.'
                                            : 'Không gửi được giải trình bổ sung. Vui lòng thử lại.';
                                          if (result.status === 409) {
                                            await refreshApi(a.id);
                                          }
                                          return { error: humanizeAppealError(result, fallback) };
                                        }
                                        setFeedback(
                                          values.canonicalAction === 'reconsider'
                                            ? canonical.isReopened
                                              ? 'Đã ghi nhận lập luận và minh chứng bổ sung vào hồ sơ đang xem xét lại.'
                                              : 'Đã gửi yêu cầu xem xét lại phán quyết.'
                                            : 'Đã bổ sung giải trình cho hồ sơ.'
                                        );
                                        await refreshApi(a.id);
                                        return {};
                                      }}
                                    />
                                  )}
                                </>
                              )}
                            </div>
                          )}

                          {showLegacyRespondBtn && (
                            <div style={{ marginTop: '14px' }}>
                              <Button
                                variant="secondary"
                                onClick={() => setResponseId(responseId === a.id ? null : a.id)}
                              >
                                {responseId === a.id ? 'Đóng biểu mẫu phản hồi' : 'Bổ sung giải trình'}
                              </Button>
                            </div>
                          )}
                          {apiMode && !detail.isCanonical && detail.responses.some((r) => r.accountId === user?.id) && (
                            <p className="appeal-field-hint">Bạn đã gửi phản hồi cho hồ sơ này.</p>
                          )}

                          {responseId === a.id && (!apiMode || !detail.isCanonical) && (
                            <div className="appeal-response-form-wrap">
                              <AppealForm
                                response
                                onSubmit={async (values) => {
                                  if (!apiMode) {
                                    const result = domain.submitAppealEvidence(a.id, values);
                                    if (!result?.error) {
                                      setFeedback(`Đã bổ sung giải trình cho ${a.id}.`);
                                      setResponseId(null);
                                    }
                                    return result || {};
                                  }
                                  const requestActor = actorKeyRef.current;
                                  const opKey = JSON.stringify([requestActor, a.id, values.content]);
                                  const operationId = resolveOpId(responseOpRef, opKey);
                                  const result = await respondToAppeal(a.id, { ...values, operationId });
                                  if (requestActor !== actorKeyRef.current) return {};
                                  resetOpOnSettled(responseOpRef, result);
                                  if (!result.ok) return { error: humanizeAppealError(result) };
                                  setFeedback('Đã bổ sung giải trình cho hồ sơ.');
                                  setResponseId(null);
                                  await refreshApi(a.id);
                                  return {};
                                }}
                                allowFiles={!apiMode}
                              />
                            </div>
                          )}
                        </article>
                      </StaggerItem>
                    );
                  })}
                </StaggerGroup>

                {apiMode && (apiState.meta?.hasMore || appealPage > 1) && (
                  <ApiPagination
                    meta={apiState.meta}
                    disabled={apiState.loading}
                    onPageChange={(nextPage) => setAppealPage(nextPage)}
                    label="Phân trang danh sách kháng cáo"
                  />
                )}

                {apiMode && attendanceTargets.some((t) => t.noShowAppeals?.length > 0) && (
                  <div className="appeal-attendance-history">
                    <h3>Kháng cáo điểm danh / vắng mặt gần đây</h3>
                    <div className="appeal-records-list">
                      {attendanceTargets.flatMap((t) =>
                        (t.noShowAppeals || []).map((item) => (
                          <article key={item.id} className="appeal-record">
                            <header>
                              <strong>{t.subject}</strong>
                              <Badge tone="info">Vắng mặt</Badge>
                            </header>
                            <div className="appeal-record-body">
                              <p className="appeal-prose">{item.reason}</p>
                            </div>
                            <small className="appeal-record-time">
                              <Clock size={13} /> {item.createdAt ? new Date(item.createdAt).toLocaleString('vi-VN') : 'Đã ghi nhận'}
                            </small>
                          </article>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          </ScrollReveal>

          {apiMode && ['learner', 'tutor'].includes(user?.role) && user.accessScope !== 'onboarding' && attendanceAvailable && (
            <UserSupportPanel key={user.context || user.id} />
          )}
        </>
      )}
    </>
  );

  if (user?.role === 'tutor' && !user.appealOnly) {
    return (
      <TutorShell
        title="Kháng cáo"
        subtitle="Đề nghị xem xét lại báo cáo khi có hiểu nhầm, tố cáo oan hoặc hoàn cảnh cần được đối chiếu."
      >
        <div className="appeal-workspace">{content}</div>
      </TutorShell>
    );
  }

  return (
    <div className="public-page public-page--learner learner-search-page wallet-page learner-stitch density-comfortable appeal-page-wrapper">
      {user?.role === 'learner' && !user.appealOnly ? (
        <LearnerHeader stitch />
      ) : (
        <PublicHeader kind="learner" navigation={[]} actions={actions} />
      )}
      <main id="main-content" className="learner-container learner-dashboard-main appeal-page">
        <ScrollReveal variant="fade-up">
          <header className="appeal-hero-header">
            <div className="appeal-hero-header__top">
              <TNMIcon name="user_appeal" size={76} animated />
              <div>
                <div className="appeal-hero-kicker">
                  <ShieldCheck size={14} /> BẢO VỆ QUYỀN LỢI TÀI KHOẢN
                </div>
                <h1>Kháng cáo</h1>
              </div>
            </div>
            <p className="appeal-hero-desc">
              Đề nghị xem xét lại báo cáo khi có hiểu nhầm, tố cáo oan hoặc hoàn cảnh cần được đối chiếu.
            </p>
          </header>
        </ScrollReveal>
        {content}
      </main>
    </div>
  );
}
