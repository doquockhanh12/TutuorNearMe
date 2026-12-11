# Verification (s4-settlement-windows-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- Run settlement-and-hooks on Windows. All 52 tests across seven Vitest files passed. They included class-settlement.migration, payos-deposit.migration, qualified-weeks-pool.migration, tutor-rewards-policy.migration, tutor-rewards-runtime.migration, s4-payos-webhook.v4 and s4-throttle.v4. Vitest ran with --no-file-parallelism on synthetic fixtures. This suite exercised the API source in the W7 checkout and did not call any remote payment service.
- The earlier checkout run had six failures on Windows. See s4-baseline-20261212/s4-backend-20261212-04.json. The fixture now converts CRLF to LF while reading SQL so stored function text matches the LF expected by migration fragments. No production SQL, assertion or authorization changed. The new SDD snapshot verified 236 entries with 235 previous hashes preserved.
- The mock webhook test covers signature checks, receipt deduplication and SQL reconciliation. The two limiter tests use an isolated controller and test doubles for posting effects. Ledger and enabled/disabled provider evidence is separate.

## Inputs
- `docs/planning/v4.3/evidence/s4-settlement-windows-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-settlement-windows-20261212/settlement-and-hooks.log` | sha256: `bacf29e6b9c644fecf0fd11584269caa492689dd9cf9ddd863fabebc15b86fd2`

## Reports
- None (archive only)
