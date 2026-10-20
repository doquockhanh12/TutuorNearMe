> **ARCHIVED / NOT ACTIVE — 2026-10-20.** Không phải prompt cho Codex, không được tự chạy tác vụ cũ. Quy tắc nghiệp vụ hiện hành: [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) và chỉ thị người dùng mới nhất. Những quy tắc lịch rảnh chung, payment policy cũ và các yêu cầu milestone cũ không có hiệu lực khi mâu thuẫn; giữ phần sau để truy vết lịch sử.

> **HISTORICAL EVIDENCE ONLY — không phải yêu cầu Codex.** Nghiệp vụ lấy từ prompt hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Mốc thời gian, policy cũ, PASS/BLOCKED và báo cáo kiểm thử dưới đây chỉ là bằng chứng giai đoạn trước, không xác nhận production hoặc mâu thuẫn với đặc tả mới.

# Auth, Learner and Tutor API implementation — 2026-10-13

Backend implementation and local technical verification. **Not production-ready: Cloud rollout, provider delivery/configuration and unresolved business policies remain blocked.** No Cloud migration, push or application deployment was performed. Frontend/mobile were outside this batch's write scope.

## Scope and evidence index

- [Initial inventory before implementation](PRODUCTION_API_INVENTORY_2026-10-12.md).
- [Current endpoint inventory](PRODUCTION_ENDPOINT_INVENTORY.md): generated NestJS route/operation IDs; 72 source operations, including existing routes reused by this batch.
- [OpenAPI JSON](openapi.json): validated request DTOs, explicit allowlisted response schemas and safe errors. `npm run openapi:export` regenerates both documents without starting a listener or database initialization hooks.
- Historical references `API_CHECKLIST.md` and `USER_APPROVED_RULES.md` were retired during the 2026-10-20 documentation cleanup; current business source is the [API Spec Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). [Remaining external dependencies](DECISIONS_PENDING.md).
- Local logs and manifests: `artifacts/backend-production/`. These contain technical output, not production user data. Exact final results are recorded below after verification completes.

## Completed source changes

| Area | Result and limits |
|---|---|
| Authentication | Reused login, refresh, logout, logout-all, JWT verification and server session registry. Production requires enforced admission/revocation registry. Upstream requests refuse redirects. JWT lifetime and nonanonymous identity are checked. Anonymous CSRF bootstrap reuses valid nonce across tabs without extending expiry. |
| Admission | Production rate limits use atomic PostgreSQL storage across instances. IP limiting and HMAC-normalized account limiting are independent; no forwarded-header trust, raw email/password storage or silent DB-outage bypass. Actual storage outage returns 503. |
| Password/email lifecycle | Added forgot 202 generic response, reset/email verification 204 with real Supabase one-time token hashes, and authenticated password change with independently verified password reauthentication. Temporary sessions are revoked locally and upstream; unconfirmed cleanup returns explicit 503 `AUTH_SESSION_CLEANUP_UNCONFIRMED` and may-have-completed wording. SMTP delivery/browser callback remain deployment gates. |
| Registration | Preserved the existing contract: real Supabase Auth signup first, then authenticated Learner/Tutor application provisioning. No duplicate signup API, Admin self-registration, Parent role or client-controlled KYC/approval. |
| Learner | Added owned saved-tutor set, applicants list, pending request cancel/reject and application reject/withdraw. Applicant creation requires stable UUIDv4 operationId. Safe class editing only changes title/learning goal before relationships/history exist; prices and schedules stay immutable. Existing unmatched-class cancellation now rechecks current active role/KYC under lock. |
| Tutor | Reused existing profile/subjects/availability and added validated teaching formats, active education-level IDs and bounded experience. Narrow INSERT/DELETE grants; no KYC or moderation changes. Availability revision is bounded and token expiry rechecked after lock waits. Added owned applications/offerings list and offering archival; no history deletion. |
| Shared lifecycle | Reused existing fixed-tuition acceptance transactions and schedule snapshots. Actor/key/path/payload receipt commits with business data; replay rechecks authorization. Actual races cover one accepted relationship and one schedule-conflict loser without extra lessons/bookings. |
| Messaging | Added participant-only list/transcript/text POST for existing tutoring conversations. Active membership and open state checked under lock; receipt and conversation timestamp commit with message. Transcript preserves existing custom-offer messages, excludes system/deleted entries. No new conversation/invitation initiation, attachments or realtime transport. |
| Reviews | Added approved-only safe review listing and verified Learner review creation for an owned completed lesson. Pending moderation, uniqueness and operation receipt enforced. No reviewer PII/moderation-note disclosure. Lesson lock helper is private, actor-scoped, fixed search path with restricted EXECUTE; no broad lesson UPDATE grant. |
| Notifications/finance reads | Added owner-only read acknowledgement. Reused posted-only owned wallet/ledger and lesson reads; no money movement, fake held balance or payment provider. |
| Errors/OpenAPI | Common filter keeps compatible statusCode/error/message and adds requestId/code. Unknown 5xx, SQL, stack and sensitive internals are hidden; uniqueness/exclusion/serialization/deadlock conflicts map to 409, malformed JSON to 400. Check-constraint errors stay safe 500 unless explicitly handled by the business service. OpenAPI includes strict DTOs, bounded pagination, real cookie names and response projections. |
| DB startup security | Production requires exact restricted tnm_backend role, no superuser/BYPASSRLS/INHERIT/membership/CREATEROLE/CREATEDB/REPLICATION, no app-object ownership/CREATE, no direct Auth table or column SELECT, and no KYC/Tutor-approval UPDATE. Remote connection requires verified TLS; duplicate/encoded duplicate query keys and host/credential/TLS/startup overrides are rejected before driver construction. |
| Dependencies | Pinned compatible NestJS Swagger and patched vulnerable transitive dependencies with exact overrides; no force downgrade. Final npm audit evidence is recorded separately. |

## Files and ownership

Business agents wrote exclusively `src/auth/` + identity, `src/learners/` + classes, and `src/tutors/`, with dedicated tests. Shared lifecycle proposals went through the classes owner. Root owns common/bootstrap, messaging/reviews/notification acknowledgement, Prisma startup checks, dependencies, migration, OpenAPI, harness and documentation. Independent QA started after business writes froze; its dedicated test files were not edited concurrently. No more than three business agents ran together; final QA ran afterward. Models inherited the session configuration; no unverified model-routing claim is made.

Changed source families: `apps/api/src/auth`, `identity`, `classes`, `learners`, `tutors`, `common`, `messaging`, `reviews`, `notifications`, `prisma`, `app.module.ts`; API package/lock/Nest build metadata and `.env.example`; dedicated unit/HTTP/integration tests and `test/auth02-local.mjs`; API documentation; one additive Supabase migration. A final path manifest accompanies the evidence.

Separate frontend changes appeared during this backend task. They were not modified/reverted by this batch and were excluded from backend verification. The protected-file hash comparison records those external deltas instead of claiming the whole shared workspace stayed unchanged. Existing user/other-agent changes are preserved; no reset/stash/clean.

## Technical verification

| Check | Actual result / evidence |
|---|---|
| Typecheck | PASS, `npx tsc --noEmit --incremental false`; `artifacts/backend-production/typecheck-final.log` |
| Build/OpenAPI | PASS, `npm run openapi:export` includes `npm run build`; 72 operations / 79 schemas. `openapi-export.log`; generated contract checks separately in `openapi-final.log`. |
| Lint | PASS / exit 0 / zero errors; 10 existing unbound-method warnings in `test/learners-profile.http.spec.ts` remain. New-code warning sites were corrected. `lint-final.log`. |
| Full unit/HTTP/static suite | PASS: 879 tests, 54 passed files; 105 environment-gated tests skipped in the default run, 5 skipped files. No deleted tests. `unit-http-final.log`. |
| Focused final source/contracts | PASS: 52/52, including 12 TLS negative/positive cases, DTO content, lifecycle HTTP and OpenAPI. These overlap the full suite and are not added to its count. `focused-final.log`. |
| Migrated Auth/DB harness wave 1 | PASS: 104/104, six files; includes static SQL contract cases plus real session/Auth/provider/application provisioning/runtime/Tutor setup cases. `db-final.log`. |
| Migrated lifecycle/security wave 2 | PASS: 32/32, three files; 11 tuition persistence (6 static + 5 DB) + 12 independent runtime lifecycle QA + 9 runtime distributed admission/startup/actual privilege-drift cases. `db-final.log`. |
| Backend E2E wave 3 | PASS: 5/5, two files; three actual DB read cases and two isolated root HTTP cases. These are not five real-provider journeys. `db-final.log`. |
| Migration failure/restore | PASS: injected late-failure rollback and local pg_dump/pg_restore drill checking table names, RLS enabled/forced flags, row counts in five tables and restricted runtime SELECT. This is a tested subset, not full restored-schema/content equivalence. `db-final.log`; disposable run `auth02-disposable-dad645e0`. |
| Dependency audit / Prisma schema | npm audit PASS, 0 vulnerabilities (`npm-audit-final.json`); `npx prisma validate --config prisma7.config.ts` PASS (`prisma-validate-final.log`). No Prisma schema change in this batch. |
| Protected files | 260-file baseline, 21 external deltas, all in apps/web; protected mobile files unchanged. See `protected-file-comparison.json`; this batch did not write those UI files. |

Counts above deliberately overlap where the same static/unit cases run again in the integration harness; do not sum them into a unique test total. Warnings also include the existing vite-tsconfig-paths deprecation and an existing E2E concurrent-client-query deprecation; no test failure was hidden. Exact backend path list: `artifacts/backend-production/changed-paths.json`.

Unit/HTTP tests use isolated services where appropriate and are not presented as real provider or database proof. Dedicated integration tests execute every migration verbatim against pinned Supabase PostgreSQL `17.11.0.002` and GoTrue `v2.197.0`, including actual signup, asymmetric JWTs, password/recovery one-time tokens, refresh/session revocation, authorization and application provisioning. GoTrue's local test mail auto-confirm setting is **not SMTP delivery evidence**. Admin connections create only synthetic fixtures and assertions; business requests run as real `tnm_backend` (NOSUPERUSER/NOBYPASSRLS/NOINHERIT).

The harness proves a loopback URL, unique run marker and owned Docker label before modifying fixtures or runtime test grants. It tests SQL/RLS/grants, ownership/IDOR/RBAC/privilege injection, fixed tuition/schedule invariants, double booking, concurrent receipts, request/application acceptance, transaction rollback, CSRF, JWT expiry/revocation/replay and safe errors. SQL-shaped message input is persisted and returned as literal text in the actual runtime-role chat journey; it cannot execute as SQL. The platform privilege-drift gate mutates only disposable grants and restores them in `finally` to prove production startup rejects column-only Auth reads, refresh-token access, CREATEROLE and schema CREATE. Production session/context enforcement is never disabled to make integration pass.

The new migration is executed with a late injected division-by-zero before COMMIT, requiring SQLSTATE 22012 and no leftover table/receipt-constraint change before applying it normally. A real local `pg_dump`/`pg_restore` drill compares table names/RLS enabled and forced flags, row counts in five committed synthetic tables, actual runtime SELECT and NOSUPERUSER/NOBYPASSRLS. It does not compare full policy/grant/constraint/FK/index definitions or row contents after restore. Those recovery-equivalence checks remain unverified. Existing containers/volumes are retained; only this run's labeled containers are stopped. Local restore success does not establish Cloud PITR/backups or recovery objectives.

Review corrections: the initial integrated tests exposed missing per-case disposable rate-bucket isolation, SELECT-FOR-UPDATE visibility on closed conversations, an outdated transcript message type and a schedule-conflict expectation. These were fixed without deleting assertions or weakening rate limits. Independent review then found a High TLS parser mismatch and Medium privilege-drift gaps; both were fixed with negative URL cases and real grant-drift tests. Followup review found no unresolved Critical/High in this remediation. The stricter startup check also detected an old test cleanup granting direct Auth session SELECT that was absent from the baseline; cleanup now preserves the accessor-only migration contract. New DTO test initialization was fixed to load reflect-metadata before decorated classes. Runtime proof remains the final test result above, not the review alone.

## Cloud migration status and recovery plan

Linked project verified read-only: `pwvvbcmdgepxetczlbvg` (`tutornearme`, ap-northeast-2, ACTIVE_HEALTHY, PG 17.11). Current Cloud history has 21 migrations ending at `20261011164730_auth02_session_lookup`. Read-only metadata: 81 public tables, zero without RLS; tnm_backend has no elevated role flags and no direct Auth column reads. This metadata is not a complete schema-drift comparison.

Unapplied local migrations: existing `20261011220316_core_api_v1_provisioning_profiles.sql` and new `20261012161615_production_auth_learner_tutor_lifecycle.sql`. New migration is additive and transactional: narrow actor-scoped RLS/grants, receipts, private locking and shared admission storage. No data deletion or financial/provider integration.

**STOP: do not push to Cloud.** Cloud backup/PITR/restore evidence, a complete current schema-drift comparison, production configuration and trusted hook readiness have not all passed. No staging branch was returned. Local tests/restore are required evidence, but cannot replace these missing Cloud gates. No force/reset/manual bypass or production-user test writes were performed.

Before any future application: verify project/history/full drift; establish a recoverable Cloud snapshot/PITR restore point with operator-approved restoration target and recovery procedure; test equivalent staging if available; recheck SQL/RLS/grants/concurrency and backward compatibility. Transactional migration failure must leave previous schema intact. After a committed migration incident, stop dependent API rollout, retain evidence and prefer an additive forward fix; restore to a verified target only through the recovery plan after accounting for writes since the restore point. Then run read-only post-deploy schema/grant/role/hook verification and isolated synthetic acceptance. These Cloud steps are not claimed complete here.

## Blocked or missing policy/provider work

- Real KYC provider/licensed server/evidence/liveness, consent/retention/encryption, underage/reviewer/correction governance; Tutor approval workflow stays independent. Current start/status fail-closed infrastructure is not real verification.
- Account deactivation: unresolved active lessons/financial obligations, retention/restoration/reactivation. No destructive delete or bypass route added.
- Accepted-lesson cancel/reschedule/refund/compensation, completion/settlement, teaching-note visibility and policy versions. These endpoints remain unimplemented until policies are approved.
- Payment intents/deposit/escrow/payout/refund/webhook/reconciliation: provider/banking/policy unapproved. Wallet reads do not imply real financial operations.
- Geographic area/radius filtering remains explicitly BLOCKED; no invented field/coordinates/distance.
- Conversation/invitation initiation contract: existing commercial-offer flow expects a persisted custom-offer message, while text chat deliberately cannot create that source. Fixed invitations are not claimed end-to-end production complete. Attachments/realtime/email/push/retention services are also pending.
- Production SMTP, redirect allowlist/mail templates, browser callback and cookie/domain/CORS/proxy settings, asymmetric Supabase JWT and trusted admission hook deployment; no live Cloud/browser proof.

## Primary implementation references

Supabase [password authentication](https://supabase.com/docs/guides/auth/passwords), [session behavior](https://supabase.com/docs/guides/auth/sessions) and [changelog](https://supabase.com/changelog) were checked during implementation. node-postgres [TLS connection configuration](https://node-postgres.com/features/ssl) and the [connection-string parser source](https://github.com/brianc/node-postgres/blob/master/packages/pg-connection-string/index.js) were checked against installed parser behavior for the TLS remediation. No production-readiness conclusion is inferred from these references.