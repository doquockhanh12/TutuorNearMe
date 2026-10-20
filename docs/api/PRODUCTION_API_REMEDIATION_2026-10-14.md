> **ARCHIVED / NOT ACTIVE — 2026-10-20.** Không phải prompt cho Codex, không được tự chạy tác vụ cũ. Quy tắc nghiệp vụ hiện hành: [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) và chỉ thị người dùng mới nhất. Những quy tắc lịch rảnh chung, payment policy cũ và các yêu cầu milestone cũ không có hiệu lực khi mâu thuẫn; giữ phần sau để truy vết lịch sử.

# Production API remediation — 14 Oct 2026

Implemented and automatically verified locally against D-07 and the existing fixed-tuition/identity contracts. **Not production-ready or deployed.** This batch preserves earlier dirty changes, does not edit frontend/mobile/Admin, and performs no commit, push, Cloud migration or deployment.

## Root causes and resulting behavior

1. Availability service required duration equal to `tutor_profiles.session_minutes`; SQL repeated that coupling and imposed 15–480 whole minutes. Service and the new migration now accept finite positive intervals at the API's JavaScript millisecond precision, independently of profile/offering duration. Existing range/revision/ownership/overlap/confirmed-booking checks remain. No automatic splitting or merging. Deprecated smallint `session_minutes_snapshot` is derived from the interval only when representable as whole minutes, otherwise NULL; historical values remain. The legacy profile field remains accepted as 45/90 metadata and does not determine availability or offering duration.
2. Direct requests required duration equality and copied the entire free interval into lesson proposals. Shared selection now requires one whole published slot long enough and snapshots `starts_at + offering.session_minutes`. SQL request/confirmation guards enforce that effective interval. Confirmation still invalidates the entire original slot with request-linked history; no leftover appears automatically. Fixed Tutor invitations now retain an optional original availability FK while storing the effective offering interval. Legacy invitation rows keep their original nullable provenance; confirmation revalidates available source coverage instead of guessing a data backfill.
3. Learner scheduling already had SQL containment and whole-slot invalidation. These were reused, with service revalidation before apply/accept, atomic multi-session confirmation and Tutor preview/application warnings. Exact Learner fee/times remain authoritative. Applying consumes nothing. Confirmation locks the Tutor before source availability checks; existing exclusions, ordered participant locks and transaction rollback remain the final race barriers across offerings.
4. Offering/class grades were omitted from new requests and lessons. Optional class `educationLevelIds` now validates unique catalog UUIDs; class/offering relations copy to `request_levels` inside the creation transaction. Lessons persist the complete sorted `education_level_ids_snapshot` UUID array. Exactly one grade also fills legacy `education_level_id`; multiple grades leave that singular field NULL. SQL validates and freezes these snapshots and request-level history after confirmation. Existing historical lessons are not retrospectively relabelled.
5. An application naming an offering checked only its discipline. It now checks active ownership, matching discipline and format, and that every requested class grade belongs to that same offering. Learner-created fee/duration remain the Learner's, not the Tutor offering's. Legacy optional-offering applications remain supported; no new mandatory offering requirement is invented. Discovery subject/catalog filters now match the same offering rather than independent Tutor aggregates.
6. Provisioning and Learner-class cancellation missed Prisma 7 adapter-wrapped SQLSTATE. Both now reuse the existing safe database-error helper. Conflicts return 409 without SQL details. New-password policy failures previously collapsed to 401; allowlisted upstream weak/same/validation failures now return 400 `INVALID_NEW_PASSWORD`, while invalid credentials remain 401. Provider refresh conflicts return 409, JWKS outages 503, and session validity is rechecked before issuing login/refresh cookies.
7. Legacy subject PATCH accepted an empty DTO and returned successful no-op data. It now checks ownership then returns controlled 400 `EMPTY_TUTOR_SUBJECT_UPDATE`; fee/duration edits belong to offerings. Wrong owner/unknown subject remains 404, forged fields 400. OpenAPI no longer advertises a successful 200 contract for this operation.
8. Production bootstrap disabled CORS and development headers omitted Bearer authorization. CORS now permits only configured `FRONTEND_URL`, credentials and explicit headers/methods in both environments. New bounded HTTP logs contain generated request ID, method, declared route pattern, status and duration only. Error body/header/log share that server-generated ID; no query/body/header/private text or raw exception is logged by this middleware. Database probes remain authenticated. Runtime bootstrap tests execute the built server, not a copied bootstrap configuration.

`GET /api/tutors/me/profile.user_addresses` was investigated rather than rewritten: current Prisma selection and response contract already return a nullable owned object. Actual restricted-role and HTTP assertions now verify null/object shape and reject foreign base-address assignment at the existing database ownership trigger.

## Affected API status

| APIs | Status and evidence scope |
|---|---|
| `GET/PUT /api/tutors/me/availability`, `PATCH /api/tutors/me/profile` | **FIXED/PASS local**: arbitrary positive intervals, profile independence, revisions/history, overlap and confirmed-booking protection. Existing 31-day query/update windows and count limits remain. |
| `GET /api/tutors/me/profile` | **PASS local**: nullable address object, owned address and foreign-assignment rejection; full JSON schema validation remains unperformed. |
| `PATCH /api/tutors/me/subjects/{subjectId}` | **FIXED/PASS local**: controlled legacy 400, ownership and strict unknown-field rejection. This deliberate contract correction requires callers to stop treating empty PATCH as a successful edit. |
| Tutor discovery/list/detail/shared availability | **FIXED/PASS focused**, existing runtime evidence retained: same-offering subject/catalog filtering, exact canonical fee, shared slot pool, list/detail KYC distinction. No area/radius feature added. |
| Tutor offering create/detail/draft PATCH/publish/archive | Existing source reused; class DTO/discovery changed. **PASS local** HTTP contracts for exact fee, grades/formats, ownership, publication and immutable published content/price; draft-before-KYC tests retained. |
| Learner class create/list/detail/edit/pre-confirmation cancel | **FIXED/PASS local** grade creation/read mapping, Tutor pre-apply warnings and cancellation SQLSTATE conflicts. Existing text-only editing and unmatched cancellation policy retained. |
| Class application/create/accept/reject/withdraw and Tutor own applications | **FIXED/PASS local** for containment, supplied offering expertise, fixed Learner price/times, warnings, no apply consumption, ownership and atomic acceptance. Entirely outside availability remains **BLOCKED policy**, retaining the existing containment gate. |
| Direct request create/read/accept/reject/cancel | **FIXED/PASS local** effective offering interval, entire-slot warning, grade mapping, owner gates, repeats and races. |
| Conversation initiation/fixed invitation/create/accept/reject/cancel | Existing commercial transaction reused; **FIXED/PASS local** whole-source provenance/effective offering interval, immutable fixed price, exact Learner-class invitations, rollback and retries. No negotiation. |
| Lesson reads/private notes/nonfinancial completion | Reads add grade array. **PASS local** existing participant/private-note/DB-time completion/receipt/race tests and immutable scheduling/price/grades. No ledger, escrow or settlement introduced. |
| Registration/provisioning, login/refresh, logout/logout-all, password flows, JWT/CSRF/session guards | **FIXED/PASS focused and local DB** for affected error/race paths, including actual GoTrue rejected passwords and concurrent provisioning. External production SMTP/recovery delivery, Auth configuration/hooks and provider acceptance remain **UNVERIFIED**. |
| Bootstrap CORS/request logging and protected health/DB probes | **FIXED/PASS built-server local** headers, safe errors, request correlation and redaction. Browser/deployment origin, cookie-domain/SameSite behavior, ingress and probe configuration remain **UNVERIFIED**. |

## Actual commands and results

Run directory: `apps/api`, unless noted. Logs and machine coverage: [`artifacts/backend-remediation`](../../artifacts/backend-remediation/).

| Command | Actual result |
|---|---|
| Marketplace focused Vitest: discovery service/HTTP and offering validation | **66 PASS**, three files. Worker-owned scope only. |
| Scheduling focused Vitest: profile update/read/setup and availability | **42 PASS**; the ten environment-gated Tutor setup cases subsequently execute in the real DB harness. |
| Auth focused Vitest: `src/auth` and named Auth/error/JWT HTTP tests, `--no-file-parallelism` | **296 PASS**, 19 files. Mock/provider-boundary tests are not external-provider proof. |
| Integration-owner focused Classes/read/cancellation/HTTP tests | **197 PASS**, six files. |
| Focused participant-read/logging/error/OpenAPI tests | **75 PASS**, four files. |
| `npm test -- --pool=threads --maxWorkers=2` | **983 PASS / 148 SKIP / 0 FAIL**, 59 passed files and nine environment-gated files. Every one of those 148 gated cases executes in the harness below. |
| `AUTH02_TEST_NETWORK_SUBNET=172.16.254.80/28 node test/auth02-local.mjs` | **109 + 32 + 24 + 12 + 2 + 5 PASS**, zero FAIL/SKIP in enabled waves; run `auth02-disposable-bbc06fe0`, exit 0. First 31 static cases overlap the default suite; totals must not be summed as unique tests. 148 are environment-gated DB/provider/bootstrap cases; five are separate E2E read/HTTP checks. |
| `npx tsc --noEmit --incremental false` | **PASS**, exit 0. |
| `npm run lint` | **PASS**, zero errors; ten existing `unbound-method` warnings in `test/learners-profile.http.spec.ts`. |
| `npm run openapi:export` (includes `npm run build`) | **PASS**, 82 operations / 90 schema components. |
| `npx prisma generate --config prisma7.config.ts`, `npx prisma validate --config prisma7.config.ts` | **PASS**. Generate executed before compiled/runtime verification. |
| `git diff --check` | **PASS**. Existing dirty work retained, including generated tracked build cache. |

The disposable stack uses actual PostgreSQL 17/GoTrue v2.197.0, real JWT/session admission and `tnm_backend` without superuser, bypass-RLS, inherited roles or owner privileges. Administrative connections only create labelled synthetic fixtures or inject local failure constraints. No production-user data is tested; no mocked DB substitutes for required runtime scenarios. Synthetic verified identities do not prove an external KYC provider.

The twelve independent remediation cases cover Math 150k/60 and English 200k/120 sharing 18:00–20:00, effective direct times/whole-slot invalidation/manual leftovers, short/nonstandard intervals, exact Learner 18:30–19:15, offering grade compatibility, fixed invitations, wrong actor, cross-offering acceptance races, all-or-nothing conflicts/late SQL failures, retries/confirmed immutability, actual-role education guards, offering HTTP CRUD and profile/application projections. Existing Phase 1–2 runtime cases retain note privacy, completion DB time, ledger/escrow full-row hash comparisons, relationship ownership and rollback checks.

Built `dist/main.js` runs in `NODE_ENV=production` against the restricted disposable database for two additional tests: trusted/untrusted CORS preflight, Bearer/CSRF headers, authenticated health probes, safe error envelope/header correlation and bounded redacted logs. This proves local executable behavior, not real browser cookie or deployed ingress behavior.

Earlier FAIL results are retained in `focused-first.log`, `unit-first.log`, `db-first.log` and `db-second.log`. Missing mock relation fixtures, an obsolete successful-no-op PATCH expectation and an impossible foreign-address fixture were corrected without removing tests or weakening database guards. A real restricted-role negative test exposed state-before-ownership in the new grade trigger; source ordering was fixed and rerun. Independent review also required enforcing multi-grade NULL singular snapshots in SQL. No failing tests were deleted, disabled or hidden to claim PASS.

## Migration and recovery evidence

New local migration: `supabase/migrations/20261013170223_production_api_d07_remediation.sql`. It expands the existing schema with nullable original invitation slot FK/index and immutable lesson grade array, narrow grade-relation permissions/RLS and request-level ownership/history guards; it replaces the obsolete availability duration check/NOT NULL restriction and relevant scheduling functions. No record deletion or speculative historical grade/source backfill. Prisma maps the new/nullable fields. Existing overlap, price and booking immutability constraints remain in effect.

All 25 local migrations apply verbatim. The harness injects SQLSTATE 22012 immediately before COMMIT in each of three additive migrations, including D-07; confirms new columns absent and the prior availability NOT NULL intact after failure, then applies normally. **All three late-failure rollback gates PASS.**

Local `pg_dump`/`pg_restore` subset drill **PASS**: table inventory, RLS enabled/forced flags, five table row counts and restricted-role SELECT/NOSUPERUSER/NOBYPASSRLS. This is not full restored policy/grant/FK/index/content equivalence and does not validate Cloud recovery.

Read-only Supabase MCP history, matched to the linked project `pwvvbcmdgepxetczlbvg`, currently records **24 migrations** through `20261012222944_phase12_offerings_conversations_lessons`. D-07 `20261013170223` is absent. This batch performed no Cloud writes. Full schema drift, backup/PITR/restore, staging and post-deploy verification remain **UNVERIFIED**. The history snapshot is current evidence of recorded migration versions, not proof of deployed source or schema equivalence.

## Independent inventory and runtime coverage

QA compares every inventory method/path against OpenAPI: **82 unique pairs match, 90 schema components**. See [`endpoint-runtime-coverage.json`](../../artifacts/backend-remediation/endpoint-runtime-coverage.json) for per-operation source/assertion references and limits:

- **65** operations: selected positive HTTP response assertions through real local DB/Auth, credential/bodyless contracts or scoped collections; partial contract evidence.
- **5**: positive HTTP response fields through mocked adapters; not promoted to DB proof.
- **11**: status/error/auth/input boundaries or status-only success, including authenticated probe denial.
- **1**: no HTTP evidence for `GET /api`; **UNVERIFIED**.

No captured response has been recursively validated against the full OpenAPI schema for all 82 operations. Empty/conditional collections do not prove every populated row shape. Metadata generation is not an API PASS. The coverage artifact preserves those distinctions rather than claiming all endpoints are production verified.

## Changed paths, integration gaps and release gates

The exact focused source/test/schema/doc path hashes are in [`changed-paths.json`](../../artifacts/backend-remediation/changed-paths.json); prior uncommitted content within those files was retained. Source families: four Auth services/controller/verifier and seven matching tests; six scheduling paths including Tutor service/profile DTO; class tuition DTO/discovery and tests; integration-owner Classes/read/cancellation, Requests read, Lessons read, bootstrap/logging/filter; Prisma and one new migration; harness, restricted-role/participant/OpenAPI tests, twelve-case QA and two-case bootstrap files. Generated OpenAPI/inventory/build cache and local evidence are recorded separately from unrelated dirty files.

Frontend/mobile were not opened or changed. Integration requirements from API contracts: clients must select whole shared slot IDs, use effective offering interval, display `availabilityWarnings` before Tutor Accept/apply, support nullable deprecated duration metadata and complete grade arrays, and stop calling subject PATCH as a fake edit. Actual UI consumption is **UNVERIFIED**; no frontend integration PASS is claimed. Existing clients omitting optional class grades or offeringId retain their prior contract.

**BLOCKED policy:** Learner sessions entirely outside Tutor availability; post-confirmation cancellation/rescheduling, refund/compensation/settlement; unapproved provider/KYC governance and financial integrations. Existing fail-closed KYC behavior, parents as `learner`, immutable canonical prices and fixed schedules remain. No business decision was invented to resolve these blockers.

No remaining confirmed Critical/High issue was found by the independent review of the changed scope. This does not prove the rest of the system, external providers or production configuration free of such issues. Outstanding release gates: apply the new migration only under separately approved safe Cloud rollout; full drift/recovery/staging evidence; external Auth/KYC/email/provider acceptance; deployment origins/cookies/ingress/probes; complete response coverage where currently partial/unverified; real-user acceptance. **Local remediation PASS; production readiness not established.**