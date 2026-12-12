import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOMAIN_STORAGE_KEY,
  claimTutorRewardCycle,
  createDemoState,
  restoreDemoState,
} from '../src/features/domain/demoDomain.js';
import {
  CELEBRATION_THANK_YOU_MESSAGE,
  CHARITY_FUND_NAME,
  LOCKED_REWARD_MESSAGE,
  REWARD_CAP_MINOR,
  REWARD_POLICY_CODE,
  REWARD_POLICY_VERSION,
  applyTutorRankTransitionState,
  computeRewardAllocationV2,
  computeRewardPoolSummary,
  drawRewardRateV2,
  getTutorRewardPool,
  nextAnnualRewardReviewDate,
  roundHalfUpBps,
  summarizeCharityFundPool,
} from '../src/features/tutor/tutorRewardsModel.js';

const testClock = new Date('2026-10-05T09:00:00+07:00');

function makeMemoryStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
  };
}

function fixedRng(values) {
  let idx = 0;
  return () => values[Math.min(idx++, values.length - 1)];
}

test('TRW-01: verbatim copy strings & V2.0 constants match requirements exactly', () => {
  assert.equal(LOCKED_REWARD_MESSAGE, 'Tính năng này bạn cần thăng hạng để mở khoá');
  assert.equal(
    CELEBRATION_THANK_YOU_MESSAGE,
    'Bạn đã nhận được phần thưởng xứng đáng cho 1 năm cống hiến với hệ thống gia sư của chúng tôi. Chúng tôi chân thành cảm ơn những công lao và đóng góp to lớn cùng sự nhiệt huyết của bạn đối với sự nghiệp dạy học. Một lần nữa cảm ơn bạn đã chọn chúng tôi làm nơi đồng hành gắn bó và trao chọn niềm tin để cùng xây dựng, chắp cánh tương lai. Mong rằng sau này TutorNearMe sẽ tiếp tục được sát cánh cùng bạn trên con đường thắp sáng ước mơ.',
  );
  assert.equal(REWARD_POLICY_VERSION, 'V2.0');
  assert.equal(REWARD_CAP_MINOR, 40_000_000);
  assert.equal(CHARITY_FUND_NAME, 'Quỹ Quyên Góp Trẻ Em Nghèo Học Tập');
});

test('TRW-02: locked state blocks non tutor_of_the_year tutors (inspiring/elite/standard)', () => {
  const state = createDemoState(testClock);
  const maiAnh = state.users.find((u) => u.username === 'maianh');
  assert.ok(maiAnh, 'maianh demo tutor must exist');

  const pool = getTutorRewardPool(state, maiAnh.tutorProfileId, maiAnh.id);
  const summary = computeRewardPoolSummary(pool, testClock);
  assert.equal(summary.rankCode, 'inspiring');
  assert.equal(summary.isUnlocked, false);
  assert.equal(summary.isBoiling, false);
  assert.equal(summary.canClaim, false);
  assert.equal(summary.totalQualifiedWeeks, 24);
  assert.equal(summary.weeksToUnlock, 24);

  const claimAttempt = claimTutorRewardCycle(state, maiAnh, { now: testClock });
  assert.equal(claimAttempt.error, LOCKED_REWARD_MESSAGE);
  assert.equal(claimAttempt.state, undefined);

  const newTutor = { id: 'tutor-fresh', role: 'tutor', status: 'active' };
  const freshPool = getTutorRewardPool(state, 'tutor-fresh', newTutor.id);
  const freshSummary = computeRewardPoolSummary(freshPool, testClock);
  assert.equal(freshSummary.rankCode, 'standard');
  assert.equal(freshSummary.isUnlocked, false);
  assert.equal(claimTutorRewardCycle(state, newTutor, { now: testClock }).error, LOCKED_REWARD_MESSAGE);
});

test('TRW-03: V2.0 snapshot uses settled platform fee F (NOT tutor income) and NEVER shows fake pre-draw R/T', () => {
  const state = createDemoState(testClock);
  const giaBao = state.users.find((u) => u.username === 'giabao');
  const pool = getTutorRewardPool(state, giaBao.tutorProfileId, giaBao.id);
  const summary = computeRewardPoolSummary(pool, testClock);

  assert.equal(summary.policyCode, REWARD_POLICY_CODE);
  assert.equal(summary.policyVersion, 'V2.0');
  assert.equal(summary.isUnlocked, true);
  assert.equal(summary.isBoiling, true);
  assert.equal(summary.canClaim, true);
  assert.equal(summary.totalQualifiedWeeks, 56);
  assert.equal(summary.reservedQualifiedWeeks, 48);
  assert.equal(summary.freeQualifiedWeeks, 8);
  assert.equal(summary.excludedPeriods.length, 1);
  // First 12 qualified periods sum gross 58,800,000 * 15% = 8,820,000 platform fee F
  assert.equal(summary.activeSnapshot?.eligiblePlatformFeeMinor, 8_820_000);
  // Pre-draw R and T MUST be null (never fake pre-draw result!)
  assert.equal(summary.activeSnapshot?.drawRecord, null);
  assert.equal(summary.activeSnapshot?.rewardRateBps, null);
  assert.equal(summary.activeSnapshot?.rewardAmountMinor, null);
  assert.equal(summary.nextReviewDate, '2026-09-01');
});

test('TRW-04: V2.0 two-tier draw (95%/5%), 40M cap, D before cap, and exact T + D + P === F', () => {
  // Common tier (95%): uTier = 0.40 -> [3000..4999]
  const commonDraw = drawRewardRateV2({ rng: fixedRng([0.4, 0.5]), now: testClock, cycleId: 'c-1' });
  assert.equal(commonDraw.tier, 'common');
  assert.equal(commonDraw.rateBps, 4000); // 40.00%

  // High tier (5%): uTier = 0.96 -> [5000..8000]
  const highDraw = drawRewardRateV2({ rng: fixedRng([0.96, 0.9999]), now: testClock, cycleId: 'c-2' });
  assert.equal(highDraw.tier, 'high');
  assert.equal(highDraw.rateBps, 8000); // 80.00%

  // Normal common allocation: F = 10,000,000, R = 40% -> T = 4,000,000, D = 1,000,000, P = 5,000,000
  const allocCommon = computeRewardAllocationV2(10_000_000, 4000);
  assert.equal(allocCommon.tutorRewardMinor, 4_000_000);
  assert.equal(allocCommon.charityContributionMinor, 1_000_000);
  assert.equal(allocCommon.platformRetainedMinor, 5_000_000);
  assert.equal(allocCommon.tutorRewardMinor + allocCommon.charityContributionMinor + allocCommon.platformRetainedMinor, 10_000_000);

  // High tier allocation: F = 50,000,000, R = 80% -> T = 40,000,000 (exact 40M cap), D = 0, P = 10,000,000
  const allocHigh = computeRewardAllocationV2(50_000_000, 8000);
  assert.equal(allocHigh.tutorRewardMinor, 40_000_000);
  assert.equal(allocHigh.capApplied, false);
  assert.equal(allocHigh.charityContributionMinor, 0);
  assert.equal(allocHigh.platformRetainedMinor, 10_000_000);
  assert.equal(allocHigh.tutorRewardMinor + allocHigh.charityContributionMinor + allocHigh.platformRetainedMinor, 50_000_000);

  // Cap + D before cap rule (Điều 8): F = 120,000,000, R = 40%
  // rawT = 48M -> capped T = 40M; D MUST be computed on R BEFORE cap = 10% * 120M = 12M (NOT 20M!)
  const allocCapped = computeRewardAllocationV2(120_000_000, 4000);
  assert.equal(allocCapped.capApplied, true);
  assert.equal(allocCapped.tutorRewardMinor, 40_000_000);
  assert.equal(allocCapped.charityContributionMinor, 12_000_000);
  assert.equal(allocCapped.platformRetainedMinor, 68_000_000);
  assert.equal(allocCapped.tutorRewardMinor + allocCapped.charityContributionMinor + allocCapped.platformRetainedMinor, 120_000_000);
});

test('TRW-05: valve release credits Tutor wallet (T), appends Charity Fund tank (D), preserves 8w & is idempotent', () => {
  const state = createDemoState(testClock);
  const giaBao = state.users.find((u) => u.username === 'giabao');
  const initialBalance = state.wallets[giaBao.id].availableBalance;
  const initialLedgerLen = state.wallets[giaBao.id].ledger.length;
  const initialCharity = summarizeCharityFundPool(state.charityFundPool);

  // Deterministic common tier draw: R = 40.00% (4000 bps), D = 10.00% (1000 bps)
  const result = claimTutorRewardCycle(state, giaBao, {
    cycleId: 'cycle-toty-2026-v2-01',
    now: testClock,
    rng: fixedRng([0.3, 0.5]),
  });

  assert.equal(result.ok, true);
  assert.equal(result.consumedWeeks, 48);
  assert.equal(result.remainingWeeks, 8);
  assert.equal(result.eligiblePlatformFeeMinor, 8_820_000);
  assert.equal(result.rewardRateBps, 4000);
  assert.equal(result.rewardAmountMinor, 3_528_000);
  assert.equal(result.charityContributionMinor, 882_000);
  assert.equal(result.platformRetainedMinor, 4_410_000);
  assert.equal(
    result.rewardAmountMinor + result.charityContributionMinor + result.platformRetainedMinor,
    result.eligiblePlatformFeeMinor,
  );
  assert.ok(result.receiptId.startsWith('RCP-TOTY-V2-'));

  // Wallet arithmetic parity
  const nextWallet = result.state.wallets[giaBao.id];
  assert.equal(nextWallet.availableBalance, initialBalance + 3_528_000);
  assert.equal(nextWallet.ledger.length, initialLedgerLen + 1);
  assert.equal(nextWallet.ledger[0].type, 'annual_reward_credit');
  assert.equal(nextWallet.ledger[0].amount, 3_528_000);

  // Charity Fund Pool live tank update (sum(entries) === totalAllocatedMinor)
  const nextCharity = summarizeCharityFundPool(result.state.charityFundPool);
  assert.equal(nextCharity.entryCount, initialCharity.entryCount + 1);
  assert.equal(nextCharity.totalAllocatedMinor, initialCharity.totalAllocatedMinor + 882_000);
  assert.equal(nextCharity.pendingTransferMinor, initialCharity.pendingTransferMinor + 882_000);
  assert.equal(nextCharity.totalTransferredMinor + nextCharity.pendingTransferMinor, nextCharity.totalAllocatedMinor);

  // Idempotent replay does NOT double-credit wallet or double-append Charity Fund
  const replay = claimTutorRewardCycle(result.state, giaBao, {
    cycleId: 'cycle-toty-2026-v2-01',
    now: testClock,
    rng: fixedRng([0.99, 0.99]),
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.idempotent, true);
  assert.equal(replay.rewardRateBps, 4000, 'must NEVER redraw on replay');
  assert.equal(replay.state.wallets[giaBao.id].availableBalance, initialBalance + 3_528_000);
  assert.equal(summarizeCharityFundPool(replay.state.charityFundPool).totalAllocatedMinor, nextCharity.totalAllocatedMinor);
});

test('TRW-06: Điều 12 zero-reconciliation (F = 0) closes cleanly without fake payout receipt or wallet credit', () => {
  const state = createDemoState(testClock);
  const giaBao = state.users.find((u) => u.username === 'giabao');
  const zeroPool = structuredClone(state.tutorRewardPools['quoc-bao']);
  zeroPool.cycles[0].eligiblePlatformFeeMinor = 0;

  const initialBalance = state.wallets[giaBao.id].availableBalance;
  const initialLedgerLen = state.wallets[giaBao.id].ledger.length;

  const res = claimTutorRewardCycle(
    { ...state, tutorRewardPools: { ...state.tutorRewardPools, 'quoc-bao': zeroPool } },
    giaBao,
    { cycleId: zeroPool.cycles[0].id, now: testClock, rng: fixedRng([0.2, 0.25]) },
  );

  assert.equal(res.ok, true);
  assert.equal(res.zeroReconciliation, true);
  assert.equal(res.receiptId, null, 'must NOT fabricate fake payout receipt for 0đ');
  assert.equal(res.rewardAmountMinor, 0);
  assert.equal(res.cycle.status, 'completed_zero');
  assert.equal(res.state.wallets[giaBao.id].availableBalance, initialBalance);
  assert.equal(res.state.wallets[giaBao.id].ledger.length, initialLedgerLen);
});

test('TRW-07: LC-AUD-07 demotion revokes open snapshot (preserving periods & total history), while streak_reset does NOT revoke', () => {
  const state = createDemoState(testClock);
  const basePool = structuredClone(state.tutorRewardPools['quoc-bao']);

  // 1. streak_reset keeping rank -> MUST NOT revoke open eligible cycle
  const afterStreakReset = applyTutorRankTransitionState(basePool, {
    eventType: 'streak_reset',
    rankBefore: 'tutor_of_the_year',
    rankAfter: 'tutor_of_the_year',
    occurredAt: '2026-09-10T10:00:00+07:00',
  });
  assert.equal(afterStreakReset.cycles[0].status, 'eligible');
  assert.equal(afterStreakReset.recoveryRequiredRankCode, null);

  // 2. Official demoted (tutor_of_the_year -> inspiring) -> revokes open cycle, keeps all 56 historical weeks free via set-difference!
  const afterDemotion = applyTutorRankTransitionState(basePool, {
    eventType: 'demoted',
    rankBefore: 'tutor_of_the_year',
    rankAfter: 'inspiring',
    occurredAt: '2026-09-15T10:00:00+07:00',
  });
  assert.equal(afterDemotion.rankCode, 'inspiring');
  assert.equal(afterDemotion.recoveryRequiredRankCode, 'tutor_of_the_year');
  assert.equal(afterDemotion.cycles[0].status, 'revoked');
  assert.equal(afterDemotion.cycles[0].revokedReason, 'DEMOTED');
  assert.equal(afterDemotion.cycles[0].consumedWeeks, 0);

  const summaryAfterDemotion = computeRewardPoolSummary(afterDemotion, testClock);
  assert.equal(summaryAfterDemotion.totalQualifiedWeeks, 56, 'historical weeks must NEVER be erased');
  assert.equal(summaryAfterDemotion.consumedQualifiedWeeks, 0);
  assert.equal(summaryAfterDemotion.reservedQualifiedWeeks, 0);
  assert.equal(summaryAfterDemotion.freeQualifiedWeeks, 56, 'revoked periods released via set-difference');
  assert.equal(summaryAfterDemotion.needsRankRecovery, true);
  assert.equal(summaryAfterDemotion.canClaim, false);
});

test('TRW-08: review date helper, ROUND_HALF_UP, and Gate 10 legacy V1.0 -> V2.0 storage migration', () => {
  assert.equal(nextAnnualRewardReviewDate('2026-01-01T00:00:00+07:00'), '2026-01-01');
  assert.equal(nextAnnualRewardReviewDate('2026-01-02T09:00:00+07:00'), '2026-03-01');
  assert.equal(nextAnnualRewardReviewDate('2026-05-15T12:00:00+07:00'), '2026-06-01');
  assert.equal(nextAnnualRewardReviewDate('2026-08-28T10:00:00+07:00'), '2026-09-01');
  assert.equal(nextAnnualRewardReviewDate('2026-09-02T10:00:00+07:00'), '2027-01-01');
  assert.equal(roundHalfUpBps(100, 150), 2); // 1.5 -> 2 (ROUND_HALF_UP)

  // Simulate Real Prior-Version Legacy V1.0 localStorage snapshot (missing charityFundPool & V2.0 fields)
  const legacyState = createDemoState(testClock);
  delete legacyState.charityFundPool;
  legacyState.tutorRewardPools['quoc-bao'] = {
    tutorId: 'quoc-bao',
    accountId: 'demo-tutor',
    rankCode: 'tutor_of_the_year',
    periods: legacyState.tutorRewardPools['quoc-bao'].periods.map((p) => {
      const { platformFeeMinor, feeBaseMinor, platformFeeBps, ...oldPeriod } = p;
      return oldPeriod;
    }),
    cycles: [
      {
        id: 'cycle-toty-2026-01',
        policyCode: REWARD_POLICY_CODE,
        requiredWeeks: 48,
        periodIds: legacyState.tutorRewardPools['quoc-bao'].periods.slice(0, 12).map((p) => p.id),
        eligibleIncomeMinor: 42_000_000,
        rewardRateBps: 2000,
        rewardAmountMinor: 8_400_000,
        qualifiedAt: '2026-08-28T10:00:00+07:00',
        reviewDate: '2026-09-01',
        status: 'eligible',
        receiptId: null,
        paidAt: null,
        consumedWeeks: 0,
      },
    ],
  };

  const storage = makeMemoryStorage({
    [DOMAIN_STORAGE_KEY]: JSON.stringify(legacyState),
  });
  const migrated = restoreDemoState(storage, testClock);

  assert.ok(migrated.charityFundPool?.entries?.length >= 3, 'charityFundPool must be hydrated symmetrically');
  const migratedCycle = migrated.tutorRewardPools['quoc-bao'].cycles[0];
  assert.equal(migratedCycle.policyVersion, 'V2.0');
  assert.equal(migratedCycle.eligiblePlatformFeeMinor, 8_820_000);
  assert.equal(migratedCycle.rewardRateBps, null, 'open V1.0 cycle migrated to V2.0 must NOT keep fake pre-draw rate');
});


test('TRW-09: Charity Fund is separated into public/learner/tutor screens with giant toy gift box & full policy', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');

  const webSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
  const rewardsSrc = fs.readFileSync(path.join(webSrc, 'features/tutor/TutorRewardsPage.jsx'), 'utf8');
  const charitySrc = fs.readFileSync(path.join(webSrc, 'features/charity/CharityFundPage.jsx'), 'utf8');
  const legalSrc = fs.readFileSync(path.join(webSrc, 'features/public/LegalPoliciesPage.jsx'), 'utf8');
  const { REWARDS_V2_ARTICLES } = await import('../src/data/legalPolicyDocuments.js');
  const giftBoxSrc = fs.readFileSync(path.join(webSrc, 'features/charity/GiantToyGiftBox.jsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(webSrc, 'App.jsx'), 'utf8');
  const learnerNavSrc = fs.readFileSync(path.join(webSrc, 'features/learner/LearnerHeader.jsx'), 'utf8');
  const tutorHeaderSrc = fs.readFileSync(path.join(webSrc, 'features/tutor/TutorHeader.jsx'), 'utf8');
  const tutorSidebarSrc = fs.readFileSync(path.join(webSrc, 'features/tutor/TutorSidebar.jsx'), 'utf8');
  const tutorDashboardSrc = fs.readFileSync(path.join(webSrc, 'features/tutor/TutorDashboard.jsx'), 'utf8');
  const publicChromeSrc = fs.readFileSync(path.join(webSrc, 'features/public/PublicChrome.jsx'), 'utf8');

  // 1. Complete separation on TutorRewardsPage
  assert.doesNotMatch(rewardsSrc, /CharityFundTankSection|charity-fund-tank-section|summarizeCharityFundPool/);
  assert.match(rewardsSrc, /to="\/tutor\/charity"/);

  // 2. CharityFundPage renders system contribution total -> GiantToyGiftBox -> Gratitude -> Regulations ONLY (no ledger/KPIs)
  assert.match(charitySrc, /summarizeCharityFundPool/);
  assert.doesNotMatch(charitySrc, /REWARDS_V2_ARTICLES/);
  assert.equal((charitySrc.match(/to="\/policies\?tab=rewards"/g) || []).length, 1);
  assert.equal(REWARDS_V2_ARTICLES.length, 15);
  assert.ok(REWARDS_V2_ARTICLES.every(article => article.number && article.title && article.body));
  assert.match(legalSrc, /activeTab === 'rewards'[\s\S]*?REWARDS_V2_ARTICLES\.map\([\s\S]*?article\.number[\s\S]*?article\.title[\s\S]*?article\.body/);
  assert.match(charitySrc, /GiantToyGiftBox/);
  assert.match(charitySrc, /apiMode && canReadBalance && <LedgerBalance key=\{user\.context\} \/>/);
  assert.match(charitySrc, /!authenticated && \([\s\S]*?<AuthLink to="\/charity"[^>]*>[\s\S]*?Đăng nhập để xem số dư quỹ[\s\S]*?\)\}/);
  assert.match(charitySrc, /!apiMode && authenticated && role !== 'guest' && <div[\s\S]*?charity-total-allocated/);
  assert.match(charitySrc, /function LedgerBalance\(\)[\s\S]*?apiClient\('\/api\/charity-fund\/balance'[\s\S]*?charity-total-allocated/);
  assert.match(charitySrc, /charity-total-allocated/);
  assert.match(charitySrc, /charity-gratitude-message/);
  assert.match(charitySrc, /charity-policy-section/);
  assert.match(charitySrc, /100% do hệ thống.*Không nhận nạp tiền từ người dùng/i);
  assert.match(charitySrc, /Lời cảm ơn/);
  assert.doesNotMatch(charitySrc, /charity-ledger-section|Sổ phân bổ công khai|chf-kpi-grid/);

  const totalPos = charitySrc.indexOf('charity-total-allocated');
  const boxPos = charitySrc.indexOf('<GiantToyGiftBox');
  const gratitudePos = charitySrc.indexOf('charity-gratitude-message');
  const policyPos = charitySrc.indexOf('charity-policy-section');
  assert.ok(
    totalPos > 0 && boxPos > totalPos && gratitudePos > boxPos && policyPos > gratitudePos,
    'Expected order: system contribution total -> GiantToyGiftBox -> gratitude message -> regulations/policy',
  );

  assert.match(giftBoxSrc, /giant-toy-giftbox/);
  assert.doesNotMatch(giftBoxSrc, /<button|Chạm vào hộp quà|TOY_TAGS|Gấu bông ấm áp|Xe ô tô|Khối xếp hình/);

  // 3. Routes: /charity public (unprotected), /learner/charity (learner), /tutor/charity (tutor)
  assert.match(appSrc, /<Route path="\/charity" element=\{<CharityFundPage shellMode="auto" \/>\} \/>/);
  assert.match(appSrc, /<Route path="\/learner\/charity" element=\{<Protected role="learner"><CharityFundPage shellMode="learner" \/><\/Protected>\} \/>/);
  assert.match(appSrc, /<Route path="\/tutor\/charity" element=\{<Protected role="tutor"><CharityFundPage shellMode="tutor" \/><\/Protected>\} \/>/);

  // 4. Entry points in Learner, Tutor, and Public navigation
  assert.match(learnerNavSrc, /\/learner\/charity/);
  assert.match(tutorHeaderSrc, /\/tutor\/charity/);
  assert.match(tutorSidebarSrc, /\/tutor\/charity/);
  assert.match(tutorDashboardSrc, /\/tutor\/charity/);
  assert.match(publicChromeSrc, /\/charity/);
});
