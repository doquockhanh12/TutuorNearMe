import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Badge from '../../components/Badge.jsx';
import Button from '../../components/Button.jsx';
import TNMIcon from '../../design-system/TNMIcon.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import { isApiMode } from '../../api/mode.js';
import {
  adminCaseActionError,
  extractAbsenceRevision,
  extractVerifiedEvidenceItems,
  fetchAdminAppealsList,
  fetchAdminAttendanceEvidenceUrl,
  fetchAdminAttendanceQueueList,
  fetchAdminClassReconciliationList,
  fetchAdminDisputeDetail,
  fetchAdminDisputeEvidenceUrl,
  fetchAdminFinanceDisputesList,
  fetchAdminLessonAttendanceCase,
  fetchAdminNoShowEvidenceUrl,
  fetchAdminReportDetail,
  fetchAdminReportsList,
  isUuid,
  parseEvidenceUuidInput,
  submitAdminAbsenceDecision,
  submitAdminTerminationAudit,
  submitAdminTerminationLegalDecision,
} from '../../api/adminCaseActions.js';

const ACTION_TABS = [
  { id: 'absence', label: 'Quyết định vắng mặt' },
  { id: 'audit', label: 'Kiểm toán chấm dứt lớp' },
  { id: 'legal', label: 'Quyết định pháp lý' },
];

const SUBJECT_ROLE_LABELS = {
  learner: 'Học viên / Phụ huynh',
  tutor: 'Gia sư',
};

const ABSENCE_DECISION_LABELS = {
  verified_absence: 'Xác nhận vắng mặt',
  not_verified: 'Không xác nhận vắng mặt',
  force_majeure: 'Bất khả kháng (miễn trừ)',
};

const DISPUTE_STATUS_LABELS = {
  open: 'Đang chờ xử lý',
  release: 'Đã giải ngân',
  refund: 'Đã hoàn tiền',
  resolved: 'Đã giải quyết',
};

const APPEAL_STATUS_LABELS = {
  pending: 'Chờ xử lý',
  in_review: 'Đang xem xét',
  accepted: 'Đã chấp nhận',
  rejected: 'Đã từ chối',
  upheld: 'Giữ nguyên quyết định',
  overturned: 'Chấp nhận kháng cáo',
};

const REPORT_STATUS_LABELS = {
  new: 'Mới tiếp nhận',
  in_progress: 'Đang xử lý',
  resolved: 'Đã giải quyết',
  dismissed: 'Đã đóng',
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

function shortId(value) {
  if (typeof value !== 'string' || !value) return '';
  return value.length > 13 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value;
}

function translateState(value) {
  if (value == null || value === '') return 'Chưa có';
  const map = {
    ...ABSENCE_DECISION_LABELS,
    ...SUBJECT_ROLE_LABELS,
    ...DISPUTE_STATUS_LABELS,
    ...APPEAL_STATUS_LABELS,
    ...REPORT_STATUS_LABELS,
    verified: 'Đã xác minh',
    rejected: 'Không xác nhận',
    review_required: 'Chờ xem xét',
    completed: 'Đã hoàn thành',
    cancelled: 'Đã hủy',
    scheduled: 'Đã lên lịch',
    terminated: 'Đã chấm dứt lớp',
    audited: 'Đã kiểm toán',
    legal_verified: 'Đã xác nhận quyết định pháp lý',
    exempt: 'Miễn trừ vi phạm',
    chargeable: 'Có trách nhiệm hủy ngang',
    held: 'Đang giữ ký quỹ',
    disputed: 'Đang tranh chấp',
    settled: 'Đã quyết toán',
    refunded: 'Đã hoàn tiền',
  };
  if (Object.hasOwn(map, value)) return map[value];
  return typeof value === 'string' && /^[a-z0-9_]+$/i.test(value) && value.includes('_')
    ? 'Đã cập nhật trên máy chủ'
    : String(value);
}

function summarizeMutationOutcome(kind, data) {
  if (!data || typeof data !== 'object') {
    return [{ label: 'Trạng thái', value: 'Máy chủ đã ghi nhận thao tác.' }];
  }
  const rows = [];
  if (kind === 'absence') {
    if (data.subjectRole) rows.push({ label: 'Vai trò xem xét', value: translateState(data.subjectRole) });
    if (data.decision) rows.push({ label: 'Kết luận', value: translateState(data.decision) });
    if (Number.isInteger(data.revision)) rows.push({ label: 'Phiên bản mới', value: String(data.revision) });
    if (data.status) rows.push({ label: 'Trạng thái hồ sơ', value: translateState(data.status) });
    if (data.escrowStatus) rows.push({ label: 'Trạng thái ký quỹ', value: translateState(data.escrowStatus) });
  } else if (kind === 'audit') {
    if (typeof data.exempt === 'boolean') {
      rows.push({
        label: 'Kết quả miễn trừ',
        value: data.exempt ? 'Miễn trừ vi phạm / không áp phạt' : 'Không miễn trừ / ghi nhận trách nhiệm hủy ngang',
      });
    }
    if (data.status) rows.push({ label: 'Trạng thái hồ sơ', value: translateState(data.status) });
    if (data.terminationEffectiveAt) rows.push({ label: 'Hiệu lực chấm dứt', value: formatDateTime(data.terminationEffectiveAt) });
  } else if (kind === 'legal') {
    if (data.decisionReference) rows.push({ label: 'Số / ký hiệu quyết định', value: String(data.decisionReference) });
    if (data.issuingAuthority) rows.push({ label: 'Cơ quan ban hành', value: String(data.issuingAuthority) });
    if (data.status) rows.push({ label: 'Trạng thái hồ sơ', value: translateState(data.status) });
    if (data.terminationEffectiveAt) rows.push({ label: 'Hiệu lực chấm dứt', value: formatDateTime(data.terminationEffectiveAt) });
    if (typeof data.reconciledOnly === 'boolean') {
      rows.push({
        label: 'Phạm vi xử lý',
        value: data.reconciledOnly ? 'Đối soát theo chấm dứt lớp đã có hiệu lực' : 'Thi hành chấm dứt lớp theo quyết định pháp lý',
      });
    }
  }
  if (!rows.length) {
    rows.push({ label: 'Trạng thái', value: 'Máy chủ đã xác nhận và lưu quyết định.' });
  }
  return rows;
}

export default function AdminCaseActions() {
  const { user } = useDemoAuth();
  const allowed = isApiMode() && user?.role === 'admin';
  const actorKey = `${user?.id || ''}:${user?.context || ''}:${user?.role || ''}`;

  const [activeTab, setActiveTab] = useState('absence');
  const [listsLoading, setListsLoading] = useState(false);
  const [listsLoadedOnce, setListsLoadedOnce] = useState(false);
  const [listsError, setListsError] = useState('');
  const [listsWarning, setListsWarning] = useState('');

  const [appealsList, setAppealsList] = useState([]);
  const [disputesList, setDisputesList] = useState([]);
  const [attendanceQueue, setAttendanceQueue] = useState([]);
  const [reconciliationList, setReconciliationList] = useState([]);
  const [reportsList, setReportsList] = useState([]);

  const [lookupReportId, setLookupReportId] = useState('');
  const [reportLookupBusy, setReportLookupBusy] = useState(false);
  const [reportDetail, setReportDetail] = useState(null);

  const [lessonIdInput, setLessonIdInput] = useState('');
  const [linkedDisputeId, setLinkedDisputeId] = useState('');
  const [lessonCaseLoading, setLessonCaseLoading] = useState(false);
  const [lessonCase, setLessonCase] = useState(null);
  const [disputeDetail, setDisputeDetail] = useState(null);
  const [detailError, setDetailError] = useState('');

  const [evidenceImages, setEvidenceImages] = useState({});
  const [evidenceLoadingId, setEvidenceLoadingId] = useState('');

  const [subjectRole, setSubjectRole] = useState('');
  const [absenceDecision, setAbsenceDecision] = useState('');
  const [expectedRevision, setExpectedRevision] = useState('');
  const [absenceReason, setAbsenceReason] = useState('');

  const [requestIdInput, setRequestIdInput] = useState('');
  const [exemptChoice, setExemptChoice] = useState('');
  const [auditReason, setAuditReason] = useState('');

  const [decisionReference, setDecisionReference] = useState('');
  const [issuingAuthority, setIssuingAuthority] = useState('');
  const [legalBasis, setLegalBasis] = useState('');

  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState([]);
  const [manualEvidenceText, setManualEvidenceText] = useState('');

  const [confirmation, setConfirmation] = useState(null);
  const [confirmedChecked, setConfirmedChecked] = useState(false);
  const [formError, setFormError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [retryNotice, setRetryNotice] = useState('');
  const [outcomeSummary, setOutcomeSummary] = useState(null);
  const [busy, setBusy] = useState(false);

  const inFlightRef = useRef(false);
  const operationRef = useRef(null);
  const listSeqRef = useRef(0);
  const listAbortRef = useRef(null);
  const caseSeqRef = useRef(0);
  const caseAbortRef = useRef(null);
  const reportSeqRef = useRef(0);
  const reportAbortRef = useRef(null);
  const evidenceSeqRef = useRef(0);
  const evidenceAbortRef = useRef(null);
  const subjectRoleRef = useRef(subjectRole);
  subjectRoleRef.current = subjectRole;

  const clearSubmissionState = useCallback(() => {
    setConfirmation(null);
    setConfirmedChecked(false);
    setFormError('');
    setRetryNotice('');
    operationRef.current = null;
  }, []);

  const clearLessonCaseState = useCallback(() => {
    caseAbortRef.current?.abort();
    caseSeqRef.current += 1;
    evidenceAbortRef.current?.abort();
    evidenceSeqRef.current += 1;
    setLessonCase(null);
    setDisputeDetail(null);
    setDetailError('');
    setEvidenceImages({});
    setEvidenceLoadingId('');
    setSelectedEvidenceIds([]);
    setExpectedRevision('');
  }, []);

  useEffect(() => {
    listAbortRef.current?.abort();
    listSeqRef.current += 1;
    reportAbortRef.current?.abort();
    reportSeqRef.current += 1;
    clearLessonCaseState();
    clearSubmissionState();

    setAppealsList([]);
    setDisputesList([]);
    setAttendanceQueue([]);
    setReconciliationList([]);
    setReportsList([]);
    setListsLoadedOnce(false);
    setListsError('');
    setListsWarning('');
    setLookupReportId('');
    setReportDetail(null);
    setLessonIdInput('');
    setLinkedDisputeId('');
    setRequestIdInput('');
    setSubjectRole('');
    setAbsenceDecision('');
    setAbsenceReason('');
    setExemptChoice('');
    setAuditReason('');
    setDecisionReference('');
    setIssuingAuthority('');
    setLegalBasis('');
    setManualEvidenceText('');
    setStatusMessage('');
    setOutcomeSummary(null);
  }, [actorKey, clearLessonCaseState, clearSubmissionState]);

  useEffect(() => () => {
    listAbortRef.current?.abort();
    caseAbortRef.current?.abort();
    reportAbortRef.current?.abort();
    evidenceAbortRef.current?.abort();
  }, []);

  const loadServerLists = useCallback(async () => {
    if (!allowed) return;
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const seq = ++listSeqRef.current;

    setListsLoading(true);
    setListsError('');
    setListsWarning('');

    const [appealsRes, disputesRes, queueRes, reconRes, reportsRes] = await Promise.all([
      fetchAdminAppealsList(1, 20, controller.signal),
      fetchAdminFinanceDisputesList(1, 20, controller.signal),
      fetchAdminAttendanceQueueList(1, 20, controller.signal),
      fetchAdminClassReconciliationList(1, 20, controller.signal),
      fetchAdminReportsList(1, 20, controller.signal),
    ]);

    if (controller.signal.aborted || seq !== listSeqRef.current) return;

    const results = [appealsRes, disputesRes, queueRes, reconRes, reportsRes];
    const okCount = results.filter(r => r.ok).length;

    if (appealsRes.ok) setAppealsList(appealsRes.data);
    if (disputesRes.ok) setDisputesList(disputesRes.data);
    if (queueRes.ok) setAttendanceQueue(queueRes.data);
    if (reconRes.ok) setReconciliationList(reconRes.data);
    if (reportsRes.ok) setReportsList(reportsRes.data);

    if (okCount === 0) {
      const primaryFailure = results.find(r => !r.ok);
      setListsError(adminCaseActionError(primaryFailure));
    } else if (okCount < results.length) {
      const failedLabels = [];
      if (!appealsRes.ok) failedLabels.push('kháng cáo');
      if (!disputesRes.ok) failedLabels.push('tranh chấp học phí');
      if (!queueRes.ok) failedLabels.push('hàng chờ điểm danh');
      if (!reconRes.ok) failedLabels.push('đối soát lớp');
      if (!reportsRes.ok) failedLabels.push('báo cáo sự cố');
      setListsWarning(`Một số danh sách chưa tải được (${failedLabels.join(', ')}). Bạn vẫn có thể dán mã hồ sơ từ máy chủ để xử lý.`);
    }

    setListsLoadedOnce(true);
    setListsLoading(false);
  }, [allowed]);

  useEffect(() => {
    if (allowed) loadServerLists();
  }, [allowed, loadServerLists]);

  const loadLessonCaseById = useCallback(async (targetLessonId, targetDisputeId = '') => {
    const trimmedLesson = targetLessonId.trim();
    const trimmedDispute = targetDisputeId.trim();
    if (!isUuid(trimmedLesson)) {
      setDetailError('Mã buổi học cần đúng định dạng mã định danh hợp lệ trước khi tải chi tiết.');
      return null;
    }

    caseAbortRef.current?.abort();
    const controller = new AbortController();
    caseAbortRef.current = controller;
    const seq = ++caseSeqRef.current;

    setLessonCaseLoading(true);
    setDetailError('');
    setLessonCase(null);
    setDisputeDetail(null);
    setEvidenceImages({});
    setSelectedEvidenceIds([]);
    setExpectedRevision('');

    const [caseRes, disputeRes] = await Promise.all([
      fetchAdminLessonAttendanceCase(trimmedLesson, controller.signal),
      isUuid(trimmedDispute) ? fetchAdminDisputeDetail(trimmedDispute, controller.signal) : Promise.resolve(null),
    ]);

    if (controller.signal.aborted || seq !== caseSeqRef.current) return null;

    setLessonCaseLoading(false);

    if (!caseRes.ok && (!disputeRes || !disputeRes.ok)) {
      setDetailError(adminCaseActionError(caseRes));
      return null;
    }

    const nextCase = caseRes.ok ? caseRes.data : null;
    const nextDispute = disputeRes?.ok ? disputeRes.data : null;
    setLessonCase(nextCase);
    setDisputeDetail(nextDispute);

    if (!caseRes.ok && nextDispute) {
      setDetailError(adminCaseActionError(caseRes));
    }
    if (nextCase?.requestId) {
      setRequestIdInput(prev => (prev.trim() ? prev : nextCase.requestId));
    }

    const currentRole = subjectRoleRef.current;
    if (currentRole) {
      const serverRevision = extractAbsenceRevision(nextCase, currentRole);
      setExpectedRevision(serverRevision !== null ? String(serverRevision) : '');
    }

    return { nextCase, nextDispute };
  }, []);

  const lookupReportDetails = useCallback(async (reportId, { refreshLesson = true } = {}) => {
    const trimmed = String(reportId || '').trim();
    if (!isUuid(trimmed)) {
      setDetailError('Chọn hoặc nhập mã báo cáo sự cố hợp lệ để tra cứu.');
      return;
    }
    reportAbortRef.current?.abort();
    const controller = new AbortController();
    reportAbortRef.current = controller;
    const seq = ++reportSeqRef.current;

    setReportLookupBusy(true);
    setDetailError('');
    const res = await fetchAdminReportDetail(trimmed, controller.signal);
    if (controller.signal.aborted || seq !== reportSeqRef.current) return;
    setReportLookupBusy(false);

    if (!res.ok) {
      setDetailError(adminCaseActionError(res));
      return;
    }
    setReportDetail(res.data);
    if (res.data?.request_id) {
      setRequestIdInput(res.data.request_id);
    }
    if (refreshLesson && res.data?.lesson_id) {
      const matchingDispute = disputesList.find(d => d.lesson_id === res.data.lesson_id);
      setLessonIdInput(res.data.lesson_id);
      setLinkedDisputeId(matchingDispute?.id || '');
      loadLessonCaseById(res.data.lesson_id, matchingDispute?.id || '');
    }
  }, [disputesList, loadLessonCaseById]);

  const lessonOptions = useMemo(() => {
    const map = new Map();
    for (const row of attendanceQueue) {
      if (!row?.lessonId) continue;
      if (!map.has(row.lessonId)) {
        map.set(row.lessonId, {
          lessonId: row.lessonId,
          disputeId: '',
          label: `${row.title || 'Buổi học'} · ${row.eventType === 'check_out' ? 'Check-out' : 'Check-in'} (${formatDateTime(row.recordedAt)})`,
        });
      }
    }
    for (const row of disputesList) {
      if (!row?.lesson_id) continue;
      const existing = map.get(row.lesson_id);
      const disputeLabel = `Tranh chấp ${shortId(row.id)} · ${translateState(row.status)}`;
      map.set(row.lesson_id, {
        lessonId: row.lesson_id,
        disputeId: row.id,
        label: existing ? `${existing.label} · ${disputeLabel}` : `${disputeLabel} (${formatDateTime(row.created_at)})`,
      });
    }
    if (reportDetail?.lesson_id && !map.has(reportDetail.lesson_id)) {
      map.set(reportDetail.lesson_id, {
        lessonId: reportDetail.lesson_id,
        disputeId: '',
        label: `Từ báo cáo ${reportDetail.code || shortId(reportDetail.id)}`,
      });
    }
    return Array.from(map.values());
  }, [attendanceQueue, disputesList, reportDetail]);

  const requestOptions = useMemo(() => {
    const map = new Map();
    for (const row of reconciliationList) {
      if (!row?.request_id) continue;
      map.set(row.request_id, {
        requestId: row.request_id,
        label: `Đối soát lớp ${shortId(row.request_id)} · ${row.failure_count ?? 0} lần chưa đạt (${formatDateTime(row.updated_at)})`,
      });
    }
    if (reportDetail?.request_id && !map.has(reportDetail.request_id)) {
      map.set(reportDetail.request_id, {
        requestId: reportDetail.request_id,
        label: `Từ báo cáo ${reportDetail.code || shortId(reportDetail.id)}`,
      });
    }
    if (lessonCase?.requestId && !map.has(lessonCase.requestId)) {
      map.set(lessonCase.requestId, {
        requestId: lessonCase.requestId,
        label: `Từ buổi học đang mở (${shortId(lessonCase.requestId)})`,
      });
    }
    return Array.from(map.values());
  }, [reconciliationList, reportDetail, lessonCase]);

  const reportLookupOptions = useMemo(() => {
    const map = new Map();
    for (const row of reportsList) {
      if (!row?.id) continue;
      map.set(row.id, {
        id: row.id,
        label: `${row.code || shortId(row.id)} · ${translateState(row.status)} (${formatDateTime(row.created_at)})`,
      });
    }
    for (const row of appealsList) {
      if (!row?.issue_id || map.has(row.issue_id)) continue;
      map.set(row.issue_id, {
        id: row.issue_id,
        label: `Từ kháng cáo ${shortId(row.id)} · ${translateState(row.status)}`,
      });
    }
    return Array.from(map.values());
  }, [reportsList, appealsList]);

  const verifiedEvidence = useMemo(
    () => extractVerifiedEvidenceItems(lessonCase, disputeDetail),
    [lessonCase, disputeDetail]
  );

  const absenceDecisions = useMemo(() => {
    if (!lessonCase || typeof lessonCase !== 'object') return [];
    const list = [];
    if (Array.isArray(lessonCase.absenceDecisions)) list.push(...lessonCase.absenceDecisions);
    if (Array.isArray(lessonCase.noShowDecisions)) list.push(...lessonCase.noShowDecisions);
    return list;
  }, [lessonCase]);

  if (!allowed) return null;

  const handleTabChange = (tabId) => {
    if (busy) return;
    setActiveTab(tabId);
    clearSubmissionState();
    setStatusMessage('');
    setOutcomeSummary(null);
  };

  const handleSelectLessonRow = (value) => {
    if (busy) return;
    clearSubmissionState();
    setStatusMessage('');
    setOutcomeSummary(null);
    if (!value) {
      setLessonIdInput('');
      setLinkedDisputeId('');
      clearLessonCaseState();
      return;
    }
    const found = lessonOptions.find(opt => opt.lessonId === value);
    setLessonIdInput(value);
    setLinkedDisputeId(found?.disputeId || '');
    loadLessonCaseById(value, found?.disputeId || '');
  };

  const handleLessonInputChange = (value) => {
    setLessonIdInput(value);
    setLinkedDisputeId('');
    clearLessonCaseState();
    clearSubmissionState();
    setOutcomeSummary(null);
  };

  const handleSubjectRoleChange = (nextRole) => {
    setSubjectRole(nextRole);
    clearSubmissionState();
    if (!nextRole) {
      setExpectedRevision('');
      return;
    }
    const rev = extractAbsenceRevision(lessonCase, nextRole);
    setExpectedRevision(rev !== null ? String(rev) : '');
  };

  const handleSelectRequestRow = (value) => {
    if (busy) return;
    clearSubmissionState();
    setStatusMessage('');
    setOutcomeSummary(null);
    setRequestIdInput(value);
  };

  const handleRequestInputChange = (value) => {
    setRequestIdInput(value);
    clearSubmissionState();
    setOutcomeSummary(null);
  };

  const toggleEvidenceSelection = (id) => {
    setSelectedEvidenceIds(prev => {
      if (prev.includes(id)) return prev.filter(item => item !== id);
      if (prev.length >= 10) return prev;
      return [...prev, id];
    });
    clearSubmissionState();
  };

  const previewEvidence = async (item) => {
    const trimmedLesson = lessonIdInput.trim();
    if (!isUuid(trimmedLesson)) return;
    evidenceAbortRef.current?.abort();
    const controller = new AbortController();
    evidenceAbortRef.current = controller;
    const seq = ++evidenceSeqRef.current;

    setEvidenceLoadingId(item.id);
    setDetailError('');

    let res;
    if (item.previewSource === 'dispute' && isUuid(linkedDisputeId)) {
      res = await fetchAdminDisputeEvidenceUrl(linkedDisputeId, item.id, controller.signal);
    } else if (item.previewSource?.startsWith('attendance:')) {
      const eventId = item.previewSource.slice('attendance:'.length);
      res = await fetchAdminAttendanceEvidenceUrl(trimmedLesson, eventId, controller.signal);
    } else {
      res = await fetchAdminNoShowEvidenceUrl(trimmedLesson, item.id, controller.signal);
    }

    if (controller.signal.aborted || seq !== evidenceSeqRef.current) return;
    setEvidenceLoadingId('');

    if (!res.ok) {
      setDetailError(adminCaseActionError(res));
      return;
    }
    if (!res.data?.url) {
      setDetailError('Máy chủ chưa cấp đường dẫn xem minh chứng hợp lệ.');
      return;
    }
    setEvidenceImages(prev => ({ ...prev, [item.id]: res.data.url }));
  };

  const collectValidatedEvidence = () => {
    const { ids: manualIds, invalid } = parseEvidenceUuidInput(manualEvidenceText);
    if (invalid.length > 0) {
      return { error: `Mã minh chứng chưa hợp lệ (${invalid.slice(0, 3).join(', ')}). Mỗi mã phải là định dạng UUID v4 hợp lệ.` };
    }
    const merged = Array.from(new Set([...selectedEvidenceIds, ...manualIds]));
    if (merged.length > 10) {
      return { error: 'Mỗi quyết định chỉ được gắn tối đa 10 minh chứng hợp lệ.' };
    }
    return { ids: merged };
  };

  const prepareConfirmation = (e) => {
    e.preventDefault();
    if (busy) return;
    setFormError('');
    setStatusMessage('');
    setRetryNotice('');

    const evidenceResult = collectValidatedEvidence();
    if (evidenceResult.error) {
      setFormError(evidenceResult.error);
      return;
    }
    const evidenceIds = evidenceResult.ids;

    if (activeTab === 'absence') {
      const trimmedLesson = lessonIdInput.trim();
      if (!isUuid(trimmedLesson)) {
        setFormError('Vui lòng chọn hoặc nhập mã buổi học hợp lệ.');
        return;
      }
      if (!['learner', 'tutor'].includes(subjectRole)) {
        setFormError('Vui lòng chọn vai trò bị xem xét vắng mặt.');
        return;
      }
      if (!['verified_absence', 'not_verified', 'force_majeure'].includes(absenceDecision)) {
        setFormError('Vui lòng chọn kết luận vắng mặt.');
        return;
      }
      const revTrimmed = String(expectedRevision).trim();
      if (!/^\d+$/.test(revTrimmed)) {
        setFormError('Vui lòng nhập số phiên bản hồ sơ hợp lệ (số nguyên không âm từ hồ sơ vụ việc).');
        return;
      }
      const revNumber = Number(revTrimmed);
      if (!Number.isSafeInteger(revNumber) || revNumber < 0 || revNumber > 999999999) {
        setFormError('Số phiên bản hồ sơ nằm ngoài giới hạn hợp lệ.');
        return;
      }
      const trimmedReason = absenceReason.trim();
      if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
        setFormError('Lý do quyết định vắng mặt phải có từ 10 đến 2.000 ký tự.');
        return;
      }
      if (evidenceIds.length < 1) {
        setFormError('Cần chọn hoặc nhập ít nhất 1 minh chứng hợp lệ từ hồ sơ.');
        return;
      }

      const payload = {
        subjectRole,
        decision: absenceDecision,
        expectedRevision: revNumber,
        reason: trimmedReason,
        evidenceIds,
      };
      setConfirmedChecked(false);
      setConfirmation({
        kind: 'absence',
        targetId: trimmedLesson,
        payload,
        summaryRows: [
          { label: 'Mã buổi học', value: trimmedLesson },
          { label: 'Vai trò xem xét', value: SUBJECT_ROLE_LABELS[subjectRole] },
          { label: 'Kết luận', value: ABSENCE_DECISION_LABELS[absenceDecision] },
          { label: 'Phiên bản hồ sơ', value: String(revNumber) },
          { label: 'Số minh chứng đính kèm', value: `${evidenceIds.length} minh chứng` },
          { label: 'Lý do quyết định', value: trimmedReason },
        ],
      });
      return;
    }

    if (activeTab === 'audit') {
      const trimmedRequest = requestIdInput.trim();
      if (!isUuid(trimmedRequest)) {
        setFormError('Vui lòng chọn hoặc nhập mã yêu cầu lớp hợp lệ.');
        return;
      }
      if (!['true', 'false'].includes(exemptChoice)) {
        setFormError('Vui lòng chọn kết luận miễn trừ hoặc có trách nhiệm hủy ngang.');
        return;
      }
      const trimmedReason = auditReason.trim();
      if (trimmedReason.length < 10 || trimmedReason.length > 2000) {
        setFormError('Lý do kiểm toán phải có từ 10 đến 2.000 ký tự.');
        return;
      }

      const exempt = exemptChoice === 'true';
      const payload = {
        exempt,
        reason: trimmedReason,
        evidenceIds,
      };
      setConfirmedChecked(false);
      setConfirmation({
        kind: 'audit',
        targetId: trimmedRequest,
        payload,
        summaryRows: [
          { label: 'Mã yêu cầu lớp', value: trimmedRequest },
          { label: 'Kết luận kiểm toán', value: exempt ? 'Miễn trừ vi phạm / không áp phạt' : 'Không miễn trừ / áp dụng trách nhiệm hủy ngang' },
          { label: 'Số minh chứng đính kèm', value: evidenceIds.length ? `${evidenceIds.length} minh chứng` : 'Không đính kèm thêm' },
          { label: 'Lý do kiểm toán', value: trimmedReason },
        ],
      });
      return;
    }

    const trimmedRequest = requestIdInput.trim();
    if (!isUuid(trimmedRequest)) {
      setFormError('Vui lòng chọn hoặc nhập mã yêu cầu lớp hợp lệ.');
      return;
    }
    const trimmedRef = decisionReference.trim();
    if (trimmedRef.length < 1 || trimmedRef.length > 160) {
      setFormError('Số / ký hiệu quyết định pháp lý phải từ 1 đến 160 ký tự.');
      return;
    }
    const trimmedAuthority = issuingAuthority.trim();
    if (trimmedAuthority.length < 1 || trimmedAuthority.length > 300) {
      setFormError('Tên cơ quan ban hành phải từ 1 đến 300 ký tự.');
      return;
    }
    const trimmedBasis = legalBasis.trim();
    if (trimmedBasis.length < 10 || trimmedBasis.length > 2000) {
      setFormError('Căn cứ pháp lý phải từ 10 đến 2.000 ký tự.');
      return;
    }
    if (evidenceIds.length < 1) {
      setFormError('Cần chọn hoặc nhập ít nhất 1 minh chứng hợp lệ cho quyết định pháp lý.');
      return;
    }

    const payload = {
      decisionReference: trimmedRef,
      issuingAuthority: trimmedAuthority,
      legalBasis: trimmedBasis,
      evidenceIds,
    };
    setConfirmedChecked(false);
    setConfirmation({
      kind: 'legal',
      targetId: trimmedRequest,
      payload,
      summaryRows: [
        { label: 'Mã yêu cầu lớp', value: trimmedRequest },
        { label: 'Số / ký hiệu quyết định', value: trimmedRef },
        { label: 'Cơ quan ban hành', value: trimmedAuthority },
        { label: 'Số minh chứng đính kèm', value: `${evidenceIds.length} minh chứng` },
        { label: 'Căn cứ pháp lý', value: trimmedBasis },
      ],
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmation || !confirmedChecked || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setFormError('');
    setRetryNotice('');

    const opKey = JSON.stringify([confirmation.kind, confirmation.targetId, confirmation.payload]);
    if (!operationRef.current || operationRef.current.key !== opKey) {
      operationRef.current = { key: opKey, id: crypto.randomUUID() };
    }
    const operationId = operationRef.current.id;

    try {
      let result;
      if (confirmation.kind === 'absence') {
        result = await submitAdminAbsenceDecision(confirmation.targetId, {
          ...confirmation.payload,
          operationId,
        });
      } else if (confirmation.kind === 'audit') {
        result = await submitAdminTerminationAudit(confirmation.targetId, {
          ...confirmation.payload,
          operationId,
        });
      } else {
        result = await submitAdminTerminationLegalDecision(confirmation.targetId, {
          ...confirmation.payload,
          operationId,
        });
      }

      if (!result.ok) {
        setFormError(adminCaseActionError(result));
        if (result.status === 0 || result.status >= 500 || result.status === 429) {
          setRetryNotice('Chưa xác nhận được phản hồi từ máy chủ. Nhấn xác nhận lại để gửi tiếp cùng mã giao dịch chống trùng lặp.');
        } else {
          operationRef.current = null;
        }
        return;
      }

      operationRef.current = null;
      const submittedKind = confirmation.kind;
      const submittedTargetId = confirmation.targetId;
      setConfirmation(null);
      setConfirmedChecked(false);
      setOutcomeSummary({
        kind: submittedKind,
        rows: summarizeMutationOutcome(submittedKind, result.data),
      });

      if (submittedKind === 'absence') {
        setAbsenceDecision('');
        setAbsenceReason('');
        setStatusMessage('Máy chủ đã ghi nhận quyết định vắng mặt. Đang tải lại trạng thái hồ sơ mới nhất…');
        const refreshed = await loadLessonCaseById(submittedTargetId, linkedDisputeId);
        await loadServerLists();
        setStatusMessage(
          refreshed
            ? 'Đã lưu quyết định vắng mặt và đồng bộ lại hồ sơ từ máy chủ.'
            : 'Đã lưu quyết định vắng mặt trên máy chủ. Hãy bấm tải lại chi tiết nếu cần đối chiếu thêm.'
        );
      } else {
        if (submittedKind === 'audit') {
          setExemptChoice('');
          setAuditReason('');
        } else {
          setDecisionReference('');
          setIssuingAuthority('');
          setLegalBasis('');
        }
        setStatusMessage('Máy chủ đã ghi nhận kết quả xử lý chấm dứt lớp. Đang đồng bộ lại danh sách hồ sơ…');
        await Promise.all([
          loadServerLists(),
          reportDetail?.id && isUuid(reportDetail.id)
            ? lookupReportDetails(reportDetail.id, { refreshLesson: false })
            : Promise.resolve(),
          isUuid(lessonIdInput.trim()) ? loadLessonCaseById(lessonIdInput.trim(), linkedDisputeId) : Promise.resolve(),
        ]);
        setStatusMessage(
          submittedKind === 'audit'
            ? 'Đã lưu kết luận kiểm toán chấm dứt lớp và đồng bộ lại danh sách hồ sơ từ máy chủ.'
            : 'Đã xác nhận quyết định pháp lý và đồng bộ lại danh sách hồ sơ từ máy chủ.'
        );
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const serverRevisionForRole = subjectRole ? extractAbsenceRevision(lessonCase, subjectRole) : null;

  return (
    <section
      className="admin-section admin-case-actions"
      aria-labelledby="admin-case-actions-title"
      data-testid="admin-case-actions"
      style={{ marginTop: 20, padding: 20 }}
    >
      <div className="admin-page-head" style={{ marginBottom: 14 }}>
        <div className="admin-page-head__title-group">
          <div className="admin-header-icon-box">
            <TNMIcon name="user_appeal" size={26} />
          </div>
          <div>
            <h2 id="admin-case-actions-title" style={{ margin: 0, fontSize: '1.18rem' }}>
              Xử lý vắng mặt &amp; chấm dứt lớp
            </h2>
            <p className="admin-api-muted" style={{ margin: '4px 0 0' }}>
              Chọn hồ sơ từ máy chủ hoặc dán mã định danh hợp lệ để xem xét vắng mặt, kiểm toán chấm dứt lớp và thi hành quyết định pháp lý.
            </p>
          </div>
        </div>
        <Button type="button" size="sm" variant="secondary" disabled={listsLoading || busy} onClick={loadServerLists}>
          {listsLoading ? 'Đang tải danh sách…' : 'Tải lại danh sách hồ sơ'}
        </Button>
      </div>

      {listsLoading && !listsLoadedOnce && (
        <p role="status" className="admin-api-muted">Đang tải danh sách hồ sơ quản trị từ máy chủ…</p>
      )}
      {listsError && (
        <p role="alert" className="auth-message auth-message--error" style={{ marginBottom: 12 }}>
          {listsError}
        </p>
      )}
      {listsWarning && (
        <p role="status" className="admin-feedback-banner admin-feedback-banner--info">
          {listsWarning}
        </p>
      )}

      <div className="admin-tabs" role="tablist" aria-label="Nghiệp vụ xử lý hồ sơ" style={{ marginBottom: 16 }}>
        {ACTION_TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            disabled={busy}
            className={`admin-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => handleTabChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="admin-detail-group" style={{ marginBottom: 16 }}>
        <h3 className="admin-detail-group__title" style={{ marginBottom: 8 }}>
          Tra cứu mã lớp / buổi học từ báo cáo sự cố
        </h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
          <label className="admin-form-field" style={{ flex: '1 1 280px', marginTop: 0 }}>
            <span>Báo cáo / kháng cáo hiện có</span>
            <select
              className="admin-select"
              value={lookupReportId}
              disabled={busy || reportLookupBusy}
              onChange={e => setLookupReportId(e.target.value)}
            >
              <option value="">Chọn báo cáo để tra cứu mã buổi học và yêu cầu lớp</option>
              {reportLookupOptions.map(opt => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy || reportLookupBusy || !lookupReportId}
            onClick={() => lookupReportDetails(lookupReportId)}
          >
            {reportLookupBusy ? 'Đang tra cứu…' : 'Tra cứu hồ sơ'}
          </Button>
        </div>
        {!reportLookupOptions.length && listsLoadedOnce && !listsLoading && (
          <p className="admin-api-muted" style={{ margin: '8px 0 0' }}>
            Chưa có báo cáo hoặc kháng cáo liên kết trong danh sách hiện tại.
          </p>
        )}
        {reportDetail && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10, alignItems: 'center' }}>
            <Badge tone="info">{reportDetail.code || shortId(reportDetail.id)}</Badge>
            <span className="admin-api-muted">
              Trạng thái: <strong>{translateState(reportDetail.status)}</strong>
              {reportDetail.lesson_id ? ` · Có mã buổi học ${shortId(reportDetail.lesson_id)}` : ' · Chưa gắn mã buổi học'}
              {reportDetail.request_id ? ` · Có mã yêu cầu lớp ${shortId(reportDetail.request_id)}` : ' · Chưa gắn mã yêu cầu lớp'}
            </span>
          </div>
        )}
      </div>

      {statusMessage && (
        <p role="status" className="admin-feedback-banner admin-feedback-banner--success">
          {statusMessage}
        </p>
      )}

      {outcomeSummary && (
        <div className="admin-detail-group" style={{ marginBottom: 16 }} aria-live="polite">
          <h3 className="admin-detail-group__title">Kết quả máy chủ vừa ghi nhận</h3>
          <dl className="admin-detail-grid">
            {outcomeSummary.rows.map(row => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <form onSubmit={prepareConfirmation} noValidate style={{ display: 'grid', gap: 14 }}>
        {activeTab === 'absence' ? (
          <>
            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">1. Chọn hoặc nhập buổi học cần xem xét</h3>
              <label className="admin-form-field">
                <span>Buổi học từ danh sách máy chủ</span>
                <select
                  className="admin-select"
                  value={lessonOptions.some(o => o.lessonId === lessonIdInput) ? lessonIdInput : ''}
                  disabled={busy}
                  onChange={e => handleSelectLessonRow(e.target.value)}
                >
                  <option value="">Chọn buổi học từ hàng chờ / tranh chấp hoặc nhập thủ công bên dưới</option>
                  {lessonOptions.map(opt => (
                    <option key={opt.lessonId} value={opt.lessonId}>{opt.label}</option>
                  ))}
                </select>
              </label>

              {!lessonOptions.length && listsLoadedOnce && !listsLoading && (
                <p className="admin-api-muted" style={{ margin: '8px 0 0' }}>
                  Chưa có buổi học nào trong hàng chờ điểm danh hoặc tranh chấp. Bạn có thể dán mã buổi học từ hồ sơ vụ việc bên dưới.
                </p>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginTop: 12 }}>
                <label className="admin-form-field" style={{ flex: '1 1 280px', marginTop: 0 }}>
                  <span>Mã buổi học</span>
                  <input
                    type="text"
                    className="admin-select"
                    value={lessonIdInput}
                    disabled={busy}
                    placeholder="Dán mã buổi học định dạng UUID từ hồ sơ"
                    onChange={e => handleLessonInputChange(e.target.value)}
                  />
                </label>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy || lessonCaseLoading || !lessonIdInput.trim()}
                  onClick={() => loadLessonCaseById(lessonIdInput, linkedDisputeId)}
                >
                  {lessonCaseLoading ? 'Đang tải hồ sơ…' : 'Tải chi tiết & minh chứng'}
                </Button>
              </div>

              {detailError && (
                <p role="alert" className="auth-message auth-message--error" style={{ marginTop: 10 }}>
                  {detailError}
                </p>
              )}

              {lessonCase && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-default-color, #e8e4dc)' }}>
                  <p className="admin-api-muted" style={{ margin: '0 0 8px' }}>
                    Đã tải hồ sơ buổi học từ máy chủ.
                    {lessonCase.requestId ? ` Mã yêu cầu lớp liên kết: ${shortId(lessonCase.requestId)}.` : ''}
                  </p>
                  {absenceDecisions.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
                      {absenceDecisions.map((item, idx) => (
                        <li key={item.id || idx} style={{ fontSize: '0.85rem' }}>
                          {item.subjectRole ? `${translateState(item.subjectRole)} · ` : ''}
                          <strong>{translateState(item.decision)}</strong>
                          {Number.isInteger(item.revision) ? ` · Phiên bản ${item.revision}` : ''}
                          {item.reason ? ` — ${item.reason}` : ''}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="admin-api-muted" style={{ margin: 0 }}>
                      Chưa ghi nhận quyết định vắng mặt trước đó trên hồ sơ này.
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">2. Nội dung quyết định vắng mặt</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                <label className="admin-form-field" style={{ marginTop: 0 }}>
                  <span>Vai trò bị xem xét</span>
                  <select
                    className="admin-select"
                    value={subjectRole}
                    disabled={busy}
                    onChange={e => handleSubjectRoleChange(e.target.value)}
                  >
                    <option value="">Chọn vai trò</option>
                    <option value="learner">Học viên / Phụ huynh</option>
                    <option value="tutor">Gia sư</option>
                  </select>
                </label>

                <label className="admin-form-field" style={{ marginTop: 0 }}>
                  <span>Kết luận</span>
                  <select
                    className="admin-select"
                    value={absenceDecision}
                    disabled={busy}
                    onChange={e => { setAbsenceDecision(e.target.value); clearSubmissionState(); }}
                  >
                    <option value="">Chọn kết luận</option>
                    <option value="verified_absence">Xác nhận vắng mặt</option>
                    <option value="not_verified">Không xác nhận vắng mặt</option>
                    <option value="force_majeure">Bất khả kháng (miễn trừ)</option>
                  </select>
                </label>

                <label className="admin-form-field" style={{ marginTop: 0 }}>
                  <span>Phiên bản hồ sơ hiện tại</span>
                  <input
                    type="number"
                    min="0"
                    max="999999999"
                    step="1"
                    className="admin-select"
                    value={expectedRevision}
                    disabled={busy}
                    placeholder="Nhập số nguyên từ hồ sơ"
                    onChange={e => { setExpectedRevision(e.target.value); clearSubmissionState(); }}
                  />
                </label>
              </div>
              {subjectRole && lessonCase && serverRevisionForRole === null && (
                <p className="admin-api-muted" style={{ margin: '8px 0 0' }}>
                  Máy chủ chưa trả riêng số phiên bản vắng mặt cho vai trò này; hãy nhập đúng số nguyên phiên bản từ hồ sơ vụ việc.
                </p>
              )}

              <label className="admin-form-field">
                <span>Lý do &amp; căn cứ quyết định (10–2.000 ký tự)</span>
                <textarea
                  className="admin-textarea"
                  rows={4}
                  maxLength={2000}
                  disabled={busy}
                  value={absenceReason}
                  placeholder="Ghi rõ kết quả đối chiếu giữa báo vắng, điểm danh, GPS và minh chứng của hai bên..."
                  onChange={e => { setAbsenceReason(e.target.value); clearSubmissionState(); }}
                />
                <span className="admin-blind-charcount">{absenceReason.trim().length} / 2.000 ký tự</span>
              </label>
            </div>
          </>
        ) : (
          <>
            <div className="admin-detail-group">
              <h3 className="admin-detail-group__title">1. Chọn hoặc nhập yêu cầu lớp</h3>
              <label className="admin-form-field">
                <span>Yêu cầu lớp từ máy chủ</span>
                <select
                  className="admin-select"
                  value={requestOptions.some(o => o.requestId === requestIdInput) ? requestIdInput : ''}
                  disabled={busy}
                  onChange={e => handleSelectRequestRow(e.target.value)}
                >
                  <option value="">Chọn yêu cầu lớp từ danh sách hoặc dán mã bên dưới</option>
                  {requestOptions.map(opt => (
                    <option key={opt.requestId} value={opt.requestId}>{opt.label}</option>
                  ))}
                </select>
              </label>

              {!requestOptions.length && listsLoadedOnce && !listsLoading && (
                <p className="admin-api-muted" style={{ margin: '8px 0 0' }}>
                  Chưa có yêu cầu lớp nào trong danh sách đối soát. Bạn có thể tra cứu qua báo cáo sự cố ở trên hoặc dán mã yêu cầu lớp bên dưới.
                </p>
              )}

              <label className="admin-form-field">
                <span>Mã yêu cầu lớp</span>
                <input
                  type="text"
                  className="admin-select"
                  value={requestIdInput}
                  disabled={busy}
                  placeholder="Dán mã yêu cầu lớp định dạng UUID"
                  onChange={e => handleRequestInputChange(e.target.value)}
                />
              </label>
            </div>

            {activeTab === 'audit' ? (
              <div className="admin-detail-group">
                <h3 className="admin-detail-group__title">2. Kết luận kiểm toán chấm dứt lớp đơn phương</h3>
                <fieldset style={{ border: 0, padding: 0, margin: '6px 0 12px' }}>
                  <legend style={{ fontSize: '0.84rem', fontWeight: 700, marginBottom: 8 }}>
                    Mức độ miễn trừ trách nhiệm
                  </legend>
                  <div className="admin-blind-decision-options">
                    <label className={`admin-blind-choice ${exemptChoice === 'true' ? 'is-selected' : ''}`}>
                      <input
                        type="radio"
                        name="termination-exempt"
                        value="true"
                        checked={exemptChoice === 'true'}
                        disabled={busy}
                        onChange={() => { setExemptChoice('true'); clearSubmissionState(); }}
                      />
                      <span>
                        <strong>Miễn trừ vi phạm</strong>
                        <small>Hủy ngang có lý do chính đáng, không ghi nhận vi phạm hoặc áp phạt.</small>
                      </span>
                    </label>
                    <label className={`admin-blind-choice ${exemptChoice === 'false' ? 'is-selected is-danger' : ''}`}>
                      <input
                        type="radio"
                        name="termination-exempt"
                        value="false"
                        checked={exemptChoice === 'false'}
                        disabled={busy}
                        onChange={() => { setExemptChoice('false'); clearSubmissionState(); }}
                      />
                      <span>
                        <strong>Không miễn trừ</strong>
                        <small>Áp dụng trách nhiệm chấm dứt lớp đơn phương theo quy định kiểm toán.</small>
                      </span>
                    </label>
                  </div>
                </fieldset>

                <label className="admin-form-field">
                  <span>Lý do &amp; kết luận kiểm toán (10–2.000 ký tự)</span>
                  <textarea
                    className="admin-textarea"
                    rows={4}
                    maxLength={2000}
                    disabled={busy}
                    value={auditReason}
                    placeholder="Ghi rõ kết quả đối chiếu các buổi đã học, minh chứng đang tranh chấp và nghĩa vụ hai bên tại thời điểm chấm dứt..."
                    onChange={e => { setAuditReason(e.target.value); clearSubmissionState(); }}
                  />
                  <span className="admin-blind-charcount">{auditReason.trim().length} / 2.000 ký tự</span>
                </label>
              </div>
            ) : (
              <div className="admin-detail-group">
                <h3 className="admin-detail-group__title">2. Thông tin quyết định pháp lý có hiệu lực</h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                  <label className="admin-form-field" style={{ marginTop: 0 }}>
                    <span>Số / ký hiệu quyết định</span>
                    <input
                      type="text"
                      className="admin-select"
                      maxLength={160}
                      disabled={busy}
                      value={decisionReference}
                      placeholder="Nhập số hiệu văn bản hoặc quyết định chính thức"
                      onChange={e => { setDecisionReference(e.target.value); clearSubmissionState(); }}
                    />
                  </label>
                  <label className="admin-form-field" style={{ marginTop: 0 }}>
                    <span>Cơ quan ban hành</span>
                    <input
                      type="text"
                      className="admin-select"
                      maxLength={300}
                      disabled={busy}
                      value={issuingAuthority}
                      placeholder="Tên tòa án, trọng tài hoặc cơ quan có thẩm quyền"
                      onChange={e => { setIssuingAuthority(e.target.value); clearSubmissionState(); }}
                    />
                  </label>
                </div>

                <label className="admin-form-field">
                  <span>Căn cứ pháp lý &amp; nội dung thi hành (10–2.000 ký tự)</span>
                  <textarea
                    className="admin-textarea"
                    rows={4}
                    maxLength={2000}
                    disabled={busy}
                    value={legalBasis}
                    placeholder="Tóm tắt nội dung hiệu lực pháp lý và phạm vi đối soát đối với lớp học..."
                    onChange={e => { setLegalBasis(e.target.value); clearSubmissionState(); }}
                  />
                  <span className="admin-blind-charcount">{legalBasis.trim().length} / 2.000 ký tự</span>
                </label>
              </div>
            )}
          </>
        )}

        <div className="admin-detail-group">
          <h3 className="admin-detail-group__title">
            {activeTab === 'audit' ? '3. Minh chứng đính kèm (không bắt buộc)' : '3. Minh chứng xác thực bắt buộc'}
          </h3>
          {verifiedEvidence.length > 0 ? (
            <div style={{ display: 'grid', gap: 10, marginBottom: 12 }}>
              {verifiedEvidence.map(item => {
                const checked = selectedEvidenceIds.includes(item.id);
                const disableNew = !checked && selectedEvidenceIds.length >= 10;
                return (
                  <div key={item.id} className="admin-api-detail-card" style={{ gap: 8 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, margin: 0, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy || disableNew}
                          onChange={() => toggleEvidenceSelection(item.id)}
                        />
                        <span>
                          <strong>{item.label}</strong> ({shortId(item.id)})
                        </span>
                      </label>
                      {item.previewSource && isUuid(lessonIdInput.trim()) && (
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          disabled={busy || evidenceLoadingId === item.id}
                          onClick={() => previewEvidence(item)}
                        >
                          {evidenceLoadingId === item.id ? 'Đang mở…' : 'Xem ảnh minh chứng'}
                        </Button>
                      )}
                    </div>
                    {evidenceImages[item.id] && (
                      <img
                        src={evidenceImages[item.id]}
                        alt={item.label}
                        style={{ maxWidth: '100%', maxHeight: 280, objectFit: 'contain', borderRadius: 8 }}
                        onError={() => {
                          setEvidenceImages(prev => ({ ...prev, [item.id]: null }));
                          setDetailError('Liên kết xem ảnh tạm thời đã hết hạn. Hãy bấm xem lại để lấy quyền mới.');
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="admin-api-muted" style={{ margin: '0 0 10px' }}>
              {lessonCase || disputeDetail
                ? 'Hồ sơ vừa tải chưa có tệp minh chứng sẵn sàng. Nếu có mã minh chứng hợp lệ khác, bạn có thể nhập bên dưới.'
                : 'Chọn một buổi học và tải chi tiết để hiển thị minh chứng từ máy chủ, hoặc nhập trực tiếp mã minh chứng hợp lệ bên dưới.'}
            </p>
          )}

          <label className="admin-form-field" style={{ marginTop: 0 }}>
            <span>Nhập thêm mã minh chứng hợp lệ (định dạng UUID v4, phân tách bằng dấu phẩy hoặc xuống dòng)</span>
            <textarea
              className="admin-textarea"
              rows={2}
              disabled={busy}
              value={manualEvidenceText}
              placeholder="Ví dụ: dán tối đa 10 mã minh chứng đã được máy chủ cấp phát"
              onChange={e => { setManualEvidenceText(e.target.value); clearSubmissionState(); }}
            />
          </label>
        </div>

        {formError && (
          <p role="alert" className="auth-message auth-message--error">
            {formError}
          </p>
        )}

        {!confirmation ? (
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Button type="submit" disabled={busy}>
              Xem lại &amp; xác nhận quyết định
            </Button>
          </div>
        ) : (
          <section className="admin-detail-group admin-detail-group--warning" aria-label="Xác nhận trước khi gửi máy chủ">
            <h3 className="admin-detail-group__title">Xác nhận nội dung trước khi ghi nhận trên máy chủ</h3>
            <dl className="admin-detail-grid" style={{ marginBottom: 12 }}>
              {confirmation.summaryRows.map(row => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd style={{ overflowWrap: 'anywhere' }}>{row.value}</dd>
                </div>
              ))}
            </dl>
            <label className="admin-blind-confirm" style={{ marginBottom: 12 }}>
              <input
                type="checkbox"
                checked={confirmedChecked}
                disabled={busy}
                onChange={e => setConfirmedChecked(e.target.checked)}
              />
              <span>
                Tôi xác nhận đã đối chiếu đầy đủ hồ sơ, minh chứng và chịu trách nhiệm với quyết định này trên máy chủ.
              </span>
            </label>
            {retryNotice && (
              <p role="status" className="admin-api-muted" style={{ margin: '0 0 10px' }}>
                {retryNotice}
              </p>
            )}
            <div className="admin-blind-submit-row">
              <Button
                type="button"
                disabled={busy || !confirmedChecked}
                onClick={executeConfirmedAction}
              >
                {busy ? 'Đang gửi…' : retryNotice ? 'Thử gửi lại cùng mã giao dịch' : 'Xác nhận gửi máy chủ'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={clearSubmissionState}
              >
                Quay lại chỉnh sửa
              </Button>
            </div>
          </section>
        )}
      </form>
    </section>
  );
}
