> **HISTORICAL EVIDENCE ONLY.** Không giao nhiệm vụ cho agent. Yêu cầu hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) ưu tiên. Các gate và trạng thái ở thời điểm kiểm thử bên dưới không đại diện cho kiến trúc nghiệp vụ mới hay chứng nhận Production; tránh hồi sinh D-07 Tutor shared availability.

# Phase 1–2 backend implementation — 2026-10-13

This batch extends existing NestJS/Prisma/PostgreSQL APIs. It preserves the earlier uncommitted backend work, frontend/mobile/Admin and existing immutable tuition/schedule contracts. No reset, stash, clean, commit, push or deployment. **Cloud/production readiness remains unverified.**

## Current contracts and endpoints

Current [generated inventory](PRODUCTION_ENDPOINT_INVENTORY.md) and [OpenAPI](openapi.json): **82 operations, 90 schemas**; ten source operations added to the previous 72. Existing routes remain compatible except deliberately strengthened ownership/eligibility and same-offering filtering required by this task.

| Endpoint | Result |
|---|---|
| Existing `POST /api/tutors/me/offerings`, Tutor branch of `POST /api/classes` | Optional `status:"draft"` and per-offering `educationLevelIds`. Omitted status retains published behavior and old receipt payload hash. Internally creates draft, validates active/selectable catalog, saves associations and canonical price, then publishes in the same transaction if requested. |
| `GET /api/tutors/me/offerings/:offeringId` | Owner detail with title/content, catalog names, per-offering levels/formats and exact canonical fee. |
| `PATCH /api/tutors/me/offerings/:offeringId` | Owned draft-only content/catalog/duration/formats/levels edit. No owner/status/price update. Transactions serialize edits/publish; published content and canonical tuition stay immutable. |
| `POST /api/tutors/me/offerings/:offeringId/publish` | Verified active identity plus independent Tutor approval; complete catalog/formats/price rechecked under lock. Repeated published state is idempotent. |
| Existing offering owner list/archive | List enriched; own archive permitted as setup/exit before KYC. Archive does not delete history and remains available if catalog later becomes inactive. |
| Existing Tutor discovery/list/detail | Discipline, education and format use one `tutor_offerings.some` predicate and the same returned-offering filter. Return titles/descriptions/catalog names/formats/levels and canonical fee decimal strings. Existing profile fields, name-only q, KYC list/detail distinction preserved; area/radius remains BLOCKED. |
| Existing class/request/application flows | Reused creation/find/apply/accept and pending reject/cancel/withdraw. Tutor verification/approval and participants remain locked; no independent negotiation endpoints. |
| `POST /api/conversations` | UUIDv4 operationId, opposite active verified Learner/Tutor pair, Tutor approval, optional owned open approved Learner class. Reuses an exact active two-member context and serializes concurrent creation. Legacy pair columns remain nullable; no guessed history backfill. |
| `POST /api/conversations/:id/invitations` | Tutor-only stable operationId. Atomically creates server `custom_offer` message, invokes existing fixed-price offer transaction and writes receipt/timestamp. No orphan message on failure. Recipient transcript includes safe invitation ID/fee/slots so existing acceptance API is usable. |
| Existing commercial-offer POST/accept | Reused helper; legacy path now rejects closed/group/left-participant sources and sets actor context for scoped RLS. Existing creator-price precedence and fixed schedule retained. |
| `POST /api/commercial-offers/:id/reject`, `.../:id/cancel` | Owned pending invitation only: Learner→declined or Tutor→withdrawn. Repeated terminal state unchanged; accepted invitations cannot be cancelled. Inactive counterpart does not block the verified actor exiting pending state. |
| `GET /api/lessons/:lessonId/notes` | Participating active Tutor only; private plain text/revision/update time. Learner/Admin/other Tutor have no private-note projection. |
| `PATCH /api/lessons/:lessonId/notes` | Strict operationId/privateNote/expectedRevision, verified owner, maximum 5000 characters, optimistic revision and transaction locks. Receipt stores only metadata/hash, never plaintext note. Generic lesson GET/list remain note-free. |
| `POST /api/lessons/:lessonId/complete` | User-confirmed participating verified Tutor, scheduled only, after ends_at by DB clock. Locks and UUID receipt serialize concurrent same/different-key attempts; completed timestamp and fee snapshot unchanged on repeat. No financial write. |

Draft tuition is immutable from first canonical insertion; changing tuition requires another offering. This preserves the existing canonical-price constraint instead of inventing mutable draft-price semantics. Private notes are plain text, not an HTML/rich-text rendering contract. Completion does not infer attendance evidence, Learner co-signing, settlements or cancellation policy.

## Migration, schema and minimum permissions

New additive CLI-created migration: `supabase/migrations/20261012222944_phase12_offerings_conversations_lessons.sql`.

- Uses existing offering-level relations and prices; owner-scoped draft INSERT/UPDATE and association INSERT/DELETE. Publish guard verifies current catalog, identity and independent approval. Published content/state transitions remain immutable; archive bypasses current catalog availability only.
- Adds nullable authoritative conversation Tutor/Learner pair columns with user FKs and complete-pair check. Unique open pair/context uses PostgreSQL NULLS NOT DISTINCT; existing legacy rows are retained unchanged.
- Narrow conversation/participant/custom-offer INSERT policies, exact membership and role gates. Narrow commercial-offer status/declined_at transitions are actor scoped and pending-only.
- Adds `lesson_learning_records.note_revision`, bounded private text/revision trigger and column-scoped owner RLS/permissions. No shared progress/homework grant.
- Grants only lesson status/completed_at/updated_at UPDATE under verified participating Tutor RLS. DB trigger accepts only ended scheduled→completed and sets DB timestamp. Snapshot triggers/constraints remain intact; no financial grants introduced.
- Adds receipt kinds for conversation_start, fixed_invitation, lesson_note and lesson_completion. Every helper is SECURITY INVOKER in private schema with fixed pg_catalog search path and client EXECUTE revoked. No new public SECURITY DEFINER endpoint.

Prisma schema maps added columns/relations; raw partial NULLS NOT DISTINCT index remains a SQL invariant documented here, rather than pretending Prisma expresses equivalent semantics.

## Ownership and changed files

Tutor agent: ClassesService/creation DTOs/Tutor discovery, new offerings controller/DTO, its own unit/HTTP/offering runtime tests. Shared lifecycle agent: messaging/lessons controllers/services/DTOs and dedicated HTTP tests. Root: creation guard and shared module wiring, own-offering read projection, Prisma/schema/migration, harness, existing grant/archive assertion integration, OpenAPI/docs/evidence. Independent QA: new isolated runtime security tests and read-only source/migration review after business source stabilized. One file writer at a time, maximum three subagents. Models inherit the session; no unsupported model-routing claim.

Source file families changed in this batch: `apps/api/src/classes`, `src/tutors/discovery`, `src/offerings`, `src/messaging`, `src/lessons`; new `src/common/database-error.ts` and existing error filter; `prisma/schema.prisma`; dedicated tests and `test/auth02-local.mjs`; OpenAPI export/response tests; API docs and new migration. The class-creation guard allows explicit Tutor drafts before KYC while retaining the existing verification guard for publication/commerce. Database error extraction handles Prisma 7 PostgreSQL adapter SQLSTATE without type assertions; business constraints/conflicting requests return the safe contract error. Exact scoped path/hash evidence is retained in `artifacts/backend-phase12/changed-paths.json`. Earlier dirty Auth/other backend files are preserved; do not count all workspace dirty paths as newly written in this batch.

## Actual automatic verification

Commands run from `apps/api`, with exact logs and machine summary in `artifacts/backend-phase12/`:

| Check | Command / result |
|---|---|
| Typecheck | `npx tsc --noEmit --incremental false`: PASS. |
| Lint | `npm run lint`: PASS, zero errors; ten existing `unbound-method` warnings in `test/learners-profile.http.spec.ts`. |
| Build / OpenAPI | `npm run openapi:export` (includes `npm run build`): PASS; 82 operations, 90 schemas. Schema/reference/response assertions also PASS in the test suite. |
| Full default unit / HTTP | `npm test -- --pool=threads --maxWorkers=2`: **924 PASS, 129 SKIP**, 57 passed files and seven environment-gated files. |
| Local DB / Auth harness | `AUTH02_TEST_NETWORK_SUBNET=172.16.254.16/28 node test/auth02-local.mjs`: **104 + 32 + 24 + 5 PASS** in sequential waves. New wave includes ten Offering and fourteen independent security cases. The 129 default environment-gated cases execute here; 31 static tests overlap the unit run, so these totals must not be summed as unique tests. Last five are isolated DB/read HTTP integration cases. |
| Migration failure / recovery | Both additive migration late-failure rollback gates PASS. Local `pg_dump`/`pg_restore` subset drill PASS, with limitations below. |
| Prisma | `npx prisma generate --config prisma7.config.ts` and `npx prisma validate --config prisma7.config.ts`: PASS. |
| Dependency audit | `npm audit --json`: zero reported vulnerabilities in this snapshot; this is not proof against every security issue. |
| Scope / whitespace | `git diff --check`: PASS. 260 protected frontend/mobile hashes compared; two concurrent external deltas recorded, neither written nor reverted by these backend agents. |

Independent source/SQL review found no remaining confirmed Critical/High issue in this changed scope. This is bounded technical evidence, not production or provider acceptance. See `verification-summary.json` for exact log paths, exit codes and deployment status.

Unit/HTTP boundary mocks are labelled and not provider/DB proof. The disposable harness applies every migration verbatim to PostgreSQL 17.11.0.002 and GoTrue v2.197.0, verifies actual tnmbk identity/NOSUPERUSER/NOBYPASSRLS/NOINHERIT and authenticates API requests with real local GoTrue JWT/session admission. Administrative connections only build synthetic fixtures or inject rollback failures in the strictly marked local environment. No production-user data or verification bypass.

New QA covers pair/context races, separate KYC/approval, IDOR/RBAC, scoped RLS/minimum columns, message/offer/receipt atomic rollback, stable snapshots and invitation acceptance, note revisions/private receipts/rollback, DB-time completion/invalid states and races. Financial tables are compared by ordered full-row hashes of `ledger_entries`, `ledger_transactions`, `escrows` and `escrow_allocations`, to detect both new rows and unintended updates during lifecycle operations.

Direct SQL assertions exercise actual `anon` and `authenticated` roles: neither has column SELECT and both receive SQLSTATE 42501 reading `tutor_notes`, even with a Learner actor context. The existing trusted server `service_role` retains privileged SELECT/bypass-RLS access; private means protected from other application users, not inaccessible to authorized infrastructure operators. Service credentials must remain server-side. Cloud permissions/drift have not been independently verified by this local test.

Migration late-failure test injects SQLSTATE 22012 before COMMIT and verifies no new pair/note columns or receipt kinds remain before applying normally. The existing local pg_dump/restore drill checks table/RLS enabled/forced flags, row counts in five tables and runtime SELECT/no-superuser; full restored definitions/content equivalence and Cloud recovery remain unverified.

Earlier runs failed honestly: legacy HTTP expectations assumed unrelated Tutor-level filters and KYC-gated archive; assertions were updated to the newly required same-offering match and explicit draft/setup exit policy. The first DB hash check detected SQL changing during execution; it was retained and rerun against a frozen migration. Runtime testing then exposed an RLS `status` binding to the joined users table instead of `tutor_offerings.status`, and Prisma 7 adapter-wrapped SQLSTATE being missed; both were corrected and rerun, including conflict regression cases. Independent review found an archive-on-inactive-catalog trap, fixed with a regression. Initial local provider timeouts under concurrent full-suite resource pressure were resolved by serial execution and bounded 60-second integration timeouts; production transaction limits remain unchanged. Failure logs are retained. No tests deleted or disabled to claim PASS.

## Cloud snapshot and remaining blockers

Read-only Cloud migration history refreshed in this batch: project `pwvvbcmdgepxetczlbvg` now has 23 migrations, through `20261012161615_production_auth_learner_tutor_lifecycle`. The two earlier pending migrations appeared applied outside this Phase 1–2 batch. This batch did not apply them or its new migration. New Phase12 migration remains **LOCAL ONLY / NOT APPLIED TO CLOUD**.

Cloud backup/PITR/verified recovery, full schema-drift comparison, provider/Auth hook/config/browser/SMTP gates and post-deploy verification are still unverified. No staging or production readiness is claimed. Before any future rollout, recheck linked project/history/current drift and safe recovery, equivalent staging/local SQL/RLS/concurrency/rollback, then post-deploy read-only verification with isolated synthetic acceptance. Local restore subset cannot replace Cloud recovery evidence.

**BLOCKED:** accepted-lesson cancel/reschedule, refund/compensation/settlement and financial integrations/provider/webhooks; real KYC/evidence/governance/reviewer/underage and Tutor approval administration; account deactivation obligations/retention/restoration; area/radius; rich shared teaching-note publication, attachments/realtime/push/email delivery. These are not implemented by guessing policies. Private notes and nonfinancial completion were separately authorized in the current task and confirmation, so they are no longer the previous report's policy blockers.

Primary technical references checked: [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase changelog](https://supabase.com/changelog), [PostgreSQL 17 locking](https://www.postgresql.org/docs/17/explicit-locking.html). Local tests, rather than documentation alone, provide implementation evidence.