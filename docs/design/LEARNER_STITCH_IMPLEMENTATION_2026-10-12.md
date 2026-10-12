# Learner Stitch implementation — 2026-10-12

Scope authorized by the latest user task: Learner/Parent frontend only. `apps/api` and all dirty backend/mobile/integration files are read-only. No push, deployment, Cloud operation, or Stitch design mutation.

## Current discovery and visual authority

Fresh `get_project`, `list_screens`, and `get_screen` for every active resource were executed against project `16580336374153964739`. The cleaned list contains **13 active resources**, not the previous 35 historical resources. Hidden project instances were not promoted to current references.

Downloaded **12 HTML files and 12 PNG screenshots**, each HTTP 200, into `reference/stitch/2026-10-12-learner/`. `image.png` has no HTML; the public landing has no screenshot URL. Neither absence is an HTTP failure. The metadata is retained in `screens.json`.

The HTML content resolves misleading screen titles: `65a823…` says “Hồ sơ học viên & Quản lý tài khoản” despite the metadata title “Tutor Dashboard”; `6ebc25…` explicitly says “LEARNER DASHBOARD”. Both are Learner references. Markdown/GitHub extraction resources are absent from the active list. The imported small image and public landing are excluded.

The user-approved Stitch direction supersedes the older Nunito/blue visual rules **only on the mapped Learner pages**. The local scope `.learner-stitch` uses Plus Jakarta Sans, lavender canvas `#faf8ff`, white panels, indigo `#3525cd`/`#4f46e5`, amber and semantic green, rounded controls, and soft shadows. Fonts are self-hosted under `apps/web/public/fonts/` with the OFL license. Tutor, Admin, Auth, homepage and public landings retain their prior visual rules.

## Mapping and reference decisions

| Stitch screen ID | Actual screen | React route | Source | Implementation |
|---|---|---|---|---|
| `4619cf7aa20d4b69b077929d3edd34e0` | Tutor search/filter | `/learner/search` | `LearnerSearch.jsx`, `TutorCard.jsx`, `learner-stitch.css` | Three-column discovery, search/filter strip, subject chips, advanced filter dialog, local save and empty state |
| `372889455248351157` | Public tutor profile + learning request | `/tutors/:id`, `/requests/new` redirects here | `TutorProfilePage.jsx`, `TutorRequestForm.jsx`, `profile.css` | Canonical profile reference: summary, media area, selections, availability, request sidebar and reviews |
| `916dff22ddae4114a73a7510b56c021a` | Duplicate public tutor profile | Same profile route | Same files | Equivalent composition; retained as comparison, not a second route. No per-screen timestamp establishes which duplicate is newer |
| `d7898bdd0a014566b861d50be60e484b` | Applicant tutor profile / teaching history variant | Same profile route in application context | Same files | Inspected secondary reference; unknown teaching history, achievement claims and applicant acceptance modal are not fabricated |
| `8a12a4e9b720439a9c85d5470f28cc6c` | Post new learner class | `/learner/post-class` | `LearnerPostClass.jsx`, `learnerClassForm.js`, `learner-classes.css` | Stacked sections, preview sidebar, fixed fee, concrete sessions and confirmation consent |
| `6ebc25e0cdac4175a62bf0813fb1f58a` | Learner classes and applicants | `/learner/my-classes` | `LearnerMyClasses.jsx`, `learner-classes.css` | Owned class cards, derived progress/counts, agenda, filters, candidate comparison and local selection |
| `d5488148dc874576bcd8bf19b3bf515c` | Class detail | `/learner/classes/:id` | `LearnerClassDetail.jsx`, `learner-classes.css`, `App.jsx` | New owner-scoped route; linked lessons, snapshot fees, materials, notes, tutor and room state |
| `65a823f309d54d5399965afb09cd742f` | Learner profile/account | `/learner/dashboard` | `LearnerDashboard.jsx`, `LearnerAccountPanel.jsx`, `learner-stitch-workspace.css` | Profile/address edits, actual local summary metrics, KYC/bank unavailable states, support links |
| `f0fd5c8a450341fcb056e4ec9fbf7282` | Learner weekly schedule | `/learner/schedule` | `LearnerSchedule.jsx`, `learner-stitch-workspace.css` | Week-first view, existing collision-safe WeeklyTimeline, list/detail/review/reschedule/cancel/material flows |
| `d901efab68d249cd86aa3332621f7d04` | Learner wallet/history | `/learner/wallet` | `LearnerWallet.jsx`, `workspaceMetrics.js`, `learner-stitch-workspace.css` | Balance/escrow/month metrics, actual local ledger chart, scrollable transactions and manual demo deposit |
| `9f833054fc924adb9f639a7296c828d4` | Learner side of messages | `/messages` when role is learner | `features/chat/MessagesPage.jsx`, `learner-messages.css` | Three-column desktop inbox; list/conversation navigation on mobile; original shared commerce functions retained |
| `d403a4f5cd8f4e3f858d48d4661e3f60` | Public landing | None in this batch | Existing public screens unchanged | Excluded from implementation; no screenshot URL |
| `3714783915157843455` | Imported `image.png` | None | None | Excluded: image asset, not an application screen |

These are 11 relevant reference resources consolidated into nine implemented screen families. Application comparison is a state of My Classes; selection-based requests remain a child of the tutor profile. Parent remains role `learner`; no additional Parent role exists.

## Preserved screens without matching Stitch references

`/requests` and `/requests/:id` retain their current presentation and interactions. `/learner/map` retains its existing shell but now presents the actual BLOCKED state instead of synthetic coordinates/distances. There is no current standalone map reference, separate request-list/detail reference, dedicated overview dashboard independent of account/profile, or standalone application-list screen. `/appeals`, `/help`, public `/learner`, homepage, Tutor, Admin and Auth are outside this redesign.

## Business reconciliation and API boundaries

Core API Phase 1/2 controls product truth. No frontend API adapter or production authentication/KYC integration was added in this batch. The current application remains an explicitly labelled, browser-local sandbox.

- Tutor listing remains available before KYC. Production tutor detail, availability and learning relationship mutations require trusted server `verified`; local demo profile/contact values never establish identity. Relevant pages state this boundary; bank linking and document submission are disabled. No local self-verification action is added.
- Search `q` now searches display name only. Subjects/levels/format and fee filters operate on the explicit local fixture. Area, radius, map and distance matching are BLOCKED, with no fabricated geographic values exposed as real results.
- New class posts accept one creator-fixed integer VND fee per session. Range, maximum-budget and negotiable creation controls were removed. Existing legacy records remain preserved and explicitly labelled. Historical incompatible applicants cannot silently change the class fee.
- Class/request form operation UUIDs remain stable for identical-payload retries, and change for changed payloads. Local domain persistence does not provide server receipts; true replay protection waits for the API adapter and backend contract.
- Wallet deposit requires explicit user confirmation and changes only the local demo balance. Automatic QR timers and realistic-looking transfer instructions were removed. No bank transfer or wallet transaction is created against a service.
- Summary totals, charts, progress and dates derive owned local records. Lesson historical fees do not fall back to the current tutor fee. Missing media/materials/bank/KYC data are honest unavailable/empty states.

Confirmed API capabilities are reported in `docs/api/CORE_API_PHASE12_REPORT.md`. They are not connected here. Geographic discovery remains BLOCKED; class-applicant read coverage is not established; chat/realtime/file transfer, banking/payments/payout, reviews and lesson completion/rescheduling/renewal integrations are still missing or outside the confirmed Phase 1/2 contract. Do not infer endpoints from UI labels. Existing Core class/tutor/profile/wallet/request reads and selected mutations are not described as missing, only as not connected by this batch.

## Isolation and implementation files

New styles are Learner-scoped; `wallet.css` is deliberately unchanged because Tutor Wallet imports it. Shared `MessagesPage` and `FloatingChatWidget` changes are conditional for Learner. The latter hides the mobile launcher when there is no free hit-target position on a Stitch page; Messages stays reachable from the menu. Router changes add only the protected Learner class detail route. Shared primitives are reused; no giant HTML-to-React component or new dependency was introduced.

The initial web tree was clean, while API/mobile/docs were dirty. Agents used exclusive file ownership in the shared checkout; worktrees were not used to avoid losing current uncommitted API/document context. No reset, stash or clean was run. Protected tracked source hashes are retained in `artifacts/learner-stitch/protected-baseline.json`.

Actual subagent configurations: Stitch Explorer and UI Design System `gpt-6-luna/high`; profile and classes `gpt-6.1-sol/high`; dashboard/schedule/wallet `gpt-6.1-sol/medium`; QA `gpt-6-luna/high`. At most three child agents were active alongside the root. The root model was not rerouted or claimed to have changed.

## Verification and differences

Verification results and the comparison index are recorded in `artifacts/learner-stitch/`. Tests run in isolated browser contexts, not the user's active local-storage session. Initial visual review found and fixed post checkbox sizing, inherited class footers, unloaded portraits, cramped mobile summary metrics, wallet table readability, calendar scroll affordance and dense-screen launcher overlap.

Reference content differs intentionally where it invents geography, KYC, legal guarantees, tutor achievement/history, unsupported video or financial services. Actual fixture names/counts/dates replace static Stitch examples. Calendar uses responsive internal scrolling with real timestamps/collision lanes. Chat commerce and request validation retain existing demo behavior. The result is not claimed pixel-perfect or API/live verified.

Final results:

| Check | Actual result | Evidence |
|---|---|---|
| `npm test` | **270/270 passed**, zero skipped | `artifacts/learner-stitch/final-test.log` |
| `npm run build` | **Passed**, Vite build completed; existing >500 kB chunk-size warning remains | `artifacts/learner-stitch/final-build.log` |
| Frozen acceptance suite | **77/77 Playwright passed** | `artifacts/learner-stitch/playwright-acceptance.log` |
| Affected suites after final applicant-link/calendar changes | **31/31 Playwright passed**; includes the added canonical applicant profile test and full cross-role core journey | `artifacts/learner-stitch/playwright-review-confirm.log` |
| Final persisted-calendar capture confirmation | **4/4 Playwright passed**, one per viewport | `artifacts/learner-stitch/playwright-calendar-final.log` |
| Protected tracked source hashes | **427 checked, zero differences** versus start-of-task baseline | `artifacts/learner-stitch/protected-final.json` |
| Scoped `git diff --check` | **Passed** | Frontend and this batch's documentation only |

These runs overlap; they are not 112 distinct test cases. Tests updated old assertions for deliberately changed Learner UI/business rules instead of deleting tests to achieve PASS. The full acceptance run included discovery, completion flows, responsive, wallet, floating-chat, audit, core journey and new Stitch coverage. Final affected confirmations include public/Auth/other-role style isolation, private owner scope, keyboard dialog Escape/focus return, manual-only wallet deposits and owned class confirmation.

### Screenshot comparison and visual review

Open [the comparison gallery](../../artifacts/learner-stitch/index.html). It contains nine canonical Stitch/React pairs with React captures at **1440, 1024, 390 and 320px** (36 screen captures), plus mobile conversation and schedule states. Every referenced file and all 36 viewport captures were checked for existence. HTML and original screenshots are saved in `reference/stitch/2026-10-12-learner/`.

Fresh-seed screen captures and persisted-state calendar captures were reviewed. Persisted tests load an older seed, add two overlapping lessons, expand 17:00, scroll each lane fully clear of the frozen time gutter, assert separate boxes and minimum 110px lane width, open both fees independently, traverse the scroll range, reload, and retain historical September snapshot fees outside October income. Final calendar captures disable smooth scrolling and reset page scroll instantly to avoid screenshot-only fixed-header/focus artefacts. Lane A/B mobile captures show each complete hit target after horizontal scrolling; a 320px display cannot show all seven days or both overlapping lanes simultaneously.

Remaining visual/product differences are deliberate or awaiting data: mobile/tablet layouts have no original Stitch reference; account totals and tutor names/images use labelled fixture data; unavailable video/history/KYC/bank services and geography are not substituted with invented content; legacy request-list/detail screens remain outside visual mapping. The application remains a local prototype, not a claim of pixel-perfect parity or production API acceptance. The impeccable detector's three Plus Jakarta Sans warnings were retained because this font is explicitly pinned by the current Stitch source. No additional dependency or global palette/font change was introduced.

### Exact changed frontend files

Existing production files modified (paths relative to `apps/web/`):

```text
src/App.jsx
src/features/chat/FloatingChatWidget.jsx
src/features/chat/MessagesPage.jsx
src/features/learner/LearnerAccountPanel.jsx
src/features/learner/LearnerDashboard.jsx
src/features/learner/LearnerHeader.jsx
src/features/learner/LearnerMapPage.jsx
src/features/learner/LearnerMyClasses.jsx
src/features/learner/LearnerPostClass.jsx
src/features/learner/LearnerSchedule.jsx
src/features/learner/LearnerSearch.jsx
src/features/learner/LearnerWallet.jsx
src/features/learner/TutorCard.jsx
src/features/learner/TutorProfilePage.jsx
src/features/learner/TutorRequestForm.jsx
src/features/learner/profile.css
```

New production files:

```text
src/features/learner/LearnerClassDetail.jsx
src/features/learner/learner-classes.css
src/features/learner/learner-messages.css
src/features/learner/learner-stitch-workspace.css
src/features/learner/learner-stitch.css
src/features/learner/learnerClassForm.js
src/features/learner/learnerDemoPortraits.js
src/features/learner/workspaceMetrics.js
public/fonts/plus-jakarta-sans.ttf
public/fonts/plus-jakarta-sans-500.ttf
public/fonts/plus-jakarta-sans-600.ttf
public/fonts/plus-jakarta-sans-700.ttf
public/fonts/plus-jakarta-sans-800.ttf
public/fonts/plus-jakarta-sans-OFL.txt
public/learner-demo/mai-anh.jpg
public/learner-demo/quoc-bao.jpg
public/learner-demo/ha-linh.jpg
public/learner-demo/duc-minh.jpg
public/learner-demo/thu-trang.jpg
public/learner-demo/gia-huy.jpg
```

Existing test files modified:

```text
tests/e2e/completion-learner-audit.spec.js
tests/e2e/demoHelpers.js
tests/e2e/discovery-completion.spec.js
tests/e2e/floating-chat-layout.spec.js
tests/e2e/learner-completion-flows.spec.js
tests/e2e/learner-completion-responsive.spec.js
tests/e2e/learner-wallet-completion.spec.js
tests/e2e/master-core-journey.spec.js
```

New test files:

```text
tests/e2e/learner-stitch.spec.js
tests/e2e/learner-stitch-state.spec.js
tests/learner-class-form.test.js
tests/learnerWorkspaceMetrics.test.js
```

Project documentation updated: `DESIGN.md`, `docs/screens/SCREEN_INVENTORY.md`, `docs/planning/PRODUCT_SPEC.md` and this new report. New evidence lives only under `reference/stitch/2026-10-12-learner/` and `artifacts/learner-stitch/`. Existing dirty API/mobile/integration/architecture documentation was not rewritten.

### Tool failures and handling

Stitch project/list/screen reads and all attempted asset downloads succeeded; downloads returned HTTP 200. Missing HTML on the image and absent screenshot URL on the excluded landing are metadata absences, with no HTTP status to report. Local sandbox shell startup intermittently reported `Rejected("Failed to create unified exec process: helper_unknown_error: setup refresh had errors")`; authorized shell checks subsequently ran through approval. One final read was rejected with `Automatic approval review failed: You’ve hit your usage limit.` and `The action was not executed because automatic approval review could not be completed. This is a review failure, not a determination that the action is unsafe.` No HTTP status was supplied. The user resumed the task; later approved checks completed. No approval rejection remains blocking the delivered work.
