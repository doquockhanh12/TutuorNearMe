# BRIEFING — 2026-11-03T02:21:30Z

## Mission
Investigate Milestone 4: Frontend Performance & Route-Level Code Splitting for TutorNearMe vNext across all 54 routes.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, architect, synthesizer
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_1
- Original parent: 65398d59-8114-46be-ac48-1c77d5f31f41
- Milestone: Milestone 4 (Frontend Performance & Code Splitting)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement or edit source code files.
- Protect all uncommitted changes; no git clean/reset.
- Guard auth, ownership, RBAC, RLS, privacy, protected routes, and 54-route functional parity.
- Analyze Suspense boundaries, AnimatePresence / AnimatedRouteLayout interactions, and lazy route chunking.

## Current Parent
- Conversation ID: 65398d59-8114-46be-ac48-1c77d5f31f41
- Updated: 2026-11-03T02:13:49Z

## Investigation State
- **Explored paths**:
  * `apps/web/src/App.jsx` (lines 1-131)
  * `apps/web/src/main.jsx` (lines 1-36)
  * `apps/web/src/design-system/motion/MotionSystem.jsx` (lines 1-624)
  * `apps/web/src/features/auth/AuthNavigation.jsx` (lines 1-36)
  * `apps/web/src/features/learner/LearnerPages.jsx` & `features/tutor/TutorPages.jsx` (named exports)
  * `docs/design/WEB_REDESIGN_ROUTE_BASELINE.json` (52 routes baseline)
  * `apps/web/vite.config.js` and `apps/web/package.json`
- **Key findings**:
  * Current main bundle `index-m01-76tz.js` is 1,300.46 kB (gzip 346.09 kB) due to static imports of 35+ components.
  * Splitting all 35+ page components across 7 role subtrees via `React.lazy()` will drop entry bundle by >70% (~320-380 kB).
  * `<Suspense fallback={<RouteLoadingFallback />}>` must be placed INSIDE `motion.div` in `AnimatedRouteLayout` (wrapping `<FrozenRouteOutlet />`) so `AnimatePresence mode="wait"` exit animations complete without interruption or layout snapping.
  * Named exports in `LearnerPages.jsx` (`MyRequests`, `NewRequest`, `RequestDetail`) and `TutorPages.jsx` (`TutorProfile`, `TutorRequests`, `TutorRequestDetail`) require `.then(m => ({ default: m.ExportName }))`.
  * Auth navigation guards (`<ProtectedRoute>` and `<TutorRegisterRedirect>`) are 100% safe with `React.lazy()`: unauthenticated users redirect without mounting children, avoiding suspension and preserving query params.
  * `ViewportMotionOrchestrator` uses `MutationObserver(scanDOM)` on `document.body`, automatically binding 3D cards and scroll reveal when lazy chunks mount.
- **Unexplored areas**: None; all focus areas fully investigated.

## Key Decisions Made
- Recommended placing `<Suspense>` inside `AnimatedRouteLayout` around `FrozenRouteOutlet` and `Outlet`.
- Designed `RouteLoadingFallback` using Warm Coral token styling and accessible `role="status"` with `prefers-reduced-motion` awareness.
- Formulated complete implementation blueprint with exact file ownership and code snippets.

## Artifact Index
- DISPATCH.md — incoming dispatch instructions
- BRIEFING.md — persistent situational awareness
- progress.md — liveness heartbeat
- handoff.md — final comprehensive handoff report
