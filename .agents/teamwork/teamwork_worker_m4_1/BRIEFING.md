# BRIEFING — 2026-11-03T02:26:00Z

## Mission
Implement Milestone 4: Frontend Performance, Route-Level Code Splitting, Suspense Fallbacks, and Asset Optimization for TutorNearMe vNext.

## 🔒 My Identity
- Archetype: worker
- Roles: implementer, qa, specialist
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m4_1
- Original parent: 65398d59-8114-46be-ac48-1c77d5f31f41
- Milestone: M4

## 🔒 Key Constraints
- Strict adherence to integrity mandate: no fake/dummy implementations, real code only.
- Strict file ownership boundaries:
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
- Keep unit tests (375/375) and targeted Playwright e2e tests passing without regression.
- Ensure route-level code splitting drops entry JS bundle to ~300-350 kB.
- Guarantee CLS = 0.00 and full a11y (reduced motion support).

## Current Parent
- Conversation ID: 65398d59-8114-46be-ac48-1c77d5f31f41
- Updated: not yet

## Task Summary
- **What to build**: Route-level code splitting in App.jsx with React.lazy; Suspense fallbacks in MotionSystem.jsx with LoadingSpinner and RouteLoadingFallback; delete duplicate font files and orphan CSS files; cleanup legacy colors in index.html, components.css, and feature css.
- **Success criteria**: Vite build succeeds with split chunks; unit tests pass (375/375); e2e tests pass; no visual or layout regression; CLS = 0.00.
- **Interface contracts**: Master Project Specification and Explorer Handoffs.

## Change Tracker
- **Files modified**: None yet
- **Build status**: Untested
- **Pending issues**: None

## Quality Status
- **Build/test result**: Pending
- **Lint status**: Clean
- **Tests added/modified**: TBD

## Loaded Skills
- None loaded yet

## Key Decisions Made
- Proceeding with the architectural blueprint vetted by M4 Explorers.

## Artifact Index
- `DISPATCH.md` — assignment from orchestrator
- `BRIEFING.md` — persistent memory index
- `progress.md` — heartbeat and progress tracking
- `handoff.md` — final completion report
