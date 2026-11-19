# BRIEFING — 2026-11-02T21:27:00Z

## Mission
Investigate App.jsx and MotionSystem.jsx to formulate a clean, non-breaking page transition architecture without state flashes, scroll jumps, or resetting active form inputs.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigation, synthesis
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_1
- Original parent: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Milestone: M3_1 (Page Transitions Explorer)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Do NOT write, modify, or create source code files in apps/web
- Write only inside working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_1
- Provide concrete diff proposals and technical recommendations in handoff.md

## Current Parent
- Conversation ID: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Updated: 2026-11-02T21:15:34Z

## Investigation State
- **Explored paths**:
  - `apps/web/src/App.jsx`
  - `apps/web/src/main.jsx`
  - `apps/web/src/design-system/motion/MotionSystem.jsx`
  - `apps/web/src/design-system/motion/motion-3d.css`
  - `apps/web/tests/e2e/vnext-refinement.spec.js`
  - `apps/web/tests/e2e/motion-3d-verification.spec.js`
  - React Router v7 and Framer Motion dependency capabilities in `node_modules`
- **Key findings**:
  1. `AnimatedRouteLayout` in `MotionSystem.jsx` defines `exit={{ opacity: 0.88, y: -6 }}` on `<motion.div>`, but because it lacks an enclosing `<AnimatePresence>`, Framer Motion completely ignores the exit prop. Route changes swap immediately with an enter animation only.
  2. Simply wrapping `<AnimatePresence mode="wait">` around `<motion.div><Outlet /></motion.div>` introduces the "Router Out-of-Sync Content Flash" defect: React Router updates its context immediately on navigation, causing `<Outlet />` inside the exiting component to render the *incoming* page during its 220ms exit, resulting in a flash of the new page, exit, then entrance.
  3. The `FrozenRouteOutlet` pattern (`useState(outlet)` retention) solves this cleanly without any external packages or router rewrites.
  4. Instant scroll snapping during route exit is avoided by postponing `window.scrollTo({ top: 0, behavior: 'instant' })` until the incoming route's `FrozenRouteOutlet` mounts.
  5. By keying transitions strictly on `location.pathname` (and not `location.search` or `location.hash`), query parameter changes (e.g. search filters, tab switches on `/learner/search`) do NOT unmount the layout, preserving all form inputs, checkbox states, and focus.
  6. `motion-3d.css` already contains `::view-transition-old(root)` and `::view-transition-new(root)` CSS rules, but because the app uses `<BrowserRouter>` (not React Router v7's `RouterProvider`), native View Transitions API cannot execute without either a full router rewrite or manual click interception. Framer Motion with `FrozenRouteOutlet` provides 100% browser compatibility, zero risk, and drop-in integration.
- **Unexplored areas**: None. Full call chain and route hierarchy surveyed.

## Key Decisions Made
- Recommend Framer Motion `<AnimatePresence mode="wait" initial={false}>` + `<FrozenRouteOutlet outlet={outlet} />` as the primary implementation strategy.
- Provide full architectural comparison with native View Transitions API as an alternative.
- Formulate exact code diffs for `MotionSystem.jsx` and `motion-3d.css` ready for Worker M3.

## Artifact Index
- `DISPATCH.md` — Task dispatch and message log
- `BRIEFING.md` — Persistent situational awareness
- `progress.md` — Liveness heartbeat
- `handoff.md` — Comprehensive 5-component handoff report with concrete code diffs
