# TutorNearMe — agent startup (2026-10-13)

1. Read **this file + the assigned task**; check `git status --short`. No entire-repo scans.
2. Backend changes: read **only relevant sections** of `docs/api/USER_APPROVED_RULES.md` (Scheduling = D-07), then affected controllers/DTOs/services/tests. Open Prisma/SQL only for touched models. Read `docs/api/DECISIONS_PENDING.md` only for an unresolved decision.
3. Multiagent tasks only: orchestrator reads `docs/api/AGENT_SCOPES.md` and dispatches explicit, disjoint writable file scopes, readonly dependencies and focused test commands. Worker does **not** reread all docs or full codebase.
4. **Backend never requires `DESIGN.md`**; `docs/api/openapi.json` / current source for only the affected endpoints. Old reports aren't current requirements.

## Approved scheduling: D-07 (13 Oct 2026)
- One Tutor-level pool of individual free slots across **all** offerings. Tutor chooses start/end of **each slot**; no forced 45/90-minute or profile duration, no automatic splitting/merging.
- Each offering owns subject/grade, fixed fee and session duration; price authority `class_listing_prices`, no bargaining.
- Tutor-created: Learner selects an **entire published slot** long enough. On Tutor Accept, lesson starts at slot start, lasts offering duration; warn if different length, invalidate entire original slot; never auto-create leftover slot.
- Learner-created: Learner fixes exact lesson times and fee. Tutor can apply when interval boundaries differ from a containing slot; apply itself consumes nothing, warn of later invalidation. On Learner Accept invalidate all overlapping free slots; lesson keeps Learner times. Never overwrite confirmed lessons.
- Multiple sessions: atomic all-or-nothing, locking, idempotency and cross-offering overlap prevention. Tutor may re-add leftover availability manually.
- **Unresolved:** applying to Learner sessions wholly *outside* all Tutor availability; don't invent a rule. New policy is a **target**, not proof current backend complies.

## Other safety
- Parents use backend `learner` role. Identity/KYC and Tutor approval separate; no client-provided verified/admin status. Don't invent cancellation, settlement, refund or provider behavior.
- Preserve all uncommitted files. No reset/stash/clean, unrequested commits, frontend/mobile edits, Cloud migrations or deploys.
- Test touched paths (unit/HTTP/DB + auth/ownership/concurrency if relevant); orchestrator does final integration verification. Report exact changes/tests/FAIL/SKIP; no fake production-ready claims.
