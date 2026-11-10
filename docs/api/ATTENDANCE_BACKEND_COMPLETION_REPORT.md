# Check-in / Check-out Backend — 2026-11-07

Scope: Backend + PostgreSQL + private Supabase Storage only, as confirmed by the owner. No Web/Mobile changes, Docker, Production access, `.env` changes, commits or pushes.

## Implemented behavior

- Five-minute Tutor/lesson/event-bound camera capture UUID nonce. Existing endpoints retained; attendance mutations now require the capture contract. The old raw attendance RPC is denied rather than silently bypassing capture validation.
- Three separate, immutable GPS attempt records maximum; one attendance event. Server Haversine calculation uses the saved lesson location: distance ≤50m, accuracy ≤20m, distance + accuracy ≤50m. A passing attempt without other anomalies verifies automatically. Three failed/timeout/unavailable attempts become `review_required` (`status: pending`); permission denial returns403 without consuming an attempt.
- Original PNG unchanged, plus a separate PNG with server-rendered Ho Chi Minh time, GPS, distance, accuracy, event and shortened lesson ID. Both stored privately with SHA-256, ETag and metadata. Normalized decoded-pixel digest prevents merely recompressing a reused photo. Image parsing/rendering uses the existing isolated worker with CPU/RAM/output bounds.
- Submission freezes its DB timestamp and retry operation before Storage I/O. Processing leases, non-upsert Storage writes, read-back hashes and atomic finalization prevent false `ready`/`verified`, duplicate events and duplicate receipts. Failed work remains retryable; expired uncommitted objects have a durable cleanup worker.
- Check-out is blocked until DB `ends_at`, requires a preceding non-rejected Check-in and a different photo/GPS capture. Insufficient duration or unverified Check-in requires review. No attendance operation posts ledger entries or self-settles escrow.
- Admin reads GPS history and either image through existing authorized review APIs. Rejecting an event does not permit replacement attendance; Tutor appeals the immutable event. Decisions do not rewrite image bytes or original captured conclusions.

## API contract

All paths below are prefixed `/api`. Mutations use verified authentication, current role/ownership, KYC where already required, UUIDv4 `operationId`, allowed Origin/CSRF for cookies, rate limits and financial preflight/revalidation.

| Route | Change |
|---|---|
| POST `/lessons/:id/attendance/evidence/upload-intent` | Tutor sends `operationId,eventType`; returns capture/evidence IDs, sensitive nonce, expiry and GPS state |
| POST `/lessons/:id/attendance/gps-attempts` | New. `operationId,captureId,captureNonce,outcome`; measured outcome also needs numeric latitude/longitude/accuracyM |
| GET `/lessons/:id/attendance/captures/:captureId` | New. Owner Tutor, `X-Capture-Nonce`; sanitized status and GPS history |
| POST `/lessons/:id/evidence/:evidenceId/content` | Existing multipart PNG endpoint; attendance requires `X-Capture-Nonce`. Upload alone remains pending |
| POST `/lessons/:id/attendance` | `operationId,captureId,captureNonce`; creates immutable watermark and final event |
| GET `/lessons/:id/evidence/:evidenceId` | Existing access control, `variant=watermark` default or `original`; signed URL TTL60s |
| GET `/admin/lessons/:id/attendance` | Existing Admin case now includes sanitized capture metadata and all GPS attempts |
| GET `/admin/lessons/:id/attendance/:eventId/evidence` | Existing Admin access, same image variant selector |
| POST `/admin/lessons/:id/attendance/:eventId/decisions` | Existing adjudication, reason/evidence/revision/idempotency preserved; runtime issues repaired |
| POST `/lessons/:id/attendance/:eventId/appeals` | Existing immutable appeal workflow preserved and verified live |

For integration, the client must create a capture, upload the fresh camera image, submit individual GPS attempts until pass or three failures, then finalize. Old payloads with raw `evidenceId,eventType,latitude,...` at the final attendance endpoint are intentionally rejected. Frontend wiring remains with the owner.

Machine-readable scoped contract: [attendance.openapi.json](attendance.openapi.json), 22 operations/24 schemas. This is a source contract, not proof of runtime coverage for every exported operation.

## Staging migrations applied

Verified target **gxplhjprdiomwdrmjwge**, PostgreSQL17.11. Applied individually through the Supabase migration tool, with transactional DDL and lock timeouts. Local filenames match Cloud history.

| Version | Purpose |
|---|---|
| `20261107121539` | Capture/GPS tables, FORCE RLS, constrained RPCs, immutable watermark metadata, event validation, leases and cleanup |
| `20261107121812` | Repair existing address-owner trigger: branch on table before reading its table-specific learner field |
| `20261107122755` | Resolve authorized watermark path inside the existing evidence RPC; participant direct table RLS remains unchanged |
| `20261107123500` | Extend the existing receipt CHECK with only the five existing evaluation/adjudication operation kinds |
| `20261107123805` | Validated CHECK requiring saved coordinates for in-person lessons |

Preflight function definitions/ACLs are saved in the ignored fixture evidence directory. Renamed predecessor RPCs remain owner-only for diagnosis; no migration history was rewritten. Recovery should use a reviewed forward migration preserving evidence/receipts. Full project backup/PITR restore was **not tested**; no claim of a complete Cloud restore drill.

## Confirmed issues fixed during implementation

1. Migration trigger CASE expression failed SQL parsing; corrected and tested before application.
2. Existing address-owner trigger resolved `NEW.learner_user_id` on tutoring request records. Fixed by explicit table branching; owner rejection remains enforced.
3. Learner evidence RPC authorization succeeded but direct metadata SELECT was hidden by RLS, causing original-image fallback. Derivative selection now occurs inside the authorized RPC; no grants/policies were widened.
4. Existing receipt CHECK rejected `lesson.attendance-decision` (`23514`, reproduced using real `tnm_backend` and rollback). Added only existing operation kinds.
5. Existing adjudication preflight returned SQL `void`, which Prisma7 failed to deserialize (`P2010`, reproduced live). Cast its result to text without removing the authorization call.
6. Cleanup initially required retry after objects were removed. The DB finalizer itself was verified in a rollback transaction and succeeded on subsequent backend retry; no unsupported permanent SQL cause was assumed. Worker now reports completed/retry counts and redacted stage/code diagnostics.

## Verification

| Check | Actual result |
|---|---|
| `npm run build` | PASS |
| `npx tsc --noEmit` | PASS |
| Focused type-aware oxlint on changed production/new test files | PASS, no errors |
| Wider Lessons lint | No errors;21 existing unbound-method warnings in `tutor-evaluation.http.spec.ts` |
| `npx prisma validate` | PASS |
| `npx vitest run src/lessons --maxWorkers=1 --no-file-parallelism` | PASS:16 files,204 tests after fixes; includes PostgreSQL/PGlite, HTTP adapter, completion and adjudication regression |
| `npx vitest run src/lessons/attendance-images.spec.ts --maxWorkers=1 --no-file-parallelism` | PASS:5 tests, including the additional recompression case after the204-case regression |
| `node test/export-openapi.mjs --attendance-only` | PASS:22 operations/24 schemas |
| Full OpenAPI export | FAIL: pre-existing missing response contracts for Avatar/Credential Review; kept outside this task rather than inventing contracts |
| Real Staging HTTP | PASS for cases below; actual NestJS, local listener, real GoTrue sessions/cookies/CSRF, Prisma with `tnm_backend` and Cloud Storage |
| Camera UI/native GPS acquisition | NOT RUN, explicitly outside agreed Backend-only scope |
| Short-duration Check-out | PASS in PostgreSQL regression; no live short-duration scenario claimed |

Live synthetic fixture namespace: `attendance-1794052973223-0d6c8ea3`. Four real Auth identities were created and mapped to synthetic Learner/Tutor/Admin/outsider profiles. Trusted identity states were explicitly authorized fixtures, **not evidence that real eKYC worked**. One proper four-week contract created12 non-overlapping funded lessons, real balanced TEST MONEY postings, reservation and lesson escrow bindings, with constraints/triggers left enabled. Booking setup was fixture SQL, not an independently tested booking HTTP flow.

Live results/evidence, all under ignored `artifacts/staging-test/attendance-1794052973223-0d6c8ea3/`:

- `http-1794054026790.json`:23 checks, first real Check-in/GPS attempt1.
- `http-1794054096053.json`: GPS attempt2/3 and three-failure cases succeeded; image-read mismatch then failed and was fixed. Retained as before-fix evidence.
- `http-1794055121445.json`:59 successful checks,0 failed. Includes real role/CSRF/forged-body/ownership rejection, image playback, Admin reject→appeal→verify, original watermark hash unchanged, concurrent intent/GPS/finalization and idempotent retry.
- `http-1794055175002.json`:25 successful checks,0 failed. Reused Check-in image rejected; new-photo Check-out verified after DB end with sufficient real elapsed duration.
- `http-1794055239015.json`:28 successful checks,0 failed. Separate Tutor completion report/evidence, Tutor self-confirm denied, Learner approval succeeds, escrow still held.
- `http-1794055458259.json`:22 successful checks,0 failed. Capture expired naturally after five minutes; further GPS returned409 and no attendance event was created. Two earlier attempts ran before the expiry precondition and were retained as unsuccessful test-run attempts, not API regressions.
- `runtime-privileges.json`:7/7 live restricted-role probes passed; direct read/insert/delete denied on both capture tables, and legacy raw attendance blocked. Every SQL write probe rolled back.
- `http-1794056319091.json`: final replay regression,38 checks passed/0 failed. One early Check-out case was NOT RUN in this replay because its fixed lesson had already ended; the earlier59-check run contains its real409 evidence.
- `final-reconciliation.json`: authoritative Cloud reconciliation. HTTP reports retain earlier failures; they were not removed or relabeled.
- Cleanup used the Backend worker and removed only the expired fixture. After natural TTL verification, its10-minute cleanup grace was explicitly aged in the authorized fixture, audited as `sandbox.fixture.cleanup_grace_aging`; this is not a claim that the grace period elapsed naturally. First cleanup call returned before durable completion and was not accepted as final proof. Final DB/Storage audit confirms success after retry.

### Final financial/Storage reconciliation

- Seven completed captures, one expired capture with `cleanup_done=true` and one cleanup audit.
- Seven attendance events,14 GPS attempts. Effective results: five verified Check-ins, one pending Check-in, one verified Check-out. Two Admin decisions and one appeal; captured evidence remains immutable.
- Fourteen expected attendance objects present with matching sizes, zero missing/wrong-size objects. Original/watermark hashes were verified at upload/read-back; live playback and adjudication hash comparison passed.
- All12 escrow allocations remain held, total **1,200,000 VND TEST MONEY**; zero unexpected settlement/refund. Zero unbalanced posted ledger transactions.
- Capture/GPS tables have FORCE RLS; runtime direct SELECT/INSERT denied; anonymous capture RPC execution denied. In-person coordinate constraint validated.

## Changed files and operational limits

Production source: new `attendance-capture.service.ts`, `attendance-images.ts`; updated `completion.controller.ts`, `completion.dto.ts`, `completion.service.ts`, `lessons.module.ts`, `tutor-evaluation.controller.ts`, `tutor-evaluation.service.ts` (all under `apps/api/src/lessons/`).

Tests/contracts: new attendance image/service/migration specs; updated `attendance.http.spec.ts`, `completion.service.spec.ts`, `lesson-contract-validation.spec.ts`, `tutor-evaluation.http.spec.ts`; `test/read-test-app.ts` disables unrelated cleanup during adapter tests. Added guarded Staging identity/booking/HTTP/privilege fixture scripts. Updated `test/export-openapi.mjs` and `test/openapi-responses.mjs` for the scoped contract. Five migrations listed above; no Prisma model changes needed for private RPC tables.

The current API process must load this source/build before clients use the new capture contract. Tests used an isolated loopback NestJS listener, not a Production deployment. No `.env` change is required; the existing private bucket and Storage server credential are reused. `ATTENDANCE_CLEANUP_ENABLED=false` is for test isolation; the normal worker defaults on.

Accounts/manifests remain local and Git-ignored; passwords/nonces/tokens are not included here. Committed evidence and audit remain for traceability, along with the reviewed synthetic contract and balanced financial history; no broad fixture/history purge was performed. HTTPS device transport, camera UX/automatic device retry, production font/runtime rendering parity and actual physical attendance are not proved by these backend tests. A nonce/GPS reading is not device attestation.

Verdict: **Backend implementation and the listed Staging cases verified. No claim of complete device E2E or Production readiness.**
