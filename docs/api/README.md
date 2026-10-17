# TutorNearMe API — concise index

## Phase 1–2 current contract

Phase 1–2 source now includes offering drafts and per-offering catalog/discovery, conversation initiation/fixed invitations, private Tutor notes and user-approved nonfinancial completion. Current source contract is the generated inventory/OpenAPI, not an earlier report. [Current contract and exact verification](PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Source presence does not imply Cloud/live completion.

The API is implemented in `apps/api/src` (NestJS/Prisma). `docs/api/openapi.json` and `docs/api/PRODUCTION_ENDPOINT_INVENTORY.md` describe source operations. **Source presence and local PASS are not production deployment.**

**Token-efficient API agent flow:** `AGENTS.md` → only relevant D-07/other rule heading in `USER_APPROVED_RULES.md` → affected controller/service/DTO/tests. `DECISIONS_PENDING.md` only when blocked by policy; `DATABASE_MAPPING.md` only when data mapping is involved. Multiagent orchestrator reads `AGENT_SCOPES.md`; workers receive exact allowed files. Backend agents never need `DESIGN.md`.

Additional evidence: `docs/api/PRODUCTION_API_REPORT_2026-10-13.md` is dated local test/report evidence. Other module notes and historic reports are **reference only**, not an instruction to read all of them or proof of today's state. Resolve discrepancies from source, migration history and actual tests. Cloud schema/migration operations require separate verification and explicit approval; no blind push.