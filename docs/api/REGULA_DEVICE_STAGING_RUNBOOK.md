# Regula — Android device acceptance in isolated Staging (2026-10-24)

This runbook is a controlled real-device test path, **not Production acceptance**. The two licensed Regula EC2 services were observed `/api/readyz` HTTP 200 after fixing UID 1001 license-file permissions. The mobile and NestJS source is present; Android native build and end-to-end provider payloads have not been exercised as part of these source edits.

## 1. Safety boundary

- Use **one consenting test account** and real documents/biometrics only with explicit informed consent. Confirm EC2 provider-side retention (including PostgreSQL and Liveness image/video storage) BEFORE collection.
- Keep the private Face API port `41101` and DocReader port `8080` on loopback. **Do not publicly expose Regula EC2 directly.**
- The new Face SDK staging transport is opt-in and only allows the configured tester. It authenticates JWT and an owned verification session/challenge before forwarding opaque SDK bytes through the NestJS gateway. It does **not** validate an embedded face transaction ID before each upstream upload, so do not treat it as a general multiuser Production implementation.
- In Production (`NODE_ENV=production`) it always returns 503 `KYC_SDK_PROTOCOL_UNVERIFIED`. The flag is OFF by default in other environments too.
- User/device-provided booleans, scores and images **never** establish verified identity; finalization requires server retrieval and verification of Regula evidence.

## 2. Staging preflight

Staging Supabase project: `gxplhjprdiomwdrmjwge`. Verify before the device run:
- `supabase_migrations.schema_migrations` contains `20261023170000`.
- `tnm_private.ekyc_cases`, `tnm_private.identity_regula_transactions` and `tnm_private.ekyc_review_assignments` exist.
- Storage bucket `identity-evidence-private` exists with `public=false`.
- Staging backend role, RLS/RPC grants, HTTPS/DB secrets, independent `EKYC_EVIDENCE_KEY_V1` and `EKYC_DOCUMENT_HMAC_KEY` are properly configured. Never put service role or encryption keys into the Mobile bundle.

## 3. Backend configuration on the test runner (secrets NOT stored here)

```dotenv
NODE_ENV=development
REGULA_DOCUMENT_URL=http://127.0.0.1:8080
REGULA_FACE_URL=http://127.0.0.1:41101
REGULA_EKYC_STAGING_FACE_PROXY_ENABLED=true
REGULA_EKYC_STAGING_FACE_TEST_USER_ID=<UUID of the single consenting Staging test account>
EKYC_PUBLIC_GATEWAY_URL=https://<your-secure-application-gateway-origin> # Face staging transport only
EKYC_DOCUMENT_UPLOAD_GATEWAY_URL=https://<your-document-upload-proxy-origin>
EKYC_UPLOAD_GRANT_TTL_SECONDS=<restricted-30-to-600-second-value>
# EKYC_UPLOAD_GRANT_SIGNING_KEY and EKYC_PROXY_AUTH_SECRET must come from private secrets, never source.
EKYC_AUTO_APPROVE_THRESHOLD=90
EKYC_MANUAL_REVIEW_THRESHOLD=75
REGULA_EKYC_ENABLE_FINALIZATION=false
EKYC_EVIDENCE_PURGE_ENABLED=false
```

For Document capture, NestJS returns `EKYC_DOCUMENT_UPLOAD_GATEWAY_URL`, the distinct HTTPS Nginx proxy with per-request authorization; the phone never accesses Regula EC2 or the Windows SSM tunnel directly. For Face staging only, `EKYC_PUBLIC_GATEWAY_URL` still points to the NestJS HTTPS origin, identical to Mobile `EXPO_PUBLIC_API_URL`. Neither origin may include `/api`. Keep backend `DATABASE_URL` pointed at the approved **Staging** restricted `tnm_backend` PostgreSQL user. Set `REGULA_EKYC_ENABLE_FINALIZATION=true` only when ready to test actual Staging persistence, after reviewing service-role permissions, retention and trusted Regula evidence.

Windows local runner must keep the provider SSM tunnels open, using the project scripts, in two separate terminals:
```powershell
cd D:\IE106_tutor_near_me
npm --prefix apps/api run docreader
npm --prefix apps/api run face
```
Then start NestJS separately with the reviewed Staging settings. If using a remote NestJS host, it needs its own **private connectivity** to both EC2 services; a Windows localhost tunnel cannot service remote NestJS.

Do not assume `127.0.0.1` or raw LAN HTTP works on the **phone**: the SDK requires a reachable HTTPS gateway origin (valid TLS certificate). Do not log/expose JWT, license bytes, CCCD, selfie or raw Liveness payloads.

## 4. Mobile native build and configuration

Configured source is Expo Development Client, React Native, Document Reader 9.9 and Face SDK 8.4. **Expo Go cannot load Regula native modules.** `apps/mobile/eas.json` includes a development profile.

Set **public-only** Mobile build/runtime variables:
```dotenv
EXPO_PUBLIC_API_URL=https://<your-secure-application-gateway-origin>
EXPO_PUBLIC_SUPABASE_URL=https://gxplhjprdiomwdrmjwge.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<Staging publishable key only>
```
Build a native Android Development Client (for example, through a reviewed EAS build profile) and install it on a physical NFC-capable device. The SDK requires camera/NFC permissions and a bundled native Document Reader license. The file `apps/mobile/assets/licenses/regula.license` exists in this workspace; native license validity is only proven by device initialization.

## 5. Create a consenting Staging Learner from Mobile

The Mobile screen now supports account creation through Supabase Auth and sign-in. No credentials are bundled in source.

1. Install the native Android development build and launch TutorNearMe Verify.
2. Tap **Chưa có tài khoản? Đăng ký Learner**, enter your Staging email and chosen password, then **Tạo tài khoản trên Staging**.
3. If Supabase requires email confirmation, open the confirmation email and come back to **Đăng nhập Staging**.
4. Tap **Hoàn thiện hồ sơ Learner**, supply a display name, and let NestJS `POST /api/auth/register/learner` create the `public.users` Learner record and `learner_profiles` profile using the admitted Auth session. Auth signup alone does **not** provision the application role.
5. The verified owner session can now call the `/api/identity/verification/status` endpoint.

Only register the one consenting Staging account. Set its resulting application `public.users.id` (NOT the Auth user ID) as `REGULA_EKYC_STAGING_FACE_TEST_USER_ID` on NestJS, without embedding it in the Mobile bundle.

## 6. Device acceptance sequence

1. Log in as the **same allowlisted Staging user**. Confirm owned `/api/identity/verification/status`.
2. Start/resume verification: record only a non-PII operation/transaction correlation ID and error code.
3. Capture CCCD front and back; perform NFC on the physical chip. Backend must verify provider metadata and OCR/NFC checks before setting `documentCompleted`.
4. Consent to Active Liveness; Mobile SDK calls `/api/v2/liveness/start`, `/api/v2/liveness` and potentially `/api/v2/liveness/video` through the authenticated NestJS gateway.
5. `POST /api/identity/verification/face/complete` must fetch provider evidence and match NFC portrait to Liveness selfie. A capture completion is still `verified:false`.
6. In capture-only mode (`REGULA_EKYC_ENABLE_FINALIZATION=false`) expect `submit-provider` to return `KYC_FINALIZATION_DISABLED`. In *explicitly approved* isolated Staging persistence mode, verify that the server writes eKYC case/decision metadata to PostgreSQL and encrypted images (not cleartext) into the private Storage bucket, plus audit/retention records.
7. Test intentional cancellation, lost-response retry, wrong account, replay, expired session, no NFC, invalid liveness, and manual-review assignment/evidence authorization.

## 7. Evidence to return for debugging

Safe to share: specific step, HTTP status, stable error code, SDK numeric code, anonymized timestamps and version, request ID, sanitized exception stack without secrets or biometric content. **Never** paste whole provider request bodies, tokens, full face video/images or CCCD details.

## 8. Outstanding acceptance risks

- Non-production authenticated proxy does not offer version-specific pre-upload Face transaction identity parsing. Restrict to one test user until the native wire protocol is verified and a production-safe gateway is designed.
- Camera/NFC PKD/CSCA, physical-device compatibility, multipart/video limits and actual provider response schemas need device tests.
- Staging DB migration existence does not by itself prove runtime role/grants, worker concurrency, native network configuration or provider retention.
- Face/Document server licenses should be renewed before expiry; Face provider reported `licenseValidUntil` 2026-11-10T17:52:05 (timezone unspecified).