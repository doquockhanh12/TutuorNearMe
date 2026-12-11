# Verification (s4-finance-and-fund-w7-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- Desktop only. Local W7 node:test and Chromium against the isolated API, private database and simulator. The main TAP runs passed 18/18, 17/17 and 1/1. Supporting Vitest ran 63/63 and 52/52. Web regression 42/42 includes LGC-06. No real provider or live payout enabled.
- WEB-007: signed Admin under API mode. Finance tabs, entries, reconciliation, private summary reload, role isolation, absence of console and page errors on desktop. The intended RED label records the original failing baseline. The W7 trace passes. The class timetable DF journey is outside this Admin screen.
- API-264, API-265, API-266: numbered process, refund and intent requests from the browser. Verify the 201 response and ledger through GET after reload. Missing session, CSRF, DTO and independent accounts, concurrent attempts, uncertain responses and idempotency are covered by payment-reread-01. The signed PayOS adapter, provider readback, fixed role URLs, rejected signatures, partial payments and receipt replay are isolated tests in settlement-and-hooks and fund-payment-contracts. No external checkout was contacted.
- API-306, FIN-22 and WEB-051: signed-out users see only the introduction and login action. A private response contains exactly VND and balanceExact. Test through actual API for 0.00, controlled decimal display and 503 for all desktop roles. Reload after the Tutor fault restores the genuine empty ledger. The service checks before reading, uses posted VND only and preserves exact fractional values above JS safe integers. Unsupported query, non-business session, obsolete public route and service failure checked in charity-fund.spec.ts.
- Separate required Staging read: docs/planning/v4.3/evidence/s4-charity-baseline-20261212/api306-staging-20261212-043321.json plus its README. That synthetic Tutor run used the prior V18 desktop build and checked an actual private response against the posted VND ledger. It does not attest to a W7 deployment. No financial write. Local tests supply the strict decimal, zero and error cases. Positive donation from a full Rewards cycle is a separate E11 requirement.
- SDD scoped verification b40e3de: 238 approved files with 236 previous hashes intact. Run IDs map to each named log. The independent Vitest run used node node_modules/vitest/vitest.mjs run --no-file-parallelism --reporter=verbose src/tutor-rewards/charity-fund.spec.ts src/tutor-rewards/tutor-rewards-independent.spec.ts src/payments/payos-provider.spec.ts src/payments/sandbox-provider-dispatch.spec.ts src/payments/payments-summary.spec.ts src/payments/payout-remainder.http.spec.ts src/payments/payout-remainder.spec.ts src/payments/class-payout-attribution.migration.spec.ts src/wallet/wallet-summary.spec.ts
- T-API-306-AUTH uses the CC-SEC-04 distinction in docs/planning/v4.3/auth-context-errata.md. Missing or malformed session proof is 401. A valid session with a stale or cross-account context is 409 AUTH_ACCOUNT_CONTEXT_CHANGED, with no balance. The limited session is 403. The generic wrong-context 401 label does not describe a valid session with stale headers.

## Inputs
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/admin-rewards-fund-01.tap` | sha256: `9a48b03d8e0eeb37705b5f9a3a52fdfc96cb1880ed3ae68f6052d29f7872020a`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/payment-reread-01.tap` | sha256: `c93757cabf92e94cdf5c6e8832b20eaf25416fecf0383bfc6990cdfd0fea7c52`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/fund-recovery-01.tap` | sha256: `ef474d7ff05f5107a2a0a1a1981919dc14e4c01e37fb0dcd255fc2380529ef52`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/fund-payment-contracts.log` | sha256: `51b6c41a78baeb8d89922b58e9615b27c51ff5167621d980cd21142766c9839d`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/settlement-and-hooks.log` | sha256: `bacf29e6b9c644fecf0fd11584269caa492689dd9cf9ddd863fabebc15b86fd2`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/web-regression-result.json` | sha256: `975bcfbdd9ce713346c7c76dc1ef4514f09269af01c104da107a8e2848dcd00b`

## Reports
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/report-01-admin-rewards-fund-01-tap.json`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/report-02-payment-reread-01-tap.json`
- `docs/planning/v4.3/evidence/s4-finance-and-fund-w7-20261212/report-03-fund-recovery-01-tap.json`
