# TutorNearMe — Functional Preservation Contract (web redesign vNext)

**Rule 0: Nothing that presently works may disappear.** "Make it prettier" is never acceptance evidence. New optional functionality is welcome; the upgrade must retain existing user jobs, permissions, navigation and state transitions. This contract protects functionality while giving Antigravity genuine visual/animation freedom.

## Source of functional truth

- Current `apps/web/src/App.jsx` defines available web routes and role boundaries. The frozen route list and SHA256 source snapshots are in `WEB_REDESIGN_ROUTE_BASELINE.json`.
- Actual React source, CSS behavior and Playwright/unit tests define observable current interactions. Source SHA256 is **for recovery only**; the redesign is allowed to change source.
- Core business and security contracts: `AGENTS.md`, `docs/planning/PRODUCT_SPEC.md`, `docs/api/`, canonical linked Google Docs API specification, backend/RLS/migrations. These are **not** stale Figma style specs.
- Historical reference Figma/Stitch/static HTML may inspire a specific *interaction*, but is not permission to replace the implementation.

## Functional preservation areas

| Area | Must survive | Examples of acceptable upgrade | Required check |
|---|---|---|---|
| Public/auth | Home/role landing, help, register/login/reset, redirects, role routing and locked-account behavior | New visual language, authentic onboarding, clearer validation | `auth-regressions.spec.js`, user-role smoke tests |
| Learner discovery | Search, filters, sorting, tutor profile, offering-specific CTA, class request, permissions | Richer tutor cards, animated filter transitions, better actionable empties | `discovery-completion.spec.js`, `learner-stitch.spec.js` |
| Learner posts | Subject, grade, format, goals, fixed fee, lesson duration, weekly slots, preview, consent, submit/pending/failure | Better field groups, progress cues, clearer summary/review | `post-class-modal-scroll.spec.js`, `master-core-journey.spec.js`, form unit tests |
| Learner classes | Posting status, candidate applications, selection and request lifecycle, lesson detail/history, materials | Friendlier timelines and visual hierarchy | `learner-class-session.spec.js`, `learner-completion-flows.spec.js` |
| Tutor offerings | Create/manage offerings, tutor-specific subject/grade, prices, applications, request/class detail | Stronger editor usability and workbench | `tutor-stitch-search-classes.spec.js`, `tutor-completion-flows.spec.js` |
| Shared scheduling | WeeklyTimeline geometry, 7 columns, 05:00 visual-only, 06:00–24:00, correct 24:00 wheel scroll, collision prevention | New colors, week navigation polish, crisp responsive calendar | `official-timetable-five-oclock.spec.js`, `schedule-readonly-and-overlap.spec.js`, `post-class-modal-scroll.spec.js` |
| Official Tutor timetable | Immutable/read-only class schedule; no "+"/free-slot editor/drag; maintain view and week navigation | Refine typography and event cards; never introduce editing actions | `schedule-readonly-and-overlap.spec.js`, `timetable-regressions.spec.js` |
| Notifications/support/safety | System notifications, reports, appeals, help and SOS/trip behavior | Clearer state-specific feedback, micro-interactions, empty illustration | Role smoke tests, appeals and safety checks |
| Wallet/escrow/income | Balance, hold, fee ledger, withdrawal/deposit controls, statuses, disputes, numeric accuracy | More legible finance dashboard, restrained illustration | `learner-wallet-completion.spec.js`, `walletSafetySchedule.test.js`, income tests |
| Admin/SuperAdmin | User/tutor control, reviews, reports, class moderation, finance, audit, credential and role restrictions | Polished dense dashboard and more usable flows | `admin-journey-qa.spec.js`, `admin-completion-flows.spec.js`, RBAC tests |
| Assets/status | 130 icon IDs and role metadata, existing notifications, approval/warnings, loading/empty/error | 3D icons with Framer Motion, real Lottie, visual status transition | `iconRegistry.test.js`, confirmed-state gating |

**One example of functional loss:** replacing a rich 7-day schedule with a simplified list view without equally accessible seven-day browsing and editing capabilities, even if the new layout looks nicer. A view switch may be *added*, but the underlying schedule features must remain reachable.

## Strictly protected user-developed layouts/interactions

### Timetable: preserve shape and behavior

Canonical shared implementation:
- `apps/web/src/features/scheduling/WeeklyTimeline.jsx`
- `apps/web/src/features/scheduling/timelineGeometry.js`
- `apps/web/src/features/scheduling/weeklySchedule.js`
- `apps/web/src/features/scheduling/weekly-timeline.css`
- `apps/web/src/features/learner/LearnerSchedule.jsx`
- `apps/web/src/features/tutor/TutorTimetable.jsx`

Non-negotiable details:
1. Seven-day horizontal calendar + fixed time axis, visually aligned hour rows and Monday–Sunday coverage.
2. The **05:00 row** appears for visual continuity, never accepts 05:xx bookings; real slots start **06:00**, time scale ends **24:00**.
3. Collapsed/expanded hour presentation must remain accurate; avoid layouts that hide or clip 24:00.
4. Overlap/collision layout must display simultaneous lessons in distinct lanes, no visual overwriting; adjacent bookings may be valid.
5. Tutor official timetable is **read-only** with no "+" or edit controls, while create-class schedule modal retains its editor.
6. Modal exterior owns vertical wheel scrolling, with inner week grid independently horizontally scrollable; wheel-over-grid must reach 24:00.
7. Preserve week switching, lesson details, display of time/fee and stable keyboard/touch targets.
8. Preserve daylight/timezone/current-date and mobile scrolling behavior. Never introduce scroll jitter to force animation.

Protected visual evidence:
- `artifacts/tutor-timetable-restored/desktop.jpg`
- `artifacts/tutor-timetable-restored/mobile-320.jpg`
- Archived original reference `docs/archive/legacy-ui-2026-11-02/reference/final/tutor-timetable/`.

### Learner + Tutor create-class anatomy: retain useful composition

- Learner `LearnerPostClass.jsx`, Tutor `TutorPostClass.jsx`, tutor offerings UI and shared schedule.
- Respect distinct Learner class posting vs Tutor teaching offering: do not merge flows just because the form fields look similar.
- Keep subject / academic vs talent levels, class format, duration, mutually non-overlapping weekly slots, fixed fee, learning goal, consent, preview and submission confirmation.
- Preserve the popup's full-height scroll and 24:00 tail; **do not replace this with a decorative, nonfunctional screenshot**.
- A UX upgrade may re-sequence fields only if all validations, keyboard/focus and API payload semantics survive and are tested.
- Keep correct submit loading/disabled/duplicate handling and idempotency semantics; never fake successful posting.
- Maintain existing mobile layout and tutor-specific grades/offerings selection, not a generic form with missing controls.

### Core inter-role journey

Keep the tested workflow in `apps/web/tests/e2e/master-core-journey.spec.js`: Learner posts → Admin moderates → Tutor applies → Learner selects → private contact / funding → lessons → settlement → payout (actual supported stages only). Design should make transitions clearer, never remove one of the roles/steps.

## Acceptable functionality additions

Proposals are welcome when scoped: saved searches or better sorting, richer on-screen learning progress, accessibility improvements, keyboard shortcuts, responsive compare views, user-relevant onboarding, empty-state recovery, animation controls. **No new business behavior is considered implemented until its API/data source, permissions, error states and tests are defined.** Never fake rating, validation, KYC, price match, live map or financial settlement.

## Universal user-interface states for every interactive route

`idle` · `loading` · `empty` · `ready` · `pending-submit` · `validation-error` · `server-error` · `offline/unavailable` · `forbidden` · `confirmed-success` · `disabled`.

Only applicable states must render; if unavailable in a given backend mode, communicate honestly. Each implemented state should remain keyboard-readable and not be hidden behind animation. Gate reward/KYC/wallet icons on confirmation.

## Test gates

1. Baseline: `npm --prefix apps/web run build`, `npm --prefix apps/web test` and screenshots for current route families.
2. After EACH redesign slice: same build/unit + directly impacted Playwright E2E, in isolation from user demo data.
3. Schedule suite: `official-timetable-five-oclock.spec.js`, `timeline-five-oclock.spec.js`, `timeline-day-boundary.spec.js`, `post-class-modal-scroll.spec.js`, `schedule-readonly-and-overlap.spec.js`, `timetable-regressions.spec.js`.
4. Critical multi-role suite: `master-core-journey.spec.js`, `learner-tutor-interface.spec.js`, `admin-journey-qa.spec.js`, `auth-regressions.spec.js`.
5. Check every route in the frozen 54-route baseline remains reachable; respect role-based and redirect behavior; route presence alone is NOT functionality parity.
6. Verify responsive 320/390/768/1024/1440, keyboard/focus, reduced motion, contrast, web performance, scroll accessibility, no Console errors.
7. Functional parity sign-off requires **feature-by-feature UI walkthrough**, plus exact matching API payload and success/error handling where implementation supports it.

## Route inventory — captured directly from App.jsx

The following list enumerates **54 distinct non-wildcard URL patterns** in the current web Router. It includes aliases/redirects as URLs to keep working, not 54 unique screens. Do not silently remove any entry; an intentional route reorganization needs a working backward-compatible redirect and equivalent behavior.

| URL pattern | Role / scope |
|---|---|
| `/` | Public/Auth |
| `/admin/appeals` | Admin |
| `/admin/classes` | Admin |
| `/admin/dashboard` | Admin |
| `/admin/finance` | Admin |
| `/admin/identity` | Admin |
| `/admin/issues` | Admin |
| `/admin/locations` | Admin |
| `/admin/logs` | Admin |
| `/admin/reviews` | Admin |
| `/admin/settings` | Admin |
| `/admin/subjects` | Admin |
| `/admin/tutors` | Admin |
| `/admin/users` | Admin |
| `/appeals` | Shared |
| `/help` | Public/Auth |
| `/learner` | Public/Auth |
| `/learner/classes/:id` | Learner |
| `/learner/dashboard` | Learner |
| `/learner/map` | Learner |
| `/learner/my-classes` | Learner |
| `/learner/post-class` | Learner |
| `/learner/schedule` | Learner |
| `/learner/search` | Learner |
| `/learner/wallet` | Learner |
| `/login` | Public/Auth |
| `/messages` | Shared legacy redirect. Messaging is deferred to the later MVP with AI Core V2. |
| `/register` | Public/Auth |
| `/requests` | Learner |
| `/requests/:id` | Learner |
| `/requests/new` | Learner |
| `/reset-password` | Public/Auth |
| `/safety/trip` | Tutor |
| `/super-admin` | SuperAdmin |
| `/super-admin/logs` | SuperAdmin |
| `/super-admin/settings` | SuperAdmin |
| `/tutor` | Public/Auth |
| `/tutor/availability` | Tutor |
| `/tutor/classes` | Tutor |
| `/tutor/classes/:id` | Tutor |
| `/tutor/dashboard` | Tutor |
| `/tutor/find-students` | Tutor |
| `/tutor/income` | Tutor |
| `/tutor/lessons` | Tutor |
| `/tutor/map` | Tutor |
| `/tutor/post-class` | Tutor |
| `/tutor/profile` | Tutor |
| `/tutor/register` | Tutor |
| `/tutor/requests` | Tutor |
| `/tutor/requests/:id` | Tutor |
| `/tutor/schedule` | Tutor |
| `/tutor/timetable` | Tutor |
| `/tutor/wallet` | Tutor |
| `/tutors/:id` | Learner |

**Reminder:** preserve behavior inside every route, not just matching path strings. Historical source snapshots are for recoverability; clean visual change is allowed.
