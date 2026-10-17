# Persistent local testing

Run from `apps/api` with Docker Desktop running:

```powershell
npm run build
npm run test:local:up
npm run test:local:seed -- --dry-run
npm run test:local:seed
npm run test:local:verify
npm run test:local:security
node test/local-persistent/idempotency.mjs
node test/local-persistent/migration.spec.mjs
node test/local-persistent/isolation.spec.mjs
node test/local-persistent/cli.mjs persistence
npm run test:local:start
# Ctrl+C stops the API; containers/data remain.
npm run test:local:down
```

The dedicated stack is `TutorNearMe-Persistent-Test`. PostgreSQL17 uses
`127.0.0.1:55432/tnm_persistent_test`; GoTrue is `http://127.0.0.1:55433`, with
the backend-compatible TLS Auth origin `https://127.0.0.1:55434`.
The optional NestJS API binds **loopback only** at `http://127.0.0.1:55435/api`.
The runner uses the restricted `tnm_backend` role and enforced session registry.
`test:local:start` is the browser runner for Vite at `http://127.0.0.1:5173`:
it selects the existing development cookie configuration for HTTP loopback and
preserves Origin checks, CSRF, JWT validation and revocation. The backend HTTP
security harness retains its separate production HTTPS cookie configuration.
Start `apps/web` with `npm run dev` for API mode; `npm run dev:demo` explicitly
selects prototype data. DEMO Playwright uses port 5174 to avoid the API browser.
Never expose either local listener to the network.
It does not reuse the repository `.env` database/Auth connections.

Credentials are in the Git-ignored `artifacts/local-test/accounts.local.json`.
Each of the 40 accounts has a different random password; reseeding preserves it.
Local DB/signing secrets and certificate are in the same ignored directory.
Keep that directory private; it is required to recognize and safely reuse the volume.
Do not commit or paste its contents. Neither source scripts nor reports contain passwords.

The scripts refuse mismatched Docker labels, volume/network ownership, ports,
database name/marker, Auth configuration, migration hashes or runtime DB role.
They use only this dedicated local environment. `down` stops containers and the
local proxy without deleting any container, database or volume. No reset command exists.
All current application migrations are applied in filename order to the fresh local DB.
GoTrue provides its actual managed Auth schema first.

Business data is created through the existing services using stable operation IDs.
Only trusted synthetic KYC/moderation/account-state fixtures use privileged SQL.
Every service operation is atomic; a failed later step stops the run and safely resumes
from committed checkpoints on retry. Finance posting is an independent atomic transaction.
Do not delete fixture checkpoint files to retry a failed seed.

KYC fixtures are labelled **NOT A REAL DOCUMENT**, contain no real ID number/image,
and make no provider/NFC/liveness claim. They prove authorization behavior only.
The unapproved provider flow and post-confirmation cancellation/refund/settlement policies
remain blocked. Tests create additional scheduling exercises owned by these same 40 users.

Every wallet starts with **TEST MONEY — NO REAL VALUE: 30,000,000 VND**.
The source is a clearly labelled local payment-clearing account. Balanced posted
ledger transactions fund user_available accounts; no provider receipt is fabricated.
There are no external payment, webhook or payout services in this stack.
No production provider credentials are supplied by these runners.

`seed-result.json`, `verification.json`, `security-results.json`, finance evidence,
and `persistence-results.json` are written under the ignored artifact directory.
The security report records expected/actual HTTP status and error code. The persistence
check actually stops/starts the stack and compares row/password/credential digests.
The security suite runs real GoTrue JWTs against a real HTTP NestJS listener and PostgreSQL;
it does not substitute mocks for DB, authorization or concurrency checks.

`tnm_backend` is a server-trusted role with broad row reads in some application tables.
End-user isolation there is enforced by NestJS ownership checks; the report must not claim
per-user RLS isolation for that server role. Authenticated/anonymous DB roles and financial
write grants are tested separately. No Supabase Cloud commands are used.

## Actual verification, 2026-10-15

Seed baseline: 20 Learners + 20 Tutors, 40 real Auth email identities/login successes;
KYC/moderation counts match the requested matrix. Account states: 34 active,
2 suspended, 2 disabled, 2 deactivated. Business baseline: 20 published + 10 draft
offerings, 84 shared availability slots, 14 classes, 7 applications, 32 requests,
9 lessons, 7 conversations and 40 notifications. HTTP exercises intentionally add
further classes/slots/requests/lessons; consult `verification.json` for current totals.

Ledger: 40 user wallets plus 1 funding-clearing account; 40 posted funding
transactions / 80 entries; Learner available 600,000,000 VND, Tutor available
600,000,000 VND, total 1,200,000,000 VND; posted net entries zero.

PASS: real HTTP authorization/IDOR/KYC/CSRF/cookie/session tests, cross-offering
concurrent acceptance, atomic multi-session conflict rollback, exact Learner
schedule and immutable fee, 15 finance DB checks, seed repetition, interrupted
Auth checkpoint recovery, live RLS drift rejection and actual container stop/start
with unchanged business/password/credential digests. Test evidence contains
expected/actual HTTP status, error codes and DB-state assertions.

The seed exposed a real legacy trigger bug: a cached generic plan checked
`guardian_relationships` privileges even with a null `dependent_id`.
Migration `20261015104911_persistent_fixture_guard_short_circuit.sql` separates
that branch, preserves invoker security and grants, and is applied locally only.
A fresh disposable full-schema/data clone reproduced SQLSTATE 42501 before the
fix, verified late-failure rollback and invalid-dependent rejection, then passed
15 repeated inserts using the restricted role after the fix.

QA also found and fixed shared-Learner fixture overlaps, interrupted Auth-ID
checkpoint recovery, security-test date collisions on repeated runs, and runtime
`.env` isolation. Repeated security runs preserve past confirmed lessons.

Backend regression: 983 PASS / 148 SKIP (9 environment-gated test files), no FAIL.
Those older disposable-harness suites were not claimed as persistent runtime
coverage. Lint, typecheck, Prisma validation and build passed; lint retains
10 pre-existing unbound-method warnings in `learners-profile.http.spec.ts`.
All new-script focused lint and syntax checks passed.

Real KYC providers, external payments/payouts and browser/frontend integration
are not verified by this backend-only environment. No frontend/mobile changes,
Cloud migrations, commits, pushes or deployments were performed.
