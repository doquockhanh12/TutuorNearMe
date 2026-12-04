import { accountForTutor, profileForTutor } from '../domain/commerce.js';

export const REWARD_POLICY_CODE = 'tutor_of_the_year_reward';
export const REWARD_POLICY_VERSION = 'V2.0';
export const REQUIRED_QUALIFIED_WEEKS = 48;
export const REWARD_CAP_MINOR = 40_000_000;
export const COMMON_TIER_PROBABILITY = 0.95;
export const HIGH_TIER_PROBABILITY = 0.05;
export const COMMON_TIER_MIN_BPS = 3000; // 30.00%
export const COMMON_TIER_MAX_BPS = 4999; // 49.99%
export const HIGH_TIER_MIN_BPS = 5000; // 50.00%
export const HIGH_TIER_MAX_BPS = 8000; // 80.00%
export const CHARITY_BASELINE_BPS = 5000; // 50.00%
export const DEFAULT_PLATFORM_FEE_BPS = 1500; // 15.00%
export const CHARITY_FUND_NAME = 'Quỹ Quyên Góp Trẻ Em Nghèo Học Tập';
export const WHOLE_COURSES_ONLY = true;
export const ANNUAL_REVIEW_DAYS = [
  [1, 1],
  [3, 1],
  [6, 1],
  [9, 1],
];

export const LOCKED_REWARD_MESSAGE = 'Tính năng này bạn cần thăng hạng để mở khoá';

export const CELEBRATION_THANK_YOU_MESSAGE =
  'Bạn đã nhận được phần thưởng xứng đáng cho 1 năm cống hiến với hệ thống gia sư của chúng tôi. Chúng tôi chân thành cảm ơn những công lao và đóng góp to lớn cùng sự nhiệt huyết của bạn đối với sự nghiệp dạy học. Một lần nữa cảm ơn bạn đã chọn chúng tôi làm nơi đồng hành gắn bó và trao chọn niềm tin để cùng xây dựng, chắp cánh tương lai. Mong rằng sau này TutorNearMe sẽ tiếp tục được sát cánh cùng bạn trên con đường thắp sáng ước mơ.';

export const RANK_META = {
  standard: {
    code: 'standard',
    label: 'Chưa có danh hiệu nâng cao',
    shortLabel: 'Tiêu chuẩn',
    requiredCumulativeWeeks: 0,
    stepWeeks: 0,
    order: 0,
    badgeTone: 'slate',
  },
  elite: {
    code: 'elite',
    label: 'Gia sư ưu tú',
    shortLabel: 'Ưu tú',
    requiredCumulativeWeeks: 8,
    stepWeeks: 8,
    order: 1,
    badgeTone: 'blue',
  },
  inspiring: {
    code: 'inspiring',
    label: 'Gia sư truyền lửa',
    shortLabel: 'Truyền lửa',
    requiredCumulativeWeeks: 24,
    stepWeeks: 16,
    order: 2,
    badgeTone: 'violet',
  },
  tutor_of_the_year: {
    code: 'tutor_of_the_year',
    label: 'Gia sư của năm',
    shortLabel: 'Gia sư của năm',
    requiredCumulativeWeeks: 48,
    stepWeeks: 24,
    order: 3,
    badgeTone: 'gold',
  },
};

export const RANK_PROGRESSION_STEPS = [
  RANK_META.standard,
  RANK_META.elite,
  RANK_META.inspiring,
  RANK_META.tutor_of_the_year,
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function roundHalfUpBps(baseMinor, bps) {
  const safeBase = Math.max(0, Math.round(Number(baseMinor) || 0));
  const safeBps = Math.max(0, Math.round(Number(bps) || 0));
  return Math.floor((safeBase * safeBps + 5000) / 10000);
}

export function formatBpsPercent(bps) {
  if (bps === null || bps === undefined || !Number.isFinite(Number(bps))) return 'Chưa xác định';
  return `${(Number(bps) / 100).toFixed(2).replace('.', ',')}%`;
}

export function nextAnnualRewardReviewDate(qualifiedAtIso) {
  const parsed = qualifiedAtIso ? new Date(qualifiedAtIso) : new Date();
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const vnMs = base.getTime() + 7 * 60 * 60 * 1000;
  const vnDate = new Date(vnMs);
  const y = vnDate.getUTCFullYear();
  const m = vnDate.getUTCMonth() + 1;
  const d = vnDate.getUTCDate();
  const currentKey = `${y}-${pad2(m)}-${pad2(d)}`;

  for (const [rm, rd] of ANNUAL_REVIEW_DAYS) {
    const candidate = `${y}-${pad2(rm)}-${pad2(rd)}`;
    if (candidate >= currentKey) return candidate;
  }
  return `${y + 1}-01-01`;
}

function cryptoUnitFloat() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

/**
 * Xác định tỷ lệ thưởng độc lập 2 tầng (Điều 6 Thể lệ Rewards V2.0):
 * - Nhóm phổ biến (95%): phân phối đều [3000..4999] bps (30,00% – 49,99%)
 * - Nhóm thưởng cao (5%): phân phối đều [5000..8000] bps (50,00% – 80,00%)
 * - Bước độ phân giải 1 bps (0,01 điểm phần trăm), dùng CSPRNG 1 lần duy nhất, bất biến.
 */
export function drawRewardRateV2({ rng = cryptoUnitFloat, now = new Date(), cycleId = 'cycle' } = {}) {
  const uTier = Math.min(0.999999999, Math.max(0, Number(rng())));
  const uRate = Math.min(0.999999999, Math.max(0, Number(rng())));
  const isHighTier = uTier >= COMMON_TIER_PROBABILITY;

  const rateBps = isHighTier
    ? HIGH_TIER_MIN_BPS + Math.floor(uRate * (HIGH_TIER_MAX_BPS - HIGH_TIER_MIN_BPS + 1))
    : COMMON_TIER_MIN_BPS + Math.floor(uRate * (COMMON_TIER_MAX_BPS - COMMON_TIER_MIN_BPS + 1));

  const tier = isHighTier ? 'high' : 'common';
  const tierLabel = isHighTier
    ? 'Nhóm thưởng cao (xác suất 5% · 50,00% – 80,00%)'
    : 'Nhóm phổ biến (xác suất 95% · 30,00% – 49,99%)';

  const stamp = now.toISOString();
  const shortHex = Math.floor(uRate * 0xffffff)
    .toString(16)
    .toUpperCase()
    .padStart(6, '0');

  return {
    drawId: `DRW-V2-${now.getFullYear()}-${shortHex}`,
    cycleId,
    tier,
    tierLabel,
    rateBps,
    ratePercentDisplay: formatBpsPercent(rateBps),
    precisionBps: 1,
    algorithm: 'CSPRNG_TWO_TIER_V2',
    drawnAt: stamp,
  };
}

/**
 * Phân bổ chính xác Tutor Rewards V2.0 (Điều 5, 7, 8):
 * - F: Tổng phí nền tảng thực thu đã quyết toán & đối soát của đúng 12 kỳ (48 tuần) được chọn.
 * - T = min(roundHalfUp(F * R), 40_000_000)  (thưởng trước thuế)
 * - D = roundHalfUp(F * max(0, 50% - R))     (tính theo R TRƯỚC khi áp trần 40 triệu; R >= 50% => D = 0)
 * - P = F - T - D                            (phần nền tảng giữ lại, cân đối tuyệt đối T + D + P === F)
 */
export function computeRewardAllocationV2(eligiblePlatformFeeMinor, rateBps) {
  const F = Math.max(0, Math.round(Number(eligiblePlatformFeeMinor) || 0));
  const safeRateBps = Math.max(0, Math.round(Number(rateBps) || 0));
  const rawTutorRewardMinor = roundHalfUpBps(F, safeRateBps);
  const tutorRewardMinor = Math.min(rawTutorRewardMinor, REWARD_CAP_MINOR);
  const capApplied = rawTutorRewardMinor > REWARD_CAP_MINOR;
  const charityRateBps = Math.max(0, CHARITY_BASELINE_BPS - safeRateBps);
  const charityContributionMinor = roundHalfUpBps(F, charityRateBps);
  const platformRetainedMinor = F - tutorRewardMinor - charityContributionMinor;
  const isZeroReconciliation = F === 0 || tutorRewardMinor === 0;

  return {
    eligiblePlatformFeeMinor: F,
    rateBps: safeRateBps,
    ratePercentDisplay: formatBpsPercent(safeRateBps),
    rawTutorRewardMinor,
    tutorRewardMinor,
    capApplied,
    capLimitMinor: REWARD_CAP_MINOR,
    charityRateBps,
    charityRateDisplay: formatBpsPercent(charityRateBps),
    charityContributionMinor,
    platformRetainedMinor,
    isZeroReconciliation,
  };
}

/** Tạo dữ liệu nguồn đơn nhất cho Bể Quỹ Quyên Góp Trẻ Em Nghèo Học Tập (Điều 8 & 9) */
export function createDefaultCharityFundPool() {
  return {
    fundName: CHARITY_FUND_NAME,
    policyVersion: REWARD_POLICY_VERSION,
    targetMilestoneMinor: 25_000_000,
    legalStatusNote:
      'Giai đoạn đầu là khoản phân bổ kế toán nội bộ trích hoàn toàn từ doanh thu phí nền tảng TutorNearMe (không khấu trừ từ thưởng Tutor, không làm tăng học phí Learner), hợp tác với quỹ/tổ chức được phép tiếp nhận hợp pháp. TutorNearMe không tự nhận là quỹ từ thiện độc lập được cấp phép khi chưa đủ điều kiện pháp lý.',
    recipientPartner:
      'Chương trình Học bổng Tiếp sức đến trường (Đối tác tiếp nhận hợp pháp dự kiến · Công bố đầy đủ khi vận hành chính thức)',
    entries: [
      {
        id: 'chf-seed-2026-01',
        cycleId: 'cycle-toty-2026-q1-alpha',
        tutorRef: 'Chu kỳ xét thưởng Q1/2026 (Ẩn danh bảo vệ dữ liệu)',
        sourcePlatformFeeMinor: 11_400_000,
        rewardRateBps: 3820,
        charityRateBps: 1180,
        amountMinor: 1_345_200,
        status: 'transferred',
        allocatedAt: '2026-03-01T09:00:00+07:00',
        transferredAt: '2026-03-10T15:30:00+07:00',
        purpose: 'Học bổng & sách giáo khoa cho học sinh khó khăn năm học 2026',
        note: 'Đã đối soát chứng từ chuyển giao giai đoạn mô phỏng nội bộ.',
      },
      {
        id: 'chf-seed-2026-02',
        cycleId: 'cycle-toty-2026-q2-beta',
        tutorRef: 'Chu kỳ xét thưởng Q2/2026 (Ẩn danh bảo vệ dữ liệu)',
        sourcePlatformFeeMinor: 14_200_000,
        rewardRateBps: 3450,
        charityRateBps: 1550,
        amountMinor: 2_201_000,
        status: 'transferred',
        allocatedAt: '2026-06-01T09:00:00+07:00',
        transferredAt: '2026-06-12T14:15:00+07:00',
        purpose: 'Thiết bị học tập & đèn học cho học sinh vùng khó khăn',
        note: 'Đã đối soát chứng từ chuyển giao giai đoạn mô phỏng nội bộ.',
      },
      {
        id: 'chf-seed-2026-03',
        cycleId: 'cycle-toty-2026-q3-gamma',
        tutorRef: 'Chu kỳ xét thưởng Q3/2026 (Ẩn danh bảo vệ dữ liệu)',
        sourcePlatformFeeMinor: 9_800_000,
        rewardRateBps: 4125,
        charityRateBps: 875,
        amountMinor: 857_500,
        status: 'pending_reconciliation',
        allocatedAt: '2026-09-01T09:00:00+07:00',
        transferredAt: null,
        purpose: 'Quỹ hỗ trợ học phí & vở viết học kỳ I',
        note: 'Đang chờ đợt chuyển giao định kỳ tới tổ chức tiếp nhận hợp pháp.',
      },
    ],
  };
}

export function summarizeCharityFundPool(charityFundPool = null) {
  const pool = charityFundPool && Array.isArray(charityFundPool.entries)
    ? charityFundPool
    : createDefaultCharityFundPool();
  const entries = pool.entries || [];
  const totalAllocatedMinor = entries.reduce((sum, e) => sum + Math.max(0, Number(e.amountMinor) || 0), 0);
  const totalTransferredMinor = entries
    .filter((e) => e.status === 'transferred')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amountMinor) || 0), 0);
  const pendingTransferMinor = entries
    .filter((e) => e.status !== 'transferred')
    .reduce((sum, e) => sum + Math.max(0, Number(e.amountMinor) || 0), 0);
  const targetMilestoneMinor = Math.max(1_000_000, Number(pool.targetMilestoneMinor) || 25_000_000);
  const fillPercent = Math.min(100, Math.round((totalAllocatedMinor / targetMilestoneMinor) * 100));

  return {
    ...pool,
    entries,
    entryCount: entries.length,
    totalAllocatedMinor,
    totalTransferredMinor,
    pendingTransferMinor,
    targetMilestoneMinor,
    fillPercent,
  };
}

function enrichPeriodFinancials(raw) {
  const grossIncomeMinor = Math.max(
    0,
    Math.round(Number(raw.grossIncomeMinor ?? raw.incomeMinor ?? 0)),
  );
  const penaltyMinor = Math.max(0, Math.round(Number(raw.penaltyMinor ?? 0)));
  const feeBaseMinor = Math.max(0, grossIncomeMinor - penaltyMinor);
  const platformFeeBps = Number.isFinite(Number(raw.platformFeeBps))
    ? Number(raw.platformFeeBps)
    : DEFAULT_PLATFORM_FEE_BPS;
  const platformFeeMinor = Number.isFinite(Number(raw.platformFeeMinor))
    ? Number(raw.platformFeeMinor)
    : roundHalfUpBps(feeBaseMinor, platformFeeBps);
  const netTutorIncomeMinor = Math.max(0, feeBaseMinor - platformFeeMinor);

  return {
    ...raw,
    grossIncomeMinor,
    penaltyMinor,
    feeBaseMinor,
    platformFeeBps,
    platformFeeMinor,
    incomeMinor: netTutorIncomeMinor,
  };
}

function buildGiaBaoPeriods() {
  const courses = [
    { id: 'prd-gb-01', courseId: 'c4w-gb-01', courseTitle: 'Toán lớp 8 · Hình học & Đại số', learnerName: 'Học viên #HV-01 (Lớp 8)', startDate: '2025-07-07', endDate: '2025-08-03', grossIncomeMinor: 4_800_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-02', courseId: 'c4w-gb-02', courseTitle: 'IELTS Foundation 5.5 → 6.5', learnerName: 'Học viên #HV-02 (Lớp 11)', startDate: '2025-08-11', endDate: '2025-09-07', grossIncomeMinor: 5_200_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-03', courseId: 'c4w-gb-03', courseTitle: 'Toán lớp 9 · Ôn thi vào 10', learnerName: 'Học viên #HV-03 (Lớp 9)', startDate: '2025-09-15', endDate: '2025-10-12', grossIncomeMinor: 4_600_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-04', courseId: 'c4w-gb-04', courseTitle: 'IELTS Writing & Speaking', learnerName: 'Học viên #HV-04 (Sinh viên)', startDate: '2025-10-20', endDate: '2025-11-16', grossIncomeMinor: 5_400_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-05', courseId: 'c4w-gb-05', courseTitle: 'Toán lớp 11 · Giới hạn & Đạo hàm', learnerName: 'Học viên #HV-05 (Lớp 11)', startDate: '2025-11-24', endDate: '2025-12-21', grossIncomeMinor: 4_800_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-06', courseId: 'c4w-gb-06', courseTitle: 'Vật lý lớp 10 · Cơ học', learnerName: 'Học viên #HV-06 (Lớp 10)', startDate: '2026-01-05', endDate: '2026-02-01', grossIncomeMinor: 4_400_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-07', courseId: 'c4w-gb-07', courseTitle: 'Toán lớp 9 · Chuyên đề Hàm số', learnerName: 'Học viên #HV-03 (Lớp 9)', startDate: '2026-02-09', endDate: '2026-03-08', grossIncomeMinor: 4_600_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-08', courseId: 'c4w-gb-08', courseTitle: 'IELTS Academic 6.5+', learnerName: 'Học viên #HV-07 (Lớp 12)', startDate: '2026-03-16', endDate: '2026-04-12', grossIncomeMinor: 5_600_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-09', courseId: 'c4w-gb-09', courseTitle: 'Toán lớp 12 · Tích phân & Oxyz', learnerName: 'Học viên #HV-08 (Lớp 12)', startDate: '2026-04-20', endDate: '2026-05-17', grossIncomeMinor: 5_000_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-10', courseId: 'c4w-gb-10', courseTitle: 'Toán lớp 8 · Bồi dưỡng học sinh giỏi', learnerName: 'Học viên #HV-01 (Lớp 8)', startDate: '2026-05-25', endDate: '2026-06-21', grossIncomeMinor: 4_400_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-11', courseId: 'c4w-gb-11', courseTitle: 'IELTS Speaking Intensive', learnerName: 'Học viên #HV-02 (Lớp 11)', startDate: '2026-06-29', endDate: '2026-07-26', grossIncomeMinor: 5_200_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-12', courseId: 'c4w-gb-12', courseTitle: 'Toán lớp 9 · Tổng ôn thi vào 10', learnerName: 'Học viên #HV-03 (Lớp 9)', startDate: '2026-08-03', endDate: '2026-08-28', grossIncomeMinor: 4_800_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-13', courseId: 'c4w-gb-13', courseTitle: 'IELTS 7.0+ Writing Task 2', learnerName: 'Học viên #HV-07 (Lớp 12)', startDate: '2026-09-07', endDate: '2026-10-04', grossIncomeMinor: 5_000_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-gb-14', courseId: 'c4w-gb-14', courseTitle: 'Toán lớp 11 · Lượng giác nâng cao', learnerName: 'Học viên #HV-05 (Lớp 11)', startDate: '2026-10-12', endDate: '2026-11-08', grossIncomeMinor: 4_800_000, penaltyMinor: 0, platformFeeBps: 1500 },
  ];

  const qualified = courses.map((item) =>
    enrichPeriodFinancials({
      ...item,
      weeks: 4,
      wholeCourseCompleted: true,
      badges: {
        disciplineRate: 94,
        friendlinessScore: 9.4,
        dedicationRate: 96,
      },
      status: 'qualified',
      excludedReason: null,
    }),
  );

  const excluded = enrichPeriodFinancials({
    id: 'prd-gb-ex-01',
    courseId: 'c4w-gb-ex-01',
    courseTitle: 'Toán lớp 10 · Lớp bổ trợ hè (Hủy ở tuần 2)',
    learnerName: 'Học viên #HV-09 (Lớp 10)',
    startDate: '2026-07-13',
    endDate: '2026-07-24',
    grossIncomeMinor: 2_000_000,
    penaltyMinor: 0,
    platformFeeBps: 1500,
    weeks: 0,
    wholeCourseCompleted: false,
    badges: {
      disciplineRate: 90,
      friendlinessScore: 9.1,
      dedicationRate: 88,
    },
    status: 'excluded',
    excludedReason: 'Khóa học chấm dứt sớm trước đủ 4 tuần — bị loại khỏi tích luỹ (chỉ tổng kết khóa hoàn thành đủ 4 tuần đã quyết toán cuối).',
  });

  return [...qualified, excluded];
}

function buildMaiAnhPeriods() {
  const courses = [
    { id: 'prd-ma-01', courseId: 'c4w-ma-01', courseTitle: 'Tiếng Anh lớp 10 · Ngữ pháp nền tảng', learnerName: 'Học viên #HV-11 (Lớp 10)', startDate: '2026-05-04', endDate: '2026-05-31', grossIncomeMinor: 3_600_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-ma-02', courseId: 'c4w-ma-02', courseTitle: 'Tiếng Anh lớp 11 · Đọc hiểu & Từ vựng', learnerName: 'Học viên #HV-12 (Lớp 11)', startDate: '2026-06-08', endDate: '2026-07-05', grossIncomeMinor: 3_800_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-ma-03', courseId: 'c4w-ma-03', courseTitle: 'Tiếng Anh giao tiếp cơ bản', learnerName: 'Học viên #HV-13 (Người đi làm)', startDate: '2026-07-13', endDate: '2026-08-09', grossIncomeMinor: 4_000_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-ma-04', courseId: 'c4w-ma-04', courseTitle: 'IELTS Listening & Reading 6.0', learnerName: 'Học viên #HV-14 (Lớp 12)', startDate: '2026-08-17', endDate: '2026-09-13', grossIncomeMinor: 4_200_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-ma-05', courseId: 'c4w-ma-05', courseTitle: 'Tiếng Anh lớp 12 · Luyện đề THPT', learnerName: 'Học viên #HV-15 (Lớp 12)', startDate: '2026-09-21', endDate: '2026-10-18', grossIncomeMinor: 4_000_000, penaltyMinor: 0, platformFeeBps: 1500 },
    { id: 'prd-ma-06', courseId: 'c4w-ma-06', courseTitle: 'IELTS Writing Foundation', learnerName: 'Học viên #HV-14 (Lớp 12)', startDate: '2026-10-26', endDate: '2026-11-22', grossIncomeMinor: 4_200_000, penaltyMinor: 0, platformFeeBps: 1500 },
  ];
  return courses.map((item) =>
    enrichPeriodFinancials({
      ...item,
      weeks: 4,
      wholeCourseCompleted: true,
      badges: {
        disciplineRate: 92,
        friendlinessScore: 9.1,
        dedicationRate: 94,
      },
      status: 'qualified',
      excludedReason: null,
    }),
  );
}

export function createDefaultTutorRewardPools() {
  const giaBaoPeriods = buildGiaBaoPeriods();
  const firstTwelve = giaBaoPeriods.filter((p) => p.status === 'qualified').slice(0, 12);
  const firstTwelveIds = firstTwelve.map((p) => p.id);
  const eligiblePlatformFeeMinor = firstTwelve.reduce((sum, p) => sum + (Number(p.platformFeeMinor) || 0), 0);
  const qualifiedAt = '2026-08-28T10:00:00+07:00';

  return {
    'quoc-bao': {
      tutorId: 'quoc-bao',
      accountId: 'demo-tutor',
      policyVersion: REWARD_POLICY_VERSION,
      rankCode: 'tutor_of_the_year',
      achievedAt: qualifiedAt,
      recoveryRequiredRankCode: null,
      periodDrawLineage: {},
      periods: giaBaoPeriods,
      cycles: [
        {
          id: 'cycle-toty-2026-v2-01',
          policyCode: REWARD_POLICY_CODE,
          policyVersion: REWARD_POLICY_VERSION,
          requiredWeeks: REQUIRED_QUALIFIED_WEEKS,
          periodIds: firstTwelveIds,
          eligiblePlatformFeeMinor,
          drawRecord: null,
          rewardRateBps: null,
          rewardAmountMinor: null,
          charityContributionMinor: null,
          platformRetainedMinor: null,
          capApplied: false,
          zeroReconciliation: false,
          qualifiedAt,
          reviewDate: nextAnnualRewardReviewDate(qualifiedAt),
          status: 'eligible',
          reconciliationRequired: false,
          revokedReason: null,
          revokedAt: null,
          receiptId: null,
          paidAt: null,
          consumedWeeks: 0,
        },
      ],
    },
    'mai-anh': {
      tutorId: 'mai-anh',
      accountId: 'user-tutor-active-2',
      policyVersion: REWARD_POLICY_VERSION,
      rankCode: 'inspiring',
      achievedAt: null,
      recoveryRequiredRankCode: null,
      periodDrawLineage: {},
      periods: buildMaiAnhPeriods(),
      cycles: [],
    },
  };
}

/**
 * Gate 10 Symmetric Migration: nâng cấp snapshot legacy V1.0 (thiếu policyVersion/platformFeeMinor)
 * sang chuẩn V2.0 mà không làm mất lịch sử chu kỳ đã trả (non-retroactive Điều 15).
 */
export function reconcileRewardPoolV2(existingPool, defaultPool) {
  if (!existingPool || typeof existingPool !== 'object') {
    return defaultPool ? structuredClone(defaultPool) : null;
  }

  const rawPeriods =
    Array.isArray(existingPool.periods) && existingPool.periods.length
      ? existingPool.periods
      : defaultPool?.periods || [];

  const upgradedPeriods = rawPeriods.map((period) => {
    const seedMatch = (defaultPool?.periods || []).find((p) => p.id === period.id);
    if (period.platformFeeMinor != null && period.feeBaseMinor != null) {
      return period;
    }
    if (seedMatch) {
      return { ...seedMatch, ...period, grossIncomeMinor: seedMatch.grossIncomeMinor, penaltyMinor: seedMatch.penaltyMinor, feeBaseMinor: seedMatch.feeBaseMinor, platformFeeBps: seedMatch.platformFeeBps, platformFeeMinor: seedMatch.platformFeeMinor };
    }
    return enrichPeriodFinancials(period);
  });

  const periodById = new Map(upgradedPeriods.map((p) => [p.id, p]));
  const rawCycles =
    Array.isArray(existingPool.cycles) && existingPool.cycles.length
      ? existingPool.cycles
      : defaultPool?.cycles || [];

  const upgradedCycles = rawCycles.map((cycle) => {
    if (cycle.policyVersion === REWARD_POLICY_VERSION && cycle.eligiblePlatformFeeMinor != null) {
      return cycle;
    }
    // Preserve already-paid V1.0 historical receipts verbatim (Điều 15 non-retroactive)
    if (cycle.status === 'paid' && cycle.receiptId) {
      return {
        ...cycle,
        policyVersion: cycle.policyVersion || 'V1.0-LEGACY',
      };
    }
    // Upgrade open/unclaimed cycle to V2.0 (platform fee F basis, no pre-draw fake R/T)
    const ids = Array.isArray(cycle.periodIds) && cycle.periodIds.length
      ? cycle.periodIds
      : upgradedPeriods.filter((p) => p.status === 'qualified').slice(0, 12).map((p) => p.id);
    const feeTotal = ids.reduce((sum, id) => sum + (Number(periodById.get(id)?.platformFeeMinor) || 0), 0);
    return {
      ...cycle,
      policyVersion: REWARD_POLICY_VERSION,
      periodIds: ids,
      eligiblePlatformFeeMinor: feeTotal,
      drawRecord: null,
      rewardRateBps: null,
      rewardAmountMinor: null,
      charityContributionMinor: null,
      platformRetainedMinor: null,
      capApplied: false,
      zeroReconciliation: false,
      revokedReason: cycle.revokedReason || null,
      revokedAt: cycle.revokedAt || null,
    };
  });

  return {
    ...(defaultPool || {}),
    ...existingPool,
    policyVersion: REWARD_POLICY_VERSION,
    recoveryRequiredRankCode: existingPool.recoveryRequiredRankCode ?? null,
    periodDrawLineage: existingPool.periodDrawLineage || {},
    periods: upgradedPeriods,
    cycles: upgradedCycles,
  };
}

export function getTutorRewardPool(state, tutorId, accountId) {
  const pools = state?.tutorRewardPools || {};
  if (tutorId && pools[tutorId]) return pools[tutorId];
  const matched = Object.values(pools).find(
    (pool) => (tutorId && pool.tutorId === tutorId) || (accountId && pool.accountId === accountId),
  );
  if (matched) return matched;
  return {
    tutorId: tutorId || accountId || 'unknown',
    accountId: accountId || null,
    policyVersion: REWARD_POLICY_VERSION,
    rankCode: 'standard',
    achievedAt: null,
    recoveryRequiredRankCode: null,
    periodDrawLineage: {},
    periods: [],
    cycles: [],
  };
}

function isCycleConsumed(cycle) {
  return (
    (cycle?.status === 'paid' && Boolean(cycle?.receiptId)) ||
    cycle?.status === 'completed_zero'
  );
}

function isCycleOpen(cycle) {
  return cycle?.status === 'eligible' || cycle?.status === 'reconciliation_required' || cycle?.status === 'unknown' || cycle?.status === 'hold';
}

export function computeRewardPoolSummary(pool = {}, now = new Date()) {
  const rankCode = RANK_META[pool?.rankCode] ? pool.rankCode : 'standard';
  const rankMeta = RANK_META[rankCode];
  const isUnlocked = rankCode === 'tutor_of_the_year';
  const recoveryRequiredRankCode = pool?.recoveryRequiredRankCode || null;
  const recoveryRequiredMeta = recoveryRequiredRankCode ? RANK_META[recoveryRequiredRankCode] : null;
  const needsRankRecovery = Boolean(
    recoveryRequiredMeta && rankMeta.order < recoveryRequiredMeta.order,
  );

  const periods = Array.isArray(pool?.periods) ? pool.periods.map(enrichPeriodFinancials) : [];
  const qualifiedPeriods = periods.filter((p) => p?.status === 'qualified' && p?.wholeCourseCompleted !== false);
  const excludedPeriods = periods.filter((p) => p?.status === 'excluded' || p?.wholeCourseCompleted === false);
  const totalQualifiedWeeks = qualifiedPeriods.reduce((sum, p) => sum + Math.max(0, Number(p.weeks) || 0), 0);

  const cycles = Array.isArray(pool?.cycles) ? pool.cycles : [];
  const paidCycles = cycles.filter(isCycleConsumed);
  const revokedCycles = cycles.filter((c) => c?.status === 'revoked');
  const activeSnapshot = cycles.find(isCycleOpen) || null;

  // Set-difference calculation (LC-AUD-07): eligible \ (consumed ∪ reserved)
  const consumedPeriodIds = new Set(paidCycles.flatMap((c) => c.periodIds || []));
  const reservedPeriodIds = new Set(activeSnapshot ? activeSnapshot.periodIds || [] : []);

  const consumedQualifiedWeeks =
    consumedPeriodIds.size > 0
      ? qualifiedPeriods
          .filter((p) => consumedPeriodIds.has(p.id))
          .reduce((sum, p) => sum + Math.max(0, Number(p.weeks) || 0), 0)
      : paidCycles.reduce((sum, c) => sum + Math.max(0, Number(c.consumedWeeks) || 0), 0);

  const reservedQualifiedWeeks = activeSnapshot
    ? reservedPeriodIds.size > 0
      ? qualifiedPeriods
          .filter((p) => reservedPeriodIds.has(p.id) && !consumedPeriodIds.has(p.id))
          .reduce((sum, p) => sum + Math.max(0, Number(p.weeks) || 0), 0)
      : Math.min(Math.max(0, totalQualifiedWeeks - consumedQualifiedWeeks), activeSnapshot.requiredWeeks || REQUIRED_QUALIFIED_WEEKS)
    : 0;

  const unconsumedQualifiedWeeks = Math.max(0, totalQualifiedWeeks - consumedQualifiedWeeks);
  const freeQualifiedWeeks = Math.max(0, unconsumedQualifiedWeeks - reservedQualifiedWeeks);

  const fillPercent = Math.min(100, Math.round((unconsumedQualifiedWeeks / REQUIRED_QUALIFIED_WEEKS) * 100));
  const pressurePercent = Math.round((unconsumedQualifiedWeeks / REQUIRED_QUALIFIED_WEEKS) * 100);
  const surplusWeeks = Math.max(0, unconsumedQualifiedWeeks - REQUIRED_QUALIFIED_WEEKS);
  const weeksRemainingToFull = Math.max(0, REQUIRED_QUALIFIED_WEEKS - unconsumedQualifiedWeeks);
  const isFull = unconsumedQualifiedWeeks >= REQUIRED_QUALIFIED_WEEKS;
  const isReconciliationBlocked = Boolean(
    activeSnapshot &&
      (activeSnapshot.reconciliationRequired ||
        activeSnapshot.status === 'reconciliation_required' ||
        activeSnapshot.status === 'unknown' ||
        activeSnapshot.status === 'hold'),
  );
  const canClaim =
    isUnlocked &&
    !needsRankRecovery &&
    Boolean(activeSnapshot) &&
    activeSnapshot.status === 'eligible' &&
    !isReconciliationBlocked &&
    unconsumedQualifiedWeeks >= REQUIRED_QUALIFIED_WEEKS;
  const isBoiling = isUnlocked && isFull && canClaim;

  const nextRankCode =
    rankCode === 'standard'
      ? 'elite'
      : rankCode === 'elite'
        ? 'inspiring'
        : rankCode === 'inspiring'
          ? 'tutor_of_the_year'
          : null;
  const nextRankMeta = nextRankCode ? RANK_META[nextRankCode] : null;
  const weeksToUnlock = Math.max(0, REQUIRED_QUALIFIED_WEEKS - totalQualifiedWeeks);

  return {
    policyCode: REWARD_POLICY_CODE,
    policyVersion: REWARD_POLICY_VERSION,
    requiredWeeks: REQUIRED_QUALIFIED_WEEKS,
    rewardCapMinor: REWARD_CAP_MINOR,
    wholeCoursesOnly: WHOLE_COURSES_ONLY,
    rankCode,
    rankMeta,
    nextRankMeta,
    isUnlocked,
    needsRankRecovery,
    recoveryRequiredMeta,
    weeksToUnlock,
    periods,
    qualifiedPeriods,
    excludedPeriods,
    totalQualifiedWeeks,
    consumedQualifiedWeeks,
    reservedQualifiedWeeks,
    unconsumedQualifiedWeeks,
    freeQualifiedWeeks,
    fillPercent,
    pressurePercent,
    surplusWeeks,
    weeksRemainingToFull,
    isFull,
    isReconciliationBlocked,
    canClaim,
    isBoiling,
    activeSnapshot,
    paidCycles,
    revokedCycles,
    nextReviewDate: activeSnapshot?.reviewDate || nextAnnualRewardReviewDate(now.toISOString()),
  };
}

function buildNextSnapshotIfReady({ qualifiedPeriods, consumedPeriodIds, existingCycles, qualifiedAt, periodDrawLineage = {} }) {
  const remainingQualified = qualifiedPeriods.filter((p) => !consumedPeriodIds.has(p.id));
  const remainingWeeks = remainingQualified.reduce((sum, p) => sum + (Number(p.weeks) || 0), 0);
  if (remainingWeeks < REQUIRED_QUALIFIED_WEEKS) return null;

  const batch = [];
  let sumWeeks = 0;
  for (const period of remainingQualified) {
    if (sumWeeks >= REQUIRED_QUALIFIED_WEEKS) break;
    batch.push(period);
    sumWeeks += Number(period.weeks) || 0;
  }
  if (sumWeeks < REQUIRED_QUALIFIED_WEEKS) return null;

  const periodIds = batch.map((p) => p.id);
  const eligiblePlatformFeeMinor = batch.reduce((sum, p) => sum + (Number(p.platformFeeMinor) || 0), 0);
  const inheritedDraw = periodIds.map((id) => periodDrawLineage[id]).find(Boolean) || null;
  const seq = existingCycles.length + 1;

  return {
    id: `cycle-toty-${new Date(qualifiedAt).getFullYear()}-v2-${String(seq).padStart(2, '0')}`,
    policyCode: REWARD_POLICY_CODE,
    policyVersion: REWARD_POLICY_VERSION,
    requiredWeeks: REQUIRED_QUALIFIED_WEEKS,
    periodIds,
    eligiblePlatformFeeMinor,
    drawRecord: inheritedDraw ? { ...inheritedDraw, inheritedByLineage: true } : null,
    rewardRateBps: inheritedDraw ? inheritedDraw.rateBps : null,
    rewardAmountMinor: null,
    charityContributionMinor: null,
    platformRetainedMinor: null,
    capApplied: false,
    zeroReconciliation: false,
    qualifiedAt,
    reviewDate: nextAnnualRewardReviewDate(qualifiedAt),
    status: 'eligible',
    reconciliationRequired: false,
    revokedReason: null,
    revokedAt: null,
    receiptId: null,
    paidAt: null,
    consumedWeeks: 0,
  };
}

/**
 * Xử lý chuyển trạng thái Rank (LC-AUD-07 & Điều 11):
 * - streak_reset / failed_period giữ nguyên rank: KHÔNG thu hồi quyền thưởng đang mở.
 * - demoted (rankAfter < rankBefore) giữa qualifiedAt và hoàn tất chi trả:
 *     đóng chu kỳ đang mở sang status='revoked' (reason='DEMOTED'),
 *     giải phóng kỳ hợp lệ bằng hiệu tập, đặt recoveryRequiredRankCode=rankBefore,
 *     bảo toàn lineage R nếu chu kỳ đã từng xác định tỷ lệ, và KHÔNG xóa tổng tuần lịch sử.
 */
export function applyTutorRankTransitionState(
  pool,
  { eventType = 'streak_reset', rankBefore, rankAfter, occurredAt = new Date().toISOString() } = {},
) {
  const beforeCode = RANK_META[rankBefore] ? rankBefore : pool?.rankCode || 'standard';
  const afterCode = RANK_META[rankAfter] ? rankAfter : beforeCode;
  const beforeOrder = RANK_META[beforeCode].order;
  const afterOrder = RANK_META[afterCode].order;

  if (eventType !== 'demoted' || afterOrder >= beforeOrder) {
    return {
      ...pool,
      rankCode: afterCode,
      // Keep recovery requirement until rank >= recoveryRequiredRankCode
      recoveryRequiredRankCode:
        pool?.recoveryRequiredRankCode && afterOrder >= (RANK_META[pool.recoveryRequiredRankCode]?.order ?? 99)
          ? null
          : pool?.recoveryRequiredRankCode || null,
    };
  }

  const nextLineage = { ...(pool?.periodDrawLineage || {}) };
  const nextCycles = (pool?.cycles || []).map((cycle) => {
    if (!isCycleOpen(cycle)) return cycle;
    const qualifiedMs = Date.parse(cycle.qualifiedAt || '');
    const occurredMs = Date.parse(occurredAt);
    if (Number.isFinite(qualifiedMs) && Number.isFinite(occurredMs) && occurredMs < qualifiedMs) {
      return cycle;
    }
    if (cycle.drawRecord && Array.isArray(cycle.periodIds)) {
      for (const pid of cycle.periodIds) {
        if (!nextLineage[pid]) nextLineage[pid] = cycle.drawRecord;
      }
    }
    return {
      ...cycle,
      status: 'revoked',
      revokedReason: 'DEMOTED',
      revokedAt: occurredAt,
      consumedWeeks: 0,
    };
  });

  const existingRecoveryOrder = pool?.recoveryRequiredRankCode
    ? RANK_META[pool.recoveryRequiredRankCode]?.order ?? 0
    : 0;
  const recoveryRequiredRankCode =
    beforeOrder > existingRecoveryOrder ? beforeCode : pool?.recoveryRequiredRankCode || beforeCode;

  return {
    ...pool,
    rankCode: afterCode,
    recoveryRequiredRankCode,
    periodDrawLineage: nextLineage,
    cycles: nextCycles,
  };
}

export function claimTutorRewardCycleState(state, actor, { cycleId, now = new Date(), rng = cryptoUnitFloat } = {}) {
  if (!actor?.id || actor.role !== 'tutor') {
    return { error: 'Chỉ gia sư đang đăng nhập mới có thể thao tác xả thưởng.' };
  }
  if (actor.status === 'suspended' || actor.appealOnly) {
    return { error: 'Tài khoản đang bị tạm đình chỉ nên không thể nhận chi thưởng.' };
  }

  const profile = profileForTutor(state, actor.id);
  const tutorId = profile?.id || actor.tutorProfileId || actor.id;
  const accountId = accountForTutor(state, tutorId) || actor.id;
  const pools = state?.tutorRewardPools || {};
  const pool = getTutorRewardPool(state, tutorId, accountId);

  if (pool.rankCode !== 'tutor_of_the_year') {
    return { error: LOCKED_REWARD_MESSAGE };
  }

  if (cycleId) {
    const alreadyDone = (pool.cycles || []).find((c) => c.id === cycleId && isCycleConsumed(c));
    if (alreadyDone) {
      const summaryAfter = computeRewardPoolSummary(pool, now);
      return {
        ok: true,
        idempotent: true,
        state,
        cycle: alreadyDone,
        receiptId: alreadyDone.receiptId,
        eligiblePlatformFeeMinor: alreadyDone.eligiblePlatformFeeMinor,
        drawRecord: alreadyDone.drawRecord,
        rewardRateBps: alreadyDone.rewardRateBps,
        rewardAmountMinor: alreadyDone.rewardAmountMinor,
        charityContributionMinor: alreadyDone.charityContributionMinor || 0,
        platformRetainedMinor: alreadyDone.platformRetainedMinor || 0,
        zeroReconciliation: Boolean(alreadyDone.zeroReconciliation),
        consumedWeeks: alreadyDone.consumedWeeks,
        remainingWeeks: summaryAfter.unconsumedQualifiedWeeks,
      };
    }
  }

  const summary = computeRewardPoolSummary(pool, now);
  if (summary.needsRankRecovery) {
    return {
      error: `Bạn cần phục hồi ít nhất danh hiệu ${summary.recoveryRequiredMeta?.label} trước khi xét chu kỳ thưởng mới.`,
    };
  }

  const targetCycle = cycleId
    ? (pool.cycles || []).find((c) => c.id === cycleId && isCycleOpen(c))
    : summary.activeSnapshot;

  if (!targetCycle) {
    return { error: 'Chưa đủ 48 tuần đạt chuẩn hoặc hiện không có chu kỳ thưởng chờ xả.' };
  }

  if (
    targetCycle.reconciliationRequired ||
    targetCycle.status === 'reconciliation_required' ||
    targetCycle.status === 'unknown' ||
    targetCycle.status === 'hold'
  ) {
    return {
      error: 'Chu kỳ đang ở trạng thái tạm giữ/chờ đối soát; hệ thống bảo vệ không trừ tuần tích luỹ.',
    };
  }

  if (summary.unconsumedQualifiedWeeks < REQUIRED_QUALIFIED_WEEKS || targetCycle.status !== 'eligible') {
    return { error: 'Chưa đủ 48 tuần đạt chuẩn để mở van xả thưởng.' };
  }

  const stamp = now.toISOString();
  const eligiblePlatformFeeMinor = Math.max(
    0,
    Math.round(Number(targetCycle.eligiblePlatformFeeMinor) || 0),
  );

  // Reuse existing immutable drawRecord (or lineage inherited draw) — NEVER redraw!
  const drawRecord =
    targetCycle.drawRecord ||
    drawRewardRateV2({ rng, now, cycleId: targetCycle.id });

  const allocation = computeRewardAllocationV2(eligiblePlatformFeeMinor, drawRecord.rateBps);
  const consumedWeeks = targetCycle.requiredWeeks || REQUIRED_QUALIFIED_WEEKS;

  // Điều 12: F = 0 hoặc T = 0 sau làm tròn -> đối soát 0đ, KHÔNG gọi payout hay tạo receipt giả
  const existingReceiptCount = Object.values(pools).reduce(
    (count, item) => count + (item?.cycles || []).filter((c) => Boolean(c.receiptId)).length,
    0,
  );
  const receiptId = allocation.isZeroReconciliation
    ? null
    : `RCP-TOTY-V2-${now.getFullYear()}-${String(existingReceiptCount + 1).padStart(4, '0')}`;

  const finalizedCycle = {
    ...targetCycle,
    policyVersion: REWARD_POLICY_VERSION,
    eligiblePlatformFeeMinor,
    drawRecord,
    rewardRateBps: allocation.rateBps,
    rewardAmountMinor: allocation.tutorRewardMinor,
    charityRateBps: allocation.charityRateBps,
    charityContributionMinor: allocation.charityContributionMinor,
    platformRetainedMinor: allocation.platformRetainedMinor,
    capApplied: allocation.capApplied,
    zeroReconciliation: allocation.isZeroReconciliation,
    status: allocation.isZeroReconciliation ? 'completed_zero' : 'paid',
    reconciliationRequired: false,
    receiptId,
    paidAt: stamp,
    consumedWeeks,
  };

  const updatedCycles = (pool.cycles || []).map((c) => (c.id === targetCycle.id ? finalizedCycle : c));
  const consumedPeriodIds = new Set(
    updatedCycles.filter(isCycleConsumed).flatMap((c) => c.periodIds || []),
  );
  const nextSnapshot = buildNextSnapshotIfReady({
    qualifiedPeriods: summary.qualifiedPeriods,
    consumedPeriodIds,
    existingCycles: updatedCycles,
    qualifiedAt: stamp,
    periodDrawLineage: pool.periodDrawLineage || {},
  });
  const finalCycles = nextSnapshot ? [...updatedCycles, nextSnapshot] : updatedCycles;

  const updatedPool = {
    ...pool,
    tutorId,
    accountId,
    policyVersion: REWARD_POLICY_VERSION,
    cycles: finalCycles,
  };
  const updatedSummary = computeRewardPoolSummary(updatedPool, now);

  // Update Tutor wallet ONLY when T > 0 (Điều 12: T = 0 does not create fake payout receipt)
  const existingWallet = state.wallets?.[accountId] || {
    accountId,
    availableBalance: 0,
    escrowBalance: 0,
    ledger: [],
  };
  let nextWallet = existingWallet;
  if (!allocation.isZeroReconciliation && allocation.tutorRewardMinor > 0) {
    const txId = `tx-reward-${receiptId.toLowerCase()}`;
    const alreadyCredited = (existingWallet.ledger || []).some(
      (tx) => tx.id === txId || tx.refId === receiptId,
    );
    if (!alreadyCredited) {
      const rewardLedgerEntry = {
        id: txId,
        type: 'annual_reward_credit',
        amount: allocation.tutorRewardMinor,
        refId: receiptId,
        cycleId: finalizedCycle.id,
        status: 'completed',
        createdAt: stamp,
        description: `Thưởng Tutor Rewards V2.0 (48 tuần · R=${allocation.ratePercentDisplay} của F=${new Intl.NumberFormat('vi-VN').format(eligiblePlatformFeeMinor)} đ · Quỹ Trẻ Em +${new Intl.NumberFormat('vi-VN').format(allocation.charityContributionMinor)} đ · Bảo lưu ${updatedSummary.unconsumedQualifiedWeeks} tuần)`,
      };
      nextWallet = {
        ...existingWallet,
        availableBalance: Number(existingWallet.availableBalance || 0) + allocation.tutorRewardMinor,
        ledger: [rewardLedgerEntry, ...(existingWallet.ledger || [])],
      };
    }
  }

  // Append D > 0 to Charity Fund Pool (trích từ doanh thu phí sàn — Điều 8 & 9)
  const existingCharity = state.charityFundPool || createDefaultCharityFundPool();
  const charityEntryId = `chf-${finalizedCycle.id}`;
  const charityExists = (existingCharity.entries || []).some((e) => e.id === charityEntryId);
  const nextCharityFundPool =
    allocation.charityContributionMinor > 0 && !charityExists
      ? {
          ...existingCharity,
          entries: [
            {
              id: charityEntryId,
              cycleId: finalizedCycle.id,
              tutorRef: `Chu kỳ ${finalizedCycle.id} (${profile?.name || 'Gia sư của năm'})`,
              sourcePlatformFeeMinor: eligiblePlatformFeeMinor,
              rewardRateBps: allocation.rateBps,
              charityRateBps: allocation.charityRateBps,
              amountMinor: allocation.charityContributionMinor,
              status: 'pending_reconciliation',
              allocatedAt: stamp,
              transferredAt: null,
              purpose: 'Phân bổ từ doanh thu phí nền tảng theo Điều 8–9 Thể lệ Rewards V2.0',
              note: `R = ${allocation.ratePercentDisplay} < 50% ⇒ D = ${allocation.charityRateDisplay} × F. Không khấu trừ từ thưởng Tutor hay học phí Learner.`,
            },
            ...(existingCharity.entries || []),
          ],
        }
      : existingCharity;

  const nextState = {
    ...state,
    tutorRewardPools: {
      ...pools,
      [tutorId]: updatedPool,
    },
    wallets: {
      ...state.wallets,
      [accountId]: nextWallet,
    },
    charityFundPool: nextCharityFundPool,
  };

  const fmtVnd = (n) => `${new Intl.NumberFormat('vi-VN').format(n)} đ`;
  const notification = {
    recipientId: accountId,
    type: 'annual_reward_paid',
    title: allocation.isZeroReconciliation
      ? 'Đã đối soát chu kỳ Tutor Rewards V2.0 (0 đ)'
      : 'Đã nhận thưởng Tutor Rewards V2.0',
    message: allocation.isZeroReconciliation
      ? `Chu kỳ ${finalizedCycle.id} đã đóng bằng đối soát 0 đ (F=${fmtVnd(eligiblePlatformFeeMinor)}). Còn ${updatedSummary.unconsumedQualifiedWeeks} tuần bảo lưu.`
      : `Biên nhận ${receiptId}: R=${allocation.ratePercentDisplay} × F=${fmtVnd(eligiblePlatformFeeMinor)} ⇒ +${fmtVnd(allocation.tutorRewardMinor)} vào ví${allocation.charityContributionMinor > 0 ? ` · Quỹ Trẻ Em +${fmtVnd(allocation.charityContributionMinor)} từ doanh thu sàn` : ''}. Còn ${updatedSummary.unconsumedQualifiedWeeks} tuần bảo lưu.`,
    link: '/tutor/rewards',
  };

  return {
    ok: true,
    state: nextState,
    cycle: finalizedCycle,
    receiptId,
    eligiblePlatformFeeMinor,
    drawRecord,
    rewardRateBps: allocation.rateBps,
    rewardAmountMinor: allocation.tutorRewardMinor,
    charityRateBps: allocation.charityRateBps,
    charityContributionMinor: allocation.charityContributionMinor,
    platformRetainedMinor: allocation.platformRetainedMinor,
    capApplied: allocation.capApplied,
    zeroReconciliation: allocation.isZeroReconciliation,
    consumedWeeks,
    remainingWeeks: updatedSummary.unconsumedQualifiedWeeks,
    notification,
  };
}
