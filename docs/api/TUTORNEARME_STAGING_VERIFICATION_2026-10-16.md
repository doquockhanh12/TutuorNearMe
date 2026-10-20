> **HISTORICAL EVIDENCE ONLY — không phải yêu cầu Codex.** Nghiệp vụ lấy từ prompt hiện tại và [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). Mốc thời gian, policy cũ, PASS/BLOCKED và báo cáo kiểm thử dưới đây chỉ là bằng chứng giai đoạn trước, không xác nhận production hoặc mâu thuẫn với đặc tả mới.

# TutorNearMe — Supabase Cloud Staging Verification

## CURRENT STATUS — 2026-10-16: Cloud staging synthetic business dataset deployed

**Authoritative latest state:** the earlier sections describing 0 wallets, no lesson data, or "business seeding not started" are historical snapshots **superseded by this section**. Dataset was recreated from the local-persistent fixture design directly on **staging only** (`axluynjbepziayabjlnv`), not copied byte-for-byte from the developer machine. The local-only seeder and its loopback protections were not modified or bypassed.

| Dataset | Live staging count |
|---|---:|
| Cloud migration versions | 26 |
| Auth identities / public users | 40 / 40 |
| Learner / Tutor profiles | 20 / 20 |
| Synthetic KYC documents / verified-status users | 32 / 19 |
| Moderation-approved, KYC-eligible active tutors | 7 |
| Published tutor offerings / draft tutor offerings | 20 / 13 |
| Tutor offering price rows | 33 |
| Tutor availability slots (available / invalidated) | 84 (75 / 9) |
| Learner class posts / class applications | 14 / 7 |
| Tutoring requests / request schedule slots | 34 / 34 |
| Confirmed schedule slots / lessons | 9 / 9 |
| Tutor private lesson notes | 9 |
| Conversations / chat and invitation messages | 7 / 21 |
| Commercial invitations / invitation slots | 7 / 7 |
| Saved tutors / notifications | 7 / 40 |
| User VND available wallets / payment clearing accounts | 40 / 1 |
| Posted test-funding ledger transactions / entries | 40 / 80 |
| Total test-money balance across user wallets | 1,200,000,000 VND |
| Auth sessions / trusted session bindings | 43 / 43 (at audit time) |

Each wallet has 30,000,000 VND **synthetic test money**, backed by exactly one double-entry, balanced, posted deposit transaction with `tnm-staging-full-v1:finance-v1:` idempotency key. These are not actual payments and no external payment gateway or payout was contacted.

**Staging QA:** 12 direct read-only business-integrity checks all returned true: eligible published tutors, canonical offering and class prices, tutor/learner no-double-booking, consumed slots invalidated, request/lesson fee and status equality, available slot non-overlap, correct confirmed request slots, lesson/confirmed-slot mapping, commercial invitation message ownership, balanced posted ledger. Additional transaction-wrapped negative tests PASS: unbalanced ledger posting rejected, overdraft rejected, mutation of posted ledger rejected, conflicting tutor availability rejected. All probe operations rolled back, leaving zero probes. No invalid public indexes, disabled business triggers or RLS-disabled public tables.

**Synthetic identity and moderation:** user KYC states and tutor moderation states mimic fixture coverage. All KYC identity document records are clearly tagged fictitious placeholders; "verified" means **simulated verified state**, not an authentic KYC provider check. No legitimate PII or credentials were copied from the local fixture. User identities and passwords are the already-created cloud test accounts, held privately in the developer's Git-ignored local manifest.

**Scope not yet runtime-PASS:** no actual hosted NestJS HTTP lifecycle tests, frontend E2E, row-isolation tests under an authenticated restricted `tnm_backend` connection, multi-connection concurrency races, external-provider KYC, real payment/payout/refund, or production-equivalent hosting/load tests. Database synthetic seeding and direct SQL guard checks cannot replace them.


**Advisor after data load:** Security Advisor reports 32 `rls_enabled_no_policy` informational notices and 1 `auth_leaked_password_protection` warning. Performance Advisor reports 90 unindexed foreign keys (INFO), 22 `auth_rls_initplan` (WARN), 81 unused indexes (INFO, meaningful activity statistics not yet available), 1 multiple permissive policy (WARN). These warnings were not changed by adding fixture data and remain follow-up work.

**Cloud original safety:** Production/reference `pwvvbcmdgepxetczlbvg` queried read-only for comparison: 25 migrations, 1 Auth user, 1 application user, 0 wallets, 0 ledger transactions, 0 class posts, 0 lessons. No writes to original Cloud in this seeding workflow.



Date: 2026-10-16  
Staging project: `axluynjbepziayabjlnv`  
Original Cloud project (read-only reference): `pwvvbcmdgepxetczlbvg`

## Verified current state

- Staging schema deployed using the **26 ordered source migration files** in `supabase/migrations`; migration history normalized to their source versions/names.
- Compared against original Cloud: **82 public application tables, 769 columns, 518 constraints, 251 indexes, 148 non-internal table triggers, 118 RLS policies, and 2 views**. Definition fingerprints matched for columns, relations, constraints, indexes, triggers, RLS policies, and views.
- Public routines: **89 staging versus 88 original**. The function `validate_class_post_dependent_owner_v3()` is deliberately changed by source migration `20261015104911`. `rls_auto_enable()` is a Supabase-managed function present only on staging, with event trigger `ensure_rls`; do not remove it just to force superficial equality.
- Extension names/versions matched. Backend role attributes, application role grants (111 backend policies; 68 table grants) and browser-role restrictions matched original.
- Supabase Cloud PostgreSQL version: both projects major version 17, minor 17.11.
- Zero disabled application triggers, invalid indexes, or public application tables without RLS.
- Auth hook `public.auth02_session_admission(jsonb)` exists. EXECUTE is granted to `supabase_auth_admin` and not to `anon`, `authenticated`, or `tnm_backend`; auth registry singleton exists. Calling the hook as the normal SQL runner was rejected as expected.
- Two real staging-only SQL probes **PASS**, both rolled back: insertion into `public.platform_settings` leaves no row after ROLLBACK; duplicate-key insertion raises the expected `unique_violation` and leaves no residue.
- At the last verification: 26 source migrations; 0 `auth.users`; 0 `public.users`; 0 session bindings and no residual probe data. No original Cloud writes were made.

## Cloud differences and advisor observations

- Original Cloud had 25 migrations; staging has 26, including the validated local trigger repair.
- Supabase-managed staging infrastructure adds an `ensure_rls` event trigger and related function. Original does not have that managed object.
- Security Advisor: `rls_enabled_no_policy` for 32 tables, **INFO**. These may intentionally deny direct browser access; do not add blanket policies without business review.
- Performance Advisor: 90 unindexed foreign keys (INFO); 22 `auth_rls_initplan` (WARN); 1 multiple permissive policy (WARN); 103 unused indexes (INFO) on a fresh DB where index usage statistics are not meaningful. Do not delete indexes speculatively.
- Original Cloud Auth project has one user; staging is intentionally empty. The 40 synthetic learner/tutor fixtures remain local only.

## NOT VERIFIED / BLOCKED — do not mark full production PASS

1. **Auth service hook enabled/configured:** a SQL function and grants do not prove that Supabase Cloud's **Authentication → Hooks → Custom Access Token** is enabled and selecting `public.auth02_session_admission`. A database-only connection cannot view/enable this service configuration. The SQL runner cannot `SET ROLE supabase_auth_admin`, so a real Auth API login is needed.
2. **40 Auth identities / test data:** do not insert directly into Supabase-managed `auth.users` or copy local signing credentials. Create through the supported Auth Admin API using securely held **staging-only** credentials, then provision `public.users`, learner/tutor profiles and business test data, preserving the chosen identity mappings. Never run `apps/api/test/local-persistent/*` directly against Cloud: it deliberately rejects nonloopback DB and Auth endpoints.
3. **Full HTTP integration/E2E:** awaiting correct staged auth hook, service configuration, a separate staging-safe fixture runner, and real test identities. Must cover login, refresh, revoke, IDOR, real roles, RLS, races, rollback, ledger and front-end journeys. Existing local reports do not establish Cloud PASS.
4. **Network and operational parity:** staging URL, dedicated backend DB credential, SSL/pooler mode, Auth rate limits, site/redirect URLs, email configuration and Cloud service status must be tested. No production/staging shared secrets.
5. No attempt has been made to configure Cloud Auth service hooks, create users, or modify local test credentials. No reset, data deletion, push, commit or deployment to original Cloud.

## Recommended next steps

- In staging Dashboard, verify and enable **Authentication → Hooks → Custom Access Token → Postgres Function `public.auth02_session_admission`**, using the function exactly as source; ensure relevant managed role grants are preserved.
- Set staging-only credentials and HTTPS/redirect settings in secure local environment/secret manager. Do not copy a production secret or paste any secret into chat.
- Build a **separate staging harness** with an explicit allowlist for project ref `axluynjbepziayabjlnv`, a fixture namespace, transaction boundaries, idempotency keys, a dry-run mode, and restrictive rate-limited account creation. Never relax `test/local-persistent` isolation protections.
- First validate one synthetic Learner and one Tutor through real GoTrue and NestJS APIs; then provision 40 synthetic accounts and run staging runtime tests.

## Auth Hook follow-up — 2026-10-16

- User confirmed enabling the staging Custom Access Token Hook in the Dashboard.
- Read-only Supabase verification: staging remains 0 Auth users / 0 Auth sessions / 0 application users / 0 session bindings; generation singleton = 1; migrations = 26.
- GoTrue auth logs show a configuration reload at 2026-10-16T07:01:08Z. This is **not proof** that custom hook invocation/login succeeded.
- Added `apps/api/test/staging-auth-smoke.mjs`, a staging-ref-locked two-account Auth Admin API test (wrong password, login, JWT claims, authenticated /user, token refresh). It requires staging-only keys via environment variables and explicit `--apply`; no insertion into managed Auth tables via SQL. It has **not executed**.
- Added `/artifacts/staging-test/` to `.gitignore` to protect credentials the script generates locally.
- The workspace command-approval path refused a requested local `node --check` invocation; syntax verification via connected workspace remains **BLOCKED**, not PASS.
- Do not run the script against the original project or reuse local test identity secrets. Do not declare Auth PASS until a real GoTrue sign-in and corresponding database session binding have been checked.


## Two-user real Cloud Auth verification — 2026-10-16

The user executed `node --env-file=.env.staging.local test/staging-auth-smoke.mjs --apply` and reported:
- Created 1 learner and 1 tutor through Supabase Auth Admin API.
- For both: wrong password rejected, actual login PASS, JWT claims PASS, /auth/v1/user PASS, refresh token PASS. Secrets and tokens were not printed.

The assistant verified via **read-only staging SQL**, without requesting local passwords:
- 2 Auth identities, both with one email identity and confirmed email.
- Each has one live GoTrue session, one active `public.app_session_bindings` row joined on both session ID and user ID, matching current global admission generation, and one matching `public.app_session_user_barriers` row.
- Aggregate invariants `all_session_invariants_pass = true` for both accounts, with one shared synthetic smoke marker.
- Initially 0 `public.users`; the Auth smoke test does not provision application-level profiles.

Further staging SQL used a **BEGIN / ROLLBACK** to temporarily create matching `public.users`, `public.learner_profiles` and `public.tutor_profiles` and verified that future date-of-birth changes are rejected by the database trigger. The transaction rolled back successfully; subsequent query showed 0 test rows in these tables. This is an admin SQL trigger/transaction check, **not an authenticated NestJS HTTP profile-provisioning PASS**.

### Still pending

- Persist application profiles for two smoke identities using the approved provisioning path (prefer actual NestJS API and restricted database role), then extend to 40 synthetic accounts.
- Fully exercise session revocation, expired/reused refresh tokens, concurrency, financial ledger, RLS with actual `tnm_backend` connections, API CSRF, IDOR, frontend E2E, and per-provider operational settings. They have not been verified on hosted staging.


## One-command staging full-run harness

Created `apps/api/test/staging-full-run.mjs`. From `apps/api`, with staging-only keys in the existing `.env.staging.local`, execute:

```powershell
node --env-file=.env.staging.local test/staging-full-run.mjs
```

This single runner explicitly allows only staging `axluynjbepziayabjlnv`, requires the existing staging confirmation, and uses the official Supabase Auth Admin API. It reuses the two previous smoke users, creates 38 additional users, provisions 40 application profiles (20 learner/20 tutor), tests wrong-password rejection, actual GoTrue login, `/auth/v1/user`, and token refresh for all 40, and writes a resumable report and private manifest inside the Git-ignored `artifacts/staging-test`. Refuses to modify any preexisting user not belonging to the test fixture. It does not read files or secrets from production.

**Not run in this connector session:** the staging keys only exist locally on the user's laptop. The runner has not been syntax-checked on that Windows workspace through an execution tool. The harness cannot honestly certify NestJS HTTP E2E, finance, concurrency, or restricted `tnm_backend` RLS; it reports those as NOT_RUN. It is not a substitute for the local-persistent harness and must never disable that harness's cloud refusal protections. After successful user execution, verify cloud Auth, user/profile joins, sessions, and ledger by fresh staging-only read-only queries and report remaining gaps.


## Staging Auth/profiles recovery after REST 403

- First run of `test/staging-full-run.mjs` created the 38 remaining **real synthetic Auth identities**, resulting in 40 Auth users (20 Learner and 20 Tutor), then stopped at `public.users` REST insert HTTP 403.
- Root cause verified: `public.validate_user_profile_identity_v3()` is a SECURITY INVOKER trigger calling `tnm_private.registration_contact_matches(...)`. Access to that private schema/function is correctly restricted to `tnm_backend` and `postgres`, not `service_role`; direct REST writes via service_role must not be used to bypass the designed identity proof.
- Explicit staging-only privileged transaction was tested first with BEGIN/ROLLBACK and trigger negative test (invalid future birth date rejected), leaving no residue.
- A subsequent guarded staging-only BEGIN/COMMIT inserted **40 `public.users`**, **20 `public.learner_profiles`** and **20 `public.tutor_profiles`** for exactly the 40 tagged synthetic Supabase identities. Verification confirmed 0 invalid user/identity-email links. No originals/production records were changed.
- Updated `test/staging-full-run.mjs` to **read/verify** already provisioned application profiles rather than attempting REST INSERT; it still creates missing owned synthetic Auth identities via Admin API only and tests login/refresh when run with private local staging keys. Source code was updated; **the revised script has not been executed from this session**, so its next 40-user login/refresh results must not be claimed PASS.
- Last verified staging: 40 Auth users, 40 application users, 20 learner profiles, 20 tutor profiles, 2 existing session bindings, 26 migrations.
- HTTP NestJS E2E, full restricted `tnm_backend` runtime connection, concurrency and financial-provider tests remain NOT_RUN on Cloud.


## Auth 429 recovery — 2026-10-16

- User reran `apps/api/test/staging-full-run.mjs` and received **HTTP 429 on refresh_token**.
- Live staging Auth logs confirm `grant_type=refresh_token`, `status=429`, `error_code=over_request_rate_limit` on `/token`; this is rate limiting, not schema or credential failure.
- Current Supabase Auth documentation: token endpoint is IP-rate-limited with **30-request burst** and **1,800 requests/hour** default refill rate: https://supabase.com/docs/guides/auth/rate-limits . The original script sent wrong-password + correct-password + refresh requests back-to-back for each of 40 users, depleting the shared bucket.
- Staging checked during investigation: 40 Auth users, 40 application users, 20 learner profiles, 20 tutor profiles, 15 auth.sessions and 15 session-bindings. These session totals do not mean 15 accounts finished every subtest.
- Changed only `apps/api/test/staging-full-run.mjs`: 2.5-second minimum separation for `/auth/v1/token` requests, bounded retries on 429 honoring `Retry-After` or progressively lengthening cooldowns, idempotent skipping of any user whose full login/refresh already recorded `verifiedAt` in the private test manifest, and wrong-password sampling once per role instead of 40 times.
- Verified patched JavaScript syntax with V8 compilation after stripping ES import statements and replacing `import.meta.url` for syntax-only compilation; **no live 40-user rerun was performed** from this session (staging keys exist only in the user's ignored local env).
- Run the SAME command from `apps/api`: `node --env-file=.env.staging.local test/staging-full-run.mjs`. Do not run concurrent copies. No need to modify Auth rate-limit settings or recreate users.

## 40-user Auth smoke completion — 2026-10-16

User ran the corrected and rate-limit-aware `node --env-file=.env.staging.local test/staging-full-run.mjs` and supplied terminal output showing `Auth tests passed: 40/40` and `STAGING 40/40 AUTH + PROFILES + GoTrue SMOKE PASS`.

Independent read-only staging database checks confirm:

- 40 synthetic Auth identities, 40 confirmed emails, 40 users with a successful sign-in, 40 distinct Auth IDs and emails.
- 40 application users with correct Auth ID, email, role and test namespace; 20 valid learner profiles and 20 valid tutor profiles; no orphan application users.
- 43 GoTrue sessions across the 40 users, 43 matching active session bindings with current admission generation, 40 valid per-user admission barriers, no missing/mismatched bindings and no orphan bindings.
- 26 recorded migrations; all 82 public tables with RLS enabled; zero invalid public indexes and zero disabled business triggers.
- Browser roles cannot call the Auth Hook or directly SELECT application user rows; `supabase_auth_admin` can call the hook, and `tnm_backend` cannot BYPASSRLS.
- Zero financial accounts, zero financial transactions, and zero ledger entries. A zero-unbalanced-ledger result over empty tables is not a meaningful financial transaction test.

Scope: login/refresh/wrong-password 40-user results were reported by the user's local script; database aggregates, mappings, triggers and bindings were independently verified in Cloud staging.

Still NOT RUN on Cloud: NestJS HTTP integration E2E, direct connection and real row-policy tests under the restricted `tnm_backend` role, concurrency/race tests, financial wallet funding, double-entry posting and refunds, frontend E2E, and provider operations. Do not mark all staging integration/security tests PASS.