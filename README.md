# TutorNearMe

Marketplace connecting Learners (including parents) and Tutors, with Admin moderation.

| Directory | Runtime |
|---|---|
| `apps/web` | React/Vite frontend; some demo flows remain |
| `apps/api` | NestJS/Prisma production-oriented API |
| `apps/mobile` | Expo/React Native identity-verification client |
| `supabase/migrations` | PostgreSQL schema and security migrations |

**Start here:** `AGENTS.md` (agent behavior), `docs/api/USER_APPROVED_RULES.md` (approved business rules), `docs/api/DECISIONS_PENDING.md` (blocked decisions), `docs/api/PRODUCTION_ENDPOINT_INVENTORY.md` and `docs/api/openapi.json` (API source inventory). For previous technical verification evidence, consult the dated `docs/api/PRODUCTION_API_REPORT_2026-10-13.md` only when relevant.

Actual implementation and migration/deployment status must be checked against source, tests and target database. UI demo state is not backend behavior.
