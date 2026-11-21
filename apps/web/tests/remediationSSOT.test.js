import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DOMAIN_STORAGE_KEY,
  createDemoState,
  restoreDemoState,
  selectFourWeekCourses,
  createDomainOffering,
  deleteDomainOffering,
} from '../src/features/domain/demoDomain.js';
import { selectTutorIncome } from '../src/features/domain/incomeSelectors.js';
import {
  createLessonHomework,
  submitLessonHomeworkAssignment,
  gradeLessonHomeworkSubmission,
} from '../src/features/domain/learning.js';
import { canonicalDemoData, canonicalFourWeekCourses } from '../src/data/canonicalDemoData.js';

const fixedNow = new Date('2026-11-19T09:00:00+07:00');

test('REMEDIATION-01 legacy storage symmetric migration upgrades T6-T11 wallet ledger, 4-week courses & offerings idempotently', () => {
  const base = createDemoState(fixedNow);
  const legacyWallet = base.wallets['demo-tutor'];
  const juneOnlyTx = legacyWallet.ledger.filter((tx) => String(tx.createdAt).startsWith('2026-06'));
  const customRuntimeTx = {
    id: 'tx-runtime-custom-1',
    type: 'wallet_deposit',
    amount: 500000,
    status: 'completed',
    description: 'Nạp thử nghiệm runtime cũ',
    createdAt: '2026-11-01T08:00:00+07:00',
  };

  const legacyState = {
    ...base,
    wallets: {
      'demo-tutor': {
        ...legacyWallet,
        ledger: [customRuntimeTx, ...juneOnlyTx],
      },
    },
  };
  delete legacyState.fourWeekCourses;
  delete legacyState.tutorOfferings;

  const storage = {
    getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(legacyState) : null),
  };

  const restoredOnce = restoreDemoState(storage, fixedNow);
  const tutorWallet = restoredOnce.wallets['demo-tutor'];

  // Runtime transaction preserved + T6..T11 seed transactions restored
  assert.ok(tutorWallet.ledger.some((tx) => tx.id === customRuntimeTx.id));
  for (const monthPrefix of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
    assert.ok(
      tutorWallet.ledger.some(
        (tx) =>
          ['lesson_disbursed', 'cancellation_compensation'].includes(tx.type) &&
          String(tx.createdAt).startsWith(monthPrefix),
      ),
      `Missing migrated ledger tx for ${monthPrefix}`,
    );
  }

  // Symmetric 4-week courses & offerings migration
  assert.equal(restoredOnce.fourWeekCourses.length, canonicalFourWeekCourses.length);
  assert.ok(Array.isArray(restoredOnce.tutorOfferings) && restoredOnce.tutorOfferings.length > 0);
  assert.ok(restoredOnce.wallets['user-tutor-active-2']);
  assert.ok(restoredOnce.wallets['user-learner-active-2']);

  // Idempotent restore
  const restoredTwice = restoreDemoState(
    { getItem: (key) => (key === DOMAIN_STORAGE_KEY ? JSON.stringify(restoredOnce) : null) },
    fixedNow,
  );
  assert.deepEqual(restoredTwice, restoredOnce);
});

test('REMEDIATION-02 selectFourWeekCourses enforces strict tutorId & learnerId ownership without bypasses', () => {
  const state = createDemoState(fixedNow);

  const tutorCourses = selectFourWeekCourses(state, { tutorId: 'quoc-bao' });
  assert.equal(tutorCourses.length, 3);
  assert.ok(tutorCourses.every((c) => c.tutorId === 'quoc-bao'));
  assert.deepEqual(
    new Set(tutorCourses.map((c) => c.lifecyclePhase)),
    new Set(['ongoing', 'upcoming', 'completed']),
  );

  const learnerCourses = selectFourWeekCourses(state, { learnerId: 'demo-learner' });
  assert.equal(learnerCourses.length, 3);
  assert.ok(learnerCourses.every((c) => c.learnerId === 'demo-learner'));
  assert.deepEqual(
    new Set(learnerCourses.map((c) => c.lifecyclePhase)),
    new Set(['ongoing', 'upcoming', 'completed']),
  );

  assert.deepEqual(selectFourWeekCourses(state, { tutorId: 'unknown-tutor' }), []);
  assert.deepEqual(selectFourWeekCourses(state, { learnerId: 'unknown-learner' }), []);
});

test('REMEDIATION-03 createDomainOffering & deleteDomainOffering unify TutorPostClass -> TutorClasses -> LearnerSearch', () => {
  const state = createDemoState(fixedNow);
  const tutorActor = canonicalDemoData.accounts.find((a) => a.id === 'demo-tutor');
  const otherTutorActor = canonicalDemoData.accounts.find((a) => a.id === 'user-tutor-active-2');
  const initialCount = state.tutorOfferings.length;

  const created = createDomainOffering(state, tutorActor, {
    title: 'IELTS Writing & Speaking 7.0+',
    subjectName: 'Tiếng Anh',
    levels: ['THPT'],
    sessionMinutes: 90,
    feePerSessionMinor: 250000,
    teachingFormats: ['online'],
    schedule: {
      slots: [
        { weekday: 1, startsAt: '19:00' },
        { weekday: 4, startsAt: '19:00' },
      ],
    },
    description: 'Lộ trình 4 tuần luyện đề thực chiến.',
  });

  assert.equal(created.ok, true);
  assert.ok(created.offeringId);
  assert.equal(created.state.tutorOfferings.length, initialCount + 1);
  assert.equal(created.state.tutorOfferings[0].tutorId, 'quoc-bao');
  assert.equal(created.state.tutorOfferings[0].price, 250000);

  // Non-owner cannot delete another tutor's offering
  const forbiddenDelete = deleteDomainOffering(created.state, otherTutorActor, created.offeringId);
  assert.ok(forbiddenDelete.error);

  const deleted = deleteDomainOffering(created.state, tutorActor, created.offeringId);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.state.tutorOfferings.length, initialCount);
});

test('REMEDIATION-04 two-way homework & submission sync shares SSOT state.lessons and rejects stranger learner', () => {
  const state = createDemoState(fixedNow);
  const tutorActor = canonicalDemoData.accounts.find((a) => a.id === 'demo-tutor');
  const ownerLearner = canonicalDemoData.accounts.find((a) => a.id === 'demo-learner');
  const strangerLearner = canonicalDemoData.accounts.find((a) => a.id === 'user-learner-active-2');
  const lessonId = 'seed-0';

  const hwCreated = createLessonHomework(state, tutorActor, lessonId, {
    title: 'Bài tập hàm số bậc hai',
    description: 'Làm bài 1-3 trang 18',
    startDate: '2026-11-19',
    dueDate: '2026-11-22',
  });
  assert.equal(hwCreated.ok, true);
  const updatedLesson1 = hwCreated.state.lessons.find((l) => l.id === lessonId);
  const newHw = updatedLesson1.homeworkList.at(-1);
  assert.equal(newHw.title, 'Bài tập hàm số bậc hai');

  // Stranger learner blocked from submitting to demo-learner's lesson
  const strangerSubmit = submitLessonHomeworkAssignment(
    hwCreated.state,
    strangerLearner,
    lessonId,
    newHw.id,
    { name: 'bailam.pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=' },
  );
  assert.ok(strangerSubmit.error);

  // Owner learner submits -> Tutor grades -> both persisted on shared state.lessons
  const ownerSubmit = submitLessonHomeworkAssignment(
    hwCreated.state,
    ownerLearner,
    lessonId,
    newHw.id,
    { name: 'bailam-minhanh.pdf', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=' },
  );
  assert.equal(ownerSubmit.ok, true);
  const sub = ownerSubmit.state.lessons
    .find((l) => l.id === lessonId)
    .homeworkList.find((h) => h.id === newHw.id)
    .submissions[0];
  assert.equal(sub.learnerId, ownerLearner.id);

  const graded = gradeLessonHomeworkSubmission(
    ownerSubmit.state,
    tutorActor,
    lessonId,
    newHw.id,
    sub.id,
    { score: 9.5, feedback: 'Trình bày mạch lạc, chính xác.' },
  );
  assert.equal(graded.ok, true);
  const gradedSub = graded.state.lessons
    .find((l) => l.id === lessonId)
    .homeworkList.find((h) => h.id === newHw.id)
    .submissions[0];
  assert.equal(gradedSub.score, 9.5);
  assert.equal(gradedSub.feedback, 'Trình bày mạch lạc, chính xác.');
});

test('REMEDIATION-05 real pre-patch tx-t-001/tx-t-002 legacy migration enforces SSOT 90% monthly parity, sum(ledger) === availableBalance & chronological order', () => {
  const cleanState = createDemoState(fixedNow);
  const cleanTutorWallet = cleanState.wallets['demo-tutor'];
  const cleanSum = cleanTutorWallet.ledger.reduce((s, tx) => s + tx.amount, 0);
  assert.equal(cleanTutorWallet.availableBalance, 3786000);
  assert.equal(cleanTutorWallet.availableBalance, cleanSum);

  const maiAnhWallet = cleanState.wallets['user-tutor-active-2'];
  const maiAnhSum = maiAnhWallet.ledger.reduce((s, tx) => s + tx.amount, 0);
  assert.equal(maiAnhWallet.availableBalance, 7254000);
  assert.equal(maiAnhWallet.availableBalance, maiAnhSum);
  const maiAnhIncome = selectTutorIncome(cleanState.lessons, 'mai-anh', fixedNow);
  for (const m of maiAnhIncome.months) {
    const netFromWallet = maiAnhWallet.ledger
      .filter((tx) => tx.type === 'lesson_disbursed' && String(tx.createdAt).slice(0, 7) === m.key)
      .reduce((s, tx) => s + tx.amount, 0);
    assert.equal(netFromWallet, Math.round(m.total * 0.9), `Mai Anh mismatch for ${m.key}`);
  }

  // Simulate exact REAL pre-patch legacy snapshot where tx-t-001 was Sep 396k & tx-t-002 was Oct 110k, NO walletSeedVersion
  const runtimeUserDeposit = {
    id: 'tx-runtime-deposit-99',
    type: 'wallet_deposit',
    amount: 500000,
    status: 'completed',
    description: 'Nạp runtime của người dùng thật',
    createdAt: '2026-11-18T10:00:00+07:00',
  };
  const realLegacyState = {
    ...cleanState,
    wallets: {
      ...cleanState.wallets,
      'demo-tutor': {
        accountId: 'demo-tutor',
        availableBalance: 1250000,
        escrowBalance: 0,
        bankAccount: {
          bankName: 'Vietcombank',
          accountNumber: '1012345678',
          accountHolder: 'TRAN GIA BAO',
        },
        ledger: [
          runtimeUserDeposit,
          {
            id: 'tx-t-001',
            type: 'lesson_disbursed',
            amount: 396000,
            description: 'Thù lao buổi dạy Toán 8 hoàn tất (440.000đ trừ 10% phí sàn)',
            refId: 'lesson-can-1',
            status: 'completed',
            createdAt: '2026-09-30T20:00:00+07:00',
          },
          {
            id: 'tx-t-002',
            type: 'cancellation_compensation',
            amount: 110000,
            description: 'Đền bù học viên hủy lịch sát giờ (50% học phí 220.000đ)',
            status: 'completed',
            createdAt: '2026-10-03T18:00:00+07:00',
          },
        ],
      },
    },
  };

  const migrated = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(realLegacyState) : null) },
    fixedNow,
  );
  const migratedWallet = migrated.wallets['demo-tutor'];

  // 1. Old colliding tx-t-001 / tx-t-002 replaced cleanly while runtime user deposit preserved
  assert.ok(!migratedWallet.ledger.some((tx) => ['tx-t-001', 'tx-t-002'].includes(tx.id)));
  assert.ok(migratedWallet.ledger.some((tx) => tx.id === runtimeUserDeposit.id));

  // 2. Balance matches exact sum(ledger) = 3,786,000 + 500,000 = 4,286,000
  const migratedSum = migratedWallet.ledger.reduce((s, tx) => s + tx.amount, 0);
  assert.equal(migratedWallet.availableBalance, 4286000);
  assert.equal(migratedWallet.availableBalance, migratedSum);

  // 3. Every month T6..T11 lesson_disbursed === Math.round(gross * 0.9)
  const migratedIncome = selectTutorIncome(migrated.lessons, 'quoc-bao', fixedNow);
  const expectedNetByMonth = {
    '2026-06': 324000,
    '2026-07': 360000,
    '2026-08': 558000,
    '2026-09': 792000,
    '2026-10': 594000,
    '2026-11': 1386000,
  };
  for (const m of migratedIncome.months) {
    const netWallet = migratedWallet.ledger
      .filter((tx) => tx.type === 'lesson_disbursed' && String(tx.createdAt).slice(0, 7) === m.key)
      .reduce((s, tx) => s + tx.amount, 0);
    assert.equal(netWallet, Math.round(m.total * 0.9), `Gross/Net mismatch in ${m.key}`);
    assert.equal(netWallet, expectedNetByMonth[m.key], `Expected amount mismatch in ${m.key}`);
  }

  // 4. Ledger sorted strictly descending by timestamp
  for (let i = 1; i < migratedWallet.ledger.length; i += 1) {
    assert.ok(
      Date.parse(migratedWallet.ledger[i - 1].createdAt) >= Date.parse(migratedWallet.ledger[i].createdAt),
      `Ledger out of chronological order at index ${i}`,
    );
  }

  // 5. Idempotent second restore
  const restoredAgain = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(migrated) : null) },
    fixedNow,
  );
  assert.deepEqual(restoredAgain, migrated);
});

test('REMEDIATION-06 selectTutorIncome with feePercent=10 produces exact 90% net values matching Wallet T6-T11 with 0 VND difference', () => {
  const state = createDemoState(fixedNow);
  const netReport = selectTutorIncome(state.lessons, 'quoc-bao', fixedNow, 6, 10);
  const tutorWallet = state.wallets['demo-tutor'];

  assert.equal(netReport.currentMonth.key, '2026-11');
  assert.equal(netReport.currentMonth.total, 1386000);
  assert.equal(netReport.currentMonth.lessonCount, 7);
  assert.equal(netReport.currentMonth.topSubject.total, 1386000);

  const expectedNetTotals = [324000, 360000, 558000, 792000, 594000, 1386000];
  assert.deepEqual(
    netReport.months.map((m) => m.total),
    expectedNetTotals,
  );
  assert.equal(
    netReport.months.reduce((s, m) => s + m.total, 0),
    4014000,
  );

  for (const month of netReport.months) {
    const lessonNetSum = month.lessons.reduce((s, l) => s + l.netSessionFee, 0);
    assert.equal(lessonNetSum, month.total, `Lesson netSessionFee sum mismatch in ${month.key}`);
    const walletMonthDisbursed = tutorWallet.ledger
      .filter((tx) => tx.type === 'lesson_disbursed' && String(tx.createdAt).slice(0, 7) === month.key)
      .reduce((s, tx) => s + tx.amount, 0);
    assert.equal(month.total, walletMonthDisbursed, `Wallet vs Income net mismatch in ${month.key}`);
  }
});

test('REMEDIATION-07 pre-patch demo-learner legacy wallet upgrades symmetrically, keeps ledger===availableBalance & no spurious bankAccount', () => {
  const clean = createDemoState(fixedNow);
  const legacySnapshot = {
    ...clean,
    wallets: {
      ...clean.wallets,
      'demo-learner': {
        accountId: 'demo-learner',
        availableBalance: 999999,
        escrowBalance: 0,
        ledger: [
          {
            id: 'tx-l-001',
            type: 'deposit_vietqr',
            amount: 3000000,
            description: 'Nạp tiền cũ',
            status: 'completed',
            createdAt: '2026-10-01T10:00:00+07:00',
          },
          {
            id: 'tx-l-runtime-topup',
            type: 'deposit_vietqr',
            amount: 500000,
            description: 'Nạp bổ sung runtime của học viên',
            status: 'completed',
            createdAt: '2026-11-18T10:00:00+07:00',
          },
        ],
      },
    },
  };

  const migratedOnce = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(legacySnapshot) : null) },
    fixedNow,
  );
  const upgradedLearnerWallet = migratedOnce.wallets['demo-learner'];
  assert.equal(upgradedLearnerWallet.walletSeedVersion, 2);
  assert.equal(Object.hasOwn(upgradedLearnerWallet, 'bankAccount'), false);
  const sumLedger = upgradedLearnerWallet.ledger.reduce((s, tx) => s + tx.amount, 0);
  assert.equal(upgradedLearnerWallet.availableBalance, sumLedger);
  assert.equal(upgradedLearnerWallet.availableBalance, 2340000 + 500000);

  const migratedTwice = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(migratedOnce) : null) },
    fixedNow,
  );
  assert.deepStrictEqual(migratedTwice, migratedOnce);
});

test('REMEDIATION-08 user-learner-active-2 ledger strictly matches availableBalance in clean & migrated storage', () => {
  const clean = createDemoState(fixedNow);
  const wClean = clean.wallets['user-learner-active-2'];
  assert.equal(wClean.walletSeedVersion, 2);
  assert.equal(wClean.availableBalance, 1800000);
  assert.equal(wClean.ledger.reduce((s, tx) => s + tx.amount, 0), wClean.availableBalance);

  const legacySnapshot = {
    ...clean,
    wallets: {
      'demo-tutor': clean.wallets['demo-tutor'],
      'demo-learner': clean.wallets['demo-learner'],
      'user-learner-active-2': {
        accountId: 'user-learner-active-2',
        availableBalance: 1800000,
        escrowBalance: 0,
        ledger: [],
      },
    },
  };
  const migrated = restoreDemoState(
    { getItem: (k) => (k === DOMAIN_STORAGE_KEY ? JSON.stringify(legacySnapshot) : null) },
    fixedNow,
  );
  const wMigrated = migrated.wallets['user-learner-active-2'];
  assert.equal(wMigrated.walletSeedVersion, 2);
  assert.equal(wMigrated.ledger.length, 1);
  assert.equal(wMigrated.ledger[0].id, 'tx-l2-001');
  assert.equal(wMigrated.ledger.reduce((s, tx) => s + tx.amount, 0), wMigrated.availableBalance);
});

test('REMEDIATION-09 all 8 lessons of course-4w-toan-upcoming exist in createDemoState without collision with course-4w-ielts-active', () => {
  const state = createDemoState(fixedNow);
  const toanLessons = state.lessons.filter(
    (l) => l.courseId === 'course-4w-toan-upcoming' && l.id.startsWith('course-4w-toan-upcoming-s'),
  );
  const ieltsLessons = state.lessons.filter(
    (l) => l.courseId === 'course-4w-ielts-active' && l.id.startsWith('course-4w-ielts-active-s'),
  );

  assert.equal(toanLessons.length, 8);
  assert.equal(ieltsLessons.length > 0, true);
  for (const tl of toanLessons) {
    for (const il of ieltsLessons) {
      if (tl.date === il.date) {
        const disjoint = tl.end <= il.start || il.end <= tl.start;
        assert.equal(disjoint, true, `Unexpected overlap between ${tl.id} and ${il.id} on ${tl.date}`);
      }
    }
  }
});
