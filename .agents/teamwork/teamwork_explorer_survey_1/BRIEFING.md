# BRIEFING — 2026-11-02T15:46:00Z

## Mission
Investigate Visual Identity, Semantic Color Tokens & CSS Architecture across roles (Public, Learner, Tutor, Admin, SuperAdmin) in apps/web for TutorNearMe vNext Web UI refinement.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, synthesizer
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_survey_1
- Original parent: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Milestone: Survey & Discovery

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Target specific files, do not dump entire repo
- Write only to working directory .agents/teamwork/teamwork_explorer_survey_1/
- No changes to source code or tests

## Current Parent
- Conversation ID: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Updated: 2026-11-02T15:46:00Z

## Investigation State
- **Explored paths**:
  - `apps/web/src/styles/tokens.css`, `global.css`, `reset.css`, `flows.css`
  - `apps/web/src/components/components.css`
  - `apps/web/src/features/public/public.css`, `help.css`, `HomePage.jsx`, `PublicPieces.jsx`
  - `apps/web/src/features/auth/auth.css`
  - `apps/web/src/features/learner/learner-stitch.css`, `learner-stitch-workspace.css`, `learner.css`, `search.css`, `wallet.css`, `TutorCard.jsx`
  - `apps/web/src/features/tutor/tutor-stitch.css`, `timetable.css`, `income.css`, `class-search.css`
  - `apps/web/src/features/admin/admin.css`, `AdminFinancePage.jsx`, etc.
  - `apps/web/src/features/super-admin/super-admin.css`
  - `apps/web/src/design-system/motion/motion-3d.css`, `MotionSystem.jsx`
  - `apps/web/src/design-system/TNMIcon.jsx`, `iconRegistry.js`
  - `apps/web/package.json`, unit test suite (375 tests passing), Vite build output (JS 1.29MB, CSS 476KB).
- **Key findings**:
  - Direct root-cause of legacy blue appearance: `--brand-primary: var(--indigo-600);` (#2563eb) in `tokens.css`.
  - Role fragmentation: Tutor Stitch overrides with `#3525cd`, Learner Stitch overrides with `#4338ca`, Public has 30+ hardcoded `#2563eb` instances, SuperAdmin is fully hardcoded in `#2563eb` / `#1d4ed8`.
  - Global CSS leakage: `main.jsx` imports 10 stylesheets globally; `MessagesPage.jsx` imports both Tutor and Learner stitch styles simultaneously.
  - Interactive3DCard animation conflict between Framer Motion and `motion-3d.css` (`!important` transform and float keyframes).
  - TutorCard "Hồ sơ minh họa" badge erroneously styled with `.tutor-card__verified` (`color: var(--color-success)`).
- **Unexplored areas**: None for survey focus 1. Ready for synthesis and handoff.

## Key Decisions Made
- Formulate a 5-layer semantic color architecture harmonizing Coral Bloom with deep obsidian structure, warm alabaster canvas, and distinct functional status tokens.

## Artifact Index
- DISPATCH.md — Original assignment record
- progress.md — Heartbeat and status
- handoff.md — Complete 5-component report
