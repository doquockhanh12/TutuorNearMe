import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileImage,
  LifeBuoy,
  RefreshCw,
  Scale,
  Send,
  Upload,
} from 'lucide-react';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import {
  MAX_EVIDENCE_BYTES,
  appendSupportEvidence,
  canonicalPngSha256,
  createSupportCase,
  downloadSupportEvidence,
  fetchClassLabelByRequestId,
  fetchSupportCaseDetail,
  formatEvidenceSize,
  formatSupportDateTime,
  formatSupportMoney,
  isUuid,
  listSupportCases,
  listSupportLessons,
  prepareEvidencePng,
  supportErrorMessage,
} from '../../api/userSupport.js';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';

const CASES_PAGE_SIZE = 10;
const LESSONS_PAGE_SIZE = 20;
const MAX_CONTENT_LENGTH = 2000;
const ACCEPTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const EMPTY_CASES_META = { page: 1, limit: CASES_PAGE_SIZE, hasMore: false };
const EMPTY_LESSONS_META = { page: 1, limit: LESSONS_PAGE_SIZE, hasMore: false };

const STATUS_LABELS = {
  received: 'Đã tiếp nhận',
};

const ROLE_LABELS = {
  learner: 'Học viên',
  tutor: 'Gia sư',
};

const COUNTERPARTY_ROLE_LABELS = {
  learner: 'Gia sư',
  tutor: 'Học viên',
};

const toolbarStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
};

const rowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '8px',
};

const detailGridStyle = {
  display: 'grid',
  gap: '6px',
  margin: '10px 0 0',
};

const detailRowStyle = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '6px',
  fontSize: '13.5px',
  lineHeight: 1.5,
};

function summarizeText(text, maxLength = 180) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1).trimEnd()}…`;
}

export default function UserSupportPanel() {
  const { user } = useDemoAuth();
  const apiMode = isApiMode();
  const eligible = apiMode
    && Boolean(user)
    && ['learner', 'tutor'].includes(user.role)
    && user.accessScope !== 'onboarding'
    && user.accessScope !== 'limited'
    && !user.appealOnly;
  const ownerKey = eligible ? `${user.id || ''}:${user.role || ''}:${user.context || ''}` : '';

  const headingId = useId();
  const bodyId = useId();
  const classSelectId = useId();
  const contentId = useId();
  const listHeadingId = useId();
  const detailHeadingId = useId();
  const evidenceInputId = useId();

  const [expanded, setExpanded] = useState(false);

  const [lessonsPage, setLessonsPage] = useState(1);
  const [lessonsVersion, setLessonsVersion] = useState(0);
  const [lessonsState, setLessonsState] = useState({
    loading: false,
    error: '',
    classes: [],
    meta: EMPTY_LESSONS_META,
  });
  const [classLabels, setClassLabels] = useState({});

  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [content, setContent] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [createNotice, setCreateNotice] = useState('');

  const [casesPage, setCasesPage] = useState(1);
  const [casesVersion, setCasesVersion] = useState(0);
  const [casesState, setCasesState] = useState({
    loading: false,
    error: '',
    cases: [],
    meta: EMPTY_CASES_META,
  });

  const [selectedCaseId, setSelectedCaseId] = useState(null);
  const [detailVersion, setDetailVersion] = useState(0);
  const [detailState, setDetailState] = useState({
    loading: false,
    error: '',
    data: null,
  });

  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadNotice, setUploadNotice] = useState('');

  const [previews, setPreviews] = useState({});
  const [evidenceBusy, setEvidenceBusy] = useState({});
  const [evidenceErrors, setEvidenceErrors] = useState({});

  const ownerKeyRef = useRef(ownerKey);
  ownerKeyRef.current = ownerKey;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const selectedCaseIdRef = useRef(selectedCaseId);
  selectedCaseIdRef.current = selectedCaseId;

  const fileInputRef = useRef(null);
  const createInFlightRef = useRef(false);
  const createOpRef = useRef({ key: '', id: '' });
  const uploadInFlightRef = useRef(false);
  const uploadOpRef = useRef({ key: '', operationId: '', blob: null });
  const uploadedFileKeysRef = useRef(new Set());

  const listAbortRef = useRef(null);
  const listSeqRef = useRef(0);
  const lessonsAbortRef = useRef(null);
  const lessonsSeqRef = useRef(0);
  const detailAbortRef = useRef(null);
  const detailSeqRef = useRef(0);
  const labelAbortRef = useRef(null);
  const evidenceAbortMapRef = useRef(new Map());
  const blobUrlsRef = useRef(new Set());
  const downloadTimersRef = useRef(new Set());

  const revokeBlobUrl = useCallback((url) => {
    if (!url) return;
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke failures in restricted environments.
    }
    blobUrlsRef.current.delete(url);
  }, []);

  const revokeAllBlobs = useCallback(() => {
    for (const timer of downloadTimersRef.current) {
      clearTimeout(timer);
    }
    downloadTimersRef.current.clear();
    for (const url of blobUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore revoke failures in restricted environments.
      }
    }
    blobUrlsRef.current.clear();
    setPreviews({});
    setEvidenceBusy({});
    setEvidenceErrors({});
  }, []);

  const abortEvidenceRequests = useCallback(() => {
    for (const controller of evidenceAbortMapRef.current.values()) {
      controller.abort();
    }
    evidenceAbortMapRef.current.clear();
  }, []);

  const abortAllRequests = useCallback(() => {
    listAbortRef.current?.abort();
    listAbortRef.current = null;
    lessonsAbortRef.current?.abort();
    lessonsAbortRef.current = null;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    labelAbortRef.current?.abort();
    labelAbortRef.current = null;
    abortEvidenceRequests();
  }, [abortEvidenceRequests]);

  const clearFileSelection = useCallback(() => {
    setSelectedFile(null);
    uploadOpRef.current = { key: '', operationId: '', blob: null };
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const resetCaseDetailView = useCallback(() => {
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    abortEvidenceRequests();
    revokeAllBlobs();
    clearFileSelection();
    setUploadError('');
    setUploadNotice('');
  }, [abortEvidenceRequests, clearFileSelection, revokeAllBlobs]);

  // Reset everything on account/role/context change and release private resources on unmount.
  useEffect(() => {
    abortAllRequests();
    revokeAllBlobs();
    setExpanded(false);
    setLessonsPage(1);
    setLessonsState({ loading: false, error: '', classes: [], meta: EMPTY_LESSONS_META });
    setClassLabels({});
    setSelectedRequestId('');
    setContent('');
    setCreating(false);
    setCreateError('');
    setCreateNotice('');
    setCasesPage(1);
    setCasesState({ loading: false, error: '', cases: [], meta: EMPTY_CASES_META });
    setSelectedCaseId(null);
    setDetailState({ loading: false, error: '', data: null });
    clearFileSelection();
    setUploading(false);
    setUploadError('');
    setUploadNotice('');
    createInFlightRef.current = false;
    createOpRef.current = { key: '', id: '' };
    uploadInFlightRef.current = false;
    uploadedFileKeysRef.current = new Set();
  }, [ownerKey, abortAllRequests, revokeAllBlobs, clearFileSelection]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onSessionInvalid = () => {
      abortAllRequests();
      revokeAllBlobs();
    };
    window.addEventListener('tnm:unauthorized', onSessionInvalid);
    window.addEventListener('tnm:context-stale', onSessionInvalid);
    return () => {
      window.removeEventListener('tnm:unauthorized', onSessionInvalid);
      window.removeEventListener('tnm:context-stale', onSessionInvalid);
      abortAllRequests();
      revokeAllBlobs();
    };
  }, [abortAllRequests, revokeAllBlobs]);

  // Load paginated classes from /api/lessons when expanded.
  useEffect(() => {
    if (!eligible || !expanded) return undefined;
    const capturedOwner = ownerKey;
    const seq = ++lessonsSeqRef.current;
    lessonsAbortRef.current?.abort();
    const controller = new AbortController();
    lessonsAbortRef.current = controller;

    setLessonsState((previous) => ({ ...previous, loading: true, error: '' }));
    listSupportLessons(lessonsPage, LESSONS_PAGE_SIZE, controller.signal).then((result) => {
      if (controller.signal.aborted || ownerKeyRef.current !== capturedOwner || lessonsSeqRef.current !== seq) {
        return;
      }
      if (!result.ok) {
        setLessonsState((previous) => ({
          ...previous,
          loading: false,
          error: supportErrorMessage(result, 'Không tải được danh sách lớp học của bạn.'),
        }));
        return;
      }
      setLessonsState({
        loading: false,
        error: '',
        classes: result.classes,
        meta: result.meta,
      });
      if (result.classes.length) {
        setClassLabels((previous) => {
          const next = { ...previous };
          for (const item of result.classes) {
            next[item.requestId] = item.label;
          }
          return next;
        });
      }
    });

    return () => {
      controller.abort();
    };
  }, [eligible, expanded, ownerKey, lessonsPage, lessonsVersion]);

  // Load paginated support cases when expanded.
  useEffect(() => {
    if (!eligible || !expanded) return undefined;
    const capturedOwner = ownerKey;
    const seq = ++listSeqRef.current;
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;

    setCasesState((previous) => ({ ...previous, loading: true, error: '' }));
    listSupportCases({ page: casesPage, limit: CASES_PAGE_SIZE, order: 'desc' }, controller.signal).then((result) => {
      if (controller.signal.aborted || ownerKeyRef.current !== capturedOwner || listSeqRef.current !== seq) {
        return;
      }
      if (!result.ok) {
        setCasesState((previous) => ({
          ...previous,
          loading: false,
          error: supportErrorMessage(result, 'Không tải được danh sách hồ sơ hỗ trợ.'),
        }));
        return;
      }
      setCasesState({
        loading: false,
        error: '',
        cases: result.cases,
        meta: result.meta,
      });
    });

    return () => {
      controller.abort();
    };
  }, [eligible, expanded, ownerKey, casesPage, casesVersion]);

  // Load selected support case detail from /api/post-settlement-support/:id.
  useEffect(() => {
    if (!eligible || !expanded || !selectedCaseId) return undefined;
    const capturedOwner = ownerKey;
    const targetId = selectedCaseId;
    const seq = ++detailSeqRef.current;
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setDetailState((previous) => ({
      loading: true,
      error: '',
      data: previous.data?.id === targetId ? previous.data : null,
    }));

    fetchSupportCaseDetail(targetId, controller.signal).then((result) => {
      if (
        controller.signal.aborted
        || ownerKeyRef.current !== capturedOwner
        || selectedCaseIdRef.current !== targetId
        || detailSeqRef.current !== seq
      ) {
        return;
      }
      if (!result.ok) {
        setDetailState((previous) => ({
          loading: false,
          error: supportErrorMessage(result, 'Không tải được chi tiết hồ sơ hỗ trợ.'),
          data: previous.data?.id === targetId ? previous.data : null,
        }));
        return;
      }
      setDetailState({
        loading: false,
        error: '',
        data: result.data,
      });
    });

    return () => {
      controller.abort();
    };
  }, [eligible, expanded, ownerKey, selectedCaseId, detailVersion]);

  // Lazily resolve readable class title/date for the opened support case if not yet cached.
  const activeDetailRequestId = detailState.data?.requestId || '';
  const hasActiveClassLabel = Boolean(activeDetailRequestId && classLabels[activeDetailRequestId]);
  useEffect(() => {
    if (!eligible || !expanded || !isUuid(activeDetailRequestId) || hasActiveClassLabel) {
      return undefined;
    }
    const capturedOwner = ownerKey;
    labelAbortRef.current?.abort();
    const controller = new AbortController();
    labelAbortRef.current = controller;

    fetchClassLabelByRequestId(activeDetailRequestId, controller.signal).then((result) => {
      if (controller.signal.aborted || ownerKeyRef.current !== capturedOwner || !result.ok || !result.label) {
        return;
      }
      setClassLabels((previous) => (
        previous[activeDetailRequestId]
          ? previous
          : { ...previous, [activeDetailRequestId]: result.label }
      ));
    });

    return () => {
      controller.abort();
    };
  }, [eligible, expanded, ownerKey, activeDetailRequestId, hasActiveClassLabel]);

  const classOptions = useMemo(() => {
    const base = lessonsState.classes;
    if (!selectedRequestId || base.some((item) => item.requestId === selectedRequestId)) {
      return base;
    }
    const savedLabel = classLabels[selectedRequestId];
    if (!savedLabel) return base;
    return [{ requestId: selectedRequestId, label: savedLabel }, ...base];
  }, [lessonsState.classes, selectedRequestId, classLabels]);

  const handleTogglePanel = () => {
    if (expanded) {
      abortAllRequests();
      revokeAllBlobs();
      setExpanded(false);
      setSelectedCaseId(null);
      setDetailState({ loading: false, error: '', data: null });
      clearFileSelection();
      setCreateError('');
      setCreateNotice('');
      setUploadError('');
      setUploadNotice('');
      return;
    }
    setExpanded(true);
  };

  const handleSelectCase = (caseId) => {
    if (!isUuid(caseId)) return;
    if (selectedCaseId === caseId) {
      setDetailVersion((value) => value + 1);
      return;
    }
    resetCaseDetailView();
    setSelectedCaseId(caseId);
    setDetailState({ loading: true, error: '', data: null });
    setDetailVersion((value) => value + 1);
  };

  const handleCloseDetail = () => {
    resetCaseDetailView();
    setSelectedCaseId(null);
    setDetailState({ loading: false, error: '', data: null });
  };

  const handleCreateSubmit = async (event) => {
    event.preventDefault();
    if (createInFlightRef.current) return;

    const trimmedContent = content.trim();
    if (!isUuid(selectedRequestId)) {
      setCreateError('Vui lòng chọn lớp học liên quan.');
      setCreateNotice('');
      return;
    }
    if (!trimmedContent) {
      setCreateError('Vui lòng nhập nội dung yêu cầu hỗ trợ.');
      setCreateNotice('');
      return;
    }
    if (trimmedContent.length > MAX_CONTENT_LENGTH) {
      setCreateError('Nội dung yêu cầu hỗ trợ không vượt quá 2.000 ký tự.');
      setCreateNotice('');
      return;
    }

    const capturedOwner = ownerKey;
    const opKey = JSON.stringify([capturedOwner, selectedRequestId, trimmedContent]);
    if (createOpRef.current.key !== opKey || !createOpRef.current.id) {
      createOpRef.current = { key: opKey, id: crypto.randomUUID() };
    }
    const operationId = createOpRef.current.id;

    createInFlightRef.current = true;
    setCreating(true);
    setCreateError('');
    setCreateNotice('');
    try {
      const result = await createSupportCase({
        operationId,
        requestId: selectedRequestId,
        content: trimmedContent,
      });
      if (ownerKeyRef.current !== capturedOwner) return;

      if (result.ok || (result.status >= 400 && result.status < 500)) {
        createOpRef.current = { key: '', id: '' };
      }
      if (!result.ok) {
        setCreateError(supportErrorMessage(result, 'Chưa gửi được hồ sơ hỗ trợ. Vui lòng thử lại.'));
        if (result.status === 409 && result.code === 'SUPPORT_OPERATION_CONFLICT') {
          setCasesVersion((value) => value + 1);
        }
        return;
      }

      setContent('');
      if (!expandedRef.current) return;
      setCreateNotice('Đã tiếp nhận hồ sơ hỗ trợ sau quyết toán.');
      setCasesPage(1);
      setCasesVersion((value) => value + 1);

      if (isUuid(result.data?.id)) {
        resetCaseDetailView();
        setSelectedCaseId(result.data.id);
        setDetailState({ loading: true, error: '', data: null });
        setDetailVersion((value) => value + 1);
      }
    } finally {
      createInFlightRef.current = false;
      setCreating(false);
    }
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0] ?? null;
    setUploadError('');
    setUploadNotice('');
    uploadOpRef.current = { key: '', operationId: '', blob: null };
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setSelectedFile(null);
      event.target.value = '';
      setUploadError('Chỉ hỗ trợ ảnh định dạng PNG, JPEG hoặc WebP.');
      return;
    }
    if (!file.size || file.size > MAX_EVIDENCE_BYTES) {
      setSelectedFile(null);
      event.target.value = '';
      setUploadError('Ảnh chứng cứ phải có dung lượng tối đa 5 MB.');
      return;
    }
    setSelectedFile(file);
  };

  const handleEvidenceUpload = async (event) => {
    event.preventDefault();
    const activeCase = detailState.data;
    if (uploadInFlightRef.current || detailState.loading || !activeCase?.id || !selectedFile) return;

    const capturedOwner = ownerKey;
    const targetCaseId = activeCase.id;
    const fileKey = `${targetCaseId}:${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}`;
    const opKey = `${capturedOwner}:${fileKey}`;

    if (uploadedFileKeysRef.current.has(fileKey)) {
      setUploadError('Ảnh chứng cứ này đã được tải lên hồ sơ. Vui lòng chọn ảnh khác.');
      setUploadNotice('');
      return;
    }

    uploadInFlightRef.current = true;
    setUploading(true);
    setUploadError('');
    setUploadNotice('');

    try {
      let operationId = uploadOpRef.current.key === opKey ? uploadOpRef.current.operationId : '';
      let pngBlob = uploadOpRef.current.key === opKey ? uploadOpRef.current.blob : null;

      if (!pngBlob || !operationId) {
        const prepared = await prepareEvidencePng(selectedFile);
        if (ownerKeyRef.current !== capturedOwner || selectedCaseIdRef.current !== targetCaseId) {
          return;
        }
        if (!prepared.ok) {
          setUploadError(prepared.error);
          return;
        }

        const existingHashes = new Set(
          (Array.isArray(activeCase.evidence) ? activeCase.evidence : [])
            .map((item) => item?.sha256)
            .filter(Boolean),
        );
        if (existingHashes.size > 0) {
          const hash = await canonicalPngSha256(prepared.blob);
          if (ownerKeyRef.current !== capturedOwner || selectedCaseIdRef.current !== targetCaseId) {
            return;
          }
          if (hash && existingHashes.has(hash)) {
            setUploadError('Ảnh chứng cứ này đã có trong hồ sơ. Vui lòng chọn ảnh khác.');
            return;
          }
        }

        operationId = crypto.randomUUID();
        pngBlob = prepared.blob;
        uploadOpRef.current = { key: opKey, operationId, blob: pngBlob };
      }

      const result = await appendSupportEvidence(targetCaseId, operationId, pngBlob);
      if (ownerKeyRef.current !== capturedOwner) return;

      if (result.ok || (result.status >= 400 && result.status < 500)) {
        uploadOpRef.current = { key: '', operationId: '', blob: null };
      }
      if (!result.ok) {
        if (selectedCaseIdRef.current === targetCaseId) {
          setUploadError(supportErrorMessage(result, 'Chưa tải lên được ảnh chứng cứ. Vui lòng thử lại.'));
        }
        return;
      }

      uploadedFileKeysRef.current.add(fileKey);
      if (selectedCaseIdRef.current === targetCaseId) {
        clearFileSelection();
        setUploadNotice('Đã đính kèm ảnh chứng cứ vào hồ sơ.');
        setDetailVersion((value) => value + 1);
      }
      setCasesVersion((value) => value + 1);
    } finally {
      uploadInFlightRef.current = false;
      setUploading(false);
    }
  };

  const handleTogglePreview = async (caseId, evidenceId) => {
    if (!isUuid(caseId) || !isUuid(evidenceId)) return;
    if (previews[evidenceId]) {
      revokeBlobUrl(previews[evidenceId]);
      setPreviews((previous) => {
        const next = { ...previous };
        delete next[evidenceId];
        return next;
      });
      setEvidenceErrors((previous) => {
        if (!previous[evidenceId]) return previous;
        const next = { ...previous };
        delete next[evidenceId];
        return next;
      });
      return;
    }

    const requestKey = `preview:${caseId}:${evidenceId}`;
    evidenceAbortMapRef.current.get(requestKey)?.abort();
    const controller = new AbortController();
    evidenceAbortMapRef.current.set(requestKey, controller);
    const capturedOwner = ownerKey;

    setEvidenceBusy((previous) => ({ ...previous, [evidenceId]: 'preview' }));
    setEvidenceErrors((previous) => {
      const next = { ...previous };
      delete next[evidenceId];
      return next;
    });

    try {
      const result = await downloadSupportEvidence(caseId, evidenceId, controller.signal);
      if (
        controller.signal.aborted
        || ownerKeyRef.current !== capturedOwner
        || selectedCaseIdRef.current !== caseId
        || !expandedRef.current
      ) {
        return;
      }
      if (!result.ok) {
        setEvidenceErrors((previous) => ({
          ...previous,
          [evidenceId]: supportErrorMessage(result, 'Không tải được ảnh chứng cứ.'),
        }));
        return;
      }

      const objectUrl = URL.createObjectURL(result.data);
      blobUrlsRef.current.add(objectUrl);
      setPreviews((previous) => {
        if (previous[evidenceId]) {
          revokeBlobUrl(previous[evidenceId]);
        }
        return { ...previous, [evidenceId]: objectUrl };
      });
    } finally {
      if (evidenceAbortMapRef.current.get(requestKey) === controller) {
        evidenceAbortMapRef.current.delete(requestKey);
      }
      if (ownerKeyRef.current === capturedOwner && selectedCaseIdRef.current === caseId) {
        setEvidenceBusy((previous) => {
          if (!previous[evidenceId]) return previous;
          const next = { ...previous };
          delete next[evidenceId];
          return next;
        });
      }
    }
  };

  const handleDownloadEvidence = async (caseId, evidenceId, index) => {
    if (!isUuid(caseId) || !isUuid(evidenceId)) return;
    const requestKey = `download:${caseId}:${evidenceId}`;
    evidenceAbortMapRef.current.get(requestKey)?.abort();
    const controller = new AbortController();
    evidenceAbortMapRef.current.set(requestKey, controller);
    const capturedOwner = ownerKey;

    setEvidenceBusy((previous) => ({ ...previous, [evidenceId]: 'download' }));
    setEvidenceErrors((previous) => {
      const next = { ...previous };
      delete next[evidenceId];
      return next;
    });

    try {
      const result = await downloadSupportEvidence(caseId, evidenceId, controller.signal);
      if (
        controller.signal.aborted
        || ownerKeyRef.current !== capturedOwner
        || selectedCaseIdRef.current !== caseId
        || !expandedRef.current
      ) {
        return;
      }
      if (!result.ok) {
        setEvidenceErrors((previous) => ({
          ...previous,
          [evidenceId]: supportErrorMessage(result, 'Không tải xuống được ảnh chứng cứ.'),
        }));
        return;
      }

      const objectUrl = URL.createObjectURL(result.data);
      blobUrlsRef.current.add(objectUrl);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `chung-cu-ho-tro-${index + 1}.png`;
      document.body.append(link);
      link.click();
      link.remove();
      const timer = setTimeout(() => {
        downloadTimersRef.current.delete(timer);
        revokeBlobUrl(objectUrl);
      }, 30_000);
      downloadTimersRef.current.add(timer);
    } finally {
      if (evidenceAbortMapRef.current.get(requestKey) === controller) {
        evidenceAbortMapRef.current.delete(requestKey);
      }
      if (ownerKeyRef.current === capturedOwner && selectedCaseIdRef.current === caseId) {
        setEvidenceBusy((previous) => {
          if (!previous[evidenceId]) return previous;
          const next = { ...previous };
          delete next[evidenceId];
          return next;
        });
      }
    }
  };

  if (!eligible) return null;

  const activeDetail = detailState.data && detailState.data.id === selectedCaseId ? detailState.data : null;
  const activeEvidence = Array.isArray(activeDetail?.evidence) ? activeDetail.evidence : [];
  const approvedDecisions = (Array.isArray(activeDetail?.legalInstructions) ? activeDetail.legalInstructions : [])
    .filter((item) => item && item.status === 'approved');

  return (
    <section
      className="appeal-form"
      aria-labelledby={headingId}
      data-testid="user-support-panel"
      style={{ marginTop: '24px' }}
    >
      <div style={toolbarStyle}>
        <div className="appeal-form-header__top" style={{ marginBottom: 0 }}>
          <LifeBuoy size={22} aria-hidden="true" />
          <h2 id={headingId}>Hỗ trợ sau quyết toán</h2>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          icon={expanded ? ChevronUp : ChevronDown}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={handleTogglePanel}
        >
          {expanded ? 'Thu gọn' : 'Mở hỗ trợ sau quyết toán'}
        </Button>
      </div>

      <p>
        Gửi yêu cầu hỗ trợ cho lớp học đã quyết toán, bổ sung ảnh chứng cứ và theo dõi quyết định pháp lý đã được phê duyệt.
      </p>

      {expanded && (
        <div id={bodyId} style={{ display: 'grid', gap: '24px', minWidth: 0 }}>
          <form onSubmit={handleCreateSubmit} noValidate style={{ display: 'grid', gap: '14px', minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>Tạo hồ sơ hỗ trợ mới</h3>
            <p className="appeal-field-hint">
              Chỉ các lớp học đã có quyết toán cuối được ghi nhận trên hệ thống mới đủ điều kiện tạo hồ sơ hỗ trợ.
            </p>

            <label htmlFor={classSelectId}>
              Lớp học liên quan
              <select
                id={classSelectId}
                value={selectedRequestId}
                onChange={(event) => {
                  setSelectedRequestId(event.target.value);
                  setCreateError('');
                }}
                disabled={creating || lessonsState.loading}
              >
                <option value="">
                  {lessonsState.loading ? 'Đang tải danh sách lớp học…' : 'Chọn lớp học của bạn'}
                </option>
                {classOptions.map((item) => (
                  <option key={item.requestId} value={item.requestId}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <nav aria-label="Phân trang danh sách lớp học" style={rowStyle}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={creating || lessonsState.loading || lessonsState.meta.page <= 1}
                onClick={() => setLessonsPage((value) => Math.max(1, value - 1))}
              >
                Trang trước
              </Button>
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Trang {lessonsState.meta.page}</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={creating || lessonsState.loading || !lessonsState.meta.hasMore}
                onClick={() => setLessonsPage((value) => value + 1)}
              >
                Trang sau
              </Button>
              {lessonsState.error && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={RefreshCw}
                  disabled={lessonsState.loading}
                  onClick={() => setLessonsVersion((value) => value + 1)}
                >
                  Tải lại lớp
                </Button>
              )}
            </nav>

            {lessonsState.error && (
              <p className="appeal-error" role="alert">{lessonsState.error}</p>
            )}
            {!lessonsState.loading && !lessonsState.error && classOptions.length === 0 && (
              <p className="appeal-history-empty" style={{ textAlign: 'left', padding: 0 }}>
                Chưa tìm thấy lớp học phù hợp trên trang này.
              </p>
            )}

            <div className="appeal-textarea-wrapper">
              <label htmlFor={contentId}>
                Nội dung yêu cầu hỗ trợ
                <textarea
                  id={contentId}
                  rows={4}
                  maxLength={MAX_CONTENT_LENGTH}
                  value={content}
                  disabled={creating}
                  onChange={(event) => {
                    setContent(event.target.value);
                    if (createError) setCreateError('');
                  }}
                  placeholder="Mô tả rõ vấn đề phát sinh sau quyết toán và đề nghị hỗ trợ cụ thể..."
                />
              </label>
              <div className="appeal-textarea-meta">
                <span>Tối đa 2.000 ký tự</span>
                <span>{content.trim().length}/2.000 ký tự</span>
              </div>
            </div>

            {createError && <p className="appeal-error" role="alert">{createError}</p>}
            {createNotice && <p className="appeal-feedback-banner" role="status" style={{ margin: 0 }}>{createNotice}</p>}

            <div style={rowStyle}>
              <Button type="submit" icon={Send} disabled={creating}>
                {creating ? 'Đang gửi hồ sơ…' : 'Gửi hồ sơ hỗ trợ'}
              </Button>
            </div>
          </form>

          <section aria-labelledby={listHeadingId} style={{ display: 'grid', gap: '14px', minWidth: 0 }}>
            <div style={toolbarStyle}>
              <h3 id={listHeadingId} style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                Hồ sơ hỗ trợ đã gửi
              </h3>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={RefreshCw}
                disabled={casesState.loading}
                onClick={() => setCasesVersion((value) => value + 1)}
              >
                Tải lại
              </Button>
            </div>

            {casesState.loading && <p role="status">Đang tải danh sách hồ sơ hỗ trợ…</p>}
            {casesState.error && <p className="appeal-error" role="alert">{casesState.error}</p>}

            {!casesState.loading && !casesState.error && casesState.cases.length === 0 && (
              <p className="appeal-history-empty">Bạn chưa có hồ sơ hỗ trợ sau quyết toán nào.</p>
            )}

            {casesState.cases.length > 0 && (
              <div className="appeal-records-list">
                {casesState.cases.map((item) => {
                  const isSelected = selectedCaseId === item.id;
                  const classTitle = classLabels[item.requestId] || 'Lớp học đã quyết toán';
                  return (
                    <article
                      key={item.id}
                      className="appeal-record"
                      data-support-case-id={item.id}
                      data-support-request-id={item.requestId}
                    >
                      <header>
                        <strong>{classTitle}</strong>
                        <Badge tone="info">{STATUS_LABELS[item.status] || 'Đã tiếp nhận'}</Badge>
                      </header>
                      <div className="appeal-record-body">
                        <p className="appeal-prose">{summarizeText(item.content)}</p>
                      </div>
                      <small className="appeal-record-time">
                        <Clock size={13} aria-hidden="true" /> Tiếp nhận lúc {formatSupportDateTime(item.receivedAt)}
                      </small>
                      <div style={rowStyle}>
                        <Button
                          type="button"
                          variant={isSelected ? 'primary' : 'secondary'}
                          size="sm"
                          aria-pressed={isSelected}
                          onClick={() => handleSelectCase(item.id)}
                        >
                          {isSelected ? 'Đang xem chi tiết' : 'Xem chi tiết'}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <nav aria-label="Phân trang hồ sơ hỗ trợ" style={rowStyle}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={casesState.loading || casesState.meta.page <= 1}
                onClick={() => setCasesPage((value) => Math.max(1, value - 1))}
              >
                Trang trước
              </Button>
              <span style={{ fontSize: '13px', fontWeight: 600 }}>Trang {casesState.meta.page}</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={casesState.loading || !casesState.meta.hasMore}
                onClick={() => setCasesPage((value) => value + 1)}
              >
                Trang sau
              </Button>
            </nav>
          </section>

          {selectedCaseId && (
            <section
              className="appeal-record"
              aria-labelledby={detailHeadingId}
              data-testid="user-support-detail"
              data-support-case-id={selectedCaseId}
            >
              <header>
                <div style={rowStyle}>
                  <h3 id={detailHeadingId} style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                    Chi tiết hồ sơ hỗ trợ
                  </h3>
                  {activeDetail && (
                    <Badge tone="info">{STATUS_LABELS[activeDetail.status] || 'Đã tiếp nhận'}</Badge>
                  )}
                </div>
                <Button type="button" variant="secondary" size="sm" onClick={handleCloseDetail}>
                  Đóng chi tiết
                </Button>
              </header>

              {detailState.loading && !activeDetail && (
                <p role="status">Đang tải chi tiết hồ sơ hỗ trợ…</p>
              )}

              {detailState.error && (
                <div style={{ display: 'grid', gap: '10px' }}>
                  <p className="appeal-error" role="alert">{detailState.error}</p>
                  <div style={rowStyle}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={RefreshCw}
                      disabled={detailState.loading}
                      onClick={() => setDetailVersion((value) => value + 1)}
                    >
                      Tải lại chi tiết
                    </Button>
                  </div>
                </div>
              )}

              {activeDetail && (
                <div style={{ display: 'grid', gap: '18px', minWidth: 0 }}>
                  <div>
                    <p style={{ margin: '0 0 6px', fontWeight: 700 }}>
                      {classLabels[activeDetail.requestId] || 'Lớp học đã quyết toán'}
                    </p>
                    <small className="appeal-record-time">
                      <Clock size={13} aria-hidden="true" /> Tiếp nhận lúc {formatSupportDateTime(activeDetail.receivedAt)}
                    </small>
                    <p className="appeal-prose">{activeDetail.content}</p>
                  </div>

                  <div style={{ display: 'grid', gap: '10px', minWidth: 0 }}>
                    <h4 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800 }}>
                      Chứng cứ đã đính kèm ({activeEvidence.length})
                    </h4>

                    {activeEvidence.length === 0 ? (
                      <p className="appeal-evidence-empty">Chưa có ảnh chứng cứ nào được đính kèm.</p>
                    ) : (
                      <div className="appeal-evidence-list">
                        {activeEvidence.map((item, index) => {
                          const previewUrl = previews[item.id];
                          const busyKind = evidenceBusy[item.id];
                          const itemError = evidenceErrors[item.id];
                          return (
                            <article
                              key={item.id}
                              className="appeal-evidence-item"
                              data-support-evidence-id={item.id}
                            >
                              <div className="appeal-evidence-item__head">
                                <span className="appeal-evidence-icon-wrap" aria-hidden="true">
                                  <FileImage size={15} />
                                </span>
                                <div className="appeal-evidence-title-group">
                                  <strong>Chứng cứ #{index + 1}</strong>
                                  <span className="appeal-evidence-badge">
                                    {formatEvidenceSize(item.sizeBytes)}
                                  </span>
                                </div>
                              </div>
                              <p className="appeal-evidence-desc">
                                Đã tiếp nhận lúc {formatSupportDateTime(item.receivedAt)}
                              </p>
                              <div style={rowStyle}>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  icon={previewUrl ? EyeOff : Eye}
                                  disabled={Boolean(busyKind)}
                                  onClick={() => handleTogglePreview(activeDetail.id, item.id)}
                                >
                                  {busyKind === 'preview'
                                    ? 'Đang tải ảnh…'
                                    : previewUrl
                                      ? 'Ẩn ảnh'
                                      : 'Xem ảnh'}
                                </Button>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  icon={Download}
                                  disabled={Boolean(busyKind)}
                                  onClick={() => handleDownloadEvidence(activeDetail.id, item.id, index)}
                                >
                                  {busyKind === 'download' ? 'Đang tải xuống…' : 'Tải ảnh'}
                                </Button>
                              </div>
                              {itemError && (
                                <p className="appeal-error" role="alert" style={{ marginTop: '8px' }}>
                                  {itemError}
                                </p>
                              )}
                              {previewUrl && (
                                <div className="appeal-evidence-media-wrap">
                                  <img
                                    src={previewUrl}
                                    alt={`Ảnh chứng cứ số ${index + 1} của hồ sơ hỗ trợ`}
                                    className="appeal-evidence-image"
                                    onError={() => {
                                      revokeBlobUrl(previewUrl);
                                      setPreviews((previous) => {
                                        const next = { ...previous };
                                        delete next[item.id];
                                        return next;
                                      });
                                      setEvidenceErrors((previous) => ({
                                        ...previous,
                                        [item.id]: 'Không hiển thị được ảnh chứng cứ. Vui lòng thử tải lại.',
                                      }));
                                    }}
                                  />
                                </div>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}

                    <form
                      onSubmit={handleEvidenceUpload}
                      noValidate
                      className="appeal-fieldset"
                      style={{ marginTop: '4px' }}
                    >
                      <label htmlFor={evidenceInputId} className="appeal-file-field">
                        Bổ sung ảnh chứng cứ
                        <input
                          ref={fileInputRef}
                          id={evidenceInputId}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploading}
                          onChange={handleFileChange}
                        />
                      </label>
                      <p>
                        Chọn một ảnh định dạng PNG, JPEG hoặc WebP (tối đa 5 MB). Ảnh được chuẩn hóa sang PNG và loại bỏ siêu dữ liệu trước khi gửi.
                      </p>

                      {selectedFile && (
                        <div style={rowStyle}>
                          <span className="appeal-file-chip">
                            <span className="appeal-file-chip-name">{selectedFile.name}</span>
                            <span className="appeal-file-chip-size">
                              ({formatEvidenceSize(selectedFile.size)})
                            </span>
                          </span>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={uploading}
                            onClick={() => {
                              clearFileSelection();
                              setUploadError('');
                            }}
                          >
                            Bỏ chọn
                          </Button>
                        </div>
                      )}

                      {uploadError && <p className="appeal-error" role="alert">{uploadError}</p>}
                      {uploadNotice && (
                        <p className="appeal-feedback-banner" role="status" style={{ margin: 0 }}>
                          {uploadNotice}
                        </p>
                      )}

                      <div style={rowStyle}>
                        <Button
                          type="submit"
                          size="sm"
                          icon={Upload}
                          disabled={uploading || detailState.loading || !selectedFile}
                        >
                          {uploading ? 'Đang tải lên…' : 'Tải lên chứng cứ'}
                        </Button>
                      </div>
                    </form>
                  </div>

                  <div style={{ display: 'grid', gap: '10px', minWidth: 0 }}>
                    <div style={rowStyle}>
                      <Scale size={16} aria-hidden="true" />
                      <h4 style={{ margin: 0, fontSize: '14.5px', fontWeight: 800 }}>
                        Quyết định pháp lý đã phê duyệt
                      </h4>
                    </div>

                    {approvedDecisions.length === 0 ? (
                      <p className="appeal-evidence-empty">
                        Chưa có quyết định pháp lý nào được phê duyệt cho hồ sơ này.
                      </p>
                    ) : (
                      <div style={{ display: 'grid', gap: '10px' }}>
                        {approvedDecisions.map((decision, index) => {
                          const isTransfer = decision.kind === 'wallet_transfer';
                          return (
                            <article
                              key={decision.id || index}
                              className="appeal-admin-response"
                              data-support-decision-id={decision.id}
                              style={{ marginTop: 0 }}
                            >
                              <div style={toolbarStyle}>
                                <strong>{decision.authority || 'Cơ quan có thẩm quyền'}</strong>
                                <Badge tone="success">Đã phê duyệt</Badge>
                              </div>
                              <dl style={detailGridStyle}>
                                <div style={detailRowStyle}>
                                  <dt style={{ fontWeight: 700 }}>Số quyết định:</dt>
                                  <dd style={{ margin: 0 }}>{decision.decisionReference || 'Chưa cập nhật'}</dd>
                                </div>
                                <div style={detailRowStyle}>
                                  <dt style={{ fontWeight: 700 }}>Thời điểm có hiệu lực:</dt>
                                  <dd style={{ margin: 0 }}>{formatSupportDateTime(decision.effectiveAt)}</dd>
                                </div>
                                <div style={detailRowStyle}>
                                  <dt style={{ fontWeight: 700 }}>Hình thức thi hành:</dt>
                                  <dd style={{ margin: 0 }}>
                                    {isTransfer
                                      ? 'Điều chuyển giữa hai ví của lớp học'
                                      : 'Ghi nhận quyết định pháp lý'}
                                  </dd>
                                </div>
                                {isTransfer && (
                                  <>
                                    <div style={detailRowStyle}>
                                      <dt style={{ fontWeight: 700 }}>Bên chi trả:</dt>
                                      <dd style={{ margin: 0 }}>{ROLE_LABELS[decision.fromRole] || 'Chưa xác định'}</dd>
                                    </div>
                                    <div style={detailRowStyle}>
                                      <dt style={{ fontWeight: 700 }}>Bên nhận:</dt>
                                      <dd style={{ margin: 0 }}>
                                        {COUNTERPARTY_ROLE_LABELS[decision.fromRole] || 'Chưa xác định'}
                                      </dd>
                                    </div>
                                    <div style={detailRowStyle}>
                                      <dt style={{ fontWeight: 700 }}>Số tiền điều chuyển:</dt>
                                      <dd style={{ margin: 0 }}>{formatSupportMoney(decision.amountMinor)}</dd>
                                    </div>
                                  </>
                                )}
                                {decision.reviewedAt && (
                                  <div style={detailRowStyle}>
                                    <dt style={{ fontWeight: 700 }}>Thời điểm phê duyệt:</dt>
                                    <dd style={{ margin: 0 }}>{formatSupportDateTime(decision.reviewedAt)}</dd>
                                  </div>
                                )}
                              </dl>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </section>
  );
}
