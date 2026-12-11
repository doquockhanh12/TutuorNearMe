# Verification (s4-funding-controls-w7-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- W7 integrated verification. The filtered TAP run funding-07-02 passed 5/5, payout-limits-e07-01 passed 13/13, and settlement-and-hooks passed 52/52 Vitest cases in the same checkout. The cross-cutting and provider results below require the named tests in all three logs together. The 52-case run includes test/v4/s4-throttle.v4.spec.ts and test/v4/s4-payos-webhook.v4.spec.ts. The test lock and command details are recorded in s4-settlement-windows-20261212.
- DV-23 and FIN-08 use LRN-24: 719999 VND cannot fund a four-lesson request for 720000. No lesson or hold exists. Adding the missing unit, confirming the amount and retrying after loss of the response leaves exactly one hold, with the lessons bound. TE-E07-01 verifies the four allocations and the tutor cannot settle early.
- FIN-10 combines the two-session DV-24 race with a controlled clock immediately before and after the matching deadline. The actual expiry function runs again. Exactly one hold, one return and the restored available balance survive desktop reload.
- CC-429-02 uses the two independent 20 per 60 second controller checks and clock reset in settlement-and-hooks.log, plus real simulator replay, double-submit protection and a desktop 429 with the same operation ID on retry. CC-429-03 uses the signed simulator and disabled and mocked PayOS profiles at 120 per 60 seconds. The limiter tests isolate persistence. TE-E07-02 separately verifies signed concurrency, failure and duplicate delivery with one credit against a real temporary ledger.
- API-267 profile and replay combine TE-E07-02 disabled 401 with the network-blocked SDK verifier and local PGlite test. A changed amount invalidates the signature and creates no receipt. Two signed calls share a receipt. Reconciliation rejects incomplete payments and replays one matched journal. No real provider, bank transfer or Staging write occurred.

## Inputs
- `docs/planning/v4.3/evidence/s4-funding-controls-w7-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-funding-controls-w7-20261212/funding-07-02.tap` | sha256: `c274fe5bc9ce15b9cd206b92dbf81fc3fa96fd2cc6fd48ba107e08b1c122b6cd`
- `docs/planning/v4.3/evidence/s4-funding-controls-w7-20261212/payout-limits-e07-01.tap` | sha256: `de8506fbd25f6c097fd08d55e5e0ae0d6e407717fbbbb06613e5bc6613285238`
- `docs/planning/v4.3/evidence/s4-funding-controls-w7-20261212/settlement-and-hooks.log` | sha256: `bacf29e6b9c644fecf0fd11584269caa492689dd9cf9ddd863fabebc15b86fd2`

## Reports
- `docs/planning/v4.3/evidence/s4-funding-controls-w7-20261212/report-01-funding-07-02-tap.json`
- `docs/planning/v4.3/evidence/s4-funding-controls-w7-20261212/report-02-payout-limits-e07-01-tap.json`
