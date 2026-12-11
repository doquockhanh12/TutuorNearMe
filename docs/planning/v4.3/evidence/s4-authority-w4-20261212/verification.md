# Verification (s4-authority-w4-20261212)

- Build: `s4-w4:cae87f2aa81eddc72e6b97ceacea51acc78979ea97fefad56b74548bcd6cc6ff`
- Build SHA256: `cae87f2aa81eddc72e6b97ceacea51acc78979ea97fefad56b74548bcd6cc6ff`

## Notes
- Test-first QA on the desktop W4 simulator and tmp/s3-integrated/apps/api/dist-v16. SDD verified 235 files and preserved the previous 231 entries. Run wallet-combined-03 passed 17/17 for signed roles, expiry, payment lifecycle, guard validation and wallet reads. The original disabled profile guards-original-02 passed both tests.
- Early diagnostic runs used an incomplete process payload, a wrong decision URL and an internal error name that the API sanitizes. The corrected fixtures send operationId, use the tutor-rewards course decisions route and require 503 SERVICE_UNAVAILABLE for disabled settlement. The separate deposit 429 defect is recorded in s4-deposit-limits-baseline-20261212 and remains outside these results.
- Vitest test/v4/s4-payos-webhook.v4.spec.ts passed 1/1 in apps/api. The SDK used synthetic keys. The test disabled network access, sent signed events to the controller and used a local PGlite journal. This covers isolated signature and posting replay, not an external provider call or a running reconciliation worker.

## Inputs
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/build-result.json` | sha256: `574fb1be12cb9dbdfa09e21a08d5aa8126823de26dfd40cb722dc401815437bd`
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/wallet-combined-03.tap` | sha256: `912fb346fdfafdf872762425e853a9971b0a42a830e7f55cbd5ddd1878d1edfe`
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/guards-original-02.tap` | sha256: `e363135a738e6a176a3679076dc9c041ea3aef97da1fb4d698b0c883f0cdfb67`
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/payos-qa-01.log` | sha256: `6d9b89991b4a03e08583479cd77914caf7619ce57705284d0abe31588b6a3ca8`
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/guards-original-01.tap` | sha256: `fd730fcec334fdf35cb96c3f58e43f1683eb3823c1c639c44a00af72299a638d`
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/fin-roles-expiry-01.tap` | sha256: `8b4a9e01429a80a02785b58809c75f337c4732e6e06710061c730d45125eccae`
- `docs/planning/v4.3/evidence/s4-authority-w4-20261212/fin-roles-deposit-02.tap` | sha256: `27b6aed7e133c22cd060fe8de89074f1ff5a2b2be32a79bfad91e0fce1430627`

## Reports
- None (archive only)
