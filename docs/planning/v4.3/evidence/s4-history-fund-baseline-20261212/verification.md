# Verification (s4-history-fund-baseline-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- Phase 1. On W7 the approved tests already pass with no change to application code. history-06: both desktop roles read 22 posted transactions each over two pages, check amounts and detail, foreign 404, balance and reload. fund-recovery-01: tutor reads the private VND balance, sees the controlled 503 without a zero, and recovers on reload.
- Earlier drafts are diagnostic only. wallet-history-01 initialized before the imported fixture. history-fund-05 had two console errors while the offline profile aborted an external stylesheet. Initialisation now waits for the fixture. The test serves an empty local stylesheet only at the Google CSS path. The fund test now requires exactly two response properties. No payment or ledger API was mocked for the history check.
- Commands used the desktop W7 output with the existing dist-v16 API, TNM_S4_SIMULATED=1, node --import ./apps/web/tests/v4/s4-profile-hook.mjs --test --test-concurrency=1 on each named test. SDD candidate verified 238 checksums, including 236 unchanged hashes, with digest 34475117c651cbc68f766db2144b682b657784ea1ffc268c39fb9bdd8eb72931. Unapproved Rewards drafts excluded.

## Inputs
- `docs/planning/v4.3/evidence/s4-history-fund-baseline-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-history-fund-baseline-20261212/history-06.tap` | sha256: `ad2c5f58e6b1856aceb99d5324d73708ed7ea62fe32caa734b0d51cc299eba43`
- `docs/planning/v4.3/evidence/s4-history-fund-baseline-20261212/fund-recovery-01.tap` | sha256: `ef474d7ff05f5107a2a0a1a1981919dc14e4c01e37fb0dcd255fc2380529ef52`
- `docs/planning/v4.3/evidence/s4-history-fund-baseline-20261212/history-fund-05.tap` | sha256: `74366d0ab1b2ba9604f725150fb314db96faf158be16b7aeff56bdd7e49e2377`
- `docs/planning/v4.3/evidence/s4-history-fund-baseline-20261212/wallet-history-01.tap` | sha256: `de22ef75bd654a18af25d13c8c5adcc650bbcda3aa0bc33adeb2c4ecde7ee2d8`

## Reports
- None (archive only)
