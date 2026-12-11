import { useEffect, useRef, useState } from 'react';
import Button from '../../components/Button.jsx';
import { apiClient } from '../../api/client.js';
import { financialHundredths } from '../../api/payments.js';

const PAGE_LIMIT = 20;

const vnDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  dateStyle: 'short',
  timeStyle: 'short',
});

function formatDateTime(iso) {
  if (!iso) return 'Chưa có';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return String(iso);
  return vnDateTimeFormatter.format(new Date(ts));
}

function formatRateBps(bps) {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) return 'Chưa xác định';
  return `${(bps / 100).toLocaleString('vi-VN')}%`;
}

function formatExactVnd(balanceExact, currency = 'VND') {
  if (typeof balanceExact !== 'string') return null;
  const trimmed = balanceExact.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const [, rawSign, intStr, fracStr = ''] = match;
  const intVal = BigInt(intStr);
  const hasNonZero = intVal > 0n || /[1-9]/.test(fracStr);
  const sign = rawSign && hasNonZero ? '-' : '';
  const formattedInt = intVal.toLocaleString('vi-VN');
  const formattedFrac = fracStr ? `,${fracStr}` : '';
  return `${sign}${formattedInt}${formattedFrac} ${currency || 'VND'}`;
}

const isHundredthsString = (value) => typeof value === 'string' && /^\d+$/.test(value);

function inspectCycleResult(result) {
  if (!result || typeof result !== 'object') return null;
  const {
    feeHundredths,
    rewardHundredths,
    donationHundredths,
    retainedHundredths,
    rateBps,
  } = result;
  const validStrings =
    isHundredthsString(feeHundredths) &&
    isHundredthsString(rewardHundredths) &&
    isHundredthsString(donationHundredths) &&
    isHundredthsString(retainedHundredths);
  const sumMatches = validStrings
    ? BigInt(rewardHundredths) + BigInt(donationHundredths) + BigInt(retainedHundredths) === BigInt(feeHundredths)
    : false;
  return {
    feeHundredths,
    rewardHundredths,
    donationHundredths,
    retainedHundredths,
    rateBps,
    validStrings,
    sumMatches,
  };
}

const STATUS_LABELS = {
  waiting_for_review: 'Đang chờ đến kỳ xét duyệt',
  awaiting_settlement: 'Đang chờ quyết toán',
  held: 'Đang tạm giữ để xem xét',
  reconciliation_required: 'Cần đối soát',
  payout_unknown: 'Chưa xác nhận kết quả chi trả',
  revoked: 'Đã thu hồi',
  pending: 'Chờ xét duyệt',
  pending_review: 'Chờ xem xét',
  in_review: 'Đang xem xét',
  under_review: 'Đang xem xét',
  eligible: 'Đủ điều kiện',
  qualified: 'Đạt điều kiện',
  hold: 'Tạm giữ',
  on_hold: 'Đang tạm giữ',
  cleared: 'Đã thông qua',
  approved: 'Đã phê duyệt',
  ineligible: 'Không đủ điều kiện',
  disqualified: 'Không đủ điều kiện',
  settled: 'Đã quyết toán',
  posted: 'Đã ghi sổ',
  completed: 'Đã hoàn tất',
  closed: 'Đã đóng',
  expired: 'Đã hết hạn',
  cancelled: 'Đã hủy',
};

const statusLabel = (value) => {
  if (value == null || value === '') return 'Chưa có';
  return Object.hasOwn(STATUS_LABELS, value) ? STATUS_LABELS[value] : 'Đang cập nhật trạng thái';
};

const STATUS_REASON_LABELS = {
  SOURCE_RECONCILIATION_REQUIRED: 'Thông tin nguồn cần được đối soát.',
  REVENUE_EVIDENCE_MISMATCH: 'Thông tin phí nền tảng cần được đối soát.',
  SNAPSHOT_EVIDENCE_MISMATCH: 'Thông tin xét thưởng cần được đối soát.',
  DRAW_LINEAGE_RECONCILIATION: 'Thông tin kết quả xét thưởng cần được đối soát.',
  ACCOUNT_ELIGIBILITY_REVIEW: 'Điều kiện tài khoản đang được xem xét.',
  PLATFORM_FUNDS_INSUFFICIENT: 'Nguồn chi thưởng chưa đủ để hoàn tất.',
  REWARD_BUDGET_INSUFFICIENT: 'Ngân sách xét thưởng chưa đủ để hoàn tất.',
};
const statusReasonLabel = value => value ? STATUS_REASON_LABELS[value] || 'Thông tin đang được xem xét.' : '—';

const DECISION_STATES = [
  { value: 'hold', label: 'Tạm giữ để kiểm tra' },
  { value: 'cleared', label: 'Thông qua lớp học' },
  { value: 'ineligible', label: 'Không đủ điều kiện' },
];

const POLICY_FIELD_LABELS = [
  ['requiredQualifiedWeeks', 'Số tuần đủ điều kiện tối thiểu', (v) => `${v} tuần`],
  ['minQualifiedWeeks', 'Số tuần đạt chuẩn tối thiểu', (v) => `${v} tuần`],
  ['windowWeeks', 'Cửa sổ chu kỳ', (v) => `${v} tuần`],
  ['reviewIntervalDays', 'Chu kỳ rà soát', (v) => `${v} ngày`],
  ['rewardRateBps', 'Tỷ lệ thưởng', formatRateBps],
  ['donationRateBps', 'Tỷ lệ Quỹ Trẻ Em', formatRateBps],
  ['charityRateBps', 'Tỷ lệ Quỹ Trẻ Em', formatRateBps],
  ['retainedRateBps', 'Tỷ lệ nền tảng giữ lại', formatRateBps],
  ['currency', 'Đơn vị tiền tệ', (v) => String(v)],
];

function rewardErrorText(r, fallback = 'Dịch vụ xét thưởng hiện chưa sẵn sàng. Vui lòng thử lại.') {
  const base = r?.status === 401
    ? 'Phiên đăng nhập không còn hiệu lực.'
    : r?.status === 403
      ? 'Tài khoản không có quyền thực hiện thao tác này.'
      : r?.status === 404
        ? 'Không tìm thấy hồ sơ xét thưởng tương ứng.'
        : r?.status === 409
          ? 'Hồ sơ xét thưởng đã thay đổi. Vui lòng tải lại trước khi tiếp tục.'
          : r?.status === 400 || r?.status === 422
            ? 'Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.'
            : r?.status === 429
              ? 'Bạn thao tác quá nhanh. Vui lòng đợi rồi thử lại.'
              : r?.status === 0
                ? 'Không kết nối được máy chủ. Vui lòng thử lại.'
                : fallback;
  return `${base}${r?.requestId ? ` Mã yêu cầu: ${r.requestId}` : ''}`;
}

function parseQueueResponse(payload, currentPage, limit) {
  if (Array.isArray(payload)) {
    return {
      rows: payload,
      page: currentPage,
      hasMore: payload.length >= limit,
    };
  }
  if (payload && typeof payload === 'object') {
    const list = Array.isArray(payload.data)
      ? payload.data
      : Array.isArray(payload.items)
        ? payload.items
        : null;
    if (list) {
      const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : payload;
      const pageNum = Number.isInteger(meta.page) && meta.page >= 1 ? meta.page : currentPage;
      const hasMore = typeof meta.hasMore === 'boolean'
        ? meta.hasMore
        : typeof meta.total === 'number'
          ? pageNum * limit < meta.total
          : list.length >= limit;
      return { rows: list, page: pageNum, hasMore };
    }
  }
  return null;
}

export default function AdminRewardsPanel() {
  const [page, setPage] = useState(1);
  const [queueVersion, setQueueVersion] = useState(0);
  const [queue, setQueue] = useState(null);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueError, setQueueError] = useState('');

  const [charityVersion, setCharityVersion] = useState(0);
  const [charityBalance, setCharityBalance] = useState(null);
  const [charityLoading, setCharityLoading] = useState(true);
  const [charityError, setCharityError] = useState('');

  const [selectedRow, setSelectedRow] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [decisionState, setDecisionState] = useState('hold');
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionEvidence, setDecisionEvidence] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionNotice, setDecisionNotice] = useState('');

  const mountedRef = useRef(true);
  const queueReqRef = useRef(0);
  const charityReqRef = useRef(0);
  const detailReqRef = useRef(0);
  const submittingRef = useRef(false);
  const pendingOpRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const reqId = ++queueReqRef.current;
    setQueueLoading(true);
    setQueueError('');
    setQueue(null);
    apiClient(`/api/admin/tutor-rewards?page=${page}&limit=${PAGE_LIMIT}`).then((r) => {
      if (!active || reqId !== queueReqRef.current) return;
      if (r.ok) {
        const parsed = parseQueueResponse(r.data, page, PAGE_LIMIT);
        if (parsed) {
          setQueue(parsed);
        } else {
          setQueueError('Dữ liệu danh sách xét thưởng từ máy chủ chưa đúng định dạng. Vui lòng thử lại.');
        }
      } else {
        setQueueError(rewardErrorText(r, 'Không tải được danh sách xét thưởng. Vui lòng thử lại.'));
      }
      setQueueLoading(false);
    }).catch(() => {
      if (!active || reqId !== queueReqRef.current) return;
      setQueueError('Không tải được danh sách xét thưởng. Vui lòng thử lại.');
      setQueueLoading(false);
    });
    return () => {
      active = false;
    };
  }, [page, queueVersion]);

  useEffect(() => {
    let active = true;
    const reqId = ++charityReqRef.current;
    setCharityLoading(true);
    setCharityError('');
    setCharityBalance(null);
    apiClient('/api/charity-fund/balance').then((r) => {
      if (!active || reqId !== charityReqRef.current) return;
      if (r.ok) {
        const formatted = formatExactVnd(r.data?.balanceExact, r.data?.currency);
        if (formatted) {
          setCharityBalance({
            balanceExact: r.data.balanceExact,
            currency: r.data.currency || 'VND',
            formatted,
          });
        } else {
          setCharityError('Dữ liệu số dư Quỹ Trẻ Em từ máy chủ chưa hợp lệ. Vui lòng thử lại.');
        }
      } else {
        setCharityError(rewardErrorText(r, 'Không tải được số dư Quỹ Trẻ Em hiện tại. Vui lòng thử lại.'));
      }
      setCharityLoading(false);
    }).catch(() => {
      if (!active || reqId !== charityReqRef.current) return;
      setCharityError('Không tải được số dư Quỹ Trẻ Em hiện tại. Vui lòng thử lại.');
      setCharityLoading(false);
    });
    return () => {
      active = false;
    };
  }, [charityVersion]);

  const loadTutorDetail = async (row, { preserveNotice = false } = {}) => {
    if (!row?.tutorAccountId) return;
    const reqId = ++detailReqRef.current;
    setSelectedRow(row);
    setDetail(null);
    setDetailError('');
    setDetailLoading(true);
    setDecisionError('');
    if (!preserveNotice) {
      setDecisionNotice('');
      setDecisionState('hold');
      setDecisionReason('');
      setDecisionEvidence('');
      pendingOpRef.current = null;
    }

    try {
      const r = await apiClient(`/api/admin/tutor-rewards/tutors/${encodeURIComponent(row.tutorAccountId)}`);
      if (!mountedRef.current || reqId !== detailReqRef.current) return;
      if (r.ok && r.data && typeof r.data === 'object') {
        setDetail(r.data);
        const ids = Array.isArray(r.data?.cycle?.evidence?.courseIds)
          ? Array.from(new Set(r.data.cycle.evidence.courseIds.filter((id) => typeof id === 'string' && id.trim().length > 0)))
          : [];
        setSelectedCourseId((prev) => (preserveNotice && ids.includes(prev) ? prev : ids[0] || ''));
      } else {
        setDetailError(
          r.ok
            ? 'Dữ liệu chi tiết xét thưởng từ máy chủ chưa hợp lệ. Vui lòng thử lại.'
            : rewardErrorText(r, 'Không tải được chi tiết chu kỳ xét thưởng của gia sư.')
        );
      }
    } catch {
      if (!mountedRef.current || reqId !== detailReqRef.current) return;
      setDetailError('Không tải được chi tiết chu kỳ xét thưởng của gia sư. Vui lòng thử lại.');
    } finally {
      if (mountedRef.current && reqId === detailReqRef.current) {
        setDetailLoading(false);
      }
    }
  };

  const closeDetail = () => {
    detailReqRef.current += 1;
    pendingOpRef.current = null;
    setSelectedRow(null);
    setDetail(null);
    setDetailError('');
    setDetailLoading(false);
    setSelectedCourseId('');
    setDecisionError('');
    setDecisionNotice('');
  };

  const courseIds = Array.isArray(detail?.cycle?.evidence?.courseIds)
    ? Array.from(new Set(detail.cycle.evidence.courseIds.filter((id) => typeof id === 'string' && id.trim().length > 0)))
    : [];

  const isExactCurrentTutorAndCycle = Boolean(
    selectedRow &&
    detail &&
    detail.tutorAccountId === selectedRow.tutorAccountId &&
    detail.cycle &&
    detail.cycle.cycleId &&
    selectedRow.cycleId && detail.cycle.cycleId === selectedRow.cycleId
  );

  const canShowDecisionForm = isExactCurrentTutorAndCycle && courseIds.length > 0;
  const cycleResultInfo = inspectCycleResult(detail?.cycle?.result);

  const trimmedReason = decisionReason.trim();
  const trimmedEvidence = decisionEvidence.trim();
  const isFormInputValid =
    canShowDecisionForm &&
    courseIds.includes(selectedCourseId) &&
    ['hold', 'cleared', 'ineligible'].includes(decisionState) &&
    trimmedReason.length >= 1 &&
    trimmedReason.length <= 2000 &&
    trimmedEvidence.length >= 1 &&
    trimmedEvidence.length <= 250;

  const submitDecision = async (event) => {
    if (event) event.preventDefault();
    if (submittingRef.current) return;
    if (!canShowDecisionForm || !courseIds.includes(selectedCourseId)) {
      setDecisionError('Chỉ được ghi nhận quyết định cho đúng gia sư, chu kỳ hiện tại và mã lớp học thực tế.');
      return;
    }
    if (!['hold', 'cleared', 'ineligible'].includes(decisionState)) {
      setDecisionError('Trạng thái quyết định chưa hợp lệ.');
      return;
    }
    if (trimmedReason.length < 1 || trimmedReason.length > 2000) {
      setDecisionError('Lý do quyết định phải từ 1 đến 2000 ký tự.');
      return;
    }
    if (trimmedEvidence.length < 1 || trimmedEvidence.length > 250) {
      setDecisionError('Căn cứ / minh chứng phải từ 1 đến 250 ký tự.');
      return;
    }

    const tutorId = detail.tutorAccountId;
    const cycleId = detail.cycle.cycleId;
    const courseId = selectedCourseId;
    const payload = {
      state: decisionState,
      reason: trimmedReason,
      evidence: trimmedEvidence,
    };
    const opKey = JSON.stringify([tutorId, cycleId, courseId, payload]);
    if (pendingOpRef.current?.key !== opKey) {
      pendingOpRef.current = { key: opKey, operationId: crypto.randomUUID() };
    }
    const operationId = pendingOpRef.current.operationId;
    const detailSnapshot = detailReqRef.current;

    submittingRef.current = true;
    setSubmitting(true);
    setDecisionError('');
    setDecisionNotice('');

    try {
      const r = await apiClient(
        `/api/admin/tutor-rewards/tutors/${encodeURIComponent(tutorId)}/courses/${encodeURIComponent(courseId)}/decisions`,
        {
          method: 'POST',
          body: {
            state: payload.state,
            reason: payload.reason,
            evidence: payload.evidence,
            operationId,
          },
        }
      );
      if (!mountedRef.current || detailSnapshot !== detailReqRef.current) return;
      if (r.ok && r.data?.decisionId && r.data?.state === payload.state && r.data?.decidedAt) {
        pendingOpRef.current = null;
        const confirmedId = r.data?.decisionId ? `Mã quyết định: ${r.data.decisionId}` : 'Đã ghi nhận quyết định';
        const confirmedState = statusLabel(r.data?.state || payload.state);
        const confirmedTime = r.data?.decidedAt ? ` lúc ${formatDateTime(r.data.decidedAt)}` : '';
        setDecisionNotice(`${confirmedId} · Trạng thái: ${confirmedState}${confirmedTime}.`);
        setDecisionReason('');
        setDecisionEvidence('');
        setQueueVersion((v) => v + 1);
        setCharityVersion((v) => v + 1);
        loadTutorDetail(selectedRow, { preserveNotice: true });
      } else {
        setDecisionError(
          rewardErrorText(
            r,
            'Chưa xác nhận được kết quả ghi nhận quyết định. Hãy thử gửi lại cùng nội dung để tránh tạo bản trùng.'
          )
        );
      }
    } catch {
      if (!mountedRef.current || detailSnapshot !== detailReqRef.current) return;
      setDecisionError(
        'Chưa xác nhận được kết quả ghi nhận quyết định. Hãy thử gửi lại cùng nội dung để tránh tạo bản trùng.'
      );
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  const policyEntries = detail?.policy && typeof detail.policy === 'object'
    ? POLICY_FIELD_LABELS
        .filter(([key]) => detail.policy[key] != null)
        .map(([key, label, format]) => ({ key, label, value: format(detail.policy[key]) }))
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <section className="admin-card" aria-label="Số dư Quỹ Trẻ Em ròng đã ghi sổ">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', margin: 0 }}>Quỹ Trẻ Em (số dư ròng đã ghi sổ)</h2>
            <p className="admin-api-muted" style={{ margin: '4px 0 0', fontSize: '0.85rem' }}>
              Số dư ròng VND hiện tại đã ghi sổ trên hệ thống, hiển thị độc lập với hàng chờ xét thưởng gia sư.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={charityLoading}
            onClick={() => setCharityVersion((v) => v + 1)}
          >
            Tải lại số dư quỹ
          </Button>
        </div>

        {charityLoading && <p role="status">Đang tải số dư Quỹ Trẻ Em…</p>}
        {charityError && (
          <div className="auth-message auth-message--error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <span>{charityError}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => setCharityVersion((v) => v + 1)}>
              Thử lại
            </Button>
          </div>
        )}
        {!charityLoading && !charityError && charityBalance && (
          <div className="admin-api-detail-card" data-charity-balance-exact={charityBalance.balanceExact}>
            <span className="admin-api-detail-label">Số dư Quỹ Trẻ Em ròng đã ghi sổ hiện tại</span>
            <strong className="admin-api-detail-value" style={{ fontSize: '1.25rem' }}>
              {charityBalance.formatted}
            </strong>
          </div>
        )}
      </section>

      <section className="admin-card" aria-label="Hàng chờ xét thưởng gia sư">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', margin: 0 }}>Hàng chờ xét thưởng gia sư</h2>
            <p className="admin-api-muted" style={{ margin: '4px 0 0', fontSize: '0.85rem' }}>
              Chọn từng chu kỳ gia sư để xem chi tiết phân bổ và ghi nhận quyết định đánh giá theo lớp học thực tế.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={queueLoading}
            onClick={() => setQueueVersion((v) => v + 1)}
          >
            Tải lại
          </Button>
        </div>

        {queueLoading && <p role="status">Đang tải danh sách xét thưởng…</p>}
        {queueError && (
          <div className="auth-message auth-message--error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <span>{queueError}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => setQueueVersion((v) => v + 1)}>
              Thử lại
            </Button>
          </div>
        )}

        {!queueLoading && !queueError && queue && (
          <>
            {queue.rows.length > 0 ? (
              <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng hàng chờ xét thưởng gia sư">
                <table className="admin-table admin-table--api">
                  <thead>
                    <tr>
                      <th>Mã chu kỳ</th>
                      <th>Mã gia sư</th>
                      <th>Trạng thái</th>
                      <th>Lý do trạng thái</th>
                      <th>Đạt chuẩn lúc</th>
                      <th>Đợt xét tiếp theo</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.rows.map((row, idx) => {
                      const rowKey = `${row?.cycleId || 'cycle'}:${row?.tutorAccountId || idx}`;
                      const isSelected =
                        selectedRow?.tutorAccountId === row?.tutorAccountId &&
                        selectedRow?.cycleId === row?.cycleId;
                      return (
                        <tr key={rowKey}>
                          <td><code>{row?.cycleId || '—'}</code></td>
                          <td><code>{row?.tutorAccountId || '—'}</code></td>
                          <td>{statusLabel(row?.status)}</td>
                          <td>{statusReasonLabel(row?.statusReason)}</td>
                          <td>
                            <span title={row?.qualifiedAt ? String(row.qualifiedAt) : undefined}>
                              {formatDateTime(row?.qualifiedAt)}
                            </span>
                          </td>
                          <td>
                            <span title={row?.nextReviewAt ? String(row.nextReviewAt) : undefined}>
                              {formatDateTime(row?.nextReviewAt)}
                            </span>
                          </td>
                          <td className="admin-table__actions-cell">
                            <div className="admin-row-actions admin-row-actions--text">
                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? 'primary' : 'secondary'}
                                disabled={!row?.tutorAccountId}
                                onClick={() => loadTutorDetail(row)}
                              >
                                Xem chi tiết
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
              <p className="admin-empty-text">Chưa có chu kỳ xét thưởng nào trong hàng chờ.</p>
            )}

            <div className="admin-section__filter" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0 0' }}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={page <= 1 || queueLoading}
                onClick={() => {
                  closeDetail();
                  setPage((p) => Math.max(1, p - 1));
                }}
              >
                Trang trước
              </Button>
              <span className="admin-api-muted" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                Trang {queue.page}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={!queue.hasMore || queueLoading}
                onClick={() => {
                  closeDetail();
                  setPage((p) => p + 1);
                }}
              >
                Trang sau
              </Button>
            </div>
          </>
        )}
      </section>

      {selectedRow && (
        <section className="admin-section" aria-label="Chi tiết xét thưởng gia sư" style={{ padding: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
              Chi tiết xét thưởng gia sư <code>{selectedRow.tutorAccountId}</code>
            </h2>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={detailLoading}
                onClick={() => loadTutorDetail(selectedRow)}
              >
                Tải lại chi tiết
              </Button>
              <Button type="button" size="sm" variant="secondary" onClick={closeDetail}>
                Đóng chi tiết
              </Button>
            </div>
          </div>

          {detailLoading && <p role="status">Đang tải chi tiết chu kỳ xét thưởng…</p>}
          {decisionNotice && (
            <div className="admin-info-callout" role="status" style={{ marginBottom: '12px' }}>
              <div>
                <strong>Đã cập nhật quyết định xét thưởng</strong>
                <p>{decisionNotice}</p>
              </div>
            </div>
          )}
          {detailError && (
            <div className="auth-message auth-message--error" role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <span>{detailError}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => loadTutorDetail(selectedRow)}>
                Thử lại
              </Button>
            </div>
          )}

          {!detailLoading && !detailError && detail && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', margin: 0 }}>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Mã gia sư</dt>
                  <dd className="admin-api-detail-value"><code>{detail.tutorAccountId || '—'}</code></dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Tuần đủ điều kiện trong quỹ</dt>
                  <dd className="admin-api-detail-value">{detail.pool?.eligibleQualifiedWeeks ?? 'Chưa có'}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Tuần khả dụng hiện tại</dt>
                  <dd className="admin-api-detail-value">{detail.pool?.availableQualifiedWeeks ?? 'Chưa có'}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Mã chu kỳ hiện tại</dt>
                  <dd className="admin-api-detail-value"><code>{detail.cycle?.cycleId || 'Chưa có'}</code></dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Trạng thái chu kỳ</dt>
                  <dd className="admin-api-detail-value">{statusLabel(detail.cycle?.status)}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Đạt chuẩn lúc</dt>
                  <dd className="admin-api-detail-value">{formatDateTime(detail.cycle?.qualifiedAt)}</dd>
                </div>
                <div className="admin-api-detail-card">
                  <dt className="admin-api-detail-label">Đợt xét tiếp theo</dt>
                  <dd className="admin-api-detail-value">{formatDateTime(detail.cycle?.nextReviewAt)}</dd>
                </div>
              </dl>

              {cycleResultInfo ? (
                <div>
                  <h3 style={{ fontSize: '1rem', marginBottom: '10px' }}>Kết quả phân bổ chu kỳ hiện tại</h3>
                  <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px', margin: 0 }}>
                    <div className="admin-api-detail-card">
                      <dt className="admin-api-detail-label">Phí đủ điều kiện (F)</dt>
                      <dd className="admin-api-detail-value">{financialHundredths(cycleResultInfo.feeHundredths)}</dd>
                    </div>
                    <div className="admin-api-detail-card">
                      <dt className="admin-api-detail-label">Thưởng gia sư (T)</dt>
                      <dd className="admin-api-detail-value">{financialHundredths(cycleResultInfo.rewardHundredths)}</dd>
                    </div>
                    <div className="admin-api-detail-card">
                      <dt className="admin-api-detail-label">Quỹ Trẻ Em (D)</dt>
                      <dd className="admin-api-detail-value">{financialHundredths(cycleResultInfo.donationHundredths)}</dd>
                    </div>
                    <div className="admin-api-detail-card">
                      <dt className="admin-api-detail-label">Nền tảng giữ lại (P)</dt>
                      <dd className="admin-api-detail-value">{financialHundredths(cycleResultInfo.retainedHundredths)}</dd>
                    </div>
                    {cycleResultInfo.rateBps != null && (
                      <div className="admin-api-detail-card">
                        <dt className="admin-api-detail-label">Tỷ lệ thưởng áp dụng</dt>
                        <dd className="admin-api-detail-value">{formatRateBps(cycleResultInfo.rateBps)}</dd>
                      </div>
                    )}
                  </dl>
                  {cycleResultInfo.validStrings && cycleResultInfo.sumMatches ? (
                    <p className="admin-api-muted" role="status" style={{ marginTop: '10px', fontSize: '0.85rem' }}>
                      Đối soát chính xác: tổng T + D + P khớp phí nền tảng đủ điều kiện F.
                    </p>
                  ) : (
                    <p className="auth-message auth-message--error" role="alert" style={{ marginTop: '10px' }}>
                      Cảnh báo đối soát: tổng T + D + P không khớp phí nền tảng đủ điều kiện F.
                    </p>
                  )}
                </div>
              ) : (
                <p className="admin-api-muted" style={{ margin: 0, fontSize: '0.88rem' }}>
                  Chu kỳ hiện tại chưa có kết quả tính toán phân bổ.
                </p>
              )}

              {policyEntries.length > 0 && (
                <div>
                  <h3 style={{ fontSize: '1rem', marginBottom: '10px' }}>Chính sách áp dụng</h3>
                  <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', margin: 0 }}>
                    {policyEntries.map((item) => (
                      <div key={item.key} className="admin-api-detail-card">
                        <dt className="admin-api-detail-label">{item.label}</dt>
                        <dd className="admin-api-detail-value">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {!isExactCurrentTutorAndCycle && (
                <p className="admin-api-muted" role="status" style={{ margin: 0 }}>
                  Dữ liệu chu kỳ hiện tại không khớp dòng đã chọn. Vui lòng tải lại hàng chờ trước khi ghi nhận quyết định.
                </p>
              )}

              {isExactCurrentTutorAndCycle && courseIds.length === 0 && (
                <p className="admin-api-muted" role="status" style={{ margin: 0 }}>
                  Chu kỳ hiện tại chưa có mã lớp học thực tế để ghi nhận quyết định xét thưởng.
                </p>
              )}

              {canShowDecisionForm && (
                <div style={{ paddingTop: '14px', borderTop: '1px solid var(--color-border, #E2E8F0)' }}>
                  <h3 style={{ fontSize: '1rem', marginBottom: '8px' }}>Ghi nhận quyết định theo lớp học</h3>
                  <p className="admin-api-muted" style={{ margin: '0 0 12px', fontSize: '0.85rem' }}>
                    Chỉ ghi nhận trạng thái rà soát cho lớp học thuộc chu kỳ hiện tại; hệ thống tự xử lý phân bổ và không nhập số tiền thủ công.
                  </p>

                  {decisionError && (
                    <div className="auth-message auth-message--error" role="alert" style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                      <span>{decisionError}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={submitting || !isFormInputValid}
                        onClick={() => submitDecision()}
                      >
                        Thử gửi lại
                      </Button>
                    </div>
                  )}

                  <form onSubmit={submitDecision} style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '620px' }}>
                    <label className="admin-form-field">
                      Mã lớp học trong chu kỳ
                      <select
                        className="admin-select"
                        value={selectedCourseId}
                        disabled={submitting}
                        onChange={(e) => setSelectedCourseId(e.target.value)}
                      >
                        {courseIds.map((courseId) => (
                          <option key={courseId} value={courseId}>
                            {courseId}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="admin-form-field">
                      Quyết định rà soát
                      <select
                        className="admin-select"
                        value={decisionState}
                        disabled={submitting}
                        onChange={(e) => setDecisionState(e.target.value)}
                      >
                        {DECISION_STATES.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="admin-form-field">
                      Lý do quyết định (1–2000 ký tự)
                      <textarea
                        className="admin-textarea"
                        rows={3}
                        required
                        minLength={1}
                        maxLength={2000}
                        disabled={submitting}
                        value={decisionReason}
                        onChange={(e) => setDecisionReason(e.target.value)}
                      />
                    </label>

                    <label className="admin-form-field">
                      Căn cứ / minh chứng (1–250 ký tự)
                      <input
                        className="admin-input"
                        type="text"
                        required
                        minLength={1}
                        maxLength={250}
                        disabled={submitting}
                        value={decisionEvidence}
                        onChange={(e) => setDecisionEvidence(e.target.value)}
                      />
                    </label>

                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <Button type="submit" disabled={submitting || !isFormInputValid}>
                        {submitting ? 'Đang gửi quyết định…' : 'Gửi quyết định'}
                      </Button>
                    </div>
                  </form>
                </div>
              )}

              {Array.isArray(detail.recentCycles) && detail.recentCycles.length > 0 && (
                <div style={{ paddingTop: '14px', borderTop: '1px solid var(--color-border, #E2E8F0)' }}>
                  <h3 style={{ fontSize: '1rem', marginBottom: '10px' }}>Các chu kỳ gần đây</h3>
                  <div className="admin-table-scroll" tabIndex={0} role="region" aria-label="Bảng các chu kỳ xét thưởng gần đây">
                    <table className="admin-table admin-table--api">
                      <thead>
                        <tr>
                          <th>Mã chu kỳ</th>
                          <th>Trạng thái</th>
                          <th>Đạt chuẩn lúc</th>
                          <th>Đợt xét tiếp theo</th>
                          <th>Phí (F)</th>
                          <th>Thưởng (T)</th>
                          <th>Quỹ Trẻ Em (D)</th>
                          <th>Nền tảng giữ (P)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.recentCycles.map((item, idx) => {
                          const info = inspectCycleResult(item?.result);
                          return (
                            <tr key={item?.cycleId || idx}>
                              <td><code>{item?.cycleId || '—'}</code></td>
                              <td>{statusLabel(item?.status)}</td>
                              <td>{formatDateTime(item?.qualifiedAt)}</td>
                              <td>{formatDateTime(item?.nextReviewAt)}</td>
                              <td>{info ? financialHundredths(info.feeHundredths) : '—'}</td>
                              <td>{info ? financialHundredths(info.rewardHundredths) : '—'}</td>
                              <td>{info ? financialHundredths(info.donationHundredths) : '—'}</td>
                              <td>{info ? financialHundredths(info.retainedHundredths) : '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
