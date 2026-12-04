# BRIEFING — 2026-11-03T02:22:00Z

## Mission
Investigate Milestone 4: Suspense Fallback UX, Layout Shift (CLS) Prevention, and Accessible Loading States for TutorNearMe vNext.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, synthesizer
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m4_2
- Original parent: 65398d59-8114-46be-ac48-1c77d5f31f41
- Milestone: Milestone 4 (Suspense Fallback UX, Layout Shift (CLS) Prevention, and Accessible Loading States)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Do NOT edit or write source code files. Investigation and recommendation only.
- Output path discipline: write only to .agents/teamwork/teamwork_explorer_m4_2/
- Follow CODEX guardrails in AGENTS.md

## Current Parent
- Conversation ID: 65398d59-8114-46be-ac48-1c77d5f31f41
- Updated: 2026-11-03T02:22:00Z

## Investigation State
- **Explored paths**:
  - `apps/web/src/App.jsx` (routes, static imports, lack of Suspense boundaries)
  - `apps/web/src/design-system/motion/MotionSystem.jsx` (`AnimatedRouteLayout`, `FrozenRouteOutlet`, `AnimatePresence`)
  - `apps/web/src/styles/tokens.css` (Warm Coral `--brand-primary`, Warm Alabaster `--surface-page`, `--surface-card`, `--brand-dark`)
  - `apps/web/src/styles/global.css` & `components/components.css` (reduced motion safety net, lack of skeleton/spinner styles)
  - `apps/web/src/components/` & `design-system/` (audit of existing loading components: 0 found)
  - `apps/web/tests/e2e/` (`m3-page-transitions-challenger.spec.js`, `income.spec.js`, `schedule-readonly-and-overlap.spec.js`)
- **Key findings**:
  - `App.jsx` currently imports all 40 route components statically; main JS bundle is 1.30 MB (346 KB gzip).
  - Placing `<Suspense>` above `AnimatedRouteLayout` destroys `AnimatePresence` exit animation and unmounts `FrozenRouteOutlet`, failing E2E exit transition tests.
  - The primary `<Suspense>` boundary MUST be placed inside `AnimatedRouteLayout` wrapping `<FrozenRouteOutlet outlet={outlet} />`.
  - A small spinner causes massive CLS (>0.65). An adaptive Page-Shell Skeleton matching role geometry eliminates CLS (0.00).
  - Zero existing spinner or skeleton components exist in `apps/web/src/components/`.
- **Unexplored areas**: None for M4_2 scope. Investigation complete.

## Key Decisions Made
- Recommended dual-layer Suspense: Inner boundary inside `AnimatedRouteLayout` wrapping `FrozenRouteOutlet`, plus outer safety boundary in `App.jsx`.
- Formulated adaptive 4-preset Page-Shell Skeleton (`RouteLoadingFallback.jsx`) with Warm Coral / Warm Alabaster tokens.
- Specified accessible attributes (`role="status"`, `aria-busy="true"`, `aria-live="polite"`, `<span className="sr-only">`) and static bone fallback under `prefers-reduced-motion: reduce`.

## Artifact Index
- DISPATCH.md — Incoming mission instructions
- BRIEFING.md — Situational awareness
- progress.md — Liveness heartbeat
- handoff.md — Final 5-component report for Worker
