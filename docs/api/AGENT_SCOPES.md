# Backend subagent dispatch — explicit file scopes (2026-10-13)

Read this document **only for multiagent backend tasks**. Orchestrator selects agents according to changed modules, sends each the exact task, writable paths, readonly deps and tests; do not launch workers for unrelated modules.

| Worker | Exclusive editable files | Read-only references |
|---|---|---|
| `scheduling` | `apps/api/src/tutors/tutors.service.ts`, `apps/api/src/tutors/dto/update-tutor-availability.dto.ts`, `apps/api/src/tutors/dto/update-tutor-profile.dto.ts`, tutor availability tests under `apps/api/src/tutors/*spec.ts`, `apps/api/test/profiles-phase2-availability.spec.ts`, `apps/api/test/tutor-setup.integration.spec.ts` | `apps/api/src/classes/classes.service.ts` (only availability paths), relevant Tutor models/migrations |
| `marketplace` | `apps/api/src/tutors/discovery/**`, `apps/api/src/offerings/**`, `apps/api/src/classes/class-tuition.dto.ts`, `apps/api/test/discovery-phase2.http.spec.ts`, `apps/api/test/offering-validation.spec.ts` | `apps/api/src/classes/classes.service.ts` (offering/application paths), `apps/api/src/tutors/tutors.service.ts` |
| `auth-security` | `apps/api/src/auth/**`, `apps/api/src/common/database-error.ts`, `apps/api/src/common/api-error.filter.ts`, matching auth/security tests and `apps/api/test/api-error.http.spec.ts` | `apps/api/src/main.ts`, only touched Prisma/SQL and guard tests |
| `integration-owner` (orchestrator, one writer) | `apps/api/src/classes/**` **except** `class-tuition.dto.ts`, `apps/api/src/lessons/**`, related `apps/api/test/class-*.spec.ts`, `apps/api/test/production-lifecycle.integration.spec.ts`, `apps/api/prisma/schema.prisma`, `supabase/migrations/**`, `apps/api/src/main.ts`, `apps/api/test/openapi*.mjs`, `apps/api/test/openapi.spec.ts`, `docs/api/openapi.json` | worker handoffs, exact changed imports, affected endpoint contract |
| `QA` | READ ONLY. If testing implementation is necessary, orchestrator explicitly assigns *new, uniquely named* test files outside another worker's files | changed controllers/DTOs, affected tests and schemas only |

**No concurrent edits to shared artifacts**: ClassesService, DTOs, Prisma schema, migrations, global bootstrap, OpenAPI, global test harness, `AGENTS.md`, this doc. Transfer ownership explicitly and serialize edits. When scheduling updates touch marketplace DTO or classes service, scheduling agent reports exact intended diff and integration-owner merges it.

**Dispatch template**: objective; approved D-07 excerpt; exact files allowed to write; exact imports/models allowed to read; tests to execute; stopping policy question; "Do not touch others." Do not ask agents to read all docs/repo. Default work: one narrow worker; only parallelize disjoint scope.

**Required checks**: focused unit/HTTP/DB tests per worker; orchestrator runs final lint/build/OpenAPI, PostgreSQL restricted-role tests, concurrent accept across offerings, migration rollback if schema changed; report actual PASS/FAIL/SKIP with commands. Preserve dirty tree, no reset/stash/clean/push/deploy/Cloud write.
