# TutorNearMe KYC — production gates (not yet passed)

## Rules
- Identity is bound to authenticated Supabase subject resolved in NestJS. Never supply userId directly from client.
- The backend issues short-lived verification sessions with idempotency and strict expiry, per-step revision, ownership and audit trail.
- Regula document OCR and image-quality checks must return a decision and reason; reject blur/glare/cropped/mismatched documents with actionable feedback.
- NFC must be verified for Vietnamese CCCD **with supported Regula profile, chip authentication, valid trusted certificates and a license explicitly covering these operations**. RFID read alone is not verified identity.
- Regula Face Liveness must be active and evaluated by trusted backend/provider response. Face Matching must compare with trustworthy authenticated chip portrait. Client hints are never sufficient evidence.
- Server validates Regula session IDs and authenticity independently and atomically updates status; prevent replay, cross-account attachment, duplicate CCCD, multiple concurrent sessions, and stale results.
- All capture/upload traffic over TLS; no biometric raw payload in logs; short evidence retention, consent/disclosure, narrowly scoped private storage; administrator review is auditable.
- Security checks: auth, CSRF/cookies where relevant, native mobile bearer session via supported authenticated transport, rate limits, RLS, storage ACL, idempotency, error mapping, incident response, provider outage retry.
- Native build: iOS NFC capability/entitlements and reader session support; Android permissions; Expo Development Build. Expo Go does not support custom native NFC SDK.
- Exposed API contract & unit/e2e/device tests required. Live real-device tests must include blurred/glare/cropped scans, revoked camera, NFC absent/timeout/invalid card, spoof attempts, provider downtime, backend downtime, session expiry, data deletion.
- Do not mark any user verified until all production gates pass.

## Status (2026-10-11)
- Frontend flow UI: provided.
- Camera capture: implemented, NOT independently device-tested.
- Generic error mapping / retry dependency reset: implemented and unit-tested.
- Production OCR / NFC / liveness / matching: NOT verified or activated. Document Reader/NFC diagnostics and a native Face capture adapter exist; the product provider remains fail-closed pending licensed servers and trusted evidence ingestion.
- NestJS Identity start/status: implemented. Authenticated provider ingestion and a verified account decision are NOT implemented; the internal evidence policy alone cannot establish provider authenticity or replay protection.
- Production license + Vietnam CCCD NFC chip authentication verified: NOT verified.

## Integration boundary (2026-10-12)

Additive Identity APIs/migration permissions were approved, but the user confirmed there is no Regula server configuration yet. Do not enable verified writes or widen the backend role until server authentication, exact provider transaction binding, Vietnamese NFC trust material, biometric policy and private encrypted identity extraction/storage are established. Preserve existing start/status, Auth/CSRF/RBAC and verified-document/fingerprint constraints. Do not substitute a client SDK result or mock evidence for these prerequisites.

## Provider adapter endpoints to implement
- `inspectDocumentPhoto({side,uri})` runs Regula native OCR / quality-check and maps exact codes to canonical error enum. Return `{trustedEvidenceId}` **only after provider's signed/server-verifiable evidence has been registered with backend**.
- `readAndAuthenticateNfc()` uses licensed native Regula RFID workflow and verifies chip authenticity, not merely read success.
- `checkLivenessAndMatch()` uses licensed Face SDK and verified chip portrait, checked server-side.
- `submitToBackend()` submits reference IDs and receives authenticated server outcome; update verified only from server.

Do not convert this adapter into a fake happy path in production. This starter intentionally stops at the first unimplemented verification call.
