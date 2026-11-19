# BRIEFING — 2026-11-02T22:42:00Z

## Mission
Analyze race condition in AuthNavigation.jsx and App.jsx where ProtectedRoute and TutorRegisterRedirect re-render during 220ms AnimatePresence exit animation stripping ?redirect= parameter, and formulate the exact non-breaking guard fix.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, synthesizer
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1
- Original parent: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Milestone: M3_2_1

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Analyze race condition in AuthNavigation.jsx & App.jsx during 220ms exit animation
- Propose exact, non-breaking guard fix for income.spec.js test 4 and auth-regressions.spec.js AUTH-001
- Deliver handoff report and proposed diff in handoff.md

## Current Parent
- Conversation ID: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Updated: not yet

## Investigation State
- **Explored paths**:
  * `apps/web/src/features/auth/AuthNavigation.jsx`
  * `apps/web/src/features/auth/authUtils.js`
  * `apps/web/src/App.jsx`
  * `apps/web/src/design-system/motion/MotionSystem.jsx`
  * `apps/web/tests/e2e/income.spec.js`
  * `apps/web/tests/e2e/auth-regressions.spec.js`
- **Key findings**:
  1. `<AnimatePresence mode="wait">` retains the outgoing route for 220ms in `<FrozenRouteOutlet>`.
  2. `<ProtectedRoute>` calls `useLocation()`, subscribing to `LocationContext`.
  3. When React Router navigates to `/login?redirect=...`, `LocationContext` triggers a re-render of `<ProtectedRoute>` inside the exiting tree.
  4. In that re-render, `target = location.pathname + location.search` is `/login?redirect=...`. `safeRedirect` rejects it, returning `null`. `authPath` strips the query parameter to `/login`.
  5. `<ProtectedRoute>` returns `<Navigate to="/login" replace state={{ from: target }} />`, causing React Router to replace the URL with `/login` and triggering an infinite update cycle (`Maximum update depth exceeded`).
  6. Guarding `<ProtectedRoute>` with `if (location.pathname.startsWith('/login') || location.pathname.startsWith('/register')) return null;` completely eliminates the secondary navigation, preserving the query and preventing console errors.
- **Unexplored areas**: None; full call chain and reproduction trace verified.

## Key Decisions Made
- Confirmed unmount guard pattern in `AuthNavigation.jsx` and `App.jsx` (`TutorRegisterRedirect`) as the optimal, non-breaking solution.
- Formulated clean patch in `auth_redirect_guard.patch` and reference implementation in `proposed_AuthNavigation.jsx`.

## Artifact Index
- `auth_redirect_guard.patch` — Unified diff patch for `AuthNavigation.jsx` and `App.jsx`
- `proposed_AuthNavigation.jsx` — Complete reference component for `AuthNavigation.jsx`
- `handoff.md` — 5-component handoff report
