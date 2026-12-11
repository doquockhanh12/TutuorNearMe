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

const cardStyle = {
  background: 'var(--trw-surface)',
  border: '1px solid var(--trw-border)',
  borderRadius: '20px',
  padding: '20px',
  display: 'grid',
  gap: '16px',
};

const subCardStyle = {
  background: 'var(--trw-surface-2)',
  border: '1px solid var(--trw-border)',
  borderRadius: '14px',
  padding: '14px 16px',
  display: 'grid',
  gap: '4px',
};

const metricsGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
  gap: '12px',
};

const metaListStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
  gap: '12px',
  margin: 0,
};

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

function statusPillTone(status) {
  const key = String(status || '').toLowerCase();
  if (['paid', 'disbursed', 'settled', 'completed', 'approved', 'eligible', 'qualified'].includes(key)) {
    return {
      background: 'var(--trw-gold-bg)',
      color: 'var(--trw-gold-ink)',
      borderColor: 'var(--trw-gold-border)',
    };
  }
  if (['blocked', 'reconciliation_required', 'reconciling', 'locked', 'failed', 'rejected'].includes(key)) {
    return {
      background: 'rgba(245, 158, 11, 0.14)',
      color: 'var(--trw-ink)',
      borderColor: 'rgba(245, 158, 11, 0.42)',
    };
  }
  return {
    background: 'var(--trw-surface-3)',
    color: 'var(--trw-ink)',
    borderColor: 'var(--trw-border)',
  };
}

function CycleDetailsView({ cycle, heading, onClose }) {
  const balance = computeBalanceCheck(cycle.result);
  const reasonText = formatStatusReason(cycle.statusReason);
  const pillStyle = statusPillTone(cycle.status);

  return (
    <div style={cardStyle} data-cycle-id={cycle.cycleId || ''}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
        <div style={{ display: 'grid', gap: '4px' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--trw-ink)' }}>{heading}</h2>
          {cycle.cycleId && (
            <span className="trw-mono" style={{ fontSize: '0.84rem', color: 'var(--trw-ink-muted)' }}>
              Mã chu kỳ: {cycle.cycleId}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
          <span
            className="trw-rank-pill"
            style={pillStyle}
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
        <div style={{ ...subCardStyle, padding: '12px 14px' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--trw-ink-muted)' }}>Ghi chú trạng thái</span>
          <span style={{ fontSize: '0.92rem', color: 'var(--trw-ink)' }}>{reasonText}</span>
        </div>
      )}

      <dl style={metaListStyle}>
        <div style={subCardStyle}>
          <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Ngày đạt điều kiện</dt>
          <dd style={{ margin: 0, fontWeight: 700, color: 'var(--trw-ink)' }}>
            {formatDateVn(cycle.qualifiedAt, 'Chưa đạt')}
          </dd>
        </div>
        <div style={subCardStyle}>
          <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Kỳ xét duyệt kế tiếp</dt>
          <dd style={{ margin: 0, fontWeight: 700, color: 'var(--trw-ink)' }}>
            {formatDateVn(cycle.nextReviewAt, 'Chưa lên lịch')}
          </dd>
        </div>
        <div style={subCardStyle}>
          <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Ngày đóng chu kỳ</dt>
          <dd style={{ margin: 0, fontWeight: 700, color: 'var(--trw-ink)' }}>
            {formatDateVn(cycle.closedAt, 'Chưa đóng')}
          </dd>
        </div>
      </dl>

      {cycle.result ? (
        <div style={{ display: 'grid', gap: '12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--trw-ink)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Scale size={16} aria-hidden="true" />
              <span>Phân bổ quyết toán chu kỳ</span>
            </h3>
            <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--trw-ink-muted)' }}>
              Tỷ lệ xét thưởng: <strong style={{ color: 'var(--trw-ink)' }}>{formatRatePercent(cycle.result.rateBps)}</strong>
            </span>
          </div>

          <dl style={metricsGridStyle}>
            <div style={subCardStyle}>
              <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Phí nền tảng thực thu (F)</dt>
              <dd className="trw-mono" style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                {financialHundredths(cycle.result.feeHundredths)}
              </dd>
            </div>
            <div style={subCardStyle}>
              <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Thưởng gia sư (T)</dt>
              <dd className="trw-mono" style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                {financialHundredths(cycle.result.rewardHundredths)}
              </dd>
            </div>
            <div style={subCardStyle}>
              <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Đóng góp thiện nguyện chu kỳ (D)</dt>
              <dd className="trw-mono" style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                {financialHundredths(cycle.result.donationHundredths)}
              </dd>
            </div>
            <div style={subCardStyle}>
              <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Nền tảng giữ lại (P)</dt>
              <dd className="trw-mono" style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                {financialHundredths(cycle.result.retainedHundredths)}
              </dd>
            </div>
          </dl>

          {balance && (
            <div
              style={{
                ...subCardStyle,
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
                borderColor: balance.balanced ? 'rgba(16, 185, 129, 0.38)' : 'rgba(245, 158, 11, 0.5)',
              }}
              data-balance-matched={balance.balanced ? 'true' : 'false'}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.9rem', fontWeight: 700, color: 'var(--trw-ink)' }}>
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
              <span className="trw-mono" style={{ fontSize: '0.86rem', color: 'var(--trw-ink-muted)' }}>
                T + D + P = {financialHundredths(balance.totalString)} · F = {financialHundredths(balance.feeString)}
                {!balance.balanced ? ` · Chênh lệch: ${formatSignedHundredths(balance.diffString)}` : ''}
              </span>
            </div>
          )}
        </div>
      ) : (
        <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--trw-ink-muted)' }}>
          Chu kỳ này chưa có kết quả quyết toán tài chính.
        </p>
      )}

      {cycle.reconciliation && (
        <div style={{ ...subCardStyle, gap: '8px' }}>
          <h3 style={{ margin: 0, fontSize: '0.96rem', color: 'var(--trw-ink)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Kết quả đối soát</span>
          </h3>
          <dl style={metaListStyle}>
            <div>
              <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Hướng xử lý</dt>
              <dd style={{ margin: 0, fontWeight: 700, color: 'var(--trw-ink)' }}>
                {formatReconciliationResolution(cycle.reconciliation.resolution)}
              </dd>
            </div>
            <div>
              <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Giá trị ròng sau đối soát</dt>
              <dd className="trw-mono" style={{ margin: 0, fontWeight: 700, color: 'var(--trw-ink)' }}>
                {formatSignedHundredths(cycle.reconciliation.netHundredths)}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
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
        <section style={cardStyle} role="status" aria-live="polite" aria-busy="true">
          <p style={{ margin: 0, fontWeight: 600, color: 'var(--trw-ink)' }}>
            Đang tải dữ liệu xét thưởng...
          </p>
        </section>
      )}

      {!statusLoading && statusError && (
        <section className="trw-alert trw-alert--warn" role="alert" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'grid', gap: '4px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{statusError.message}</span>
            </span>
            {statusError.requestId && (
              <span className="trw-mono" style={{ fontSize: '0.82rem', color: 'var(--trw-ink-muted)' }}>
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
          <section style={cardStyle} aria-labelledby="trw-live-pool-heading">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <h2 id="trw-live-pool-heading" style={{ margin: 0, fontSize: '1.15rem', color: 'var(--trw-ink)' }}>
                Quỹ tuần dạy đạt chuẩn
              </h2>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', color: 'var(--trw-ink-muted)' }}>
                <Calendar size={15} aria-hidden="true" />
                <span>Lịch xét duyệt: {formatReviewSchedule(statusData.policy?.reviewSchedule)}</span>
              </span>
            </div>

            {progressRatio != null && (
              <div className="trw-lock-progress" style={{ width: '100%' }}>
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

            <dl style={metricsGridStyle}>
              <div style={subCardStyle}>
                <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Tổng tuần đạt chuẩn</dt>
                <dd style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                  {formatWeeksCount(pool?.totalQualifiedWeeks)}
                </dd>
              </div>
              <div style={subCardStyle}>
                <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Tuần đủ điều kiện</dt>
                <dd style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                  {formatWeeksCount(pool?.eligibleQualifiedWeeks)}
                </dd>
              </div>
              <div style={subCardStyle}>
                <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Tuần khả dụng</dt>
                <dd style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                  {formatWeeksCount(pool?.availableQualifiedWeeks)}
                </dd>
              </div>
              <div style={subCardStyle}>
                <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Tuần đang giữ cho chu kỳ</dt>
                <dd style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                  {formatWeeksCount(pool?.reservedQualifiedWeeks)}
                </dd>
              </div>
              <div style={subCardStyle}>
                <dt style={{ fontSize: '0.8rem', color: 'var(--trw-ink-muted)' }}>Tuần đã sử dụng</dt>
                <dd style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: 'var(--trw-ink)' }}>
                  {formatWeeksCount(pool?.consumedQualifiedWeeks)}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-label="Chu kỳ xét thưởng gần nhất">
            {currentCycle ? (
              <CycleDetailsView cycle={currentCycle} heading="Chu kỳ xét thưởng gần nhất" />
            ) : (
              <div style={cardStyle}>
                <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--trw-ink)' }}>Chu kỳ xét thưởng gần nhất</h2>
                <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--trw-ink-muted)' }}>
                  Chưa có chu kỳ xét thưởng nào cho tài khoản của bạn.
                </p>
              </div>
            )}
          </section>

          <section style={cardStyle} aria-labelledby="trw-live-history-heading">
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <h2 id="trw-live-history-heading" style={{ margin: 0, fontSize: '1.15rem', color: 'var(--trw-ink)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <History size={18} aria-hidden="true" />
                <span>Lịch sử các chu kỳ xét thưởng</span>
              </h2>
              <span style={{ fontSize: '0.86rem', color: 'var(--trw-ink-muted)' }}>
                {recentCycles.length} chu kỳ gần đây
              </span>
            </div>

            {recentCycles.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--trw-ink-muted)' }}>
                Chưa có lịch sử chu kỳ xét thưởng nào được ghi nhận.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '10px' }}>
                {recentCycles.map((item) => {
                  const isSelected = selectedCycleId === item.cycleId;
                  return (
                    <div
                      key={item.cycleId}
                      style={{
                        ...subCardStyle,
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '12px',
                        borderColor: isSelected ? 'var(--brand-primary, #d83d2e)' : 'var(--trw-border)',
                      }}
                    >
                      <div style={{ display: 'grid', gap: '4px' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                          <strong className="trw-mono" style={{ fontSize: '0.92rem', color: 'var(--trw-ink)' }}>
                            {item.cycleId}
                          </strong>
                          <span className="trw-rank-pill" style={{ ...statusPillTone(item.status), padding: '4px 10px', fontSize: '0.78rem' }}>
                            {formatStatusLabel(item.status)}
                          </span>
                        </div>
                        <span style={{ fontSize: '0.84rem', color: 'var(--trw-ink-muted)' }}>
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
              <div style={subCardStyle} role="status" aria-live="polite" aria-busy="true">
                <span style={{ fontWeight: 600, color: 'var(--trw-ink)' }}>
                  Đang tải chi tiết chu kỳ {selectedCycleId}...
                </span>
              </div>
            )}

            {selectedCycleId && !cycleLoading && cycleError && (
              <div className="trw-alert trw-alert--warn" role="alert" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div style={{ display: 'grid', gap: '4px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <AlertTriangle size={18} aria-hidden="true" />
                    <span>{cycleError.message}</span>
                  </span>
                  {cycleError.requestId && (
                    <span className="trw-mono" style={{ fontSize: '0.82rem', color: 'var(--trw-ink-muted)' }}>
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
            style={{
              ...cardStyle,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '14px',
            }}
            aria-labelledby="trw-live-charity-heading"
          >
            <div style={{ display: 'grid', gap: '4px', maxWidth: '680px' }}>
              <h2 id="trw-live-charity-heading" style={{ margin: 0, fontSize: '1.05rem', color: 'var(--trw-ink)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <Gift size={17} aria-hidden="true" />
                <span>Quỹ từ thiện ròng (theo dõi tách biệt)</span>
              </h2>
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--trw-ink-muted)' }}>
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
