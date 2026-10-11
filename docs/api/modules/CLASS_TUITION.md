# Creator-owned fixed class tuition — implemented in source

Effective user decision: 11/10/2026. This supersedes older subject/profile/offering legacy fee authority. Source implementation is not deployment or production readiness.

## Canonical source

- `public.class_listing_prices` owns exactly one positive VND fee per Learner `class_posts` or Tutor `tutor_offerings` listing.
- Whoever creates the class sets its fee per session. Different classes may have different fees. Applicants cannot bid or negotiate.
- When a Learner class and a Tutor offering are both referenced, **the targeted Learner class price wins**, as in the applied cloud precedence fix.
- Listed tuition is immutable. Requests snapshot that tuition; Lessons snapshot the Request fee. Neither uses current subject/profile prices.
- `tutor_subjects.fee_per_session_minor` is preserved as nullable historical data only. New subject registrations omit tuition; old price-bearing POST/PATCH bodies return 400. The empty PATCH route remains a read-only compatibility no-op for owned registered subjects.
- Platform commission (`platform_fee_bps`) is separate from tuition. Applications snapshot the valid existing server setting; missing/invalid configuration fails closed. No commission or tuition number is invented.

## Endpoints

All routes use existing Global Auth/CSRF/RBAC guards, `private, no-store`, validated UUIDs, whitelist DTOs and server-derived principal ownership. Unsafe cookie-auth calls retain existing CSRF requirements; Mobile retains existing Bearer handling.

| Endpoint | Role | Body | Result |
|---|---|---|---|
| `POST /api/tutors/me/offerings` | Tutor | disciplineId, title, optional description, feePerSessionMinor, sessionMinutes, formats | 201 listing ID/status/decimal-string tuition |
| `POST /api/classes` | Learner | disciplineId, title, learningGoal, feePerSessionMinor, sessionMinutes, format, optional owned addressId, slots | 201 ID/status/moderation_status/tuition; moderation stays pending |
| `POST /api/classes/:classId/applications` | Tutor | optional offeringId, coverNote | 201 application at the class fee |
| `POST /api/classes/:classId/applications/:applicationId/accept` | Owning Learner | `{}` | 200 accepted Request snapshot |
| `POST /api/requests` | Learner | offeringId, availabilitySlotIds, format, optional owned addressId, goal | 201 pending direct Request snapshot |
| `POST /api/requests/:requestId/accept` | Assigned Tutor | `{}` | 200 accepted Request snapshot |
| `POST /api/commercial-offers` | Tutor | sourceMessageId, optional offeringId/availabilitySlotIds, format, optional addressId | 201 fixed-class invitation |
| `POST /api/commercial-offers/:offerId/accept` | Recipient Learner | `{}` | 200 accepted Request snapshot |

Only class creation accepts a tuition field, as a positive decimal string within PostgreSQL BIGINT. Application/request/invitation/accept bodies reject independently supplied fee/currency/actor fields. Creation responds with `{id,status,feePerSessionMinor,currency}` (Learner class also has moderation_status). Errors use existing Nest HTTP exception shapes: 400 input, 404 missing/unowned, 409 stale/price/schedule conflict, 503 unavailable authority/DB.

Tutor commercial activity requires active account, verified identity and approved Tutor profile. Learner class discovery/application requires approved moderation, open/unexpired listing. Offering lookup requires active status. In-person use requires an address belonging to the Learner.

Slots must be future, exact duration and non-overlapping. Direct requests use exact published availability IDs, not free-form rescheduling. Learner class invitations copy all its slots and preserve its format/address. Invitations for a Tutor class select existing availability. A commercial invitation requires an existing custom_offer message from that Tutor in an owned tutoring conversation with exactly one active Learner recipient; this batch does not implement messaging or negotiation.

Acceptance holds Tutor → class (when applicable) → application/offer/request locks in a transaction, confirms the entire fixed schedule and creates Lessons at the Request snapshot. Existing V3 overlap, source, availability invalidation and schedule-conflict triggers remain in force. Repeated successful acceptance returns the same Request and creates no duplicate Lessons. Creation is not an idempotency-key protocol; listing retries can create distinct listings. Payment/escrow operations are not implemented or changed by these endpoints.

## Migration / drift / rollout

Read-only cloud verification confirmed these applied migrations on `pwvvbcmdgepxetczlbvg`:

- `20261011061344_class_listing_single_canonical_tuition_phase1`
- `20261011062123_creator_decides_immutable_class_tuition_v2`
- `20261011062143_class_creator_fee_source_precedence_fix`

They were not reapplied or rewritten. Their SQL is not present in this checkout; a fresh DB requires the approved prerequisite migrations before the new hardening migration. Do not derive a missing price from legacy subject/profile values or reset historical financial data.

New local migration: `20261011063202_creator_owned_class_tuition_hardening.sql` (NOT APPLIED). It makes subject tuition nullable/retired, locks Tutor creator/currency, validates canonical price insertion under an owner row lock, fixes deferred activation validation to read current state, and freezes source/financial snapshot fields. New Lesson inserts must match Request tuition; existing historical values are not rewritten.

Canonical price RLS remains ENABLED/FORCED, with no new public/anon/authenticated/service_role access grants. Security-definer trigger functions have pinned search paths and revoked direct execution. The actual Nest runtime DB role is **UNKNOWN**; MCP runs as postgres and does not prove runtime privileges. Before activation, use that runtime connection to check `SELECT current_user`, `has_table_privilege(current_user, 'public.class_listing_prices', 'SELECT')`, `has_table_privilege(current_user, 'public.class_listing_prices', 'INSERT')`, role `rolbypassrls` and applicable RLS policies. Do not grant PostgREST clients direct canonical-price writes as a workaround.

No frontend, Supabase Auth deployment/configuration, generated Prisma code or AUTH-01 source was modified. Apply the migration through the separately approved deployment process before enabling clients that register subjects without fees.

## Verification boundary

- Unit: `src/classes/classes.service.spec.ts` — owner, exact price, BIGINT, snapshots, source precedence, retry, invalid configuration and DB conflict mapping.
- Subject service: `src/tutors/tutor-subjects.service.spec.ts` — no tuition/fallback; preserves duplicate, catalog and limit validation.
- HTTP: `test/class-tuition.http.spec.ts` — existing guards, roles, DTO/path validation, principal ownership, no independent application/offer/request prices.
- SQL: `test/class-tuition.persistence.spec.ts` — static mapping/guards plus opt-in real local PostgreSQL tests for immutable price, owner changes, activation, mismatched applications and concurrent writes.
- Opt-in: `CLASS_TUITION_DB_TESTS=1` and `CLASS_TUITION_TEST_DATABASE_URL` pointing at an explicitly authorized local disposable DB with prerequisite and new migrations plus existing test catalog/accounts. The suite never uses production DATABASE_URL. Without opt-in, DB tests are NOT RUN, not PASS.
- Live security, RLS and concurrency verification remains required before production. No migration was applied by this batch.

Observed execution (11/10/2026): Prisma validation passed; `npm test` passed 341 tests across 21 files, with 13 opt-in DB tests NOT RUN (8 AUTH-01, 5 class tuition). Final targeted pricing unit test: 32 passed. HTTP boundary: 17 passed. `npm run lint` exited 0 with two pre-existing unused-symbol warnings (IdentityAccount, Transform). `tsc --noEmit --incremental false` and `tsc -p tsconfig.build.json --incremental false --outDir <TEMP>/tutornearme-tuition-build` passed. Docker daemon was unavailable; no local or cloud DB write test was executed. `git diff --check` passed. No commit/deploy.
