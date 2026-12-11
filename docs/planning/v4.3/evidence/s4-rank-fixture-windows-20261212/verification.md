# Verification (s4-rank-fixture-windows-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- S4 backend regression on the W7 API source. Run rank-funding-01 failed before the rank exclusion suite ran (110 passed, 12 skipped). rank-termination-red reproduced PostgreSQL P0001 Unexpected tutor rank contract in the isolated fixture. pg_get_functiondef did not match the multiline SQL marker from a CRLF Windows checkout.
- Only the test file reader converts CRLF to LF. No SQL, application or expectations changed. rank-funding-02 passes all 122 tests across 10 files. The failure and isolated rerun are retained for diagnosis only. No checklist items are claimed from the failed runs.
- Run from apps/api: node node_modules/vitest/vitest.mjs run --no-file-parallelism --reporter=verbose src/lessons/class-termination-rank.migration.spec.ts src/lessons/tutor-evaluation-policy.spec.ts src/lessons/tutor-evaluation.http.spec.ts src/lessons/tutor-evaluation.migration.spec.ts src/lessons/tutor-evaluation.service.spec.ts src/lessons/tutor-rank.migration.spec.ts src/payments/class-bound-funding.migration.spec.ts src/payments/payment-validation.spec.ts src/payments/pre-match-funding.spec.ts src/payments/request-funding-expiry.spec.ts
- Scoped SDD verification checked 242 test hashes with 241 previous entries unchanged, digest 9609e4907b924f99316ce3708443ab170a00ffa5b25d05a5b82e999acfe5f801.

## Inputs
- `docs/planning/v4.3/evidence/s4-rank-fixture-windows-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-rank-fixture-windows-20261212/rank-funding-01.log` | sha256: `9d784072c3318f5f1a20447b7cc11e5f3e71d919401b0e920ba8717284fafa75`
- `docs/planning/v4.3/evidence/s4-rank-fixture-windows-20261212/rank-termination-red.log` | sha256: `9bbb81da96f48ac4c0159f834573389f1908b581b6171e58b4a09ac19ee9797d`
- `docs/planning/v4.3/evidence/s4-rank-fixture-windows-20261212/rank-funding-02.log` | sha256: `2da35ea3807874dc22987b63112f9856e010029de24eba8425c01d940432683f`

## Reports
- None (archive only)
