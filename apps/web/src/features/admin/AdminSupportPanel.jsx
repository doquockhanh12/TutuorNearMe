import { useCallback, useEffect, useRef, useState } from 'react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import { isApiMode } from '../../api/mode.js';
import {
  adminSupportErrorText,
  downloadAdminSupportEvidence,
  getAdminSupportCaseDetail,
  listAdminSupportCases,
  parseEffectiveAtToIso,
  proposeAdminLegalInstruction,
  reviewAdminLegalInstruction,
  validPositiveMinorAmount,
} from '../../api/adminSupport.js';
import useDemoAuth from '../auth/DemoAuthContext.jsx';

const PAGE_LIMIT = 20;

const vnDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatDateTime(iso) {
  if (!iso) return 'Chưa có';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Chưa rõ';
  return vnDateTimeFormatter.format(new Date(ts));
}

function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return 'Chưa rõ dung lượng';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function formatVnd(value) {
  if (value == null || value === '') return 'Chưa xác định';
  try {
    return `${BigInt(String(value)).toLocaleString('vi-VN')} VND`;
  } catch {
    return 'Chưa xác định';
  }
}

function roleLabel(role) {
  if (role === 'learner') return 'Học viên / Phụ huynh';
  if (role === 'tutor') return 'Gia sư';
  return 'Chưa xác định';
}

function oppositeRoleLabel(role) {
  if (role === 'learner') return 'Gia sư';
  if (role === 'tutor') return 'Học viên / Phụ huynh';
  return 'Bên còn lại của lớp';
}

function instructionKindLabel(kind) {
  if (kind === 'wallet_transfer') return 'Chuyển tiền giữa hai ví của lớp';
  if (kind === 'record_only') return 'Chỉ ghi nhận quyết định';
  return 'Đang cập nhật';
}

function instructionStatusMeta(status) {
  if (status === 'approved') return { label: 'Đã phê duyệt', tone: 'success' };
  if (status === 'rejected') return { label: 'Đã từ chối', tone: 'danger' };
  return { label: 'Chờ thẩm định độc lập', tone: 'warning' };
}

function initialProposeForm(evidenceId = '') {
  return {
    authority: '',
    decisionReference: '',
    effectiveAt: '',
    evidenceId,
    kind: 'record_only',
    fromRole: 'learner',
    amountMinor: '',
    verificationNote: '',
  };
}

export default function AdminSupportPanel() {
  const apiMode = isApiMode();

  let authUser = null;
  try {
    authUser = useDemoAuth()?.user || null;
  } catch {
    authUser = null;
  }
  const authUserId = authUser?.id || '';

  const [page, setPage] = useState(1);
  const [order, setOrder] = useState('desc');
  const [listVersion, setListVersion] = useState(0);
  const [listLoading, setListLoading] = useState(apiMode);
  const [listError, setListError] = useState('');
  const [listResult, setListResult] = useState(null);

  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detail, setDetail] = useState(null);
  const [actionNotice, setActionNotice] = useState('');

  const [evidenceUrls, setEvidenceUrls] = useState({});
  const [evidenceLoading, setEvidenceLoading] = useState({});
  const [evidenceErrors, setEvidenceErrors] = useState({});

  const [proposeForm, setProposeForm] = useState(() => initialProposeForm());
  const [proposeError, setProposeError] = useState('');
  const [proposeConfirming, setProposeConfirming] = useState(false);
  const [proposeRetryable, setProposeRetryable] = useState(false);
  const [proposeBusy, setProposeBusy] = useState(false);

  const [reviewTargetId, setReviewTargetId] = useState('');
  const [reviewDecision, setReviewDecision] = useState('approve');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewConfirming, setReviewConfirming] = useState(false);
  const [reviewRetryable, setReviewRetryable] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);

  const mountedRef = useRef(true);
  const prevAuthUserIdRef = useRef(authUserId);
  const listReqRef = useRef(0);
  const listAbortRef = useRef(null);
  const detailReqRef = useRef(0);
  const detailAbortRef = useRef(null);
  const currentCaseIdRef = useRef('');
  const evidenceUrlMapRef = useRef(new Map());
  const evidenceAbortMapRef = useRef(new Map());
  const proposeOpRef = useRef(null);
  const proposeInFlightRef = useRef(false);
  const reviewOpRef = useRef(null);
  const reviewInFlightRef = useRef(false);

  const revokeAllEvidenceBlobs = useCallback(() => {
    for (const controller of evidenceAbortMapRef.current.values()) {
      controller.abort();
    }
    evidenceAbortMapRef.current.clear();
    for (const url of evidenceUrlMapRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    evidenceUrlMapRef.current.clear();
    setEvidenceUrls({});
    setEvidenceLoading({});
    setEvidenceErrors({});
  }, []);

  const resetForms = useCallback((defaultEvidenceId = '') => {
    setProposeForm(initialProposeForm(defaultEvidenceId));
    setProposeError('');
    setProposeConfirming(false);
    setProposeRetryable(false);
    proposeOpRef.current = null;

    setReviewTargetId('');
    setReviewDecision('approve');
    setReviewReason('');
    setReviewError('');
    setReviewConfirming(false);
    setReviewRetryable(false);
    reviewOpRef.current = null;
  }, []);

  const closeDetail = useCallback(() => {
    detailReqRef.current += 1;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    currentCaseIdRef.current = '';
    revokeAllEvidenceBlobs();
    setSelectedCaseId('');
    setDetail(null);
    setDetailLoading(false);
    setDetailError('');
    setActionNotice('');
    resetForms('');
  }, [resetForms, revokeAllEvidenceBlobs]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      for (const controller of evidenceAbortMapRef.current.values()) {
        controller.abort();
      }
      evidenceAbortMapRef.current.clear();
      for (const url of evidenceUrlMapRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      evidenceUrlMapRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (prevAuthUserIdRef.current === authUserId) return;
    prevAuthUserIdRef.current = authUserId;
    closeDetail();
    setPage(1);
    setListVersion((v) => v + 1);
  }, [authUserId, closeDetail]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleContextReset = () => {
      closeDetail();
      setListResult(null);
      setListError('');
      setListVersion((v) => v + 1);
    };
    window.addEventListener('tnm:context-stale', handleContextReset);
    return () => window.removeEventListener('tnm:context-stale', handleContextReset);
  }, [closeDetail]);

  useEffect(() => {
    if (!apiMode) return undefined;
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const reqId = ++listReqRef.current;

    setListLoading(true);
    setListError('');

    listAdminSupportCases({ page, limit: PAGE_LIMIT, order }, controller.signal)
      .then((res) => {
        if (!mountedRef.current || controller.signal.aborted || reqId !== listReqRef.current) return;
        if (res.ok) {
          setListResult(res.data);
        } else {
          setListResult(null);
          setListError(adminSupportErrorText(res, 'Không tải được danh sách hồ sơ hỗ trợ sau quyết toán.'));
        }
        setListLoading(false);
      })
      .catch(() => {
        if (!mountedRef.current || controller.signal.aborted || reqId !== listReqRef.current) return;
        setListResult(null);
        setListError('Không tải được danh sách hồ sơ hỗ trợ sau quyết toán.');
        setListLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [apiMode, authUserId, page, order, listVersion]);

  const loadCaseDetail = useCallback(async (caseId, { preserveForm = false, preserveNotice = false } = {}) => {
    if (!apiMode || !caseId) return;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqId = ++detailReqRef.current;
    currentCaseIdRef.current = caseId;

    revokeAllEvidenceBlobs();
    setSelectedCaseId(caseId);
    setDetail(null);
    setDetailLoading(true);
    setDetailError('');
    if (!preserveNotice) setActionNotice('');
    if (!preserveForm) resetForms('');

    try {
      const res = await getAdminSupportCaseDetail(caseId, controller.signal);
      if (!mountedRef.current || controller.signal.aborted || reqId !== detailReqRef.current || currentCaseIdRef.current !== caseId) {
        return;
      }
      if (res.ok) {
        setDetail(res.data);
        const firstEvidenceId = Array.isArray(res.data.evidence) && res.data.evidence[0]?.id ? res.data.evidence[0].id : '';
        if (!preserveForm) {
          setProposeForm(initialProposeForm(firstEvidenceId));
        } else {
          setProposeForm((prev) => {
            const exists = Array.isArray(res.data.evidence) && res.data.evidence.some((ev) => ev.id === prev.evidenceId);
            return exists ? prev : { ...prev, evidenceId: firstEvidenceId };
          });
        }
      } else {
        setDetailError(adminSupportErrorText(res, 'Không tải được chi tiết hồ sơ hỗ trợ.'));
      }
    } catch {
      if (!mountedRef.current || controller.signal.aborted || reqId !== detailReqRef.current || currentCaseIdRef.current !== caseId) {
        return;
      }
      setDetailError('Không tải được chi tiết hồ sơ hỗ trợ.');
    } finally {
      if (mountedRef.current && reqId === detailReqRef.current && currentCaseIdRef.current === caseId) {
        setDetailLoading(false);
      }
    }
  }, [apiMode, resetForms, revokeAllEvidenceBlobs]);

  const handleLoadEvidence = async (evidenceId) => {
    const targetCaseId = currentCaseIdRef.current;
    if (!targetCaseId || !detail || detail.id !== targetCaseId || evidenceLoading[evidenceId]) return;

    const existingController = evidenceAbortMapRef.current.get(evidenceId);
    if (existingController) existingController.abort();

    const controller = new AbortController();
    evidenceAbortMapRef.current.set(evidenceId, controller);
    const reqToken = detailReqRef.current;

    setEvidenceLoading((prev) => ({ ...prev, [evidenceId]: true }));
    setEvidenceErrors((prev) => ({ ...prev, [evidenceId]: '' }));

    try {
      const res = await downloadAdminSupportEvidence(targetCaseId, evidenceId, controller.signal);
      if (!mountedRef.current || controller.signal.aborted || reqToken !== detailReqRef.current || currentCaseIdRef.current !== targetCaseId) {
        return;
      }
      if (!res.ok) {
        setEvidenceErrors((prev) => ({
          ...prev,
          [evidenceId]: adminSupportErrorText(res, 'Không tải được ảnh minh chứng.'),
        }));
        return;
      }
      const nextUrl = URL.createObjectURL(res.data);
      if (!mountedRef.current || reqToken !== detailReqRef.current || currentCaseIdRef.current !== targetCaseId) {
        URL.revokeObjectURL(nextUrl);
        return;
      }
      const prevUrl = evidenceUrlMapRef.current.get(evidenceId);
      if (prevUrl) URL.revokeObjectURL(prevUrl);
      evidenceUrlMapRef.current.set(evidenceId, nextUrl);
      setEvidenceUrls((prev) => ({ ...prev, [evidenceId]: nextUrl }));
    } catch {
      if (!mountedRef.current || controller.signal.aborted || reqToken !== detailReqRef.current || currentCaseIdRef.current !== targetCaseId) {
        return;
      }
      setEvidenceErrors((prev) => ({
        ...prev,
        [evidenceId]: 'Không đọc được ảnh minh chứng. Vui lòng thử lại.',
      }));
    } finally {
      if (evidenceAbortMapRef.current.get(evidenceId) === controller) {
        evidenceAbortMapRef.current.delete(evidenceId);
      }
      if (mountedRef.current && reqToken === detailReqRef.current && currentCaseIdRef.current === targetCaseId) {
        setEvidenceLoading((prev) => ({ ...prev, [evidenceId]: false }));
      }
    }
  };

  const handleHideEvidence = (evidenceId) => {
    const controller = evidenceAbortMapRef.current.get(evidenceId);
    if (controller) {
      controller.abort();
      evidenceAbortMapRef.current.delete(evidenceId);
    }
    const existingUrl = evidenceUrlMapRef.current.get(evidenceId);
    if (existingUrl) {
      URL.revokeObjectURL(existingUrl);
      evidenceUrlMapRef.current.delete(evidenceId);
    }
    setEvidenceUrls((prev) => {
      const next = { ...prev };
      delete next[evidenceId];
      return next;
    });
    setEvidenceErrors((prev) => {
      const next = { ...prev };
      delete next[evidenceId];
      return next;
    });
  };

  const validateProposeDraft = () => {
    if (!detail || detail.id !== selectedCaseId) {
      return { error: 'Hồ sơ hiện tại chưa sẵn sàng. Vui lòng tải lại chi tiết.' };
    }
    const evidenceList = Array.isArray(detail.evidence) ? detail.evidence : [];
    const authority = proposeForm.authority.trim();
    const decisionReference = proposeForm.decisionReference.trim();
    const effectiveAtIso = parseEffectiveAtToIso(proposeForm.effectiveAt);
    const evidenceId = proposeForm.evidenceId;
    const verificationNote = proposeForm.verificationNote.trim();
    const kind = proposeForm.kind;

    if (authority.length < 1 || authority.length > 200) {
      return { error: 'Vui lòng nhập cơ quan ban hành quyết định (1–200 ký tự).' };
    }
    if (decisionReference.length < 1 || decisionReference.length > 200) {
      return { error: 'Vui lòng nhập số hoặc ký hiệu quyết định (1–200 ký tự).' };
    }
    if (!effectiveAtIso) {
      return { error: 'Vui lòng chọn thời điểm quyết định có hiệu lực.' };
    }
    if (Date.parse(effectiveAtIso) > Date.now()) {
      return { error: 'Thời điểm có hiệu lực phải đã đến (không được chọn thời điểm ở tương lai).' };
    }
    if (!evidenceList.some((ev) => ev.id === evidenceId)) {
      return { error: 'Vui lòng chọn chứng cứ đính kèm thuộc chính hồ sơ này.' };
    }
    if (!['record_only', 'wallet_transfer'].includes(kind)) {
      return { error: 'Hình thức thi hành quyết định không hợp lệ.' };
    }
    if (kind === 'wallet_transfer') {
      if (!['learner', 'tutor'].includes(proposeForm.fromRole)) {
        return { error: 'Vui lòng chọn bên trả cho quyết định chuyển tiền giữa hai ví.' };
      }
      if (!validPositiveMinorAmount(proposeForm.amountMinor)) {
        return { error: 'Số tiền chuyển phải là số nguyên dương (tối thiểu 1 VND).' };
      }
    }
    if (verificationNote.length < 10 || verificationNote.length > 2000) {
      return { error: 'Căn cứ xác minh phải từ 10 đến 2.000 ký tự.' };
    }

    return {
      payload: {
        authority,
        decisionReference,
        effectiveAt: effectiveAtIso,
        evidenceId,
        verificationNote,
        kind,
        ...(kind === 'wallet_transfer'
          ? { fromRole: proposeForm.fromRole, amountMinor: proposeForm.amountMinor.trim() }
          : {}),
      },
    };
  };

  const updateProposeField = (field, value) => {
    setProposeForm((prev) => ({ ...prev, [field]: value }));
    setProposeError('');
    setProposeConfirming(false);
    setProposeRetryable(false);
  };

  const handlePreparePropose = (event) => {
    event.preventDefault();
    if (proposeBusy) return;
    const check = validateProposeDraft();
    if (check.error) {
      setProposeError(check.error);
      setProposeConfirming(false);
      return;
    }
    setProposeError('');
    setProposeRetryable(false);
    setProposeConfirming(true);
  };

  const handleSubmitPropose = async () => {
    if (proposeInFlightRef.current || !detail || detail.id !== selectedCaseId) return;
    const check = validateProposeDraft();
    if (check.error) {
      setProposeError(check.error);
      setProposeConfirming(false);
      return;
    }

    const targetCaseId = detail.id;
    const reqToken = detailReqRef.current;
    const { payload } = check;
    const opKey = JSON.stringify([targetCaseId, payload]);
    if (proposeOpRef.current?.key !== opKey) {
      proposeOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    proposeInFlightRef.current = true;
    setProposeBusy(true);
    setProposeError('');
    setProposeRetryable(false);
    setActionNotice('');

    try {
      const res = await proposeAdminLegalInstruction(targetCaseId, {
        ...payload,
        operationId: proposeOpRef.current.id,
      });
      if (!mountedRef.current || currentCaseIdRef.current !== targetCaseId || reqToken !== detailReqRef.current) {
        return;
      }
      if (res.ok) {
        proposeOpRef.current = null;
        setProposeConfirming(false);
        setProposeRetryable(false);
        setActionNotice('Đã lập đề xuất thi hành quyết định pháp lý. Đề xuất cần một quản trị viên khác thẩm định độc lập.');
        setListVersion((v) => v + 1);
        await loadCaseDetail(targetCaseId, { preserveNotice: true });
      } else {
        const retryable = res.status === 0 || res.status >= 500 || res.status === 429;
        if (res.status > 0 && res.status < 500 && res.status !== 429) {
          proposeOpRef.current = null;
          setProposeConfirming(false);
        }
        setProposeRetryable(retryable);
        setProposeError(adminSupportErrorText(res, 'Không gửi được đề xuất quyết định pháp lý.'));
      }
    } catch {
      if (!mountedRef.current || currentCaseIdRef.current !== targetCaseId || reqToken !== detailReqRef.current) {
        return;
      }
      setProposeRetryable(true);
      setProposeError('Chưa xác nhận được kết quả từ máy chủ. Bạn có thể thử gửi lại cùng nội dung để tránh tạo bản trùng.');
    } finally {
      proposeInFlightRef.current = false;
      if (mountedRef.current) setProposeBusy(false);
    }
  };

  const openReviewFor = (instructionId) => {
    setReviewTargetId((prev) => (prev === instructionId ? '' : instructionId));
    setReviewDecision('approve');
    setReviewReason('');
    setReviewError('');
    setReviewConfirming(false);
    setReviewRetryable(false);
    reviewOpRef.current = null;
  };

  const handlePrepareReview = (event) => {
    event.preventDefault();
    if (reviewBusy) return;
    const trimmedReason = reviewReason.trim();
    if (!['approve', 'reject'].includes(reviewDecision)) {
      setReviewError('Vui lòng chọn kết quả thẩm định.');
      setReviewConfirming(false);
      return;
    }
    if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
      setReviewError('Lý do thẩm định phải từ 10 đến 2.000 ký tự.');
      setReviewConfirming(false);
      return;
    }
    setReviewError('');
    setReviewRetryable(false);
    setReviewConfirming(true);
  };

  const handleSubmitReview = async (instruction) => {
    if (reviewInFlightRef.current || !detail || detail.id !== selectedCaseId || !instruction?.id) return;
    const trimmedReason = reviewReason.trim();
    if (!['approve', 'reject'].includes(reviewDecision) || trimmedReason.length < 10 || trimmedReason.length > 2000) {
      setReviewError('Lý do thẩm định phải từ 10 đến 2.000 ký tự.');
      setReviewConfirming(false);
      return;
    }

    const targetCaseId = detail.id;
    const reqToken = detailReqRef.current;
    const opKey = JSON.stringify([targetCaseId, instruction.id, reviewDecision, trimmedReason]);
    if (reviewOpRef.current?.key !== opKey) {
      reviewOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }

    reviewInFlightRef.current = true;
    setReviewBusy(true);
    setReviewError('');
    setReviewRetryable(false);
    setActionNotice('');

    try {
      const res = await reviewAdminLegalInstruction(targetCaseId, instruction.id, {
        operationId: reviewOpRef.current.id,
        decision: reviewDecision,
        reason: trimmedReason,
      });
      if (!mountedRef.current || currentCaseIdRef.current !== targetCaseId || reqToken !== detailReqRef.current) {
        return;
      }
      if (res.ok) {
        reviewOpRef.current = null;
        setReviewTargetId('');
        setReviewReason('');
        setReviewConfirming(false);
        setReviewRetryable(false);
        const approved = res.data?.status === 'approved';
        setActionNotice(
          approved
            ? (res.data?.ledgerTransactionId
              ? 'Đã chấp thuận thi hành quyết định pháp lý và ghi nhận giao dịch điều chỉnh trên sổ cái.'
              : 'Đã chấp thuận và ghi nhận quyết định pháp lý.')
            : 'Đã từ chối đề xuất thi hành quyết định pháp lý.',
        );
        setListVersion((v) => v + 1);
        await loadCaseDetail(targetCaseId, { preserveNotice: true });
      } else {
        const retryable = res.status === 0 || res.status >= 500 || res.status === 429;
        if (res.status > 0 && res.status < 500 && res.status !== 429) {
          reviewOpRef.current = null;
          setReviewConfirming(false);
        }
        setReviewRetryable(retryable);
        setReviewError(adminSupportErrorText(res, 'Không hoàn tất được thẩm định đề xuất pháp lý.'));
      }
    } catch {
      if (!mountedRef.current || currentCaseIdRef.current !== targetCaseId || reqToken !== detailReqRef.current) {
        return;
      }
      setReviewRetryable(true);
      setReviewError('Chưa xác nhận được kết quả thẩm định từ máy chủ. Bạn có thể thử gửi lại cùng nội dung.');
    } finally {
      reviewInFlightRef.current = false;
      if (mountedRef.current) setReviewBusy(false);
    }
  };

  if (!apiMode) {
    return (
      <section className="admin-card" aria-label="Hỗ trợ pháp lý sau quyết toán">
        <h2 style={{ marginTop: 0 }}>Hỗ trợ &amp; quyết định pháp lý sau quyết toán</h2>
        <p className="admin-api-muted" style={{ marginBottom: 0 }}>
          Chức năng xem xét hồ sơ hỗ trợ sau quyết toán và thi hành quyết định pháp lý chỉ hoạt động khi kết nối trực tiếp máy chủ.
        </p>
      </section>
    );
  }

  const rows = Array.isArray(listResult?.data) ? listResult.data : [];
  const meta = listResult?.meta || { page, limit: PAGE_LIMIT, hasMore: false };
  const evidenceList = Array.isArray(detail?.evidence) ? detail.evidence : [];
  const legalInstructions = Array.isArray(detail?.legalInstructions) ? detail.legalInstructions : [];
  const evidenceIndexById = new Map(evidenceList.map((ev, index) => [ev.id, index + 1]));
  const transferAmountPreview = proposeForm.kind === 'wallet_transfer' && validPositiveMinorAmount(proposeForm.amountMinor)
    ? formatVnd(proposeForm.amountMinor.trim())
    : '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="admin-card" aria-label="Danh sách hồ sơ hỗ trợ sau quyết toán">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', margin: 0 }}>Hỗ trợ &amp; quyết định pháp lý sau quyết toán</h2>
            <p className="admin-api-muted" style={{ margin: '4px 0 0' }}>
              Kiểm tra hồ sơ hỗ trợ gắn với lớp đã quyết toán cuối, xem chứng cứ theo yêu cầu và thực hiện đề xuất – thẩm định hai quản trị viên độc lập.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', fontWeight: 600 }}>
              <span>Sắp xếp</span>
              <select
                className="admin-select"
                aria-label="Sắp xếp danh sách hồ sơ"
                style={{ width: 'auto' }}
                value={order}
                disabled={listLoading}
                onChange={(e) => {
                  setOrder(e.target.value === 'asc' ? 'asc' : 'desc');
                  setPage(1);
                }}
              >
                <option value="desc">Mới nhất trước</option>
                <option value="asc">Cũ nhất trước</option>
              </select>
            </label>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={listLoading}
              onClick={() => setListVersion((v) => v + 1)}
            >
              Tải lại
            </Button>
          </div>
        </div>

        {actionNotice && (
          <div className="admin-feedback-banner admin-feedback-banner--success" role="status">
            <span>{actionNotice}</span>
            <button type="button" onClick={() => setActionNotice('')} aria-label="Đóng thông báo">
              ✕
            </button>
          </div>
        )}

        {listError && (
          <div className="admin-feedback-banner admin-feedback-banner--danger" role="alert">
            <span>{listError}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => setListVersion((v) => v + 1)}>
              Thử lại
            </Button>
          </div>
        )}

        {listLoading && <p role="status">Đang tải danh sách hồ sơ hỗ trợ sau quyết toán…</p>}

        {!listLoading && !listError && listResult && (
          <>
            {rows.length > 0 ? (
              <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng hồ sơ hỗ trợ sau quyết toán">
                <table className="admin-table admin-table--api">
                  <thead>
                    <tr>
                      <th>Mã hồ sơ</th>
                      <th>Mã lớp học</th>
                      <th>Nội dung yêu cầu</th>
                      <th>Trạng thái</th>
                      <th>Thời gian tiếp nhận</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const isSelected = selectedCaseId === row.id;
                      return (
                        <tr key={row.id} data-case-id={row.id}>
                          <td><span className="admin-ticket-code" title={row.id}>{row.id}</span></td>
                          <td><span title={row.requestId}>{row.requestId || '—'}</span></td>
                          <td style={{ maxWidth: '320px' }}>
                            <span className="admin-cell-truncate" title={row.content || ''}>
                              {row.content || 'Không có mô tả'}
                            </span>
                          </td>
                          <td>
                            <Badge tone="info" dot>
                              {row.status === 'received' ? 'Đã tiếp nhận' : 'Đang xử lý'}
                            </Badge>
                          </td>
                          <td>
                            <span title={row.receivedAt ? String(row.receivedAt) : undefined}>
                              {formatDateTime(row.receivedAt)}
                            </span>
                          </td>
                          <td className="admin-table__actions-cell">
                            <div className="admin-row-actions admin-row-actions--text">
                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? 'primary' : 'secondary'}
                                onClick={() => loadCaseDetail(row.id)}
                              >
                                {isSelected ? 'Đang xem' : 'Xem chi tiết'}
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="admin-empty-wrap">
                <p className="admin-empty-text">Chưa có hồ sơ hỗ trợ sau quyết toán nào.</p>
              </div>
            )}

            <div className="admin-section__filter" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '12px', borderRadius: '12px' }}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={(meta.page ?? page) <= 1 || listLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Trang trước
              </Button>
              <span className="admin-api-muted" style={{ fontWeight: 600 }}>
                Trang {meta.page ?? page}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!meta.hasMore || listLoading}
                onClick={() => setPage((p) => p + 1)}
              >
                Trang sau
              </Button>
            </div>
          </>
        )}
      </section>

      {selectedCaseId && (
        <section className="admin-section" aria-label="Chi tiết hồ sơ hỗ trợ sau quyết toán" style={{ padding: '20px' }} data-selected-case-id={selectedCaseId}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <h2 style={{ fontSize: '1.1rem', margin: 0 }}>Chi tiết hồ sơ hỗ trợ</h2>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={detailLoading}
                onClick={() => loadCaseDetail(selectedCaseId, { preserveForm: true, preserveNotice: true })}
              >
                Tải lại chi tiết
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={closeDetail}>
                Đóng chi tiết
              </Button>
            </div>
          </div>

          {detailLoading && <p role="status">Đang tải chi tiết hồ sơ và danh sách đề xuất pháp lý…</p>}

          {detailError && (
            <div className="admin-feedback-banner admin-feedback-banner--danger" role="alert">
              <span>{detailError}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => loadCaseDetail(selectedCaseId, { preserveForm: true })}>
                Thử lại
              </Button>
            </div>
          )}

          {!detailLoading && !detailError && detail && detail.id === selectedCaseId && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px', margin: 0 }}>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Mã hồ sơ hỗ trợ</dt>
                  <dd className="admin-api-detail-value">{detail.id}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Mã yêu cầu lớp học</dt>
                  <dd className="admin-api-detail-value">{detail.requestId || '—'}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Tài khoản gửi hồ sơ</dt>
                  <dd className="admin-api-detail-value">{detail.accountId || '—'}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Trạng thái tiếp nhận</dt>
                  <dd className="admin-api-detail-value">{detail.status === 'received' ? 'Đã tiếp nhận' : 'Đang xử lý'}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Thời gian tiếp nhận</dt>
                  <dd className="admin-api-detail-value">{formatDateTime(detail.receivedAt)}</dd>
                </div>
              </dl>

              <div>
                <h3 style={{ fontSize: '0.98rem', margin: '0 0 8px' }}>Nội dung trình bày của người gửi</h3>
                <div className="admin-issue-desc-box">
                  <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{detail.content || 'Không có nội dung'}</p>
                </div>
              </div>

              <div style={{ paddingTop: '14px', borderTop: '1px solid var(--border-default-color, #e8e4dc)' }}>
                <h3 style={{ fontSize: '1rem', margin: '0 0 6px' }}>Chứng cứ nội bộ của hồ sơ ({evidenceList.length})</h3>
                <p className="admin-api-muted" style={{ margin: '0 0 12px' }}>
                  Ảnh chứng cứ được lưu riêng tư trên máy chủ và chỉ tải xuống khi quản trị viên bấm xem.
                </p>

                {evidenceList.length === 0 ? (
                  <p className="admin-api-muted" style={{ margin: 0 }}>
                    Hồ sơ này chưa có ảnh chứng cứ đính kèm.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: '12px' }}>
                    {evidenceList.map((ev, idx) => {
                      const imgUrl = evidenceUrls[ev.id];
                      const isLoadingImg = Boolean(evidenceLoading[ev.id]);
                      const imgErr = evidenceErrors[ev.id];
                      return (
                        <div key={ev.id} className="admin-api-detail-card" data-evidence-id={ev.id} style={{ gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                            <div>
                              <strong>Chứng cứ #{idx + 1}</strong>
                              <p className="admin-api-muted" style={{ margin: '2px 0 0' }}>
                                Tiếp nhận lúc {formatDateTime(ev.receivedAt)} · {formatBytes(ev.sizeBytes)}
                              </p>
                            </div>
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={isLoadingImg}
                                onClick={() => handleLoadEvidence(ev.id)}
                              >
                                {isLoadingImg ? 'Đang tải ảnh…' : imgUrl ? 'Tải lại ảnh' : 'Xem ảnh minh chứng'}
                              </Button>
                              {imgUrl && (
                                <Button type="button" size="sm" variant="quiet" onClick={() => handleHideEvidence(ev.id)}>
                                  Ẩn ảnh
                                </Button>
                              )}
                            </div>
                          </div>

                          {imgErr && (
                            <p className="admin-form-error" role="alert" style={{ margin: 0 }}>
                              {imgErr}
                            </p>
                          )}

                          {imgUrl && (
                            <img
                              src={imgUrl}
                              alt={`Ảnh chứng cứ số ${idx + 1} của hồ sơ hỗ trợ`}
                              style={{
                                maxWidth: '100%',
                                maxHeight: '380px',
                                objectFit: 'contain',
                                borderRadius: '10px',
                                border: '1px solid var(--border-default-color, #e8e4dc)',
                                background: '#ffffff',
                              }}
                              onError={() => {
                                handleHideEvidence(ev.id);
                                setEvidenceErrors((prev) => ({
                                  ...prev,
                                  [ev.id]: 'Không hiển thị được ảnh minh chứng. Vui lòng tải lại ảnh.',
                                }));
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ paddingTop: '14px', borderTop: '1px solid var(--border-default-color, #e8e4dc)' }}>
                <h3 style={{ fontSize: '1rem', margin: '0 0 6px' }}>Đề xuất &amp; quyết định pháp lý ({legalInstructions.length})</h3>
                <p className="admin-api-muted" style={{ margin: '0 0 12px' }}>
                  Mỗi đề xuất sau khi lập cần một quản trị viên đang hoạt động khác xác minh độc lập và chấp thuận hoặc từ chối.
                </p>

                {legalInstructions.length === 0 ? (
                  <p className="admin-api-muted" style={{ margin: 0 }}>
                    Chưa có đề xuất thi hành quyết định pháp lý nào cho hồ sơ này.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: '12px' }}>
                    {legalInstructions.map((item) => {
                      const statusMeta = instructionStatusMeta(item.status);
                      const isReviewOpen = reviewTargetId === item.id;
                      const evidenceNum = item.evidenceId ? evidenceIndexById.get(item.evidenceId) : null;
                      const sameProposerHint = Boolean(item.proposedBy && authUserId && item.proposedBy === authUserId);

                      return (
                        <article key={item.id} className="admin-detail-group" data-instruction-id={item.id}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '12px' }}>
                            <div>
                              <strong style={{ fontSize: '0.96rem' }}>
                                {item.authority} · Số {item.decisionReference}
                              </strong>
                              <p className="admin-api-muted" style={{ margin: '2px 0 0' }}>
                                {instructionKindLabel(item.kind)} · Hiệu lực từ {formatDateTime(item.effectiveAt)}
                              </p>
                            </div>
                            <Badge tone={statusMeta.tone} dot>{statusMeta.label}</Badge>
                          </div>

                          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', margin: '0 0 12px' }}>
                            <div className="admin-api-detail-card">
                              <dt className="admin-api-detail-label">Mã đề xuất</dt>
                              <dd className="admin-api-detail-value">{item.id}</dd>
                            </div>
                            <div className="admin-api-detail-card">
                              <dt className="admin-api-detail-label">Thời gian đề xuất</dt>
                              <dd className="admin-api-detail-value">{formatDateTime(item.proposedAt)}</dd>
                            </div>
                            {item.proposedBy && (
                              <div className="admin-api-detail-card">
                                <dt className="admin-api-detail-label">Quản trị viên đề xuất</dt>
                                <dd className="admin-api-detail-value">{item.proposedBy}</dd>
                              </div>
                            )}
                            {item.evidenceId && (
                              <div className="admin-api-detail-card">
                                <dt className="admin-api-detail-label">Chứng cứ đối chiếu</dt>
                                <dd className="admin-api-detail-value">
                                  {evidenceNum ? `Chứng cứ #${evidenceNum}` : item.evidenceId}
                                </dd>
                              </div>
                            )}
                            {item.kind === 'wallet_transfer' && (
                              <>
                                <div className="admin-api-detail-card">
                                  <dt className="admin-api-detail-label">Bên trả</dt>
                                  <dd className="admin-api-detail-value">{roleLabel(item.fromRole)}</dd>
                                </div>
                                <div className="admin-api-detail-card">
                                  <dt className="admin-api-detail-label">Bên nhận</dt>
                                  <dd className="admin-api-detail-value">{oppositeRoleLabel(item.fromRole)}</dd>
                                </div>
                                <div className="admin-api-detail-card">
                                  <dt className="admin-api-detail-label">Số tiền chuyển giữa hai ví</dt>
                                  <dd className="admin-api-detail-value">{formatVnd(item.amountMinor)}</dd>
                                </div>
                              </>
                            )}
                            {item.reviewedAt && (
                              <div className="admin-api-detail-card">
                                <dt className="admin-api-detail-label">Thời gian thẩm định</dt>
                                <dd className="admin-api-detail-value">{formatDateTime(item.reviewedAt)}</dd>
                              </div>
                            )}
                            {item.reviewedBy && (
                              <div className="admin-api-detail-card">
                                <dt className="admin-api-detail-label">Quản trị viên thẩm định</dt>
                                <dd className="admin-api-detail-value">{item.reviewedBy}</dd>
                              </div>
                            )}
                            {item.ledgerTransactionId && (
                              <div className="admin-api-detail-card">
                                <dt className="admin-api-detail-label">Giao dịch điều chỉnh đã ghi sổ</dt>
                                <dd className="admin-api-detail-value">{item.ledgerTransactionId}</dd>
                              </div>
                            )}
                          </dl>

                          {item.verificationNote && (
                            <div className="admin-issue-desc-box" style={{ marginBottom: item.reviewReason || item.status === 'proposed' ? '10px' : 0 }}>
                              <strong style={{ display: 'block', fontSize: '0.82rem', marginBottom: '4px' }}>Căn cứ xác minh</strong>
                              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.verificationNote}</p>
                            </div>
                          )}

                          {item.reviewReason && (
                            <div className="admin-issue-desc-box" style={{ marginBottom: item.status === 'proposed' ? '10px' : 0 }}>
                              <strong style={{ display: 'block', fontSize: '0.82rem', marginBottom: '4px' }}>Lý do thẩm định</strong>
                              <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.reviewReason}</p>
                            </div>
                          )}

                          {item.status === 'proposed' && (
                            <div style={{ marginTop: '10px' }}>
                              <Button
                                type="button"
                                size="sm"
                                variant={isReviewOpen ? 'secondary' : 'primary'}
                                disabled={reviewBusy}
                                onClick={() => openReviewFor(item.id)}
                              >
                                {isReviewOpen ? 'Thu gọn thẩm định' : 'Thẩm định đề xuất này'}
                              </Button>

                              {isReviewOpen && (
                                <form
                                  onSubmit={handlePrepareReview}
                                  style={{
                                    marginTop: '12px',
                                    padding: '14px',
                                    borderRadius: '12px',
                                    border: '1px solid var(--border-default-color, #e8e4dc)',
                                    background: 'var(--ux-surface-2, #faf6f3)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '12px',
                                    maxWidth: '640px',
                                  }}
                                >
                                  <p className="admin-api-muted" style={{ margin: 0 }}>
                                    Quyết định phê duyệt hoặc từ chối phải do một quản trị viên đang hoạt động khác với người đã lập đề xuất thực hiện; máy chủ sẽ xác minh độc lập.
                                  </p>
                                  {sameProposerHint && (
                                    <p className="admin-api-muted" style={{ margin: 0, fontWeight: 600 }}>
                                      Lưu ý: Tài khoản đang đăng nhập trùng mã tài khoản với người lập đề xuất này.
                                    </p>
                                  )}

                                  <label className="admin-form-field" style={{ marginTop: 0 }}>
                                    <span>Kết quả thẩm định</span>
                                    <select
                                      className="admin-select"
                                      value={reviewDecision}
                                      disabled={reviewBusy}
                                      onChange={(e) => {
                                        setReviewDecision(e.target.value === 'reject' ? 'reject' : 'approve');
                                        setReviewError('');
                                        setReviewConfirming(false);
                                        setReviewRetryable(false);
                                      }}
                                    >
                                      <option value="approve">Chấp thuận thi hành quyết định</option>
                                      <option value="reject">Từ chối đề xuất</option>
                                    </select>
                                  </label>

                                  <label className="admin-form-field" style={{ marginTop: 0 }}>
                                    <span>Lý do thẩm định độc lập (10–2.000 ký tự)</span>
                                    <textarea
                                      className="admin-textarea"
                                      rows={3}
                                      required
                                      minLength={10}
                                      maxLength={2000}
                                      disabled={reviewBusy}
                                      value={reviewReason}
                                      onChange={(e) => {
                                        setReviewReason(e.target.value);
                                        setReviewError('');
                                        setReviewConfirming(false);
                                        setReviewRetryable(false);
                                      }}
                                      placeholder="Ghi rõ kết quả đối chiếu chứng cứ, hiệu lực pháp lý và căn cứ chấp thuận hoặc từ chối..."
                                    />
                                    <small className="admin-api-muted">{reviewReason.trim().length} / 2.000 ký tự</small>
                                  </label>

                                  {reviewError && (
                                    <p className="admin-form-error" role="alert" style={{ margin: 0 }}>
                                      {reviewError}
                                    </p>
                                  )}

                                  {!reviewConfirming ? (
                                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                      <Button type="submit" size="sm" disabled={reviewBusy || reviewReason.trim().length < 10}>
                                        Xem lại &amp; xác nhận
                                      </Button>
                                      <Button type="button" size="sm" variant="secondary" disabled={reviewBusy} onClick={() => setReviewTargetId('')}>
                                        Hủy
                                      </Button>
                                    </div>
                                  ) : (
                                    <div className="admin-reject-box" role="region" aria-label="Xác nhận quyết định thẩm định">
                                      <h4>
                                        {reviewDecision === 'approve'
                                          ? 'Xác nhận chấp thuận thi hành quyết định pháp lý'
                                          : 'Xác nhận từ chối đề xuất pháp lý'}
                                      </h4>
                                      <p>
                                        <strong>Quyết định:</strong> {item.authority} — Số {item.decisionReference}.{' '}
                                        {reviewDecision === 'approve' && item.kind === 'wallet_transfer'
                                          ? `Chuyển ${formatVnd(item.amountMinor)} từ ${roleLabel(item.fromRole)} sang ${oppositeRoleLabel(item.fromRole)}. Nếu ví bên trả thiếu số dư khả dụng, máy chủ sẽ giữ đề xuất ở trạng thái chưa duyệt để xử lý theo quy trình pháp lý.`
                                          : reviewDecision === 'approve'
                                            ? 'Ghi nhận quyết định vào hồ sơ sau quyết toán mà không phát sinh giao dịch chuyển ví.'
                                            : 'Đề xuất này sẽ chuyển sang trạng thái đã từ chối.'}
                                      </p>
                                      <p><strong>Lý do thẩm định:</strong> {reviewReason.trim()}</p>
                                      <div className="admin-reject-box__actions">
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="secondary"
                                          disabled={reviewBusy}
                                          onClick={() => {
                                            setReviewConfirming(false);
                                            setReviewRetryable(false);
                                          }}
                                        >
                                          Quay lại kiểm tra
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="primary"
                                          disabled={reviewBusy}
                                          onClick={() => handleSubmitReview(item)}
                                        >
                                          {reviewBusy
                                            ? 'Đang gửi thẩm định…'
                                            : reviewRetryable
                                              ? 'Thử gửi lại'
                                              : reviewDecision === 'approve'
                                                ? 'Xác nhận chấp thuận'
                                                : 'Xác nhận từ chối'}
                                        </Button>
                                      </div>
                                    </div>
                                  )}
                                </form>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ paddingTop: '14px', borderTop: '1px solid var(--border-default-color, #e8e4dc)' }}>
                <h3 style={{ fontSize: '1rem', margin: '0 0 6px' }}>Lập đề xuất thi hành quyết định pháp lý</h3>
                <p className="admin-api-muted" style={{ margin: '0 0 12px' }}>
                  Chọn chứng cứ thuộc chính hồ sơ này và nhập đầy đủ thông tin quyết định đã đến thời điểm có hiệu lực. Theo từng lớp, mỗi cặp cơ quan và số quyết định chỉ được thi hành một lần.
                </p>

                {evidenceList.length === 0 ? (
                  <p className="admin-api-muted" style={{ margin: 0 }}>
                    Hồ sơ chưa có chứng cứ đính kèm nên chưa thể lập đề xuất thi hành quyết định pháp lý.
                  </p>
                ) : (
                  <form onSubmit={handlePreparePropose} style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '640px' }}>
                    <label className="admin-form-field" style={{ marginTop: 0 }}>
                      <span>Cơ quan ban hành quyết định (1–200 ký tự)</span>
                      <input
                        className="admin-input"
                        type="text"
                        required
                        minLength={1}
                        maxLength={200}
                        disabled={proposeBusy}
                        value={proposeForm.authority}
                        onChange={(e) => updateProposeField('authority', e.target.value)}
                        placeholder="Ví dụ: Tòa án nhân dân Quận 1"
                      />
                    </label>

                    <label className="admin-form-field" style={{ marginTop: 0 }}>
                      <span>Số / ký hiệu quyết định (1–200 ký tự)</span>
                      <input
                        className="admin-input"
                        type="text"
                        required
                        minLength={1}
                        maxLength={200}
                        disabled={proposeBusy}
                        value={proposeForm.decisionReference}
                        onChange={(e) => updateProposeField('decisionReference', e.target.value)}
                        placeholder="Ví dụ: 123/2026/QĐ-ST"
                      />
                    </label>

                    <label className="admin-form-field" style={{ marginTop: 0 }}>
                      <span>Thời điểm có hiệu lực (giờ địa phương, phải đã đến hiệu lực)</span>
                      <input
                        className="admin-input"
                        type="datetime-local"
                        required
                        disabled={proposeBusy}
                        value={proposeForm.effectiveAt}
                        onChange={(e) => updateProposeField('effectiveAt', e.target.value)}
                      />
                    </label>

                    <label className="admin-form-field" style={{ marginTop: 0 }}>
                      <span>Chứng cứ xác minh của hồ sơ</span>
                      <select
                        className="admin-select"
                        required
                        disabled={proposeBusy}
                        value={proposeForm.evidenceId}
                        onChange={(e) => updateProposeField('evidenceId', e.target.value)}
                      >
                        {evidenceList.map((ev, idx) => (
                          <option key={ev.id} value={ev.id}>
                            Chứng cứ #{idx + 1} · {formatDateTime(ev.receivedAt)} · {formatBytes(ev.sizeBytes)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="admin-form-field" style={{ marginTop: 0 }}>
                      <span>Hình thức thi hành</span>
                      <select
                        className="admin-select"
                        disabled={proposeBusy}
                        value={proposeForm.kind}
                        onChange={(e) => updateProposeField('kind', e.target.value === 'wallet_transfer' ? 'wallet_transfer' : 'record_only')}
                      >
                        <option value="record_only">Chỉ ghi nhận quyết định</option>
                        <option value="wallet_transfer">Chuyển tiền giữa hai ví của lớp</option>
                      </select>
                    </label>

                    {proposeForm.kind === 'wallet_transfer' && (
                      <>
                        <label className="admin-form-field" style={{ marginTop: 0 }}>
                          <span>Bên trả tiền</span>
                          <select
                            className="admin-select"
                            disabled={proposeBusy}
                            value={proposeForm.fromRole}
                            onChange={(e) => updateProposeField('fromRole', e.target.value === 'tutor' ? 'tutor' : 'learner')}
                          >
                            <option value="learner">Học viên / Phụ huynh</option>
                            <option value="tutor">Gia sư</option>
                          </select>
                          <small className="admin-api-muted">
                            Bên nhận sẽ là bên còn lại của lớp: {oppositeRoleLabel(proposeForm.fromRole)}.
                          </small>
                        </label>

                        <label className="admin-form-field" style={{ marginTop: 0 }}>
                          <span>Số tiền chuyển (VND nguyên dương)</span>
                          <input
                            className="admin-input"
                            type="text"
                            inputMode="numeric"
                            required
                            disabled={proposeBusy}
                            value={proposeForm.amountMinor}
                            onChange={(e) => updateProposeField('amountMinor', e.target.value)}
                            placeholder="Ví dụ: 500000"
                          />
                          {transferAmountPreview && (
                            <small className="admin-api-muted">Giá trị hiển thị: {transferAmountPreview}</small>
                          )}
                        </label>
                      </>
                    )}

                    <label className="admin-form-field" style={{ marginTop: 0 }}>
                      <span>Căn cứ xác minh &amp; đối chiếu (10–2.000 ký tự)</span>
                      <textarea
                        className="admin-textarea"
                        rows={3}
                        required
                        minLength={10}
                        maxLength={2000}
                        disabled={proposeBusy}
                        value={proposeForm.verificationNote}
                        onChange={(e) => updateProposeField('verificationNote', e.target.value)}
                        placeholder="Nêu rõ căn cứ xác minh hiệu lực văn bản và đối chiếu chứng cứ của hồ sơ..."
                      />
                      <small className="admin-api-muted">{proposeForm.verificationNote.trim().length} / 2.000 ký tự</small>
                    </label>

                    {proposeError && (
                      <p className="admin-form-error" role="alert" style={{ margin: 0 }}>
                        {proposeError}
                      </p>
                    )}

                    {!proposeConfirming ? (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <Button type="submit" disabled={proposeBusy}>
                          Tiếp tục xác nhận đề xuất
                        </Button>
                      </div>
                    ) : (
                      <div className="admin-reject-box" role="region" aria-label="Xác nhận gửi đề xuất quyết định pháp lý">
                        <h4>Xác nhận lập đề xuất thi hành quyết định pháp lý</h4>
                        <p>
                          <strong>Cơ quan:</strong> {proposeForm.authority.trim()} · <strong>Số quyết định:</strong> {proposeForm.decisionReference.trim()}
                        </p>
                        <p>
                          <strong>Hình thức:</strong> {instructionKindLabel(proposeForm.kind)}
                          {proposeForm.kind === 'wallet_transfer'
                            ? ` · Chuyển ${formatVnd(proposeForm.amountMinor.trim())} từ ${roleLabel(proposeForm.fromRole)} sang ${oppositeRoleLabel(proposeForm.fromRole)}.`
                            : ' · Không phát sinh giao dịch ví.'}
                        </p>
                        <p>
                          Sau khi gửi, đề xuất sẽ chờ một quản trị viên khác xác minh độc lập và phê duyệt trên máy chủ.
                        </p>
                        <div className="admin-reject-box__actions">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={proposeBusy}
                            onClick={() => {
                              setProposeConfirming(false);
                              setProposeRetryable(false);
                            }}
                          >
                            Quay lại chỉnh sửa
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            disabled={proposeBusy}
                            onClick={handleSubmitPropose}
                          >
                            {proposeBusy
                              ? 'Đang gửi đề xuất…'
                              : proposeRetryable
                                ? 'Thử gửi lại'
                                : 'Xác nhận gửi đề xuất'}
                          </Button>
                        </div>
                      </div>
                    )}
                  </form>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
