import test from 'node:test';
import assert from 'node:assert/strict';
import {
  restoreDemoState,
  depositToWallet,
  requestWalletWithdrawal,
  completeDomainLesson,
  cancelDomainLessonWithPenalty,
  selectTutorIncome,
  profileForTutor,
} from '../src/shared/webSsotBridge.js';

function createMemStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
  };
}

function assertAllWalletsBalanced(state, label) {
  for (const [accountId, wallet] of Object.entries(state.wallets || {})) {
    const ledgerSum = (wallet.ledger || []).reduce((acc, tx) => acc + Number(tx?.amount || 0), 0);
    assert.equal(
      Number(wallet.availableBalance || 0),
      ledgerSum,
      `${label}: wallet ${accountId} balance ${wallet.availableBalance} !== sum(ledger) ${ledgerSum}`,
    );
  }
}

test('Wallet deposit, lesson payout (90% net / 10% platform fee), penalty & withdrawal preserve arithmetic parity', () => {
  let state = restoreDemoState(createMemStorage());
  assertAllWalletsBalanced(state, 'initial');

  state = depositToWallet(state, 'demo-learner', 400000, 'vietqr');
  assertAllWalletsBalanced(state, 'after deposit');

  const tutorProfile = profileForTutor(state, 'demo-tutor');
  assert.ok(tutorProfile);

  const targetLesson = state.lessons.find(
    (l) => l.tutorId === tutorProfile.id && ['confirmed', 'upcoming', 'checked_in'].includes(l.status),
  );
  if (targetLesson) {
    state = completeDomainLesson(state, tutorProfile.id, targetLesson.id);
    assertAllWalletsBalanced(state, 'after completeDomainLesson');
  }

  const completedTutorLessons = (state.lessons || []).filter(
    (l) => l.tutorId === tutorProfile.id && l.status === 'completed',
  );
  if (completedTutorLessons.length > 0) {
    const sampleDate = new Date(`${completedTutorLessons[0].date}T12:00:00`);
    const gross = selectTutorIncome(state.lessons, tutorProfile.id, sampleDate, 6, 0);
    const net = selectTutorIncome(state.lessons, tutorProfile.id, sampleDate, 6, 10);
    assert.ok(gross?.currentMonth && net?.currentMonth);
    assert.ok(net.currentMonth.total <= gross.currentMonth.total);
    for (const l of net.currentMonth.lessons) {
      assert.equal(
        l.netSessionFee,
        Math.round((l.sessionFee * 90) / 100),
        'Each lesson netSessionFee must be exact 90% of sessionFee at 10% platform fee',
      );
    }
  }

  const cancelCandidate = state.lessons.find(
    (l) =>
      l.tutorId === tutorProfile.id &&
      ['confirmed', 'upcoming'].includes(l.status) &&
      l.id !== targetLesson?.id,
  );
  if (cancelCandidate) {
    const learnerActor = state.users.find((u) => u.id === cancelCandidate.learnerId);
    state = cancelDomainLessonWithPenalty(
      state,
      cancelCandidate.id,
      'learner',
      2,
      'Kiểm thử hủy sát giờ',
      learnerActor,
    );
    assertAllWalletsBalanced(state, 'after cancel');
  }

  const tutorWallet = state.wallets['demo-tutor'];
  if ((tutorWallet?.availableBalance || 0) >= 100000) {
    const withdrawRes = requestWalletWithdrawal(state, {
      accountId: 'demo-tutor',
      amount: 100000,
      bankName: 'Vietcombank',
      accountNumber: '0071009998888',
      accountHolder: 'TRẦN GIA BẢO',
      ownerName: 'Trần Gia Bảo',
    });
    if (withdrawRes?.state) {
      state = withdrawRes.state;
      assertAllWalletsBalanced(state, 'after withdrawal');
    }
  }
});
