# TutorNearMe API

NestJS 12 + Prisma 7 + PostgreSQL/Supabase Auth; API source: `src/`, DB model: `prisma/schema.prisma`, authoritative SQL history: `../../supabase/migrations/`.

## Commands (from `apps/api`)
- `npm run start:dev` — local API
- `npm run build` — build
- `npm run lint` — oxlint
- `npm test` — Vitest unit/HTTP
- `npm run test:e2e` — configured E2E (may require local DB)
- `npm run openapi:export` — rebuild API contract

Start with `../../AGENTS.md` plus only relevant heading of `../../docs/api/USER_APPROVED_RULES.md` (Scheduling D-07). Multiagent orchestrator only: `../../docs/api/AGENT_SCOPES.md`. Consult `DECISIONS_PENDING.md` only for blockers. Do **not** read `DESIGN.md` for backend. Inspect migration drift and environment prerequisites before any database writes. Local PASS is not live Cloud validation. No Cloud push, provider activation or deploy without explicit approval and backup/recovery checks.