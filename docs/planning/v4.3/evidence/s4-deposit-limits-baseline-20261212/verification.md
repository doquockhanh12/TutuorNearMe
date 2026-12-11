# Verification (s4-deposit-limits-baseline-20261212)

- Build: `s4-w4:cae87f2aa81eddc72e6b97ceacea51acc78979ea97fefad56b74548bcd6cc6ff`
- Build SHA256: `cae87f2aa81eddc72e6b97ceacea51acc78979ea97fefad56b74548bcd6cc6ff`

## Notes
- FIN-06 baseline on W4. Two of three cases passed. The deposit form sent 12345 VND and received the controlled 429 response. The existing alert failed the Vietnamese rate-limit text assertion because financialError had no rate-limit mapping. No downstream retry is counted as passed.
- The 1 VND and 5000000 VND boundaries, protection against duplicate pending submissions, and the separate FIN-01 precision checks passed. Desktop simulator only. Command used node --import ./apps/web/tests/v4/s4-profile-hook.mjs --test --test-concurrency=1 apps/web/tests/v4/s4-deposit-limits.live.test.mjs with S1_API_DIST=tmp/s3-integrated/apps/api/dist-v16 and TNM_S4_SIMULATED=1.

## Inputs
- `docs/planning/v4.3/evidence/s4-deposit-limits-baseline-20261212/build-result.json` | sha256: `574fb1be12cb9dbdfa09e21a08d5aa8126823de26dfd40cb722dc401815437bd`
- `docs/planning/v4.3/evidence/s4-deposit-limits-baseline-20261212/deposit-boundaries-04.tap` | sha256: `ebfbfebf7f197bdfc1fc951e097c80cc23dc04169786bf3899eb9960ba6d1bdd`

## Reports
- None (archive only)
