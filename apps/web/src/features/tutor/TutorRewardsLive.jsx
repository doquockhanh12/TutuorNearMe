import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Gift,
  History,
  RefreshCw,
  Scale,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { apiClient } from '../../api/client.js';
import { financialHundredths } from '../../api/payments.js';

const DIGIT_STRING_RE = /^\d+$/;
const SIGNED_DIGIT_STRING_RE = /^-?\d+$/;

const STATUS_LABELS = {
  waiting_for_review: 'Đang chờ đến kỳ xét duyệt',
  awaiting_settlement: 'Đang chờ quyết toán',
  held: 'Đang tạm giữ để xem xét',
  payout_unknown: 'Chưa xác nhận kết quả chi trả',
  open: 'Đang mở',
  active: 'Đang hoạt động',
  accumulating: 'Đang tích lũy',
  qualified: 'Đã đạt điều kiện',
  eligible: 'Đủ điều kiện xét thưởng',
  scheduled: 'Đã lên lịch xét duyệt',
  pending: 'Đang chờ xử lý',
  pending_review: 'Đang chờ xét duyệt',
  under_review: 'Đang xét duyệt',
  in_review: 'Đang xét duyệt',
  processing: 'Đang xử lý',
  approved: 'Đã phê duyệt',
  settled: 'Đã quyết toán',
  paid: 'Đã chi trả',
  disbursed: 'Đã giải ngân',
  completed: 'Đã hoàn tất',
  closed: 'Đã đóng chu kỳ',
  locked: 'Đang tạm khóa',
  blocked: 'Đang tạm giữ để đối soát',
  reconciling: 'Đang đối soát',
  reconciliation_required: 'Cần đối soát',
  paused: 'Tạm dừng',
  cancelled: 'Đã hủy',
  canceled: 'Đã hủy',
  rejected: 'Không được duyệt',
  ineligible: 'Chưa đủ điều kiện',
  unqualified: 'Chưa đạt điều kiện',
  expired: 'Đã hết hạn',
  revoked: 'Đã thu hồi',
  voided: 'Đã vô hiệu',
  failed: 'Không thành công',
};

const RECONCILIATION_LABELS = {
  sandbox_internal_credit: 'Đã ghi nhận khoản thưởng',
  zero_obligation: 'Không phát sinh khoản thưởng',
  revoked: 'Đã thu hồi',
  matched: 'Khớp đối soát',
  confirmed: 'Đã xác nhận khớp',
  resolved: 'Đã hoàn tất đối soát',
  no_change: 'Không có chênh lệch',
  adjusted: 'Đã điều chỉnh đối soát',
  supplemented: 'Bổ sung chênh lệch',
  credited: 'Ghi có bổ sung',
  top_up: 'Bổ sung sau đối soát',
  deducted: 'Khấu trừ chênh lệch',
  clawback: 'Thu hồi điều chỉnh',
  refunded: 'Hoàn trả điều chỉnh',
  reversed: 'Đã đảo bút toán',
  written_off: 'Đã chốt chênh lệch',
  pending: 'Đang chờ đối soát',
};

const STATUS_REASON_LABELS = {
  awaiting_review_window: 'Đang chờ đến kỳ xét duyệt theo lịch.',
  source_reconciliation_required: 'Thông tin nguồn cần được đối soát trước khi tiếp tục.',
  revenue_evidence_mismatch: 'Thông tin phí nền tảng cần được đối soát.',
  snapshot_evidence_mismatch: 'Thông tin xét thưởng cần được đối soát.',
  draw_lineage_reconciliation: 'Thông tin kết quả xét thưởng cần được đối soát.',
  account_eligibility_review: 'Điều kiện tài khoản đang được xem xét.',
  platform_funds_insufficient: 'Nguồn chi thưởng chưa đủ để hoàn tất.',
  reward_budget_insufficient: 'Ngân sách xét thưởng chưa đủ để hoàn tất.',
  reconciliation_required: 'Chu kỳ cần hoàn tất đối soát tài chính trước khi chốt.',
  dispute_open: 'Đang có tranh chấp liên quan cần xử lý trước khi chốt.',
  insufficient_weeks: 'Chưa đủ số tuần dạy đạt chuẩn theo quy định.',
  cycle_closed: 'Chu kỳ đã hoàn tất và đóng sổ.',
  settled_successfully: 'Chu kỳ đã được quyết toán thành công.',
  payout_completed: 'Khoản thưởng chu kỳ đã được chi trả.',
  rank_not_eligible: 'Chưa đạt danh hiệu áp dụng cho chu kỳ xét thưởng.',
};

const SCHEDULE_LABELS = {
  annual: 'Hàng năm',
  yearly: 'Hàng năm',
  semi_annual: 'Mỗi 6 tháng',
  semiannual: 'Mỗi 6 tháng',
  biannual: 'Mỗi 6 tháng',
  quarterly: 'Hàng quý',
  monthly: 'Hàng tháng',
  weekly: 'Hàng tuần',
};

function statusPillToneClass(status) {
  const key = String(status || '').toLowerCase();
  if (['paid', 'disbursed', 'settled', 'completed', 'approved', 'eligible', 'qualified'].includes(key)) {
    return 'trw-rank-pill--success';
  }
  if (['blocked', 'reconciliation_required', 'reconciling', 'locked', 'failed', 'rejected'].includes(key)) {
    return 'trw-rank-pill--warn';
  }
  return 'trw-rank-pill--neutral';
}

function CycleDetailsView({ cycle, heading, onClose }) {
  const balance = computeBalanceCheck(cycle.result);
  const reasonText = formatStatusReason(cycle.statusReason);
  const pillToneClass = statusPillToneClass(cycle.status);

  return (
    <div className="trw-live-card" data-cycle-id={cycle.cycleId || ''}>
      <div className="trw-live-head">
        <div className="trw-live-head__title-group">
          <h2 className="trw-live-head__title">{heading}</h2>
          {cycle.cycleId && (
            <span className="trw-mono trw-live-head__subtitle">
              Mã chu kỳ: {cycle.cycleId}
            </span>
          )}
        </div>
        <div className="trw-live-head__actions">
          <span
            className={`trw-rank-pill ${pillToneClass}`}
            data-cycle-status={cycle.status || ''}
          >
            {formatStatusLabel(cycle.status)}
          </span>
          {onClose && (
            <button type="button" className="trw-btn trw-btn--secondary" onClick={onClose}>
              Đóng chi tiết
            </button>
          )}
        </div>
      </div>

      {reasonText && (
        <div className="trw-live-subcard trw-live-subcard--compact">
          <span className="trw-live-label">Ghi chú trạng thái</span>
          <span className="trw-live-value trw-live-value--md">{reasonText}</span>
        </div>
      )}

      <dl className="trw-live-meta">
        <div className="trw-live-subcard">
          <dt className="trw-live-label">Ngày đạt điều kiện</dt>
          <dd className="trw-live-value trw-live-value--md">
            {formatDateVn(cycle.qualifiedAt, 'Chưa đạt')}
          </dd>
        </div>
        <div className="trw-live-subcard">
          <dt className="trw-live-label">Kỳ xét duyệt kế tiếp</dt>
          <dd className="trw-live-value trw-live-value--md">
            {formatDateVn(cycle.nextReviewAt, 'Chưa lên lịch')}
          </dd>
        </div>
        <div className="trw-live-subcard">
          <dt className="trw-live-label">Ngày đóng chu kỳ</dt>
          <dd className="trw-live-value trw-live-value--md">
            {formatDateVn(cycle.closedAt, 'Chưa đóng')}
          </dd>
        </div>
      </dl>

      {cycle.result ? (
        <div className="trw-live-section-grid">
          <div className="trw-live-head">
            <h3 className="trw-live-head__title" style={{ fontSize: '1rem' }}>
              <Scale size={16} aria-hidden="true" />
              <span>Phân bổ quyết toán chu kỳ</span>
            </h3>
            <span className="trw-live-rate-badge">
              Tỷ lệ xét thưởng: <strong>{formatRatePercent(cycle.result.rateBps)}</strong>
            </span>
          </div>

          <dl className="trw-live-metrics trw-live-metrics--4">
            <div className="trw-live-subcard">
              <dt className="trw-live-label">Phí nền tảng thực thu (F)</dt>
              <dd className="trw-mono trw-live-value">
                {financialHundredths(cycle.result.feeHundredths)}
              </dd>
            </div>
            <div className="trw-live-subcard">
              <dt className="trw-live-label">Thưởng gia sư (T)</dt>
              <dd className="trw-mono trw-live-value">
                {financialHundredths(cycle.result.rewardHundredths)}
              </dd>
            </div>
            <div className="trw-live-subcard">
              <dt className="trw-live-label">Đóng góp thiện nguyện chu kỳ (D)</dt>
              <dd className="trw-mono trw-live-value">
                {financialHundredths(cycle.result.donationHundredths)}
              </dd>
            </div>
            <div className="trw-live-subcard">
              <dt className="trw-live-label">Nền tảng giữ lại (P)</dt>
              <dd className="trw-mono trw-live-value">
                {financialHundredths(cycle.result.retainedHundredths)}
              </dd>
            </div>
          </dl>

          {balance && (
            <div
              className={`trw-live-subcard trw-live-balance ${balance.balanced ? 'is-balanced' : 'is-mismatch'}`}
              data-balance-matched={balance.balanced ? 'true' : 'false'}
            >
              <span className="trw-live-balance__status">
                {balance.balanced ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={16} aria-hidden="true" />
                )}
                <span>
                  {balance.balanced
                    ? 'Đối soát T + D + P khớp phí nền tảng thực thu F'
                    : 'Chênh lệch đối soát giữa T + D + P và phí nền tảng thực thu F'}
                </span>
              </span>
              <span className="trw-mono trw-live-balance__formula">
                T + D + P = {financialHundredths(balance.totalString)} · F = {financialHundredths(balance.feeString)}
                {!balance.balanced ? ` · Chênh lệch: ${formatSignedHundredths(balance.diffString)}` : ''}
              </span>
            </div>
          )}
        </div>
      ) : (
        <p className="trw-live-muted">
          Chu kỳ này chưa có kết quả quyết toán tài chính.
        </p>
      )}

      {cycle.reconciliation && (
        <div className="trw-live-subcard trw-live-section-grid">
          <h3 className="trw-live-head__title" style={{ fontSize: '0.96rem' }}>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Kết quả đối soát</span>
          </h3>
          <dl className="trw-live-meta">
            <div>
              <dt className="trw-live-label">Hướng xử lý</dt>
              <dd className="trw-live-value trw-live-value--md">
                {formatReconciliationResolution(cycle.reconciliation.resolution)}
              </dd>
            </div>
            <div>
              <dt className="trw-live-label">Giá trị ròng sau đối soát</dt>
              <dd className="trw-mono trw-live-value trw-live-value--md">
                {formatSignedHundredths(cycle.reconciliation.netHundredths)}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

function isFiniteCount(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function formatWeeksCount(value) {
  return isFiniteCount(value) ? `${value.toLocaleString('vi-VN')} tuần` : 'Chưa có dữ liệu';
}

function formatDateVn(iso, emptyLabel = 'Chưa xác định') {
  if (!iso) return emptyLabel;
  const raw = String(iso).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleDateString('vi-VN') : String(iso);
}

function formatStatusLabel(status) {
  if (!status || typeof status !== 'string') return 'Chưa xác định';
  const key = status.trim().toLowerCase();
  return STATUS_LABELS[key] || 'Đang cập nhật trạng thái';
}

function formatStatusReason(reason) {
  if (!reason || typeof reason !== 'string') return '';
  const trimmed = reason.trim();
  if (!trimmed) return '';
  const key = trimmed.toLowerCase();
  return STATUS_REASON_LABELS[key] || 'Thông tin đang được xem xét.';
}

function formatReconciliationResolution(resolution) {
  if (!resolution || typeof resolution !== 'string') return 'Chưa xác định';
  const key = resolution.trim().toLowerCase();
  return RECONCILIATION_LABELS[key] || 'Đang cập nhật kết quả';
}

function formatReviewSchedule(schedule) {
  if (!schedule) return 'Theo lịch xét duyệt của hệ thống';
  if (typeof schedule === 'string') {
    const trimmed = schedule.trim();
    if (!trimmed) return 'Theo lịch xét duyệt của hệ thống';
    return SCHEDULE_LABELS[trimmed.toLowerCase()] || trimmed;
  }
  if (Array.isArray(schedule)) {
    const parts = schedule.map((item) => formatReviewSchedule(item)).filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : 'Theo lịch xét duyệt của hệ thống';
  }
  if (typeof schedule === 'object') {
    if (typeof schedule.label === 'string' && schedule.label.trim()) return schedule.label.trim();
    if (typeof schedule.description === 'string' && schedule.description.trim()) return schedule.description.trim();
    const parts = [];
    if (typeof schedule.cadence === 'string' && schedule.cadence.trim()) {
      parts.push(SCHEDULE_LABELS[schedule.cadence.trim().toLowerCase()] || schedule.cadence.trim());
    }
    if (schedule.nextReviewAt) {
      parts.push(`Kỳ kế tiếp: ${formatDateVn(schedule.nextReviewAt)}`);
    }
    if (parts.length > 0) return parts.join(' · ');
  }
  return 'Theo lịch xét duyệt của hệ thống';
}

function formatSignedHundredths(value) {
  if (typeof value !== 'string' || !SIGNED_DIGIT_STRING_RE.test(value)) return 'Chưa có dữ liệu';
  if (value.startsWith('-')) {
    return `-${financialHundredths(value.slice(1))}`;
  }
  return financialHundredths(value);
}

function formatRatePercent(rateBps) {
  if (rateBps == null || rateBps === '') return 'Chưa xác định';
  const raw = String(rateBps).trim();
  if (!DIGIT_STRING_RE.test(raw)) return 'Chưa xác định';
  const bps = BigInt(raw);
  const whole = bps / 100n;
  const frac = (bps % 100n).toString().padStart(2, '0');
  return `${whole.toLocaleString('vi-VN')},${frac}%`;
}

function computeBalanceCheck(result) {
  if (!result || typeof result !== 'object') return null;
  const { feeHundredths, rewardHundredths, donationHundredths, retainedHundredths } = result;
  if (
    typeof feeHundredths !== 'string' ||
    typeof rewardHundredths !== 'string' ||
    typeof donationHundredths !== 'string' ||
    typeof retainedHundredths !== 'string' ||
    !DIGIT_STRING_RE.test(feeHundredths) ||
    !DIGIT_STRING_RE.test(rewardHundredths) ||
    !DIGIT_STRING_RE.test(donationHundredths) ||
    !DIGIT_STRING_RE.test(retainedHundredths)
  ) {
    return null;
  }

  const fee = BigInt(feeHundredths);
  const reward = BigInt(rewardHundredths);
  const donation = BigInt(donationHundredths);
  const retained = BigInt(retainedHundredths);
  const totalDistributed = reward + donation + retained;
  const diff = totalDistributed - fee;

  return {
    feeString: fee.toString(),
    totalString: totalDistributed.toString(),
    balanced: diff === 0n,
    diffString: diff.toString(),
  };
}

function buildErrorMessage(res, fallback) {
  if (res?.status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (res?.status === 403) return 'Tài khoản hiện tại không có quyền xem dữ liệu xét thưởng này.';
  if (res?.status === 404) return 'Không tìm thấy dữ liệu xét thưởng tương ứng.';
  return res?.error || fallback;
}

export default function TutorRewardsLive({ accountKey = '' }) {
  const [statusData, setStatusData] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState(null);

  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [cycleDetail, setCycleDetail] = useState(null);
  const [cycleLoading, setCycleLoading] = useState(false);
  const [cycleError, setCycleError] = useState(null);

  const activeAccountRef = useRef(accountKey);
  const statusSeqRef = useRef(0);
  const cycleSeqRef = useRef(0);

  const loadStatus = useCallback(async (expectedAccount) => {
    const seq = ++statusSeqRef.current;
    setStatusLoading(true);
    setStatusError(null);

    const res = await apiClient('/api/tutor/rewards');
    if (seq !== statusSeqRef.current || activeAccountRef.current !== expectedAccount) return;

    if (!res.ok) {
      setStatusData(null);
      setStatusError({
        message: buildErrorMessage(res, 'Chưa thể tải dữ liệu xét thưởng từ máy chủ.'),
        requestId: res.requestId || '',
      });
      setStatusLoading(false);
      return;
    }

    if (!res.data || typeof res.data !== 'object') {
      setStatusData(null);
      setStatusError({
        message: 'Dữ liệu xét thưởng trả về không hợp lệ.',
        requestId: res.requestId || '',
      });
      setStatusLoading(false);
      return;
    }

    setStatusData(res.data);
    setStatusError(null);
    setStatusLoading(false);
  }, []);

  const loadCycleDetail = useCallback(async (cycleId) => {
    if (!cycleId) return;
    const expectedAccount = activeAccountRef.current;
    const seq = ++cycleSeqRef.current;

    setSelectedCycleId(cycleId);
    setCycleDetail(null);
    setCycleError(null);
    setCycleLoading(true);

    const res = await apiClient(`/api/tutor/rewards/cycles/${encodeURIComponent(cycleId)}`);
    if (seq !== cycleSeqRef.current || activeAccountRef.current !== expectedAccount) return;

    if (!res.ok) {
      setCycleDetail(null);
      setCycleError({
        message: buildErrorMessage(res, 'Chưa thể tải chi tiết chu kỳ xét thưởng.'),
        requestId: res.requestId || '',
      });
      setCycleLoading(false);
      return;
    }

    const detail = res.data?.cycle && typeof res.data.cycle === 'object' ? res.data.cycle : res.data;
    if (!detail || typeof detail !== 'object') {
      setCycleDetail(null);
      setCycleError({
        message: 'Dữ liệu chi tiết chu kỳ trả về không hợp lệ.',
        requestId: res.requestId || '',
      });
      setCycleLoading(false);
      return;
    }

    setCycleDetail(detail);
    setCycleError(null);
    setCycleLoading(false);
  }, []);

  useEffect(() => {
    activeAccountRef.current = accountKey;
    statusSeqRef.current += 1;
    cycleSeqRef.current += 1;

    setStatusData(null);
    setStatusError(null);
    setSelectedCycleId('');
    setCycleDetail(null);
    setCycleError(null);
    setCycleLoading(false);

    loadStatus(accountKey);

    return () => {
      statusSeqRef.current += 1;
      cycleSeqRef.current += 1;
    };
  }, [accountKey, loadStatus]);

  const requiredWeeks = isFiniteCount(statusData?.policy?.requiredQualifiedWeeks)
    ? statusData.policy.requiredQualifiedWeeks
    : null;
  const pool = statusData?.pool || null;
  const currentCycle = statusData?.cycle || null;
  const recentCycles = Array.isArray(statusData?.recentCycles) ? statusData.recentCycles : [];

  const progressWeeks = isFiniteCount(pool?.availableQualifiedWeeks)
    ? pool.availableQualifiedWeeks
    : isFiniteCount(pool?.eligibleQualifiedWeeks)
      ? pool.eligibleQualifiedWeeks
      : null;
  const progressRatio =
    progressWeeks != null && requiredWeeks != null && requiredWeeks > 0
      ? Math.max(0, Math.min(1, progressWeeks / requiredWeeks))
      : null;

  return (
    <div className="trw-page" data-tutor-account-id={statusData?.tutorAccountId || ''}>
      <header className="trw-header">
        <div className="trw-header__main">
          <span className="trw-eyebrow is-unlocked">
            <Trophy size={14} aria-hidden="true" />
            <span>Xét thưởng Gia sư của năm</span>
          </span>
          <h1>
            {requiredWeeks != null
              ? `Kỳ xét thưởng ${requiredWeeks} tuần đạt chuẩn`
              : 'Xét thưởng Gia sư của năm'}
          </h1>
          <p className="trw-subtitle">
            Theo dõi quỹ tuần dạy đạt chuẩn, trạng thái chu kỳ xét thưởng hiện tại và chi tiết quyết toán từng chu kỳ từ hệ thống.
          </p>
        </div>
        <div className="trw-header__actions">
          <Link to="/tutor/charity" className="trw-btn trw-btn--secondary">
            <Gift size={16} aria-hidden="true" />
            <span>Quỹ từ thiện</span>
          </Link>
          <Link to="/policies?tab=rewards" className="trw-btn trw-btn--secondary">
            <span>Thể lệ xét thưởng</span>
          </Link>
        </div>
      </header>

      {statusLoading && (
        <section className="trw-live-card" role="status" aria-live="polite" aria-busy="true">
          <p className="trw-live-value trw-live-value--md">
            Đang tải dữ liệu xét thưởng...
          </p>
        </section>
      )}

      {!statusLoading && statusError && (
        <section className="trw-alert trw-alert--warn trw-live-alert" role="alert">
          <div className="trw-live-alert__body">
            <span className="trw-live-alert__title">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{statusError.message}</span>
            </span>
            {statusError.requestId && (
              <span className="trw-mono trw-live-alert__reqid">
                Mã yêu cầu: {statusError.requestId}
              </span>
            )}
          </div>
          <button
            type="button"
            className="trw-btn trw-btn--secondary"
            onClick={() => loadStatus(activeAccountRef.current)}
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        </section>
      )}

      {!statusLoading && !statusError && statusData && (
        <>
          <section className="trw-live-card" aria-labelledby="trw-live-pool-heading">
            <div className="trw-live-head">
              <h2 id="trw-live-pool-heading" className="trw-live-head__title">
                Quỹ tuần dạy đạt chuẩn
              </h2>
              <span className="trw-live-schedule-note">
                <Calendar size={15} aria-hidden="true" />
                <span>Lịch xét duyệt: {formatReviewSchedule(statusData.policy?.reviewSchedule)}</span>
              </span>
            </div>

            {progressRatio != null && (
              <div className="trw-lock-progress trw-live-progress">
                <div className="trw-lock-progress__head">
                  <span>Tiến độ tuần khả dụng cho chu kỳ</span>
                  <strong>
                    {progressWeeks.toLocaleString('vi-VN')} / {requiredWeeks.toLocaleString('vi-VN')} tuần
                  </strong>
                </div>
                <div className="trw-lock-track" role="progressbar" aria-valuenow={Math.min(requiredWeeks, Math.max(0, progressWeeks))} aria-valuemin={0} aria-valuemax={requiredWeeks}>
                  <div className="trw-lock-fill" style={{ transform: `scaleX(${progressRatio})` }} />
                </div>
              </div>
            )}

            <dl className="trw-live-metrics">
              <div className="trw-live-subcard">
                <dt className="trw-live-label">Tổng tuần đạt chuẩn</dt>
                <dd className="trw-live-value">
                  {formatWeeksCount(pool?.totalQualifiedWeeks)}
                </dd>
              </div>
              <div className="trw-live-subcard">
                <dt className="trw-live-label">Tuần đủ điều kiện</dt>
                <dd className="trw-live-value">
                  {formatWeeksCount(pool?.eligibleQualifiedWeeks)}
                </dd>
              </div>
              <div className="trw-live-subcard">
                <dt className="trw-live-label">Tuần khả dụng</dt>
                <dd className="trw-live-value">
                  {formatWeeksCount(pool?.availableQualifiedWeeks)}
                </dd>
              </div>
              <div className="trw-live-subcard">
                <dt className="trw-live-label">Tuần đang giữ cho chu kỳ</dt>
                <dd className="trw-live-value">
                  {formatWeeksCount(pool?.reservedQualifiedWeeks)}
                </dd>
              </div>
              <div className="trw-live-subcard">
                <dt className="trw-live-label">Tuần đã sử dụng</dt>
                <dd className="trw-live-value">
                  {formatWeeksCount(pool?.consumedQualifiedWeeks)}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-label="Chu kỳ xét thưởng gần nhất">
            {currentCycle ? (
              <CycleDetailsView cycle={currentCycle} heading="Chu kỳ xét thưởng gần nhất" />
            ) : (
              <div className="trw-live-card">
                <h2 className="trw-live-head__title">Chu kỳ xét thưởng gần nhất</h2>
                <p className="trw-live-muted">
                  Chưa có chu kỳ xét thưởng nào cho tài khoản của bạn.
                </p>
              </div>
            )}
          </section>

          <section className="trw-live-card" aria-labelledby="trw-live-history-heading">
            <div className="trw-live-head">
              <h2 id="trw-live-history-heading" className="trw-live-head__title">
                <History size={18} aria-hidden="true" />
                <span>Lịch sử các chu kỳ xét thưởng</span>
              </h2>
              <span className="trw-live-schedule-note">
                {recentCycles.length} chu kỳ gần đây
              </span>
            </div>

            {recentCycles.length === 0 ? (
              <p className="trw-live-muted">
                Chưa có lịch sử chu kỳ xét thưởng nào được ghi nhận.
              </p>
            ) : (
              <div className="trw-live-cycles-list">
                {recentCycles.map((item) => {
                  const isSelected = selectedCycleId === item.cycleId;
                  return (
                    <div
                      key={item.cycleId}
                      className={`trw-live-subcard trw-live-cycle-row${isSelected ? ' is-selected' : ''}`}
                    >
                      <div className="trw-live-cycle-row__info">
                        <div className="trw-live-cycle-row__top">
                          <strong className="trw-mono trw-live-cycle-row__id">
                            {item.cycleId}
                          </strong>
                          <span className={`trw-rank-pill trw-rank-pill--compact ${statusPillToneClass(item.status)}`}>
                            {formatStatusLabel(item.status)}
                          </span>
                        </div>
                        <span className="trw-live-cycle-row__dates">
                          Đạt điều kiện: {formatDateVn(item.qualifiedAt, 'Chưa đạt')} · Đóng chu kỳ: {formatDateVn(item.closedAt, 'Chưa đóng')}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="trw-btn trw-btn--secondary"
                        aria-pressed={isSelected}
                        onClick={() => loadCycleDetail(item.cycleId)}
                      >
                        Xem chi tiết
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedCycleId && cycleLoading && (
              <div className="trw-live-subcard" role="status" aria-live="polite" aria-busy="true">
                <span className="trw-live-value trw-live-value--md">
                  Đang tải chi tiết chu kỳ {selectedCycleId}...
                </span>
              </div>
            )}

            {selectedCycleId && !cycleLoading && cycleError && (
              <div className="trw-alert trw-alert--warn trw-live-alert" role="alert">
                <div className="trw-live-alert__body">
                  <span className="trw-live-alert__title">
                    <AlertTriangle size={18} aria-hidden="true" />
                    <span>{cycleError.message}</span>
                  </span>
                  {cycleError.requestId && (
                    <span className="trw-mono trw-live-alert__reqid">
                      Mã yêu cầu: {cycleError.requestId}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="trw-btn trw-btn--secondary"
                  onClick={() => loadCycleDetail(selectedCycleId)}
                >
                  <RefreshCw size={15} aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
              </div>
            )}

            {selectedCycleId && !cycleLoading && !cycleError && cycleDetail && (
              <CycleDetailsView
                cycle={cycleDetail}
                heading="Chi tiết chu kỳ đã chọn"
                onClose={() => {
                  cycleSeqRef.current += 1;
                  setSelectedCycleId('');
                  setCycleDetail(null);
                  setCycleError(null);
                }}
              />
            )}
          </section>

          <section
            className="trw-live-card trw-live-charity"
            aria-labelledby="trw-live-charity-heading"
          >
            <div className="trw-live-charity__copy">
              <h2 id="trw-live-charity-heading" className="trw-live-head__title" style={{ fontSize: '1.05rem' }}>
                <Gift size={17} aria-hidden="true" />
                <span>Quỹ từ thiện ròng (theo dõi tách biệt)</span>
              </h2>
              <p className="trw-live-muted">
                Số dư Quỹ từ thiện ròng của hệ thống được công khai riêng biệt và không đồng nhất với khoản đóng góp của từng chu kỳ xét thưởng cá nhân.
              </p>
            </div>
            <Link to="/tutor/charity" className="trw-btn trw-btn--secondary">
              <span>Xem Quỹ từ thiện ròng</span>
            </Link>
          </section>
        </>
      )}
    </div>
  );
}
