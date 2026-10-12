# Class tuition, listings, and acceptance — Core API Phase 1/2

> Current contract: synthetic local Docker verification only. Cloud migrations are not applied and production is not verified. See the [Core API Phase 1/2 report](../CORE_API_PHASE12_REPORT.md) for the verification boundary and [approved rules](../USER_APPROVED_RULES.md).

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

No cloud migration was applied. Do not enable production clients on the assumption that the local migration is deployed. The real CCCD provider and real identity verification remain blocked.

## Historical evidence (11 Oct 2026; superseded where stated)

The earlier tuition batch documented three cloud migrations as already applied, a subsequent local hardening migration as not applied, and reported unit/HTTP/static SQL checks without a real DB write test. That report is retained as dated evidence only; it does not establish the current deployment state. Current Phase 1/2 verification is limited to the synthetic local Docker environment, and cloud remains unapplied/unverified.
