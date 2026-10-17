# Auth, Learner and Tutor API production audit — 2026-10-12

Implementation outcome: [2026-10-13 production report](PRODUCTION_API_REPORT_2026-10-13.md), [current endpoint inventory](PRODUCTION_ENDPOINT_INVENTORY.md) and [OpenAPI](openapi.json). The table below remains the initial before-code audit, so implemented additions do not erase evidence of the original gaps. Cloud rollout and policy/provider blockers remain open.

Initial inventory before implementation. Latest user task authorizes backend work and conditional Cloud migration; frontend/mobile are read-only. Existing Core Phase 1/2 code and approved contracts are reused. This inventory is not a production-ready claim.

| Capability | Initial status | Batch action / blocker |
|---|---|---|
| JWT verification, login, refresh, logout, logout-all, CSRF, session admission/revocation | Implemented, hardening incomplete | Audit replay, expiry, redirect handling, CSRF concurrency and production configuration; distributed rate storage needed |
| Learner/Tutor application registration after Supabase signup | Implemented | Preserve existing provisioning routes; verify the full real Supabase Auth registration/provisioning sequence |
| Forgot/reset/change password, email verification | Missing | Implement standard Supabase Auth contracts and negative/real local Auth tests; delivery configuration remains a production gate |
| Account deactivation | Blocked | Financial/open-lesson obligations, retention and reactivation policy undecided; no destructive deletion or invented lifecycle |
| Identity start/status and KYC authorization | Implemented, hardening incomplete | Recheck active role under write lock; provider verification remains fail-closed |
| Real KYC/evidence/approval workflow | Blocked | Provider, governance, reviewer/underage policy and licensed server evidence are not approved/configured |
| Learner/Tutor profiles, subjects, saved availability | Implemented | Reuse ownership and locking; complete safe Tutor setup fields with minimal grants |
| Saved tutors | Missing | Add owned saved-set operations, bounded reads, privacy and eligibility checks |
| Tutor discovery/detail/availability | Implemented | Reuse active + verified + approved visibility, listing/detail KYC distinction |
| Geographic area/radius | Blocked | Explicit user instruction; no new area field or fabricated coordinates |
| Class creation/list/detail and fixed tuition | Implemented | Preserve creator-fixed immutable price/schedule snapshots and UUID operation receipts |
| Class/application/request lifecycle reads and pending transitions | Incomplete | Add ownership-scoped applicants, reject/withdraw and pending request cancel/reject; repair deletion authorization race |
| Accepted lesson cancellation/rescheduling/refund | Blocked | Cutoff, compensation, consent, settlement and policy versions undecided |
| Lesson list/detail | Implemented | Verify participant privacy and actual DB runtime role |
| Teaching notes/results/completion with settlement | Blocked/incomplete | Note visibility and complete/settlement policy not approved; no financial side effects invented |
| Reviews | Missing/partly blocked | Approved participant/completed-lesson invariant can be audited; publication/moderation visibility must remain explicit |
| Notifications list | Implemented | Add owner-only read acknowledgement |
| Participant chat | Missing | Implement scoped existing-conversation text APIs; attachment/realtime/retention/provider services remain blocked |
| Wallet/ledger reads | Implemented | Verify owned projection; no invented money movements |
| Deposit/payment/escrow settlement/payout/refund integrations | Blocked | Provider, banking, webhook and refund policies undecided |
| OpenAPI and consistent safe errors | Incomplete | Add documented DTO/response/error contracts while preserving existing successful payloads |
| Cloud rollout | Not authorized until gates pass | Correct project/history/drift, backup/restore, equivalent test DB/RLS/grants/concurrency/rollback, staging if present and post-deploy verification mandatory |

## Ownership

- Auth agent: `src/auth/`, `src/identity/`, dedicated tests.
- Learner agent: `src/learners/`, `src/classes/`, `src/requests/`, dedicated tests. Tutor shared-lifecycle proposals go to this owner.
- Tutor agent: `src/tutors/`, dedicated tests.
- Root: bootstrap/common/shared remaining modules, dependencies, Prisma/schema/migrations, integration harness, documentation and Cloud operations.
- Independent Database/Security/QA agent starts after business implementation and receives exclusive review/test ownership. No simultaneous writes to an owned file.

## Initial confirmed findings

- Production session enforcement is configurable/staged and needs a fail-closed production gate.
- Auth upstream redirects can carry credential material to another origin unless disabled.
- Identity start and unmatched-class deletion need authoritative active/role checks inside their transactions.
- CSRF bootstrap currently replaces a single anonymous nonce, creating cross-tab invalidation risk.
- In-memory rate limiting is not sufficient evidence for a multi-instance production deployment.

## Preflight snapshot

Connected project: `pwvvbcmdgepxetczlbvg`, name `tutornearme`, region `ap-northeast-2`, ACTIVE_HEALTHY, PostgreSQL 17.11. Cloud migration history ends at `20261011164730_auth02_session_lookup`; local `20261011220316_core_api_v1_provisioning_profiles` is not yet applied there. Local Docker daemon was initially unavailable; restore/test evidence must be regenerated rather than relying on the earlier report.

Final implemented status, test evidence and unresolved risks will be recorded after integration. No Cloud mutation has occurred during this audit.
