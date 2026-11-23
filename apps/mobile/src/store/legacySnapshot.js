/**
 * Pure prior-version legacy snapshot builder (Gate 10 QA) — shared by mobileStorage and Node unit tests.
 */
export function buildRealLegacyDomainSnapshot() {
  return {
    version: 1,
    lessons: [
      {
        id: 'legacy-l-01',
        tutorId: 'quoc-bao',
        learnerId: 'demo-learner',
        subject: 'Toán 9',
        date: '2026-09-12',
        start: 1080,
        end: 1170,
        sessionFee: 250000,
        status: 'completed',
      },
    ],
    wallets: {
      'demo-tutor': {
        accountId: 'demo-tutor',
        walletSeedVersion: 1,
        availableBalance: 450000,
        escrowBalance: 0,
        ledger: [
          {
            id: 'tx-t-001',
            type: 'lesson_disbursed',
            amount: 225000,
            description: 'Thanh toán buổi dạy Toán 9 (legacy seed T9)',
            status: 'completed',
            createdAt: '2026-09-12T20:00:00+07:00',
          },
          {
            id: 'tx-t-002',
            type: 'lesson_disbursed',
            amount: 225000,
            description: 'Thanh toán buổi dạy Toán 9 (legacy seed T10)',
            status: 'completed',
            createdAt: '2026-10-03T20:00:00+07:00',
          },
          {
            id: 'tx-runtime-user-01',
            type: 'lesson_disbursed',
            amount: 180000,
            description: 'Thù lao runtime người dùng trước nâng cấp',
            status: 'completed',
            createdAt: '2026-11-01T20:00:00+07:00',
          },
        ],
      },
      'demo-learner': {
        accountId: 'demo-learner',
        walletSeedVersion: 1,
        availableBalance: 500000,
        escrowBalance: 0,
        ledger: [
          {
            id: 'tx-runtime-l-01',
            type: 'deposit_vietqr',
            amount: 500000,
            description: 'Nạp runtime trước nâng cấp',
            status: 'completed',
            createdAt: '2026-10-15T10:00:00+07:00',
          },
        ],
      },
    },
    profiles: [],
    requests: [],
    payoutRequests: [
      {
        id: 'payout-legacy-1',
        accountId: 'demo-tutor',
        tutorId: 'demo-tutor',
        amount: 200000,
        bankName: 'Vietcombank',
        accountNumber: '0071001234567',
        accountHolder: 'TRẦN GIA BẢO',
        status: 'pending',
        requestedAt: '2026-10-10T10:00:00+07:00',
      },
    ],
  };
}
