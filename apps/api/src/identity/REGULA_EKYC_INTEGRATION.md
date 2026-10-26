# Hybrid Regula eKYC configuration and deployment gates

**Document upload transport superseded:** Dedicated HTTPS Nginx upload proxy and NestJS scoped grant/internal `auth_request` are the authoritative architecture. The old `EkycGatewayService` Document raw upload via Node was removed from source. See `infra/nginx/README.md`; keep this report for historical verification gates, not as deployment instructions for the old upload route.

**2026-10-26 verification update:** The owner-configured local Staging Nginx/Tailscale proxy and matching upload-grant secrets were verified. Automated Identity/HTTP/OpenAPI tests passed; a real Android transaction start returned HTTP 200, followed by a back-side SDK 21 licensing failure before upload. Earlier source-only statements below describe previous work, not the current verification status. See `docs/api/REGULA_EKYC_COMPLETION_REPORT.md`, section 10, for evidence and remaining gates.

Current source follows the revised Hybrid specification: Document Web Service processes optical images only; Mobile reads NFC locally; NestJS verifies signed chip evidence and owns the decision; Face Web Service handles Active Liveness/Match. Web Service RFID reprocessing is disabled, so its RFID-reprocessing license is not a prerequisite for this architecture. Optical/Mobile/Face licenses and trusted CSCA material are still required for their respective operations.

This update is source-only. No tests/E2E, Cloud mutation, migration application, provider restart or `.env` modification was performed for the Hybrid change. The earlier device report concerns the previous architecture and is not acceptance evidence for Hybrid.

## Configuration

| Variable | Contract |
| --- | --- |
| REGULA_DOCUMENT_URL, REGULA_FACE_URL | Licensed private provider origins. HTTPS outside an explicit loopback tunnel; no demo host, embedded credentials, query or path. |
| REGULA_DOCUMENT_AUTH_TOKEN, REGULA_FACE_AUTH_TOKEN | Optional server-only upstream Bearer tokens. Never shipped to Mobile; never forwarded to another storage origin. |
| REGULA_FACE_STORAGE_ORIGINS | Optional reviewed HTTPS origins for server-side Liveness portraits. Redirects are forbidden. |
| EKYC_PUBLIC_GATEWAY_URL | Legacy HTTPS application origin used for the staging-gated Face SDK route only. |
| EKYC_DOCUMENT_UPLOAD_GATEWAY_URL | Dedicated HTTPS Nginx Document SDK upload origin, never the EC2 provider origin. |
| EKYC_UPLOAD_GRANT_SIGNING_KEY, EKYC_PROXY_AUTH_SECRET | Independent 32-byte Base64 secrets; backend-only, proxy receives internal shared header from private deployment secret file. |
| EKYC_UPLOAD_GRANT_TTL_SECONDS | Configured 30–600 second grant duration, always capped by the remaining eKYC session and JWT lifetime. |
| EKYC_AUTO_APPROVE_THRESHOLD | 90; must match the DB policy. Business threshold, not measured calibration. |
| EKYC_MANUAL_REVIEW_THRESHOLD | 75; must match the DB policy. |
| EKYC_EVIDENCE_KEY_VERSION | Positive key version, initially 1. Keep old keys while their ciphertext remains retained. |
| EKYC_EVIDENCE_KEY_V1 | Secret independent 32-byte cryptographically random key, standard Base64; AES-256-GCM. |
| EKYC_DOCUMENT_HMAC_KEY | Separate secret 32-byte Base64 fingerprint key. Never reuse the encryption key. Fingerprint rotation needs a reviewed migration. |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Backend-only private Storage credentials. SQL uses restricted tnm_backend, not service-role HTTP credentials. |
| EKYC_EVIDENCE_RETENTION_DAYS | Default 30; positive whole days within the authoritative DB retention ceiling. |
| EKYC_EVIDENCE_PURGE_ENABLED | Explicit true enables the bounded 20-object/minute worker for committed evidence and aged orphan uploads. Default disabled until approved deployment. |
| REGULA_EKYC_ENABLE_FINALIZATION | Default disabled. Enable only after all gates below pass. |
| EKYC_OPENSSL_PATH | Absolute path to an operator-approved OpenSSL **3** executable. Spawned without a shell, bounded to 8 seconds and two verifications per API process. |
| EKYC_NFC_CSCA_FILE | Absolute path to the operator's trusted Vietnamese CSCA PEM bundle, sourced/maintained through an authorized channel. Never trust a CSCA supplied by Mobile, download one automatically or generate a replacement trust anchor. |
| EKYC_TEST_OPENSSL_PATH | Optional test-only OpenSSL path for the synthetic CMS/AA tests; no effect on production authorization. |

## Current capture contract

| Route under `/api/identity/verification` | Purpose |
| --- | --- |
| `POST start`, `GET status`, `GET challenge` | Existing owned session, one-use challenge binding, TTL and attempt limits |
| `POST document/start`, `POST document/complete` | Upload/finalize optical front/back package and verify server OCR/QR/classification; no chip verification |
| `POST nfc/start` | Issue a fresh 8-byte AA challenge scoped to the same owner/session after optical capture |
| `POST nfc/complete` | Receive raw EF.SOD + DG1/DG2, optionally DG14/DG15 and actual AA signature; verify PA and available independent anti-cloning proof |
| `POST face/start` | Require `consentAcknowledged: true`, record consent, and require a PA-authenticated portrait before Face processing |
| `POST face/complete` | Validate the bound active-liveness transaction and server Face Match using the authenticated chip portrait |
| `POST submit-provider` | Existing finalizer, now requiring separate NFC evidence; not allowed to infer success from Web RFID status or mobile booleans |

Mobile finalizes the optical package with `rfidSession: false` before NFC. The local RFID reader has no Web backend-processing configuration; it requests only nonrestricted identity/portrait/security groups, not DG3/DG4 fingerprints/iris. Native raw hex/Base64 files are forwarded as canonical Base64. SDK diagnostics/portrait previews are not evidence of authenticity. Lost NFC completion responses retry the identical operationId/bundle; a cold resume requires both `documentCompleted` and `nfcCompleted` before Face.

`documentCompleted` now means optical capture only. Deploy the matching mobile version with the API. Existing API clients must also send explicit Face consent. Status adds `nfcCompleted` and safe `chipChecks`, never SOD, raw identity fields, ciphertext or portrait bytes.

## Cryptographic capability boundary

NestJS validates ICAO CMS/Document Signer/CSCA and hashes all used DGs; it parses a supported TD1 identity and FAC 010 portrait rather than trusting claims/preview bytes from Mobile. JPEG/JP2 original portraits are supported; Face Web Service may normalize a signed JP2 into an encrypted review crop. Unsupported national/private DG layouts are rejected instead of guessed.

Independent AA supports the signed ECDSA profile with a fresh actual chip signature and authenticated DG14/DG15. The pinned RN binding does **not** expose a verified method to inject this challenge; Mobile therefore sends no invented AA response. Independent RSA ISO9796 and CA transcript verification are not implemented. Their unknown/unavailable results remain `unverified`; signed absence of a supported capability is `not_supported`, not `passed`. The backend does not require AA and CA simultaneously, but does require a valid supported anti-cloning proof before approval. An AA/CA SDK PASS is never accepted in its place.

With the current bridge, PA-only captures can reach Face for assessment, but cannot become VERIFIED. Final outcome is `retry_required` with `KYC_NFC_ANTI_CLONING_UNVERIFIED`, not a fabricated success or an Admin bypass. A high Face Match score does not override this gate. An unperformed optical security check likewise remains unverified. Do not remove these gates to make a device test pass.

## Migration and storage

Migration: `supabase/migrations/20261025120451_hybrid_ekyc_independent_nfc.sql`. On 2026-10-26, the owner authorized deployment to Staging `gxplhjprdiomwdrmjwge`; `npx --no-install supabase db push --linked --skip-vault --yes` applied this migration only. A final dry-run returned no pending migrations. Production was not accessed.

It adds private RLS-protected NFC capture/receipt storage; binds owner, session, server-clock challenge expiry and one immutable operation; stores only AES-256-GCM ciphertext plus safe metadata; audits accepted/rejected captures and consent; and purges expired ciphertext in bounded batches while retaining history. Existing image storage/assignment review is extended to **four** images: front, back, authenticated chip portrait, live selfie. All must be viewed for approval. Legacy pending-review cases remain claimable with their original three images for rejection through the existing workflow, so users can restart under the existing cooldown/attempt policy. They cannot be approved without Hybrid proof. Existing verified accounts/history are not rewritten.

The Staging migration is applied; this is not device acceptance. The existing evidence purge worker now also calls the NFC purge procedure; configure `EKYC_EVIDENCE_PURGE_ENABLED=true` and the approved retention/key lifecycle after deployment review. Keep historical encryption keys until retained ciphertext has expired. Provider optical/Face retention also needs operator configuration; the source Document template uses 30-day session retention and explicitly disables RFID reprocessing. Provider Cloud configuration was not changed.

Prepared test coverage (not executed): CMS signatures/CSCA, changed DG hashes, fresh/replayed AA, PA-only decisions, DTO/forged claims, private AAD binding, idempotent completion, OCR/NFC mismatch, secure error envelopes, raw native bytes, resume/retry and migration source guards. OpenSSL tests use synthetic certificates and are opt-in through `EKYC_TEST_OPENSSL_PATH`; they are not a production CSCA fixture.

Only static compilation/parsing may be reported for this update. Re-export generated OpenAPI and run the prepared tests/migration validation/device acceptance in the owner's verification phase. Do not treat earlier test counts or the old device results as Hybrid PASS.

Source checks completed on 2026-10-25: backend `tsc --noEmit --incremental false` exited 0; Babel parsed the nine changed Mobile/Web/API-schema JavaScript files successfully; scoped `git diff --check` exited 0. These checks do not execute the prepared tests, SQL migration, native SDK or provider integrations. Unit/HTTP/E2E/device tests and migration application were not run for this source-only task. The generated OpenAPI JSON has not been re-exported.

The 2026-10-26 device-test phase supersedes that source-only status: 48 focused backend tests passed (20 NFC, 6 HTTP parser, 22 safe-error/logging); 34 Mobile tests passed, including a retry of finalization without another scan. Backend build exited 0. Real Staging metadata confirms forced RLS, 14 constraints, 4 indexes, the trust trigger and restricted execution grants. The actual `tnm_backend` connection was denied direct table SELECT with SQLSTATE 42501. The owner has no trusted CSCA bundle yet, so real PA/VERIFIED remains blocked; synthetic test certificates must never be configured as trust anchors. Device E2E has NOT PASSED: front capture auto-completed, optical upload hit HTTP 400 / SDK 28, and a later attempt hit SDK 21 online-license processing. See section 9 of `docs/api/REGULA_EKYC_COMPLETION_REPORT.md` for evidence. The tester-only temporary retry allowance has been removed and the original max_attempts=3/start definition restored.

Device testing exposed a parser registration regression: mounting Express's named `jsonParser` only on the NFC route made Nest skip global JSON parsing. The scoped parser is now wrapped, retaining ordinary JSON parsing/default limits, the NFC-specific limit and opaque SDK bytes. The added HTTP tests failed before the fix and passed after it. Mobile errors now retain the request ID and expose only validation field names in development, never submitted values.

No secrets were created, printed or changed. Mobile sends its own JWT only to the application gateway; client NFC booleans, selfie/score and user IDs never establish verification.

## Provider protocol gate

Document SDK protocol bytes are preserved. Before processing/uploading an existing document transaction, backend metadata must prove its challenge and DB binding.

Document package bytes now bypass NestJS through a dedicated Nginx proxy with per-request internal authorization. The private Face SDK /api/v2/liveness/start, /api/v2/liveness and /api/v2/liveness/video wire schemas are not in the inspected public OpenAPI. Regula documents the use of an authenticated proxy for the SDK; the gateway authenticates the application's JWT, checks the owner's verification session/challenge against the DB, preserves opaque SDK bytes and strips the client's authorization before forwarding.

**Device acceptance transport (opt-in, single-test-user, non-production only):**
- NODE_ENV=staging (or development), REGULA_EKYC_STAGING_FACE_PROXY_ENABLED=true and REGULA_EKYC_STAGING_FACE_TEST_USER_ID=<UUID of consenting test account> must ALL be configured on the NestJS server.
- Production and all nonallowlisted accounts continue to receive **503 KYC_SDK_PROTOCOL_UNVERIFIED**. No flags, provider credentials or account UUIDs belong in Mobile bundles.
- This isolated diagnostic allowance proves authenticated ownership of the *application verification session*, **not** pre-upload ownership of opaque Regula transaction content. Use one consenting test account with isolated provider Staging data. Do not enable general/multi-user production access based on these tests.
- REGULA_EKYC_ENABLE_FINALIZATION stays disabled by default. If later enabled in isolated Staging, real provider evidence must pass all document/NFC/liveness/match/nonce checks and can result in a **real Staging DB identity decision** and encrypted Storage artifacts. Never enable solely to bypass failed SDK capture.
- Only after verifying the installed SDK's version-specific upload wire contract should this narrow proxy be replaced with a general production flow with explicit transaction-level pre-upload protection.

The Face result/match adapter remains server-only and does not trust native flags/scores. Regula's documented authenticated-proxy architecture: https://docs.regulaforensics.com/develop/face-sdk/overview/security/; required native Liveness endpoints: https://docs.regulaforensics.com/develop/face-sdk/web-service/administration/required-endpoints/.

See REGULA_PROVIDER_SCHEMA.md for pinned official schemas. A temporary SSM check confirmed Document9.9/Face8.4 health HTTP200, but readiness HTTP400 and deployed/private SDK schemas remain unverified. Only the temporary forwarding sessions were created/closed; EC2 configuration and services were unchanged.

## Database, storage and retention

Review/apply 20261023170000_regula_ekyc_provider_finalization.sql with pending dependencies on the intended Staging project, only after explicit approval. It has **not** been applied. Existing encrypted-document/fingerprint/account triggers remain; legacy unrestricted decisions are revoked. Private table writes and audit UPDATE/DELETE are denied to runtime/client roles.

The migration conditionally creates identity-evidence-private when Storage exists and rejects a preexisting public bucket. Stored images are ciphertext with random nonce and owner/session/kind/hash AAD. Only an assignment-authorized Admin endpoint decrypts; the lease is rechecked before returning no-store bytes.

Operational defaults in DB policy: at most 3 fresh attempts per 24 hours, 1-hour cooldown after retry/rejection, 5-minute processing lease, 15-minute review lease, 30-day image retention. Review timeout never approves a user. Capture retains its existing session TTL.

The retention worker deletes expired committed image objects through Storage API and then records an idempotent audit receipt, preserving proof metadata. It also reconciles unreferenced ciphertext selected from the dedicated bucket's Storage metadata, only after both capture expiry and the DB retention age; malformed paths, other buckets and committed evidence are excluded. Orphan deletion is audited only after Storage metadata confirms absence. Provider-side image/log retention still needs operator verification. Storage API deletion on Cloud has not been exercised in this task.

## Activation gates

1. Review migration dependencies/history, backup and restricted-role grants; apply only after approval.
2. Inspect installed provider versions and authorized redacted response samples, including private SDK upload protocol and licenses. Provision the independent backend CSCA trust bundle; Web RFID/PKD reprocessing is not part of this architecture.
3. Configure HTTPS gateway, independent encryption/HMAC keys, private bucket and retention/reconciliation.
4. Verify real multi-connection PostgreSQL finalization/claim/lease races and audit rollback. Sequential PGlite tests do not establish that concurrency.
5. Later device acceptance: CCCD camera, NFC cryptography, Active Liveness, Face Match, resume/retry and Admin review.
6. Only then enable finalization. SDK UI alone never verifies an account.
