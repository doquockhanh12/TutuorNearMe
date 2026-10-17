# Class tuition, listings, and acceptance — Core API Phase 1/2

## Phase 1–2 current contract

Existing POST behavior/receipt hashes are preserved when new optional fields are absent. Draft associations and canonical immutable price commit together; draft-only editing, owner detail/publish/archive and atomic fixed invitations reuse existing transactions. [Current contract and exact verification](../PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Source presence does not imply Cloud/live completion.

## Implementation record — 2026-10-13

Applications require UUIDv4 operationId and expose owned list/reject/withdraw routes. Class PATCH only allows meaningful title/goal before history. Fixed tuition/schedules remain immutable; actual runtime-role concurrency evidence is in the report. See [current production report](../PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](../openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> Current contract: synthetic local Docker verification only. Cloud migration status must be checked live; production remains unverified. See the [Core API Phase 1/2 report](../CORE_API_PHASE12_REPORT.md) for the verification boundary and [approved rules](../USER_APPROVED_RULES.md).

## Approved scheduling target — D-07 (13/10/2026)

Tutor offerings share one Tutor-level set of individually timed availability slots, but each offering has its own fixed fee, subject/level and duration. No profile-level 45/90-minute coupling.

**Tutor-created class:** Learner selects one full available slot with sufficient length. On Tutor Accept, use start of selected slot and end after offering duration. Warn Tutor before acceptance if the original slot is longer; invalidate the **entire original slot**, never automatically expose the remainder.

**Learner-created class:** Learner sets fee and exact session windows. Tutor may apply if the class falls inside a free slot even when time boundaries differ (18:00–20:00 vs 18:30–19:15). Apply does not invalidate availability; Learner Accept invalidates all overlapping free slots. No residual split, no confirmed-lesson overwrite; atomic all-or-nothing across multiple sessions.

These are **approved target semantics**, not proof current source meets them. See [D-07](../USER_APPROVED_RULES.md).

## Price and ownership

- `public.class_listing_prices` is the canonical immutable positive VND price for a Learner `class_posts` or Tutor `tutor_offerings` listing. The creator chooses the fee per session. Subject/profile legacy prices do not set new listing prices.
- Tutor subject registration omits tuition; legacy price-bearing subject POST/PATCH bodies return 400. The empty subject PATCH remains a compatibility no-op.
- A targeted Learner class price is authoritative when both a Learner class and Tutor offering are referenced. Applications, requests, and Lessons use immutable price snapshots.
- Only active, identity-verified, approved Tutors can create commercial listings or act in Tutor commercial flows. Ordinary Tutor profile setup may proceed before identity verification. Identity and moderation approval are separate statuses.
- Learner class discovery/application requires the existing moderation and open-listing conditions; in-person classes require an address owned by that Learner.

## Creation and retry contract

`POST /api/classes` is role-dispatched: an authenticated Learner uses the existing class-post DTO and creates `class_posts`; an authenticated Tutor uses the offering DTO and creates `tutor_offerings`. The existing `POST /api/tutors/me/offerings` route remains supported.

All four creation DTOs—Learner class post, Tutor offering, direct Request, and commercial offer—require a UUIDv4 `operationId`. Missing or invalid values fail with 400 before SQL. The actor, operation key, and canonical payload hash are recorded with the business write in the same transaction. Repeating the same key and payload replays the receipt after rechecking the actor's current role, status, and KYC gate; changing the payload or mutation kind for that key returns 409.

Acceptance locks/rechecks the current actor, role, account status and identity state, then locks participants in sorted user-ID order before Tutor, class, and relation rows. Schedule confirmation, request snapshots, and Lesson writes remain transactional. Existing acceptance idempotency and overlap/availability constraints remain in force.

## Security and persistence boundary

The additive migration `20261011220316_core_api_v1_provisioning_profiles.sql` is local-only and was applied only to the synthetic local Docker database. It adds backend-only provisioning/update grants with strict RLS, a private contact-proof function for validation triggers, and forced-RLS mutation receipts accessible to the backend for select/insert. Runtime validation confirmed the backend role cannot act as admin, forge verified state, or read Auth rows. Raw SQL internal tables do not have Prisma model changes.

Check current Cloud migration status directly; migration presence does not prove an API deployment or live E2E validation. The real CCCD provider and real identity verification remain blocked.

## Historical evidence (11 Oct 2026; superseded where stated)

The earlier tuition batch documented three cloud migrations as already applied, a subsequent local hardening migration as not applied, and reported unit/HTTP/static SQL checks without a real DB write test. That report is retained as dated evidence only; it does not establish the current deployment state. Current Phase 1/2 verification is limited to the synthetic local Docker environment, and cloud remains unapplied/unverified.