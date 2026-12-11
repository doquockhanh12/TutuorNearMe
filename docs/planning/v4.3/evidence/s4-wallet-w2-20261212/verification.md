# S4 wallet — W2 local verification, 2026-12-12

## Scope and provenance

W2 is an isolated local simulated profile with a loopback backend, a temporary database and PayOS disabled. It is not Staging, Production, a real payment provider, or an acceptance result for the full S4 slice. The backend uses the existing S3 API artifact `tmp/s3-integrated/apps/api/dist-v16`; the web artifact is `tmp/s4-build/s4-w2/web-dist`. The temporary profile uses a test-only signing seam; it is not production-provider evidence.

- Baseline source tree: `45ec59f868d636bdd58bd209a51ab3e7e935a3bd`.
- HEAD at W2 build: `791f5bb5802ce8493b7d983e8e78a9f0b6a90157` (the snapshot excludes other working-tree changes).
- Web artifact: 404 files; SHA-256 fingerprint `e35d12f5429f18ac9e7a39d3f82854c75aef65bca6b7bbddd5eb29143af720ec`.
- Build record: `build-result.json`, exit 0. The fingerprint is calculated over sorted relative filenames and SHA-256 file hashes as recorded by the build runner.

Only these three approved source files were overlaid on the baseline web snapshot:

| File | SHA-256 |
| --- | --- |
| `apps/web/src/features/wallet/WalletSandboxPanel.jsx` | `19d26921ee370b8d4efb509306869dee381d9fc76f9d4da65e68db785fa0658d` |
| `apps/web/src/features/domain/LiveDomainContext.jsx` | `d07fe1e688c4dd8f445c78fe560d00198e4690d53a995168c0c9523720307858` |
| `apps/web/src/features/admin/AdminApiWorkspace.jsx` | `de8572f6a75c4317d8cd1474177feeb013edc6a22165622161137cc065bd7fe0` |

## Results

| Check | Result and evidence | Boundary |
| --- | --- | --- |
| Wallet reads, payments and admin finance | 16/16 passed, 0 skipped, exit 0; `wallet-admin-result.json`. Includes 13 wallet cases and three admin cases, including class reconciliation UI, DB comparison and error handling. | Local simulated fixture; not all manifest API contracts or roles are proven by these grouped cases. |
| Web regressions | 42/42 passed, 0 skipped, exit 0; `web-regression-result.json`. Includes payments API, wallet safety, LGC-06, transport/request ID, desktop S0-fixture routes and six C-14 outage cases. | Results apply to the listed cases; six C-14 flows do not imply every C-14 flow was tested. |
| TE-E07-01 | Local test passed, 1/1, 0 skipped, exit 0; `s4-e07-01-w2-20261212-044259.json` and corresponding `.tap`. It exercises deposit, class hold, the settlement boundary, ledger balance, and simulated payout. | The fixture controls time and invokes isolated settlement SQL; under the approved V4.3 Staging/Test simulated profile this supports TE-E07-01. It does not represent an independently scheduled production worker. |
| TE-E07-02 | Local test passed, 1/1, 0 skipped, exit 0; `s4-e07-02-w2-20261212-044345.json` and corresponding `.tap`. It exercises a signed simulator event, replay, invalid signature, one credit, and PayOS-off 401. | PayOS is disabled and fixture `fetch` rejects non-loopback destinations. This supports TE-E07-02 under the approved V4.3 simulated profile; it is separate from the enabled-PayOS mock replay case. |

Both E07 metadata files identify the W2 web fingerprint above and identical before/after test-file hashes. Their TAP output records a `pg` client concurrent-query deprecation warning; the tests nonetheless passed. The filtered records and TAP output are included alongside this report; E07 metadata log fields were rewritten to relative filenames without changing their test results.

## W1 red baseline and W2 retest

The W1 wallet pair exited 1 with 11/13 passing: the payment process 503 message disappeared and the wallet-read 503 did not show its request ID. See `w1-wallet-pair-result.json`. Independent local diagnostic `w1-diagnostic.json` observed one intercepted wallet read, an error alert but no request ID, and one intercepted process response whose pending alert appeared and then disappeared. The W2 wallet/admin run above passed the corresponding locked tests. The W1 failure is retained as historical evidence, not silently reclassified as a W1 pass.

## Tracker interpretation

`LGC-06` passed its named regression on W2. `T-API-021-WEB-LIVE` is supported in the local simulated profile by the W2 class-reconciliation case, including a seeded record, API/DB/UI comparison and injected 500 with request ID. Under the approved V4.3 simulated Staging/Test profile, TE-E07-01, TE-E07-02, T-API-268-PROFILE and T-API-268-REPLAY have complete evidence in the cited E07 runs. This is distinct from a claim that a deployed Staging or Production environment was tested. T-API-267-REPLAY is a separate enabled-PayOS mock case and is not established by TE-E07-02. API-306 specifically requires the Staging ledger and is not established by this W2 profile. For read API WEB-LIVE cases API-020, API-025–029, API-103 and API-146–150, the W2 runs do not provide each route's required injected 500, request ID and no-Demo evidence. The API-146 case covers a 503 for wallet summary, not the specified 500 across those routes. Other grouped API IDs have partial evidence and need their full individual manifest criteria checked before any tracker change. No tracker status was changed.
