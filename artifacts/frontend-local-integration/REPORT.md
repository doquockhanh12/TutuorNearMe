# Frontend to persistent local API integration

Updated: 2026-10-16, Asia/Bangkok. This report records local evidence, not production certification.

## Environment and scope

- API Vite: `http://127.0.0.1:5173`; explicit DEMO regression: port 5174.
- NestJS: `http://127.0.0.1:55435/api`; GoTrue TLS: port 55434; PostgreSQL17: port 55432, database `tnm_persistent_test`.
- Existing 40 accounts and persistent volume reused. Credentials remain in ignored `artifacts/local-test/accounts.local.json`.
- No database reset, account reseed, Cloud write, commit, push or deployment. No new migration in this integration task.
- Existing unrelated uncommitted work retained. No CSS/font/Stitch layout changes in this integration; technical state/disabled controls and accurate API copy were changed.

## Capability status

| Routes/capability | Status | Boundary |
|---|---|---|
| Login, cookie session restoration, refresh/logout | LIVE API | Backend role, account state, KYC and approval; no password/JWT localStorage. |
| Register, phone/social login and verification | BLOCKED | Local signup disabled; no simulated provider success in API mode. Recovery email delivery unverified. |
| Learner dashboard/profile/search | LIVE API | Actual catalogs, account/profile, classes, Tutor offerings and same-offering filters. |
| Learner map | PARTIAL | Real Tutor list; coordinates, area/radius unavailable. |
| Tutor detail, NewRequest, direct booking | LIVE API | KYC-gated detail and full shared slot UUIDs, offering fee/duration. |
| Learner post/my classes/detail/applications/requests | LIVE API | Exact fixed-price schedule, lazy applications, supported pending accept/reject/cancel. |
| Learner schedule | PARTIAL | Real lessons/reviews; upload, video, renewal and post-confirmation financial/cancellation policy blocked. |
| Tutor dashboard/profile/offerings | LIVE API | Actual profile, draft edit, publish/archive, precise decimal money. |
| Tutor class discovery/applications/requests | LIVE API | Actual participant records and supported accept/reject/withdraw. |
| Tutor timetable/private notes/completion | PARTIAL | Server-owned slots/revision and lesson lifecycle; existing timeline bounds retained, safety/provider actions disabled. |
| Learner/Tutor wallet and Tutor income | LIVE API, read-only finance | Posted Ledger and lesson fee summaries; no settlement, top-up or payout simulation in API mode. |
| Messages, saved Tutors, notifications | LIVE API / PARTIAL | Class-bound candidate chat and fixed invitations persist exact Learner fee/time. No realtime/files/support provider. Conversation names are honest UUID labels. In-person invitation UI unavailable. |
| Explicit DEMO mode | DEMO | Prototype simulations are not evidence of API/payment/provider behavior. |

## Root causes and regression invariants

- API-INTEGRATION-01: prototype identity/domain fallback replaced by dedicated API providers. API errors fail closed. Poisoned localStorage cannot change authoritative balances.
- API-INTEGRATION-02: corrected reject/applications paths, pagination/envelopes, availability revision, UUID/catalog mapping and exact decimal amounts. Never automatically replay mutations; preserve operation IDs on uncertain retries.
- API-INTEGRATION-03: browser HTTP Origin/cookies differed from the HTTPS security harness. Dedicated loopback browser runner uses the existing development configuration while keeping CSRF, Origin, JWT and session registry checks. Production-cookie tests remain separate.
- API-INTEGRATION-04: Tutor draft hydration overwrote edits. RED confirmed: PATCH200 retained old bio. Hydrate once per actual Tutor UUID and await save; browser-to-DB reload proof passed.
- API-INTEGRATION-05: eager applications for every class plus duplicate wallet reads caused 429. Load only selected class applications and coalesce initial/shared reads. Unit test verifies eight role reads regardless of 15 classes.
- API-INTEGRATION-06: SPA wallet-to-income navigation retained the wallet tab. RED confirmed by exact-heading audit; derive tab from route/query. Targeted browser rerun passed.
- API-INTEGRATION-07: missing matched class request association and gated Tutor participant account UUID prevented correct linking/conversation initiation. Minimal additive backend projections preserve ownership; Tutor listing still excludes account UUIDs.
- API-INTEGRATION-08: candidate chat dropped class context, so invitation payload incorrectly sent Tutor availability IDs. Keep classPostId, only initiate open/approved class context, and omit availability/client price/time for class invitations. Actual DB snapshot equals the Learner class (205000,18:30–19:15). Narrow mobile form groups prevented the grade field being clipped; field bounding-box assertions supplement document-overflow checks.
- API-INTEGRATION-09: unsafe Number fees were excluded from API income, and string Ledger sums could concatenate. API-only BigInt aggregation preserves immutable lesson fee snapshots and signed posted entries. Only bounded chart coordinates become Number; DEMO selectors keep their existing contract. Unit evidence includes an exact aggregate of9232379236109516800. Dashboard read-only wallet labels now describe local TEST MONEY and actual saved records.
- MASTER-NOSHOW: cancelled lesson modal omitted status and exposed room/upload/refund actions. RED confirmed by cross-role browser test; display cancelled status, disable room/upload and omit refund controls. Historical records and policies unchanged.
- BUG-008: restored per-session slider accessibility text without changing layout.

Prevention: keep fixed class_listing_prices authority, original slot identities, immutable confirmed fee/time, no automatic leftover slots, no cross-account fallback, and no finance effects from completion. Screenshots must wait for exact route heading and final URL; generic previous-page headings are insufficient.

## Changed source areas

Frontend transport/config: Vite, package scripts, Playwright configs and `src/api/{mode,client,learner,tutor,classes,requests,lessons,wallet,tutorAvailability,tutorProfile,tutorOfferings,apiRegistry,invitations,income}.js`. `npm run dev` pins API5173; `npm run dev:demo` pins explicit DEMO5174; both refuse occupied ports.

Providers: Auth API provider and mode wrapper, Login/Register/AuthNavigation, LiveDomain provider/mode wrapper, Tutor API workspace and scheduling hooks. Learner/Tutor screens and dedicated adapters now consume actual data. Shared chat cards/widget/messages and NotificationBell await API outcomes. Unsupported provider/financial actions are blocked.

Backend changes are limited to `classes-read.service.ts` plus its regression spec, gated `tutor-discovery.service.ts` plus spec, and the corresponding OpenAPI response definitions/tests/export. Local runner changes: `test/local-persistent/{api,serve}.mjs` and README. No migration.

## Browser to HTTP to DB to reload proof

- Poisoned wallet 999999999 is ignored; own authoritative wallet remains 30000000.
- PostClass: UI POST201, DB ownership/fixed fee175000/exact schedule, persisted goal after reload.
- Chat: UI POST201, actual conversation/sender/message in DB and after reload.
- Tutor bio: PATCH200 body checked against DB and reload; original bio restored afterward.
- Tutor availability: arbitrary 17-minute slot through UI PUT200/revision, exact DB interval and reload hit target.
- Private note: UI PATCH200, persistent private record/reload; Learner403 and no note disclosure in lesson read.
- Elapsed lifecycle: offering draft/retry/edit/publish, fixed invitation/retry, acceptance, full slot invalidation, note revision/retry/conflict, premature completion409, actual wait past ends_at, completion/retry/concurrent duplicate operations, immutable snapshots and unchanged Ledger. Observed PASS in17.2 minutes; no clock or confirmed schedule rewrite.
- Pending request cancellation/rejection retains availability, creates no lessons and leaves Ledger unchanged.
- Candidate chat: Learner application panel opens class conversation201; Tutor invitation201 omits client price/time and availability IDs; actual fee/schedule match creator-owned class, reload retains card and Ledger is unchanged.
- Income: real Tutor06 Dashboard and income totals/count match PostgreSQL completed lesson snapshots, while available wallet stays30000000. SPA navigation, reload,1440/390 screenshots and no-JavaScript-error checks pass. Browser note fixture selects an actual completed lesson within retained timeline bounds and navigates to its week; no confirmed timestamp rewrite.

## Observed tests

| Command/scope | Result |
|---|---|
| Web `npm test` | 300 PASS,0 FAIL,0 SKIP (`web-unit-final.log`). |
| Web build | PASS; CSS338.17KB retained; existing large-chunk warning. |
| API `npm test` | 987 PASS,148 SKIP,0 FAIL; nine environment-gated DB files are not runtime coverage. |
| API lint/typecheck/Prisma validation | PASS; lint retains ten pre-existing unbound-method warnings. |
| OpenAPI export and focused projection/schema tests | 82operations/90schemas exported;15 tests PASS, not82 runtime passes. |
| Persistent security suite | PASS:18 result groups including finance details,161 Auth/HTTP calls; actual tnm_backend, IDOR/KYC/CSRF, races and rollback. |
| API main integration spec | Final healthy run10 PASS,0 FAIL (1.8m);148 Auth/HTTP calls,26 route checks,50 distinct route screenshots. Evidence `api-final-confirmation.log`, `http-evidence-10932.json`. |
| API lifecycle focused runs | Five unique cases PASS: elapsed lifecycle, browser notes, pending cancel/reject, Tutor read contracts and exact income. Notes+income2/2 PASS54.1s (`income-notes-final.log`); final income rerun also PASS. These are focused runs, not a new combined full-file run. |
| API class-chat |1 PASS31.4s after fixing visual clipping; real class fee/time DB proof and1440/390 modal field bounds. Evidence `http-evidence-15592.json`, `class-chat-visual/`. |
| Persistent DB verification | PASS:40 identities/wallets,40 posted funding transactions,80 entries,600m Learner+600m Tutor,1200000000 total, funding net0; runtime tnm_backend. |
| DEMO focused Auth/Learner/timetable |19 PASS. |
| DEMO Learner/related corrections |9 PASS across1440/1024/390/320;42 isolated screenshots. |
| DEMO Tutor targeted corrections |6 PASS; account scoping2 PASS; strengthened no-show1 PASS. |
| Initial full DEMO run | Interrupted after177/221; retained failures investigated. Never reported as a full PASS. |
| Remaining DEMO batch |32 PASS/9 FAIL initially; all nine have subsequent focused PASS (responsive4,master1,report1,Tutor QA3). A short subject span was corrected to measure its actual subject/learner column, preserving the intended width assertion. |
| Final DEMO income/chat regression |8 PASS,0 FAIL (1.8m): seven income/keyboard/empty/tied-month/snapshot cases plus the full existing class-chat journey (`demo-income-chat-final.log`). |

Security includes contained Learner18:30–19:15 within18:00–20:00, Apply without consumption, exact fee/time after Accept, cross-offering double-booking and atomic multi-session rollback. Server-role row reads also rely on NestJS ownership; do not claim universal per-user RLS for tnm_backend.

## Evidence and honest limits

`http-evidence-10932.json`, `http-evidence-15752.json`, `http-evidence-15592.json`, `http-evidence-17168.json` and other per-PID files preserve actual statuses. The generic `http-evidence.json` is replaced by each focused run; use named files for historical batches. `registry-runtime-proof.json` links all20 LIVE registry entries to successful observed HTTP method/path evidence; three unsupported entries remain BLOCKED. `persistent-security-evidence.json` contains only explicitly selected non-secret summary fields. Prior generic-heading screenshots are superseded by final exact-heading/URL captures.

Test fixture corrections preserve assertions: explicit availability end09:30, open filter dialog before checks, relative DEMO baseURL, isolated screenshot output, current semantic labels/headings, canonical registration redirect, fixed-fee assertions instead of obsolete negotiation inputs, correct Auth UUID for expiry and anonymous CSRF for refresh. No guard was weakened or test deleted/skipped to get green.

Transient page/provider failures during HMR were not reproduced on frozen source; no unsupported root-cause claim. A cold Docker restart produced genuine503/DB-timeout failures in a retained run; after service health/preflight verification, the complete main API spec passed without relaxed security/timeouts. Real KYC/NFC/liveness, recovery mail delivery, external payment/payout/refund/escrow/settlement and production deployment remain unverified/blocked. Area/radius, realtime/files and in-person invitation UI remain partial. Existing timeline display bounds need separate acceptance for out-of-range bookings. Screenshot sets prove route/regression behavior, not pixel-perfect Stitch fidelity or a fresh manual Computer Use review.

## Commands and closing verification

From `apps/web`: `npm test`, `npm run build`, `node node_modules/@playwright/test/cli.js test --config playwright.api.config.js tests/e2e/local-api-integration.spec.js`, focused `local-api-lifecycle.spec.js` cases, `local-api-class-chat.spec.js`, and `node node_modules/@playwright/test/cli.js test tests/e2e/income.spec.js tests/e2e/master-core-journey.spec.js --workers=2`. Use separate output directories under this artifact directory. The elapsed lifecycle deliberately waits actual DB time (observed17.2m); no mocked clock.

From `apps/api`: `npm test`, `npm run lint`, `npx tsc --noEmit`, `npx prisma validate`, `npm run test:local:verify`, `npm run test:local:security`, OpenAPI export and focused projection/schema specs. Integration reused existing persistent storage and account files; it did not run an account seed/reset. Earlier skipped environment-gated files remain SKIP, not PASS.

Local core integration has browser→HTTP→DB→reload evidence. Provider/policy features listed BLOCKED remain disabled. No claim of a fresh221/221 DEMO run,82 runtime-covered endpoints, universal per-user RLS, real provider verification or production readiness. No Cloud commands/writes or deployment were performed in this task; Cloud schema/deployment status was not independently verified.

Final bundle/public-text secret scan:44 actual local credential values across89 files, zero matches and zero raw JWT matches (`secret-scan.json`); credential files remain Git-ignored. Final build PASS7.42s, unchanged CSS hash/index-D2pONVMb.css338.17KB; large-JavaScript-chunk warning remains (920.88KB). Final restricted-role persistent verification PASS after the last chat/note operations; the40 wallets and balanced funding remain unchanged. Final income rerun PASS1/1 with real browser/API/DB and1440/390 screenshots. Targeted `git diff --check` passed. Full screenshot sets remain under `routes/`, `class-chat-visual/`, `learner-regressions/` and focused Playwright output folders.
