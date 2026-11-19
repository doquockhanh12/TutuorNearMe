# BRIEFING — 2026-11-02T22:38:00Z

## Mission
Analyze the route hierarchy in `apps/web/src/App.jsx` and motion integration (`AnimatedRouteLayout`, `FrozenRouteOutlet`, `Suspense`) in preparation for Milestone 4 (Frontend Performance & Code Splitting via `React.lazy()` and `Suspense` for role subtrees: Public, Learner, Tutor, Admin, SuperAdmin, Auth, Help) to guarantee zero layout flash or unmounting issues during code-split chunk loading.

## 🔒 My Identity
- Archetype: explorer
- Roles: route-architecture-explorer, performance-analyst
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_3
- Original parent: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Milestone: Milestone 3/Milestone 4 preparation

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Analyze route hierarchy in `apps/web/src/App.jsx`
- Target role subtrees: Public, Learner, Tutor, Admin, SuperAdmin, Auth, Help
- Analyze how `AnimatedRouteLayout`, `FrozenRouteOutlet`, and `Suspense` integrate without layout flashes or chunk loading delays
- Deliver report in `handoff.md`

## Current Parent
- Conversation ID: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Updated: not yet

## Investigation State
- **Explored paths**: `apps/web/src/App.jsx`, `apps/web/src/design-system/motion/MotionSystem.jsx`, `apps/web/tests/e2e/m3-page-transitions-challenger.spec.js`, `apps/web/package.json`, `apps/web/vite.config.js`, live Vite build and node test suite.
- **Key findings**:
  1. Monolithic bundle: 41 statically imported components in `App.jsx` produce 1,300.19 kB JS (345.96 kB gzip) and 484.60 kB CSS (81.02 kB gzip).
  2. 54 route baseline categorized into 7 role subtrees: Public (5), Auth (4), Learner (11), Tutor (14), Admin (13), SuperAdmin (4), Communication & Appeals (2), Wildcard (1).
  3. `Suspense` placement analysis: Placing `<Suspense>` inside `FrozenRouteOutlet` shields `AnimatePresence` and `AnimatedRouteLayout` from suspension aborts, keeping the 220ms exit and enter motion pipeline intact.
  4. Parallel Preload Architecture: `AnimatePresence mode="wait"` delays incoming mount by 220ms. Coupling route change with an immediate `preloadRoute(location.pathname)` fetch downloads chunks *during* the exit animation, achieving 0ms mount delay and zero layout flash.
  5. Fallback UX: Sleek semantic `.tnm-route-progress-bar` (2-3px brand coral gradient) with full-height canvas container prevents scroll jumps and micro-spinner thrashing.
  6. Projected savings: Initial JS drops ~75% to ~280-320 kB; initial CSS drops ~70% to ~120-140 kB.
- **Unexplored areas**: None remaining for this scope.

## Key Decisions Made
- Recommend placing `<Suspense>` directly inside `FrozenRouteOutlet` in `MotionSystem.jsx` wrapping `frozenOutlet`.
- Recommend implementing a lightweight intra-transition route preloader in `AnimatedRouteLayout` that triggers module dynamic import upon `location.pathname` change.
- Recommend grouping lazy imports by 7 role subtrees with `.then(m => ({ default: m.NamedExport }))` for multi-export files.
- Produce comprehensive handoff report in `handoff.md`.

## Artifact Index
- `handoff.md` — Final report to orchestrator
- `progress.md` — Liveness and step tracking
- `DISPATCH.md` — Received dispatch instructions
