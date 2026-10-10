# Read-only API batch — 2026-10-10

Scope: `CODEX_TASK.docx`, branch `feature/nestjs-backend`. Current working-tree Auth/Prisma are preserved inputs. No frontend, schema, migration or business write endpoint changes.

## Implemented routes and access

| ID | GET route | Role | Ownership |
|---|---|---|---|
| USR-01 | `/api/users/me/profile` | learner, tutor, admin | `public_users.id = request.auth.userId` |
| TUT-04 | `/api/tutors/me/profile` | tutor | `tutor_profiles.user_id = request.auth.userId` |
| REQ-02/03 | `/api/requests`, `/api/requests/:requestId` | learner, tutor | learner_id = principal; tutor_profiles.user_id = principal |
| LES-01/02 | `/api/lessons`, `/api/lessons/:lessonId` | learner, tutor | learner_id = principal; tutor_profiles.user_id = principal |
| PAY-01 | `/api/wallet/me` | learner, tutor | view owner_user_id = principal, account_type = user_available |
| PAY-02 | `/api/wallet/me/transactions` | learner, tutor | ledger_entries linked to principal's user_available account, transaction posted |
| NTF-01 | `/api/notifications` | learner, tutor, admin | recipient_id = principal |

Global Auth/CSRF/Roles guards remain unchanged. No new `@Public()` endpoint. Admin can read its own user profile/notifications but cannot read participant Requests/Lessons or user wallets through these routes; granular admin access remains unapproved.

## Transport contract

Existing routes keep their response shapes. These new detail/self profiles return explicit Prisma safe projections, using current database field names. Lists return `{ data, meta: { page, limit, hasMore } }`. Wallet returns `{ data: AccountBalance[] }`, one row per owned currency account; it does not create missing wallets.

- Pagination: page 1–10000, limit 1–50 (default 20); one lookahead row, no fabricated total count. Order `asc`/`desc` (default desc), stable ID tie-breaker.
- `from`/`to`: strict ISO 8601 with explicit offset/Z; both supplied must be ordered and within 366 days. Row limits apply even without a time filter.
- Requests filter `status`: pending/accepted/rejected/cancelled/schedule_conflict (DB V3 CHECK); sort created_at/updated_at. Time window filters created_at.
- Lessons filter `status`: scheduled/in_progress/completed/cancelled/no_show (DB CHECK); sort starts_at/created_at. Time window filters starts_at. No lifecycle transitions occur.
- Transactions: optional uppercase three-letter currency; status posted only; sort posted_at; time window filters posted_at. Signed amount is this user's account leg, never the global balanced transaction total or another account's leg.
- Notifications: status all/read/unread; sort created_at; time window filters created_at. Reading never updates read_at.
- Detail path IDs use UUID validation. Self/detail routes reject all query fields. List DTOs reject unknown fields, arrays and invalid filters. Client userId/role/tutorId are not accepted as identity authority.
- Responses containing private data use `Cache-Control: private, no-store`.
- 400 invalid input; 401 missing/invalid authentication; 403 invalid/inactive role or forbidden role; 404 missing OR inaccessible participant resource. Keep existing Nest error response format; do not claim the future typed-error/envelope proposal is globally finalized.
- All money minor-unit values are decimal strings, including small values; no BigInt-to-Number conversion. Prisma DateTime is serialized as ISO UTC by Nest HTTP.

## Projections and privacy

- Self user: id, username, full_name, display_name, own email/phone, role/status/timezone, email/phone verification timestamps, created/updated timestamps, learner account_type, default_address_id and explicitly owned addresses (id/label/address_line).
- Self tutor: editable professional fields, base_fee_minor/currency/session_minutes, moderation timeline/rejection reason, display name, subject/level/format selections, base_address_id, owned base address and max_travel_distance_meters. No verification documents, reviewer IDs, CCCD, legal identity, ciphertext or auth metadata. base_fee_minor is returned as its stored value, not asserted to be the authoritative request-price policy.
- Requests: participant IDs/display names, discipline/offering references, goal/source_type, persisted fee/currency/status/timestamps, stored schedule proposals, subject/level/format selections. No current-price recalculation or invented allowed actions.
- Lessons: participant IDs/display names, subject/discipline/education level, learning title/fee/address snapshots, stored start/end/format/meeting URL, status/completion timestamps. Private tutor notes/material keys are excluded while their visibility policy remains open.
- Notifications: id/type/title/body/action_url/read_at/created_at only.
- Ledger: own entry id, transaction id, exact signed amount, currency, transaction_type/status/created_at/posted_at. No metadata, idempotency key, provider payload, bank details or other account entries.

## Verified financial source

`public.financial_account_balances` was checked directly in configured PostgreSQL metadata. It is `security_invoker=true` and sums only `ledger_transactions.status = 'posted'`. This matches the schema migration `20261006043000_tutornearme_schema.sql` and DB V3 `20261007182000_database_v3_finance_hardening.sql` posting rules. Query uses bound principal UUID, ownership/type restriction, and `balance_minor::text`.

No held/escrow/payout projection is invented from platform-owned accounts. A separate per-user held-funds breakdown remains pending an approved mapping/policy. Missing account returns an empty list, not a fake zero wallet. An existing account with no posted entries uses the real view's zero.

## Blocked/deferred decisions

- **TUT-02 BLOCKED**: TUTORS.md and DECISIONS_PENDING.md still require Public vs authenticated Learner policy and final approval/identity visibility conditions. The broad RBAC table alone does not resolve that explicit gate. No route is added until clarified; do not silently publish unapproved profiles.
- Admin granular participant/finance permissions remain out of scope and denied on participant/wallet routes.
- Private lesson-note visibility, per-user held-funds breakdown, future global response/error standards remain open; no substitute business rules implemented.
- Supabase credentialed browser/auth live acceptance remains pending. HTTP tests use real guards/services with verifier/DB adapters mocked; DB integration separately uses the configured database and READ ONLY transactions. This is not full live authenticated end-to-end verification or Production Ready.

## Verification and test files

- Baseline: `npm test` — 8 files, 51 tests passed.
- Batch A: `npm test -- test/profiles-read.spec.ts` — 13 passed; build/lint passed.
- Batch B: `npm test -- test/participant-reads.spec.ts test/profiles-read.spec.ts` — 73 passed; build/lint passed.
- Batch C: `npm test -- test/wallet-notifications-read.spec.ts` — 23 passed. Initial build found TS4053 on an unexported wallet response type; exported that type and rebuilt successfully.
- Final unit/HTTP: `npm test` — 12 files, 151 tests passed (16.72s); includes 100 new tests across common/profile/participant/wallet-notifications suites, retaining existing Auth coverage.
- DB/root integration: `npm run test:e2e` — 2 files, 5 tests passed (14.75s), after sandbox EACCES required approved network execution. DB probes use nonexistent test UUIDs and existing ledger aggregates without creating/changing data. Real view is checked for posted-only aggregation/security_invoker and balance consistency. Credentialed HTTP-to-DB ownership with real user sessions is still pending.
- `npm run build`, `npm run lint` — passed after final source changes.
- Known tooling warnings: vite-tsconfig-paths plugin is now redundant; pg reports a concurrent-query deprecation during DB integration. Dependencies/guards are not changed to suppress warnings.
- Existing starter `test/app.e2e-spec.ts` assumed unprotected `/` without current bootstrap. It now uses the actual AppModule with external adapters mocked, `/api`, a valid test session, retains 200/Hello World assertion and adds unauthenticated 401.

New tests: `src/common/read-api.spec.ts`; `test/profiles-read.spec.ts`; `test/participant-reads.spec.ts`; `test/wallet-notifications-read.spec.ts`; `test/read-api.db.e2e-spec.ts`. Shared test harness: `test/read-test-app.ts`.

No commit/push/merge/deploy. Schema and Word-file hashes remain unchanged from task baseline. Existing uncommitted Auth/package/schema/README work is preserved.

## File manifest for this task

Created under `apps/api/`:

- `src/common/read-api.ts`, `src/common/read-api.spec.ts`
- `src/users/users.controller.ts`
- `src/tutors/tutors.controller.ts`, `tutors.service.ts`, `tutors.module.ts`
- `src/requests/requests.controller.ts`, `requests.service.ts`, `requests.module.ts`, `requests-query.dto.ts`
- `src/lessons/lessons.controller.ts`, `lessons.service.ts`, `lessons.module.ts`, `lessons-query.dto.ts`
- `src/wallet/wallet.controller.ts`, `wallet.service.ts`, `wallet.module.ts`, `wallet-query.dto.ts`
- `src/notifications/notifications.controller.ts`, `notifications.service.ts`, `notifications.module.ts`, `notifications-query.dto.ts`
- `test/read-test-app.ts`, `test/profiles-read.spec.ts`, `test/participant-reads.spec.ts`, `test/wallet-notifications-read.spec.ts`, `test/read-api.db.e2e-spec.ts`

Modified: `apps/api/src/app.module.ts`, `apps/api/src/users/users.module.ts`, `apps/api/src/users/users.service.ts`, `apps/api/test/app.e2e-spec.ts`. Build also updates already-dirty `apps/api/tsconfig.build.tsbuildinfo`.

Documentation: created this file; modified `docs/api/API_CHECKLIST.md`, `docs/api/README.md` and module docs `USERS.md`, `TUTORS.md`, `REQUESTS.md`, `SCHEDULING.md`, `PAYMENTS.md`, `MESSAGING.md`.

Pre-existing root README, package/lock, schema, main.ts, Auth and other uncommitted files are not task-authored changes. No changes under apps/web or Supabase migrations.
