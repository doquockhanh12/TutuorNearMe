## 2026-11-03T02:25:39Z
You are Worker M4_1 (`teamwork_worker_m4_1`).

## Mission
Implement Milestone 4: Frontend Performance, Route-Level Code Splitting, Suspense Fallbacks, and Asset Optimization for TutorNearMe vNext.

## Mandatory Integrity Warning
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

## Mandatory Reading (Read FIRST)
- Original Request Record: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`
- Master Project Specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Explorer M4_1 Handoff (Code-Splitting Architecture & App.jsx snippets): `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_1\handoff.md`
- Explorer M4_2 Handoff (Suspense Fallback UX, Skeletons, CLS=0.00 & a11y): `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_2\handoff.md`
- Explorer M4_3 Handoff (Bundle Metrics, Font Duplication & CSS Pruning): `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_3\handoff.md`

## Your Working Directory
`d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m4_1`
Write your final handoff report to: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m4_1\handoff.md`.

## Exclusive File Ownership
You have exclusive write ownership for:
- `apps/web/src/App.jsx`
- `apps/web/src/design-system/motion/MotionSystem.jsx`
- `apps/web/src/components/RouteLoadingFallback.jsx` (new)
- `apps/web/src/components/LoadingSpinner.jsx` (new)
- `apps/web/src/components/RouteLoadingFallback.css` (new)
- `apps/web/src/styles/tokens.css`
- `apps/web/src/features/tutor/tutor-fonts.css`
- `apps/web/src/features/tutor/fonts/` (remove duplicate TTFs)
- `apps/web/src/features/tutor/dashboard-reference.css` (remove orphan)
- `apps/web/src/features/learner/marketplace.css` (remove orphan)
- `apps/web/index.html`
- `apps/web/src/components/components.css`
- `apps/web/src/features/chat/chat.css`
- `apps/web/src/features/auth/auth.css`
- `apps/web/src/features/public/public.css`
- `apps/web/src/features/public/help.css`
- `apps/web/src/features/appeals/appeals.css`

## Step-by-Step Implementation Instructions

### Step 1: Create Fallback & Spinner Components
1. Create `apps/web/src/components/LoadingSpinner.jsx`:
   - Accessible SVG spinner styled with Warm Coral Bloom (`--brand-primary`).
   - Supports `size` ("sm", "md", "lg") and `label`.
   - `role="status"`, `aria-busy="true"`, `aria-live="polite"`.
   - Under `prefers-reduced-motion: reduce`, displays a steady gentle indicator or static glyph instead of continuous spinning.
2. Create `apps/web/src/components/RouteLoadingFallback.jsx` and `RouteLoadingFallback.css`:
   - Inspect `useLocation().pathname` to provide adaptive skeleton layout for `learner`, `tutor`, `admin`, and `public/auth`.
   - Minimum height `80vh` to reserve spatial geometry and guarantee CLS = 0.00.
   - Skeletons use `--surface-card`, `--border-card`, `--surface-pill-neutral`.
   - Includes `<LoadingSpinner />` and accessible hidden text `<span className="sr-only">Đang tải trang...</span>`.
   - Skeletons must respect `prefers-reduced-motion: reduce` (no shimmer animation).

### Step 2: Integrate Suspense in `MotionSystem.jsx`
- In `apps/web/src/design-system/motion/MotionSystem.jsx`:
  - Import `RouteLoadingFallback` from `../../components/RouteLoadingFallback.jsx`.
  - In `AnimatedRouteLayout`:
    * Wrap `<FrozenRouteOutlet outlet={outlet} />` inside `<Suspense fallback={<RouteLoadingFallback />}>`.
    * For `prefersReduced`: wrap `<Outlet />` inside `<Suspense fallback={<RouteLoadingFallback />}>`.
  - This ensures `AnimatePresence mode="wait"` exit animations complete without interruption or premature unmounting.

### Step 3: Implement Route-Level Code Splitting in `App.jsx`
- In `apps/web/src/App.jsx`:
  - Convert the 35+ page imports to `React.lazy()` dynamic imports:
    * Public: `HomePage`, `LearnerLanding`, `TutorLanding`, `HelpCenterPage`.
    * Learner: `LearnerSearch`, `LearnerDashboard`, `LearnerPostClass`, `LearnerMyClasses`, `LearnerClassDetail`, `TutorProfilePage`, `LearnerWallet`, `LearnerSchedule`.
    * Named learner exports:
      `const MyRequests = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.MyRequests })));`
      `const NewRequest = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.NewRequest })));`
      `const RequestDetail = React.lazy(() => import('./features/learner/LearnerPages.jsx').then(m => ({ default: m.RequestDetail })));`
    * Tutor: `TutorDashboard`, `TutorPostClass`, `TutorClassSearch`, `TutorClasses`, `TutorClassDetail`, `TutorTimetable`, `TutorWallet`, `TutorTripPage`.
    * Named tutor exports:
      `const TutorProfile = React.lazy(() => import('./features/tutor/TutorPages.jsx').then(m => ({ default: m.TutorProfile })));`
      `const TutorRequests = React.lazy(() => import('./features/tutor/TutorPages.jsx').then(m => ({ default: m.TutorRequests })));`
      `const TutorRequestDetail = React.lazy(() => import('./features/tutor/TutorPages.jsx').then(m => ({ default: m.TutorRequestDetail })));`
    * Admin: `AdminDashboard`, `AdminTutorsPage`, `AdminUsersPage`, `AdminReviewsPage`, `AdminIssuesPage`, `AdminAppealsPage`, `AdminClassesPage`, `AdminFinancePage`, `AdminSubjectsPage`, `AdminSettingsPage`, `AdminLogsPage`, `AdminApiWorkspace`.
    * SuperAdmin: `SuperAdminDashboard`.
    * Appeals: `UserAppealsPage`.
    * Auth: `LoginPage`, `ResetPasswordPage`, `RegistrationPage`.
    * Chat: `MessagesPage`.
  - Keep layout, auth context, and shell wrappers static: `useDemoAuth`, `ProtectedRoute`, `TutorRegisterRedirect`, `AnimatedRouteLayout`, `FloatingChatWidget`.
  - Add an outer `<Suspense fallback={<RouteLoadingFallback />}>` around `<Routes>` as a fallback safety boundary.

### Step 3: Font Asset Consolidation & Pruning
- Point `apps/web/src/features/tutor/tutor-fonts.css` `@font-face` definitions to `/fonts/plus-jakarta-sans*.ttf` in `public/` (matching `learner-stitch.css`).
- Remove the 4 duplicate TTF files from `apps/web/src/features/tutor/fonts/` (`jakarta-0.ttf`, `jakarta-1.ttf`, `jakarta-2.ttf`, `jakarta-3.ttf`).
- Remove orphan unreferenced stylesheets:
  - `apps/web/src/features/tutor/dashboard-reference.css`
  - `apps/web/src/features/learner/marketplace.css`

### Step 5: CSS Cleanup & Legacy Color Pruning
- In `apps/web/index.html`: Update `<meta name="theme-color" content="#1346a0" />` to `#d83d2e` (Warm Coral).
- In `components.css`: Replace residual `#2563eb` and `rgba(37, 99, 235, ...)` with `--brand-primary` and `--brand-primary-glow`.
- In `chat.css`, `auth.css`, `public.css`, `help.css`, `appeals.css`: Replace residual hardcoded blue gradient/shadow declarations with semantic tokens (`--brand-primary`, `--brand-dark`, `--brand-primary-glow`).

### Step 6: Build & Test Verification
Run and document exact results for:
1. `npm --prefix apps/web test` (must pass 375/375).
2. `npm --prefix apps/web run build` (must pass, check chunk sizes: entry JS bundle dropped to ~300-350 kB, CSS bundle size, duplicate font elimination).
3. `npm --prefix apps/web run test:e2e -- income.spec.js --trace off`
4. `npm --prefix apps/web run test:e2e -- schedule-readonly-and-overlap.spec.js --trace off`
5. `npm --prefix apps/web run test:e2e -- auth-regressions.spec.js -g "AUTH-001" --trace off`
