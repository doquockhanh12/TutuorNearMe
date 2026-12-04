import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Flame,
  Gauge,
  Gift,
  History,
  Lock,
  Radio,
  Receipt,
  ShieldCheck,
  Sparkles,
  Thermometer,
  Trophy,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { TutorShell } from './TutorPages.jsx';
import useDemoAuth from '../auth/DemoAuthContext.jsx';
import useDemoDomain from '../domain/DemoDomainContext.jsx';
import useDialogFocus from '../../hooks/useDialogFocus.js';
import { isApiMode } from '../../api/mode.js';
import { fetchTutorEvaluation } from '../../api/tutorEvaluation.js';
import {
  CELEBRATION_THANK_YOU_MESSAGE,
  CHARITY_FUND_NAME,
  LOCKED_REWARD_MESSAGE,
  RANK_PROGRESSION_STEPS,
  REQUIRED_QUALIFIED_WEEKS,
  REWARD_CAP_MINOR,
  computeRewardPoolSummary,
  formatBpsPercent,
  getTutorRewardPool,
} from './tutorRewardsModel.js';
import './tutor-stitch.css';
import './tutor-rewards.css';

const moneyFmt = (value) => `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(value) || 0))} đ`;

const formatDateVn = (iso) => {
  if (!iso) return 'Chưa xác định';
  const raw = String(iso).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? new Date(parsed).toLocaleDateString('vi-VN') : String(iso);
};

function FactoryBackdropSvg() {
  return (
    <svg
      viewBox="0 0 1200 540"
      preserveAspectRatio="xMidYMid slice"
      className="trw-factory-svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="trwSkyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.14" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
        </linearGradient>
      </defs>

      <g className="trw-factory-skyline">
        <rect x="70" y="70" width="250" height="280" rx="6" fill="url(#trwSkyGrad)" />
        <rect x="440" y="70" width="320" height="280" rx="6" fill="url(#trwSkyGrad)" />
        <rect x="860" y="70" width="270" height="280" rx="6" fill="url(#trwSkyGrad)" />
        <path d="M115 350 Q145 245 140 165 L210 165 Q205 245 235 350 Z" fill="currentColor" opacity="0.16" />
        <path d="M235 350 Q258 265 254 200 L304 200 Q300 265 320 350 Z" fill="currentColor" opacity="0.12" />
        <path d="M895 350 Q925 235 918 150 L995 150 Q988 235 1018 350 Z" fill="currentColor" opacity="0.16" />
        <path d="M1018 350 Q1040 260 1035 190 L1095 190 Q1090 260 1112 350 Z" fill="currentColor" opacity="0.12" />
        <g stroke="currentColor" strokeOpacity="0.18" strokeWidth="2">
          <line x1="150" y1="70" x2="150" y2="350" />
          <line x1="240" y1="70" x2="240" y2="350" />
          <line x1="70" y1="165" x2="320" y2="165" />
          <line x1="70" y1="260" x2="320" y2="260" />
          <line x1="545" y1="70" x2="545" y2="350" />
          <line x1="655" y1="70" x2="655" y2="350" />
          <line x1="440" y1="165" x2="760" y2="165" />
          <line x1="440" y1="260" x2="760" y2="260" />
          <line x1="950" y1="70" x2="950" y2="350" />
          <line x1="1040" y1="70" x2="1040" y2="350" />
          <line x1="860" y1="165" x2="1130" y2="165" />
          <line x1="860" y1="260" x2="1130" y2="260" />
        </g>
      </g>

      <g className="trw-factory-trusses" stroke="currentColor" fill="none">
        <rect x="0" y="18" width="1200" height="16" fill="currentColor" fillOpacity="0.18" stroke="none" />
        <path
          d="M0 54 L1200 54 M0 18 L55 54 L110 18 L165 54 L220 18 L275 54 L330 18 L385 54 L440 18 L495 54 L550 18 L605 54 L660 18 L715 54 L770 18 L825 54 L880 18 L935 54 L990 18 L1045 54 L1100 18 L1155 54 L1200 18"
          strokeWidth="2.5"
          strokeOpacity="0.22"
        />
        <path d="M0 92 L410 92 L410 128" strokeWidth="10" strokeOpacity="0.16" />
        <path d="M1200 108 L790 108 L790 144" strokeWidth="10" strokeOpacity="0.16" />
        <path d="M0 138 L220 138" strokeWidth="5" strokeOpacity="0.14" />
        <path d="M980 148 L1200 148" strokeWidth="5" strokeOpacity="0.14" />
      </g>

      <g fill="currentColor" fillOpacity="0.15">
        <rect x="26" y="34" width="32" height="506" />
        <rect x="358" y="34" width="28" height="506" />
        <rect x="814" y="34" width="28" height="506" />
        <rect x="1142" y="34" width="32" height="506" />
      </g>

      <g stroke="currentColor" strokeOpacity="0.24" strokeWidth="2.5">
        <rect x="0" y="368" width="1200" height="10" fill="currentColor" fillOpacity="0.2" stroke="none" />
        <line x1="0" y1="334" x2="1200" y2="334" />
        <line x1="0" y1="351" x2="1200" y2="351" strokeWidth="1.5" />
        <line x1="90" y1="334" x2="90" y2="368" />
        <line x1="180" y1="334" x2="180" y2="368" />
        <line x1="270" y1="334" x2="270" y2="368" />
        <line x1="910" y1="334" x2="910" y2="368" />
        <line x1="1000" y1="334" x2="1000" y2="368" />
        <line x1="1090" y1="334" x2="1090" y2="368" />
      </g>

      <g fill="currentColor" fillOpacity="0.11">
        <rect x="78" y="392" width="94" height="148" rx="8" />
        <circle cx="125" cy="436" r="20" />
        <rect x="1028" y="392" width="94" height="148" rx="8" />
        <circle cx="1075" cy="436" r="20" />
      </g>
    </svg>
  );
}

function WarningBeacon({ position = 'left', boiling = false }) {
  return (
    <div
      className={`trw-beacon trw-beacon--${position} ${boiling ? 'is-alarm' : 'is-safe'}`}
      aria-hidden="true"
    >
      <span className="trw-beacon__sweep" />
      <span className="trw-beacon__dome" />
      <span className="trw-beacon__base" />
    </div>
  );
}

function RewardCelebrationDialog({ receipt, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const titleId = useId();
  const descId = useId();

  return createPortal(
    <div
      className="trw-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="trw-modal-card"
        data-testid="reward-celebration-dialog"
      >
        <div className="trw-modal-glow" aria-hidden="true" />
        <div className="trw-modal-head">
          <div className="trw-modal-emblem" aria-hidden="true">
            <Trophy size={28} />
          </div>
          <div className="trw-modal-title-group">
            <span className="trw-modal-kicker">ĐỐI SOÁT KỲ XÉT THƯỞNG HOÀN TẤT · KHEN THƯỞNG GIA SƯ</span>
            <h2 id={titleId}>Phần thưởng 1 năm cống hiến đã được đối soát</h2>
          </div>
          <button
            type="button"
            className="trw-modal-close"
            aria-label="Đóng thông báo nhận thưởng"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <blockquote id={descId} className="trw-modal-message">
          {CELEBRATION_THANK_YOU_MESSAGE}
        </blockquote>

        <dl className="trw-modal-metrics trw-modal-metrics--v2">
          <div className="trw-modal-metric trw-modal-metric--highlight">
            <dt>Thưởng trước thuế (T)</dt>
            <dd>
              {receipt.zeroReconciliation ? '0 đ (Đối soát 0đ)' : `+${moneyFmt(receipt.rewardAmountMinor)}`}
            </dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Tỷ lệ thưởng (R)</dt>
            <dd>{formatBpsPercent(receipt.rewardRateBps)}</dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Phí nền tảng cơ sở (F)</dt>
            <dd>{moneyFmt(receipt.eligiblePlatformFeeMinor)}</dd>
          </div>
          <div className="trw-modal-metric trw-modal-metric--charity">
            <dt>Quỹ Trẻ Em Nghèo (D)</dt>
            <dd>
              {receipt.charityContributionMinor > 0
                ? `+${moneyFmt(receipt.charityContributionMinor)}`
                : '0 đ (R ≥ 50%)'}
            </dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Nền tảng giữ lại (P)</dt>
            <dd>{moneyFmt(receipt.platformRetainedMinor)}</dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Mã biên nhận / Draw</dt>
            <dd className="trw-mono">{receipt.receiptId || receipt.drawRecord?.drawId || 'ZERO-RECON'}</dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Chu kỳ đã tiêu thụ</dt>
            <dd>{receipt.consumedWeeks} tuần</dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Bảo lưu còn lại</dt>
            <dd>{receipt.remainingWeeks} tuần</dd>
          </div>
        </dl>

        <p className="trw-modal-note">
          <strong>{receipt.drawRecord?.tierLabel || 'Kỳ xét thưởng 48 tuần (12 kỳ) được hệ thống xác lập tỷ lệ một lần theo chu kỳ'}.</strong>{' '}
          {receipt.charityContributionMinor > 0
            ? `Khoản D = ${moneyFmt(receipt.charityContributionMinor)} đã được trích hoàn toàn từ doanh thu phí nền tảng vào ${CHARITY_FUND_NAME} (không khấu trừ từ thưởng Tutor).`
            : 'Vì R ≥ 50%, TutorNearMe tự tài trợ phần thưởng vượt 50% từ doanh thu nền tảng và không trích từ Quỹ Trẻ Em.'}{' '}
          Cân đối: T + D + P = {moneyFmt(receipt.eligiblePlatformFeeMinor)}.
        </p>

        <div className="trw-modal-actions">
          <Link to="/tutor/wallet" className="trw-btn trw-btn--secondary" onClick={onClose}>
            <Wallet size={16} />
            <span>Xem ví thu nhập</span>
          </Link>
          <Link to="/tutor/charity" className="trw-btn trw-btn--secondary" onClick={onClose}>
            <Gift size={16} />
            <span>Xem Hộp Quà Quỹ Từ Thiện</span>
          </Link>
          <button type="button" className="trw-btn trw-btn--primary" onClick={onClose}>
            <CheckCircle2 size={16} />
            <span>Đóng</span>
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

function PendingReconciliationDialog({ info, onClose }) {
  const dialogRef = useDialogFocus(onClose);
  const titleId = useId();
  const descId = useId();

  return createPortal(
    <div
      className="trw-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="trw-modal-card"
        data-testid="pending-receipt-dialog"
      >
        <div className="trw-modal-head">
          <div className="trw-modal-emblem" aria-hidden="true">
            <Receipt size={26} />
          </div>
          <div className="trw-modal-title-group">
            <span className="trw-modal-kicker">TRẠNG THÁI XÉT THƯỞNG ĐỊNH KỲ</span>
            <h2 id={titleId}>Biên nhận đang chờ đối soát định kỳ</h2>
          </div>
          <button
            type="button"
            className="trw-modal-close"
            aria-label="Đóng hộp thoại trạng thái biên nhận"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <p id={descId} className="trw-modal-note">
          Biên nhận chỉ hiển thị sau khi hệ thống hoàn tất đối soát định kỳ. Việc xem không làm thay đổi số tuần hay quay tỷ lệ ngẫu nhiên.
        </p>

        <dl className="trw-modal-metrics trw-modal-metrics--v2">
          <div className="trw-modal-metric trw-modal-metric--highlight">
            <dt>Trạng thái chu kỳ</dt>
            <dd>Đang chờ đối soát chu kỳ (chưa chốt biên nhận)</dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Số tuần bảo lưu</dt>
            <dd>
              {info.qualifiedWeeks} tuần tích luỹ được bảo lưu nguyên vẹn (chưa tiêu thụ {info.requiredWeeks} tuần)
            </dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Phí nền tảng đủ điều kiện F</dt>
            <dd>{moneyFmt(info.eligiblePlatformFeeMinor)}</dd>
          </div>
          <div className="trw-modal-metric">
            <dt>Kỳ đối soát dự kiến</dt>
            <dd>{formatDateVn(info.nextReviewDate)}</dd>
          </div>
        </dl>

        <div className="trw-modal-actions">
          <Link to="/policies?tab=rewards" className="trw-btn trw-btn--secondary" onClick={onClose}>
            <span>Xem thể lệ xét thưởng</span>
          </Link>
          <button type="button" className="trw-btn trw-btn--primary" onClick={onClose}>
            <CheckCircle2 size={16} />
            <span>Đóng</span>
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

function ValveHandwheelIcon() {
  return (
    <svg viewBox="0 0 120 120" className="trw-valve-svg" aria-hidden="true">
      <defs>
        <linearGradient id="trwValveRim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#991b1b" />
        </linearGradient>
        <linearGradient id="trwValveHub" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff7ed" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="46" fill="none" stroke="url(#trwValveRim)" strokeWidth="13" />
      <circle cx="60" cy="60" r="38" fill="none" stroke="rgba(120, 53, 15, 0.45)" strokeWidth="2" />
      <g stroke="url(#trwValveRim)" strokeWidth="8.5" strokeLinecap="round">
        <line x1="60" y1="15" x2="60" y2="105" />
        <line x1="15" y1="60" x2="105" y2="60" />
        <line x1="28" y1="28" x2="92" y2="92" />
        <line x1="92" y1="28" x2="28" y2="92" />
      </g>
      <circle cx="60" cy="60" r="16" fill="url(#trwValveHub)" stroke="#78350f" strokeWidth="3" />
      <circle cx="60" cy="60" r="5" fill="#451a03" />
    </svg>
  );
}

function LockedRewardsView({ summary, apiMode, apiError }) {
  const progressPct = Math.min(100, Math.round((summary.totalQualifiedWeeks / REQUIRED_QUALIFIED_WEEKS) * 100));
  const currentRankOrder = summary.rankMeta?.order ?? 0;

  return (
    <div className="trw-page">
      <header className="trw-header">
        <div className="trw-header__main">
          <span className="trw-eyebrow">
            <Lock size={14} />
            <span>Khu vực xét thưởng · Gia sư của năm</span>
          </span>
          <h1>Xét thưởng Gia sư của năm (Chu kỳ 48 tuần)</h1>
          <p className="trw-subtitle">
            Quyền lợi xét thưởng Gia sư của năm (tính trên phí nền tảng thực thu F · 95%/5% · trần 40 triệu đồng) chỉ mở cho gia sư đạt danh hiệu Gia sư của năm.
          </p>
        </div>
        <div className="trw-header__actions">
          <span className="trw-rank-pill is-locked">
            <span>Hạng hiện tại: {summary.rankMeta.label}</span>
          </span>
          <Link to="/tutor/charity" className="trw-btn trw-btn--secondary">
            <Gift size={16} />
            <span>Quỹ từ thiện</span>
          </Link>
          <Link to="/policies?tab=rewards" className="trw-btn trw-btn--secondary">
            <span>Thể lệ xét thưởng</span>
          </Link>
        </div>
      </header>

      {apiMode && apiError && (
        <div className="trw-alert trw-alert--warn" role="alert">
          <AlertTriangle size={18} />
          <span>{apiError}</span>
        </div>
      )}

      <section className="trw-lock-card" aria-labelledby="trw-locked-heading">
        <div className="trw-lock-vault-ring" aria-hidden="true">
          <div className="trw-lock-vault-core">
            <Lock size={34} />
          </div>
        </div>

        <div className="trw-lock-copy">
          <span className="trw-lock-badge">BỊ KHOÁ THEO QUY ĐỊNH DANH HIỆU</span>
          <h2 id="trw-locked-heading">{LOCKED_REWARD_MESSAGE}</h2>
          <p>
            Bạn hiện đang tích luỹ được <strong>{summary.totalQualifiedWeeks} / {REQUIRED_QUALIFIED_WEEKS} tuần</strong> đạt chuẩn
            khóa 4 tuần nguyên vẹn (còn thiếu <strong>{summary.weeksToUnlock} tuần</strong> để đạt mốc Gia sư của năm và đủ điều kiện
            tham gia kỳ xét thưởng 48 tuần trên phí nền tảng thực thu F).
          </p>
        </div>

        <div className="trw-lock-progress" aria-label={`Tiến độ thăng hạng: ${summary.totalQualifiedWeeks} trên ${REQUIRED_QUALIFIED_WEEKS} tuần`}>
          <div className="trw-lock-progress__head">
            <span>Tiến độ thăng hạng tích luỹ</span>
            <strong>
              {summary.totalQualifiedWeeks} / {REQUIRED_QUALIFIED_WEEKS} tuần ({progressPct}%)
            </strong>
          </div>
          <div className="trw-lock-track">
            <div className="trw-lock-fill" style={{ transform: `scaleX(${progressPct / 100})` }} />
          </div>
        </div>

        <ol className="trw-stepper" aria-label="Lộ trình 4 bậc danh hiệu">
          {RANK_PROGRESSION_STEPS.map((step) => {
            const reached = currentRankOrder >= step.order;
            const current = summary.rankCode === step.code;
            return (
              <li
                key={step.code}
                className={`trw-step ${reached ? 'is-reached' : ''} ${current ? 'is-current' : ''}`.trim()}
              >
                <span className="trw-step__milestone">
                  {step.requiredCumulativeWeeks === 0 ? 'Khởi điểm' : `${step.requiredCumulativeWeeks} tuần`}
                </span>
                <strong>{step.shortLabel}</strong>
                <small>
                  {step.stepWeeks > 0 ? `+${step.stepWeeks} tuần đạt chuẩn` : 'Mặc định khi gia nhập'}
                </small>
              </li>
            );
          })}
        </ol>

        <div className="trw-criteria-row" aria-label="Điều kiện 3 huy hiệu mỗi kỳ 4 tuần">
          <div className="trw-criteria-chip">
            <strong>Nền nếp &gt; 80%</strong>
            <span>Đi sớm các buổi đủ điều kiện</span>
          </div>
          <div className="trw-criteria-chip">
            <strong>Thân thiện &gt; 8,5 / 10</strong>
            <span>Rating hợp lệ (không có thì trung tính)</span>
          </div>
          <div className="trw-criteria-chip">
            <strong>Tận tụy ≥ 90%</strong>
            <span>Tài liệu chính &amp; homework đúng hạn</span>
          </div>
        </div>

        <div className="trw-lock-actions">
          <Link to="/tutor/profile" className="trw-btn trw-btn--primary">
            <Award size={16} />
            <span>Xem hồ sơ &amp; thống kê hạng</span>
          </Link>
          <Link to="/tutor/classes" className="trw-btn trw-btn--secondary">
            <span>Quản lý lớp dạy 4 tuần</span>
          </Link>
          <Link to="/policies?tab=rewards" className="trw-btn trw-btn--secondary">
            <span>Xem toàn văn Thể lệ</span>
          </Link>
        </div>
      </section>
    </div>
  );
}

export default function TutorRewardsPage() {
  const { user } = useDemoAuth();
  const domain = useDemoDomain();
  const apiMode = isApiMode();

  const [apiEval, setApiEval] = useState(null);
  const [apiError, setApiError] = useState('');
  const [celebrationReceipt, setCelebrationReceipt] = useState(null);
  const [pendingReceiptModal, setPendingReceiptModal] = useState(null);
  const [actionError, setActionError] = useState('');

  const firstApiRequestId = useMemo(() => {
    if (!apiMode) return '';
    const lesson = (domain.lessons || []).find((l) => l.requestId || l.request_id);
    return lesson?.requestId || lesson?.request_id || '';
  }, [apiMode, domain.lessons]);

  useEffect(() => {
    if (!apiMode || !firstApiRequestId) return undefined;
    let active = true;
    fetchTutorEvaluation(firstApiRequestId).then((res) => {
      if (!active) return;
      if (!res.ok) {
        setApiError(res.error || 'Chưa thể đồng bộ dữ liệu xét thưởng từ máy chủ.');
        setApiEval(null);
        return;
      }
      setApiError('');
      setApiEval(res.data);
    });
    return () => {
      active = false;
    };
  }, [apiMode, firstApiRequestId]);

  const pool = useMemo(() => {
    if (apiMode) {
      const projection = apiEval?.rankProjection;
      const annual = projection?.annualReward;
      const rankCode = projection?.currentRankCode || projection?.projectedRankCode || projection?.rankCode || 'standard';
      const qualifiedWeeks = Number(annual?.qualifiedTeachingWeeks ?? projection?.qualifiedWeeks ?? 0);
      const apiPeriods = (projection?.periods || []).map((p, idx) => ({
        id: p.id || `api-prd-${idx + 1}`,
        courseTitle: p.courseTitle || `Kỳ đánh giá #${idx + 1}`,
        learnerName: p.learnerName || 'Theo lớp hợp đồng 4 tuần',
        startDate: p.startsAt || p.startDate || '',
        endDate: p.endsAt || p.endDate || '',
        grossIncomeMinor: Number(p.grossIncomeMinor || p.eligibleIncomeMinor || 0),
        platformFeeMinor: Number(p.platformFeeMinor || 0),
        weeks: p.status === 'qualified' ? 4 : 0,
        wholeCourseCompleted: p.status === 'qualified',
        badges: p.badges || { disciplineRate: null, friendlinessScore: null, dedicationRate: null },
        status: p.status === 'qualified' ? 'qualified' : 'excluded',
        excludedReason: p.status !== 'qualified' ? p.reason || 'Chưa đạt hoặc đang chờ tổng kết kỳ 4 tuần.' : null,
      }));
      const effectivePeriods =
        apiPeriods.length > 0
          ? apiPeriods
          : qualifiedWeeks > 0
            ? Array.from({ length: Math.floor(qualifiedWeeks / 4) }, (_, idx) => ({
                id: `api-week-blk-${idx + 1}`,
                courseTitle: `Chu kỳ 4 tuần #${idx + 1}`,
                learnerName: 'Theo dữ liệu máy chủ',
                startDate: '',
                endDate: '',
                grossIncomeMinor: 0,
                platformFeeMinor: 0,
                weeks: 4,
                wholeCourseCompleted: true,
                badges: { disciplineRate: null, friendlinessScore: null, dedicationRate: null },
                status: 'qualified',
                excludedReason: null,
              }))
            : [];
      return {
        tutorId: domain.tutorId || user?.id,
        accountId: user?.id,
        policyVersion: REWARD_POLICY_VERSION,
        rankCode,
        achievedAt: projection?.achievedAt || null,
        periods: effectivePeriods,
        cycles: annual
          ? [
              {
                id: annual.cycleId || 'api-cycle-current',
                policyCode: 'tutor_of_the_year_reward',
                policyVersion: REWARD_POLICY_VERSION,
                requiredWeeks: annual.teachingWeeksRequired || REQUIRED_QUALIFIED_WEEKS,
                eligiblePlatformFeeMinor: Number(annual.eligiblePlatformFeeMinor || 0),
                rewardRateBps: annual.rateBps ?? null,
                rewardAmountMinor: annual.rewardAmountMinor ?? null,
                charityContributionMinor: annual.charityContributionMinor ?? null,
                platformRetainedMinor: annual.platformRetainedMinor ?? null,
                qualifiedAt: annual.qualifiedAt || new Date().toISOString(),
                reviewDate: annual.nextReviewAt || null,
                status: annual.status === 'eligible' ? 'eligible' : annual.status || 'blocked',
                reconciliationRequired: Boolean(annual.reconciliationRequired),
                receiptId: annual.receiptId || null,
                paidAt: annual.paidAt || null,
                consumedWeeks: annual.status === 'paid' ? REQUIRED_QUALIFIED_WEEKS : 0,
              },
            ]
          : [],
      };
    }
    return getTutorRewardPool(domain, domain.tutorId, user?.id);
  }, [apiMode, apiEval, domain, user?.id]);

  const summary = useMemo(() => computeRewardPoolSummary(pool), [pool]);

  const handleReleaseValve = () => {
    setActionError('');
    if (summary.paidCycles.length > 0) {
      const existingReceipt = summary.paidCycles[0];
      setCelebrationReceipt({
        ...existingReceipt,
        remainingWeeks: existingReceipt.remainingWeeks ?? summary.unconsumedQualifiedWeeks,
      });
      return;
    }

    setPendingReceiptModal({
      qualifiedWeeks: summary.unconsumedQualifiedWeeks,
      requiredWeeks: REQUIRED_QUALIFIED_WEEKS,
      eligiblePlatformFeeMinor: summary.activeSnapshot?.eligiblePlatformFeeMinor || 0,
      nextReviewDate: summary.nextReviewDate,
      isReconciliationBlocked: summary.isReconciliationBlocked,
    });
  };

  if (!summary.isUnlocked) {
    return (
      <TutorShell title="Xét thưởng">
        <LockedRewardsView
          summary={summary}
          apiMode={apiMode}
          apiError={apiError}
        />
      </TutorShell>
    );
  }

  const fillScale = Math.max(0.05, Math.min(1, summary.unconsumedQualifiedWeeks / REQUIRED_QUALIFIED_WEEKS));
  const isBoilingNow = summary.isBoiling;
  const eligiblePlatformFeeF = summary.activeSnapshot?.eligiblePlatformFeeMinor || 0;
  const coreTemp = isBoilingNow ? '940°C' : `${Math.round(180 + (summary.unconsumedQualifiedWeeks / REQUIRED_QUALIFIED_WEEKS) * 260)}°C`;

  return (
    <TutorShell title="Xét thưởng">
      <div className="trw-page">

        <header className="trw-header">
          <div className="trw-header__main">
            <span className="trw-eyebrow is-unlocked">
              <Trophy size={14} />
              <span>Khen thưởng Gia sư của năm · Phí nền tảng thực thu F · 95% / 5%</span>
            </span>
            <h1>Kỳ xét thưởng 48 tuần (12 kỳ)</h1>
            <p className="trw-subtitle">
              Kỳ xét thưởng 48 tuần (12 kỳ) được hệ thống xác lập tỷ lệ một lần theo chu kỳ (95%: 30,00%–49,99% · 5%: 50,00%–80,00% của F, trần 40 triệu đ). Khi đủ điều kiện, bạn có thể xem biên nhận đối soát xét thưởng chính thức.
            </p>
          </div>
          <div className="trw-header__actions">
            <span className="trw-rank-pill is-gold">
              <span>{summary.rankMeta.label}</span>
            </span>
            <Link to="/tutor/charity" className="trw-btn trw-btn--secondary">
              <Gift size={16} />
              <span>Quỹ từ thiện</span>
            </Link>
            <Link to="/tutor/wallet" className="trw-btn trw-btn--secondary">
              <Wallet size={16} />
              <span>Xem ví thu nhập</span>
            </Link>
          </div>
        </header>

        {actionError && (
          <div className="trw-alert trw-alert--warn" role="alert">
            <AlertTriangle size={18} />
            <span>{actionError}</span>
          </div>
        )}

        {summary.isReconciliationBlocked && (
          <div className="trw-alert trw-alert--warn" role="status">
            <ShieldCheck size={18} />
            <span>
              Chu kỳ đang ở trạng thái tạm giữ/chờ đối soát; hệ thống khóa bảo vệ và không trừ 48 tuần cho đến khi hoàn tất xác minh.
            </span>
          </div>
        )}

        {/* NUCLEAR POWER PLANT CONTAINMENT STAGE */}
        <section
          className={`trw-stage ${isBoilingNow ? 'is-boiling' : 'is-calm'}`}
          aria-label="Buồng lò phản ứng hạt nhân tích luỹ và van xả thưởng"
        >
          <div className="trw-factory-backdrop" aria-hidden="true">
            <FactoryBackdropSvg />
            <div className="trw-alarm-wash" />
            <div className="trw-hazard-tape trw-hazard-tape--top" />
            <div className="trw-hazard-tape trw-hazard-tape--bottom" />
          </div>

          <div className="trw-stage__header-rail">
            <div className="trw-beacon-cluster" aria-hidden="true">
              <WarningBeacon position="left" boiling={isBoilingNow} />
              <WarningBeacon position="amber" boiling={isBoilingNow} />
            </div>

            <div className="trw-stage__status-bar">
              {isBoilingNow ? (
                <>
                  <span className="trw-hazard-pill is-danger">
                    <Flame size={15} />
                    <span>ĐỦ 48 TUẦN · ĐẠT CHUẨN CHU KỲ XÉT THƯỞNG</span>
                  </span>
                  <span className="trw-hazard-pill is-amber">
                    <Zap size={15} />
                    <span>HỆ THỐNG ĐÃ MỞ BIÊN NHẬN ĐỐI SOÁT XÉT THƯỞNG</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="trw-hazard-pill is-calm">
                    <CheckCircle2 size={15} />
                    <span>LÕI PHẢN ỨNG ỔN ĐỊNH · BẢO LƯU TUẦN DƯ</span>
                  </span>
                  <span className="trw-hazard-pill is-neutral">
                    <Radio size={15} />
                    <span>Tích thêm {summary.weeksRemainingToFull} tuần nữa để tái kích hoạt quá áp 48t</span>
                  </span>
                </>
              )}
            </div>

            <div className="trw-beacon-cluster trw-beacon-cluster--right" aria-hidden="true">
              <WarningBeacon position="amber" boiling={isBoilingNow} />
              <WarningBeacon position="right" boiling={isBoilingNow} />
            </div>
          </div>

          <div className="trw-reactor-grid">
            {/* LEFT: NUCLEAR REACTOR CONTAINMENT CORE + DENSE SMOKE */}
            <div className="trw-tank-unit">
              {isBoilingNow && (
                <>
                  <div className="trw-smoke-plume trw-smoke-plume--left" aria-hidden="true">
                    <span className="trw-smoke-puff sp1" />
                    <span className="trw-smoke-puff sp2" />
                    <span className="trw-smoke-puff sp3" />
                    <span className="trw-smoke-puff sp4" />
                    <span className="trw-smoke-puff sp5" />
                    <span className="trw-smoke-puff sp6" />
                  </div>
                  <div className="trw-smoke-plume trw-smoke-plume--right" aria-hidden="true">
                    <span className="trw-smoke-puff sp1" />
                    <span className="trw-smoke-puff sp2" />
                    <span className="trw-smoke-puff sp3" />
                    <span className="trw-smoke-puff sp4" />
                    <span className="trw-smoke-puff sp5" />
                    <span className="trw-smoke-puff sp6" />
                  </div>
                  <div className="trw-side-jets" aria-hidden="true">
                    <span className="trw-side-jet j-l1" />
                    <span className="trw-side-jet j-l2" />
                    <span className="trw-side-jet j-r1" />
                    <span className="trw-side-jet j-r2" />
                  </div>
                  <div className="trw-sparks" aria-hidden="true">
                    <span className="trw-spark k1" />
                    <span className="trw-spark k2" />
                    <span className="trw-spark k3" />
                    <span className="trw-spark k4" />
                    <span className="trw-spark k5" />
                    <span className="trw-spark k6" />
                    <span className="trw-spark k7" />
                    <span className="trw-spark k8" />
                  </div>
                  <div className="trw-deck-haze" aria-hidden="true">
                    <span className="trw-haze-cloud h1" />
                    <span className="trw-haze-cloud h2" />
                    <span className="trw-haze-cloud h3" />
                  </div>
                </>
              )}

              <div className="trw-tank-assembly">
                <div className="trw-chimney-bridge" aria-hidden="true">
                  <div className="trw-chimney trw-chimney--left">
                    <span className="trw-chimney-lip" />
                    <span className="trw-chimney-glow" />
                  </div>
                  <div className="trw-reactor-beacon-dome">
                    <span className="trw-core-strobe" />
                  </div>
                  <div className="trw-chimney trw-chimney--right">
                    <span className="trw-chimney-lip" />
                    <span className="trw-chimney-glow" />
                  </div>
                </div>

                <div className="trw-tank-cap">
                  <span className="trw-pressure-badge">
                    <Gauge size={14} />
                    <span>
                      Áp suất: <strong>{summary.pressurePercent}%</strong>
                    </span>
                  </span>
                  <span className="trw-core-id-tag">Chu kỳ 48 tuần</span>
                  <span className="trw-pressure-badge is-temp">
                    <Thermometer size={14} />
                    <span>
                      Nhiệt lõi: <strong>{coreTemp}</strong>
                    </span>
                  </span>
                </div>

                <div
                  className="trw-tank-vessel"
                  role="img"
                  aria-label={`Lò phản ứng tích luỹ ${summary.unconsumedQualifiedWeeks} trên ${REQUIRED_QUALIFIED_WEEKS} tuần`}
                >
                  <div className="trw-core-ribs" aria-hidden="true">
                    <span />
                    <span />
                  </div>
                  <div className="trw-control-rods" aria-hidden="true">
                    <span className="trw-rod r1" />
                    <span className="trw-rod r2" />
                    <span className="trw-rod r3" />
                    <span className="trw-rod r4" />
                  </div>
                  <div className="trw-tank-threshold-line" aria-hidden="true">
                    <span>Ngưỡng tới hạn 48t</span>
                  </div>
                  <div className="trw-tank-scale" aria-hidden="true">
                    <span>48t</span>
                    <span>36t</span>
                    <span>24t</span>
                    <span>12t</span>
                    <span>0t</span>
                  </div>

                  <div className="trw-liquid-stage" aria-hidden="true">
                    <div className="trw-liquid-fill" style={{ '--trw-fill': fillScale }}>
                      <div className="trw-liquid-surface" />
                      <div className="trw-liquid-wave-2" />
                      {isBoilingNow && (
                        <div className="trw-bubbles">
                          <span className="trw-bubble b1" />
                          <span className="trw-bubble b2" />
                          <span className="trw-bubble b3" />
                          <span className="trw-bubble b4" />
                          <span className="trw-bubble b5" />
                          <span className="trw-bubble b6" />
                          <span className="trw-bubble b7" />
                          <span className="trw-bubble b8" />
                          <span className="trw-bubble b9" />
                          <span className="trw-bubble b10" />
                          <span className="trw-bubble b11" />
                          <span className="trw-bubble b12" />
                          <span className="trw-bubble b13" />
                          <span className="trw-bubble b14" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="trw-tank-readout">
                    <span className="trw-tank-readout__label">Năng lượng tuần chưa tiêu thụ</span>
                    <strong className="trw-tank-readout__value" data-testid="tank-weeks-value">
                      {summary.unconsumedQualifiedWeeks} <span>/ {REQUIRED_QUALIFIED_WEEKS} tuần</span>
                    </strong>
                    {summary.surplusWeeks > 0 ? (
                      <em className="trw-tank-readout__surplus">
                        +{summary.surplusWeeks} tuần vượt ngưỡng sẽ tự động bảo lưu
                      </em>
                    ) : (
                      <em className="trw-tank-readout__surplus">
                        {summary.unconsumedQualifiedWeeks > 0
                          ? `Đang bảo lưu ${summary.unconsumedQualifiedWeeks} tuần cho chu kỳ kế tiếp`
                          : 'Lò đã xả ổn định, sẵn sàng tích luỹ chu kỳ mới'}
                      </em>
                    )}
                  </div>
                </div>

                <div className="trw-tank-base" aria-hidden="true">
                  <span className="trw-rivet-row" />
                </div>
              </div>
            </div>

            {/* CONNECTOR PRESSURE CONDUIT */}
            <div className="trw-pipe-connector" aria-hidden="true">
              <div className="trw-pipe-flange" />
              <div className="trw-pipe-tube">
                <span className="trw-pipe-flow" />
              </div>
              <div className="trw-pipe-flange" />
            </div>

            {/* RIGHT: EMERGENCY RELEASE VALVE CONSOLE */}
            <div className="trw-valve-unit">
              <div className="trw-valve-housing">
                <div className="trw-valve-console-top" aria-hidden="true">
                  <span className={`trw-console-led ${isBoilingNow ? 'is-alarm' : 'is-safe'}`} />
                  <span>TRẠM ĐỐI SOÁT THƯỞNG</span>
                  <span className={`trw-console-led ${isBoilingNow ? 'is-alarm' : 'is-safe'}`} />
                </div>

                <span className="trw-valve-kicker">
                  {summary.paidCycles.length > 0
                    ? 'BIÊN NHẬN XÉT THƯỞNG · ĐÃ ĐỐI SOÁT'
                    : summary.canClaim
                      ? 'CHU KỲ ĐỦ ĐIỀU KIỆN · CHỜ ĐỐI SOÁT'
                      : 'CHU KỲ ĐANG ĐƯỢC BẢO VỆ'}
                </span>

                <button
                  type="button"
                  className="trw-valve-btn is-ready"
                  onClick={handleReleaseValve}
                  aria-label="Xem biên nhận đối soát xét thưởng"
                  data-testid="release-valve-button"
                >
                  <span className="trw-valve-halo" aria-hidden="true" />
                  <span className="trw-valve-wheel">
                    <ValveHandwheelIcon />
                  </span>
                </button>

                <div className="trw-valve-caption">
                  {summary.paidCycles.length > 0 ? (
                    <>
                      <strong>Xem biên nhận đối soát xét thưởng</strong>
                      <p>
                        Chu kỳ đã được đối soát định kỳ. Nhấn để xem lại biên nhận đã chốt mà không làm thay đổi số tuần tích luỹ hay quay lại tỷ lệ.
                      </p>
                    </>
                  ) : summary.canClaim ? (
                    <>
                      <strong>Xem biên nhận đối soát xét thưởng</strong>
                      <p>
                        Cơ sở phí nền tảng đủ điều kiện: <strong>F = {moneyFmt(eligiblePlatformFeeF)}</strong>. Hiện có{' '}
                        <strong>{summary.unconsumedQualifiedWeeks} tuần</strong> tích luỹ (dự kiến bảo lưu{' '}
                        <strong>{summary.freeQualifiedWeeks} tuần</strong> sau khi đối soát chu kỳ 48 tuần định kỳ).
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>
                        {summary.isReconciliationBlocked
                          ? 'Đang tạm giữ / chờ đối soát'
                          : 'Chu kỳ đang tích luỹ ổn định'}
                      </strong>
                      <p>
                        {summary.isReconciliationBlocked
                          ? 'Chu kỳ được khóa tạm thời để bảo vệ số tuần tích luỹ của bạn khỏi trừ trùng.'
                          : `Số tuần bảo lưu hiện có là ${summary.unconsumedQualifiedWeeks} tuần. Chu kỳ xét thưởng mới sẽ mở đối soát khi đủ 48 tuần.`}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4 BALANCED POOL KPI CARDS */}
        <section className="trw-kpi-grid" aria-label="Chỉ số sổ cái tuần tích luỹ">
          <article className="trw-kpi-card">
            <span className="trw-kpi-card__icon is-indigo" aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <span className="trw-kpi-card__label">Tổng tuần tích luỹ</span>
            <strong className="trw-kpi-card__value">{summary.totalQualifiedWeeks} tuần</strong>
            <small>Cộng dồn suốt quá trình dạy; không xóa khi hạ hạng</small>
          </article>

          <article className="trw-kpi-card">
            <span className="trw-kpi-card__icon is-emerald" aria-hidden="true">
              <CheckCircle2 size={18} />
            </span>
            <span className="trw-kpi-card__label">Tuần đã tiêu thụ</span>
            <strong className="trw-kpi-card__value">{summary.consumedQualifiedWeeks} tuần</strong>
            <small>Trừ đúng 48 tuần sau khi hoàn tất chi trả hoặc đối soát 0đ</small>
          </article>

          <article className="trw-kpi-card">
            <span className="trw-kpi-card__icon is-amber" aria-hidden="true">
              <Lock size={18} />
            </span>
            <span className="trw-kpi-card__label">Đang dành riêng</span>
            <strong className="trw-kpi-card__value">{summary.reservedQualifiedWeeks} tuần</strong>
            <small>Đang được giữ cho chu kỳ xét thưởng 48 tuần hiện tại</small>
          </article>

          <article className="trw-kpi-card">
            <span className="trw-kpi-card__icon is-blue" aria-hidden="true">
              <History size={18} />
            </span>
            <span className="trw-kpi-card__label">Tuần bảo lưu tự do</span>
            <strong className="trw-kpi-card__value">{summary.freeQualifiedWeeks} tuần</strong>
            <small>Tính bằng hiệu tập để nối tiếp sang chu kỳ 48 tuần sau</small>
          </article>
        </section>

        {/* 2 BALANCED POLICY & RECEIPT CARDS */}
        <section className="trw-detail-grid" aria-label="Chi tiết chính sách và lịch sử biên nhận">
          <article className="tutor-stitch-card trw-panel">
            <div className="trw-panel__head">
              <h2>Chính sách Khen thưởng</h2>
              <Link to="/policies?tab=rewards" className="trw-pill-tag" style={{ textDecoration: 'none' }}>
                Xem đầy đủ thể lệ →
              </Link>
            </div>
            <dl className="trw-spec-list">
              <div>
                <dt>Cơ sở tính thưởng (F)</dt>
                <dd>Phí nền tảng thực thu đã quyết toán (không dùng thu nhập Tutor)</dd>
              </div>
              <div>
                <dt>Xác suất 2 tầng độc lập</dt>
                <dd>95%: 30,00%–49,99% · 5%: 50,00%–80,00% (xác định ngẫu nhiên 1 lần)</dd>
              </div>
              <div>
                <dt>Trần thưởng trước thuế (T)</dt>
                <dd>Tối đa {moneyFmt(REWARD_CAP_MINOR)} / chu kỳ</dd>
              </div>
              <div>
                <dt>Khoản Quỹ Trẻ Em (D)</dt>
                <dd>D = F × max(0, 50% − R) trích từ doanh thu sàn (R ≥ 50% ⇒ D = 0)</dd>
              </div>
              <div>
                <dt>4 đợt xét hằng năm (VN)</dt>
                <dd>01/01 · 01/03 · 01/06 · 01/09 · Đợt hiện tại: {formatDateVn(summary.nextReviewDate)}</dd>
              </div>
              <div>
                <dt>Phí nền tảng F đã chốt</dt>
                <dd>
                  {summary.activeSnapshot
                    ? moneyFmt(summary.activeSnapshot.eligiblePlatformFeeMinor)
                    : 'Chờ tích luỹ đủ 48 tuần mới'}
                </dd>
              </div>
              <div>
                <dt>Duy trì danh hiệu</dt>
                <dd>Hạ bậc danh hiệu sẽ hủy chu kỳ đang chờ; đặt lại chuỗi vẫn giữ hạng sẽ không mất quyền thưởng</dd>
              </div>
            </dl>
          </article>

          <article className="tutor-stitch-card trw-panel">
            <div className="trw-panel__head">
              <h2>Biên nhận &amp; kết quả đã đối soát</h2>
              <span className="trw-pill-tag">{summary.paidCycles.length} chu kỳ</span>
            </div>
            {summary.paidCycles.length === 0 ? (
              <div className="trw-empty-box">
                <Receipt size={26} />
                <p>
                  Chưa có biên nhận đối soát xét thưởng nào trong phiên hiện tại. Kết quả R và khoản thưởng chỉ được hệ thống xác lập một lần khi hoàn tất chu kỳ 48 tuần.
                </p>
              </div>
            ) : (
              <ul className="trw-receipt-list">
                {[...summary.paidCycles].reverse().map((cycle) => (
                  <li key={cycle.id} className="trw-receipt-item">
                    <div>
                      <strong className="trw-mono">{cycle.receiptId || cycle.drawRecord?.drawId || cycle.id}</strong>
                      <span>
                        F = {moneyFmt(cycle.eligiblePlatformFeeMinor)} · R = {formatBpsPercent(cycle.rewardRateBps)} · Quỹ Trẻ Em D ={' '}
                        {moneyFmt(cycle.charityContributionMinor || 0)} · {formatDateVn(cycle.paidAt)}
                      </span>
                    </div>
                    <strong className="trw-receipt-amount">
                      {cycle.zeroReconciliation ? '0 đ (Đối soát)' : `+${moneyFmt(cycle.rewardAmountMinor)}`}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </section>

        {/* FULL WIDTH 4-WEEK FINALIZED PERIOD LEDGER */}
        <section className="tutor-stitch-card trw-panel" aria-labelledby="trw-periods-heading">
          <div className="trw-panel__head">
            <div>
              <h2 id="trw-periods-heading">Sổ kỳ dạy 4 tuần nguyên vẹn (Cơ sở tính phí nền tảng F)</h2>
              <p className="trw-panel__sub">
                Chỉ khóa học hoàn thành đủ 4 tuần và đã quyết toán cuối cùng mới cộng vào lò phản ứng; cơ sở F là phí nền tảng thực thu theo mức đã chốt của từng lớp (sau phạt), tuyệt đối không dùng thu nhập Tutor.
              </p>
            </div>
            <span className="trw-pill-tag">{summary.qualifiedPeriods.length} kỳ hợp lệ</span>
          </div>

          <div className="trw-table-wrap">
            <table className="trw-table">
              <thead>
                <tr>
                  <th>Khóa học 4 tuần</th>
                  <th>Giai đoạn</th>
                  <th>3 Huy hiệu lớp</th>
                  <th>Phí nền tảng thực thu (F)</th>
                  <th>Tích luỹ</th>
                </tr>
              </thead>
              <tbody>
                {pool.periods.map((period) => {
                  const qualified = period.status === 'qualified' && period.wholeCourseCompleted !== false;
                  return (
                    <tr key={period.id} className={qualified ? '' : 'is-excluded'}>
                      <td>
                        <strong>{period.courseTitle}</strong>
                        <small>{period.learnerName}{period.excludedReason ? ` · ${period.excludedReason}` : ''}</small>
                      </td>
                      <td className="trw-nowrap">
                        {period.startDate ? `${formatDateVn(period.startDate)} – ${formatDateVn(period.endDate)}` : 'Theo chu kỳ'}
                      </td>
                      <td>
                        {period.badges?.disciplineRate != null ? (
                          <span className="trw-badges-inline">
                            NN {period.badges.disciplineRate}% · TT {period.badges.friendlinessScore}/10 · Tận tụy{' '}
                            {period.badges.dedicationRate}%
                          </span>
                        ) : (
                          <span>Đã kiểm duyệt</span>
                        )}
                      </td>
                      <td className="trw-nowrap">
                        {qualified ? (
                          <div>
                            <strong>{moneyFmt(period.platformFeeMinor)}</strong>
                            <small style={{ display: 'block', opacity: 0.78 }}>
                              {formatBpsPercent(period.platformFeeBps)} × {moneyFmt(period.feeBaseMinor)}
                            </small>
                          </div>
                        ) : (
                          '0 đ (Loại trừ)'
                        )}
                      </td>
                      <td>
                        <span className={`trw-status-chip ${qualified ? 'is-ok' : 'is-off'}`}>
                          {qualified ? `+${period.weeks} tuần` : '0 tuần'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {celebrationReceipt && (
          <RewardCelebrationDialog
            receipt={celebrationReceipt}
            onClose={() => setCelebrationReceipt(null)}
          />
        )}
        {pendingReceiptModal && (
          <PendingReconciliationDialog
            info={pendingReceiptModal}
            onClose={() => setPendingReceiptModal(null)}
          />
        )}
      </div>
    </TutorShell>
  );
}
