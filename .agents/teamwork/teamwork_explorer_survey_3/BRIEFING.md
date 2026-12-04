# BRIEFING — 2026-11-02T15:48:00Z

## Mission
Survey Explorer 3: Investigate Motion, Page Transitions, Animation Conflicts & Frontend Performance in apps/web.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, synthesis
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_survey_3
- Original parent: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Milestone: vNext Web UI Refinement Survey

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Follow repo rules in AGENTS.md (read-only, target specific files, don't dump entire repo)
- Write only to your folder; read any folder

## Current Parent
- Conversation ID: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Updated: 2026-11-02T15:47:54Z

## Investigation State
- **Explored paths**:
  - `apps/web/src/App.jsx`, `apps/web/src/main.jsx`, `apps/web/package.json`, `apps/web/vite.config.js`
  - `apps/web/src/design-system/motion/MotionSystem.jsx` and `motion-3d.css`
  - `apps/web/src/design-system/TNMIcon.jsx` and `iconAnimations.css`
  - CSS files across learner, tutor, admin, super-admin, styles
  - Full production build output (`vite build`) and test suite (`node --test`)
- **Key findings**:
  - Identified 3-way animation collision: Framer Motion springs (`Interactive3DCard`), Vanilla DOM orchestrator (`ViewportMotionOrchestrator`), and CSS `transform: ... !important` + `@keyframes tnm-card-hover-float` / `bob`.
  - Identified route transition flaws: no exit transition, layout thrashing via `void node.offsetWidth` in `ViewportMotionOrchestrator`. Recommended View Transitions API.
  - Identified scroll reveal performance bottlenecks: >100 `<ScrollReveal>` instances with unconstrained `useInView(once=false)` triggering state updates, plus double observation with CSS `IntersectionObserver`, heavy 480ms blur filters, and up to 390ms stagger delays causing blank flickers on fast scroll.
  - Production build analysis: 1,293.21 kB JS (due to monolithic static route imports in `App.jsx`), 476.62 kB CSS (due to all 41 CSS files loaded globally), 226.25 kB demoDomain, and 253.44 kB uncompressed TTF Plus Jakarta Sans fonts.
  - `prefers-reduced-motion` conformance verified in 17 CSS files and `MotionSystem.jsx`.
- **Unexplored areas**: None, all 5 focal areas surveyed.

## Key Decisions Made
- Confirmed single animation owner specification: Framer Motion owns `transform` on `Interactive3DCard`; CSS owns `box-shadow`, `border-color`, glare; non-motion cards use CSS hover.
- Outlined route-level lazy loading strategy (`React.lazy` + `Suspense`) to drop JS from 1.29 MB to ~300 KB and split CSS.
- Outlined View Transitions pattern to avoid zombie forms and focus loss.

## Artifact Index
- DISPATCH.md — Dispatch log
- BRIEFING.md — Persistent situational awareness
- progress.md — Liveness heartbeat
- handoff.md — Final 5-component handoff report
