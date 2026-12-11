# Verification (s4-fee-snapshot-baseline-20261212)

- Build: `s4-w8:35fe358ef8a6863ebc4b1e11a0aaa9c544ff9f2de19dd04c2698b2ed0602e6f4`
- Build SHA256: `35fe358ef8a6863ebc4b1e11a0aaa9c544ff9f2de19dd04c2698b2ed0602e6f4`

## Notes
- Baseline for DV-25. Desktop API mode W8 with the existing dist-v16 API and isolated database. Ran TNM_S4_SIMULATED=1 node --import ./apps/web/tests/v4/s4-profile-hook.mjs --test --test-concurrency=1 apps/web/tests/v4/s4-fee-change.live.test.mjs, one pass. The single W8 frontend change concerns wallet route preloading and is independent of the API fee test.
- Two direct class requests use different offerings. A signs before a signed SuperAdmin settings PATCH, B after. The readback verifies revision and rate. Both classes settle only after the settings change. The test checks both stored fee snapshots, sums exact credits and debits, checks tutor and platform allocations against each rate, and replays each settlement with no new transaction. The fee rule already passed without application changes.
- SDD candidate 243/243, 242 prior checksums preserved. Digest 71895c1bfb6ef6d755093eb6b997b30070d955723677367c7f367ee1715ce63f. No approval implied for the draft multi-period Rewards fixture.

## Inputs
- `docs/planning/v4.3/evidence/s4-fee-snapshot-baseline-20261212/build-result.json` | sha256: `7d180bd492a59a115eb8c742d0717cdae95b347c3eb91a8e59a2482d4faf3b65`
- `docs/planning/v4.3/evidence/s4-fee-snapshot-baseline-20261212/fee-change-01.tap` | sha256: `0798088bbd89ee992e0ac7be7d2586cba3b1cff11dc470686aea384c8b297faa`

## Reports
- None (archive only)
