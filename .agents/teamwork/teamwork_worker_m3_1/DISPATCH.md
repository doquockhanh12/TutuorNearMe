# Dispatch Task: Worker M3_1 — Milestone 3 Implementation: Motion System & Page Transitions

## Mission
Implement the synthesized recommendations from Explorers M3_1, M3_2, and M3_3 for Milestone 3 (Motion System & Page Transitions):
1. **Page Transitions**: Implement `<AnimatePresence mode="wait" initial={false}>` with the `FrozenRouteOutlet` pattern in `apps/web/src/design-system/motion/MotionSystem.jsx`. Prevent content flashes, scroll snaps, and form resets. Neutralize redundant CSS wrapper animation in `motion-3d.css`.
2. **ScrollReveal Natural 3D Motion**: In `MotionSystem.jsx` and `motion-3d.css`, enforce `once: true` by default in `ViewportMotionOrchestrator` (`unobserve(target)` upon reveal unless `data-scroll-reversible="true"`), expand `rootMargin` to `200px 0px 160px 0px`, and set `transition-delay: 0s !important` on `inview`. Refine `<ScrollReveal>` component to clean `isInView` logic.
3. **Data-Dense Workflows Motion Restraint**:
   - Update `isExcludedFromMotion` in `MotionSystem.jsx` and section 6 in `motion-3d.css` to match actual JSX selectors (`.teaching-timetable`, `.tutor-wallet-stitch`, `.weekly-timeline-scroll`, `.wallet-ledger-section`, `.admin-table-section`, `.identity-review`, `.finance-disputes-panel`, etc.).
   - In `apps/web/src/features/tutor/timetable.css`, remove the competing CSS `:hover` `transform` on `.timetable-kpi-card:hover` so `<Interactive3DCard>` has sole transform ownership.
   - In `apps/web/src/design-system/iconAnimations.css`, restrain continuous floating/bobbing loops in data-dense table/ledger contexts.
   - In `apps/web/src/features/tutor/TutorWallet.jsx`, simplify ledger rows by removing unnecessary `StaggerGroup`/`StaggerItem` so tab switching is instant.
   - In `tutor-stitch.css` and `learner-classes.css`, replace over-aggressive `* { transition: none !important; }` with tiered reduced motion.

## File Ownership
Worker M3_1 has exclusive write ownership of:
- `apps/web/src/design-system/motion/MotionSystem.jsx`
- `apps/web/src/design-system/motion/motion-3d.css`
- `apps/web/src/features/tutor/timetable.css`
- `apps/web/src/design-system/iconAnimations.css`
- `apps/web/src/features/tutor/TutorWallet.jsx`
- `apps/web/src/features/tutor/tutor-stitch.css`
- `apps/web/src/features/learner/learner-classes.css`

## Mandatory Reference Documents
- Master Specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Original User Request: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`
- Explorer M3_1 Report: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_1\handoff.md`
- Explorer M3_2 Report: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2\handoff.md`
- Explorer M3_3 Report: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_3\handoff.md`

## Verification Requirements
You MUST run and verify:
1. Build: `npm --prefix apps/web run build` (clean Vite build, zero errors).
2. Unit Tests: `npm --prefix apps/web test` (all 375 tests must pass).
3. Motion & Timetable E2E Tests:
   `npm --prefix apps/web run test:e2e -- motion-3d-verification.spec.js`
   `npm --prefix apps/web run test:e2e -- timetable-regressions.spec.js`
   `npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js`
   `npm --prefix apps/web run test:e2e -- income.spec.js`
4. Document all results and commands in your `handoff.md`.

## Mandatory Integrity Warning
DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.


## 2026-11-02T21:37:45Z
You are Worker M3_1 ("Motion & Transitions Worker").
Your working directory is: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_1
Your detailed task assignment and instructions are located in:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_1\DISPATCH.md

MANDATORY: Read the original user request before starting:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md
Also read the master project specification:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md
Also read the detailed Explorer handoffs:
- Explorer M3_1: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_1\handoff.md
- Explorer M3_2: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2\handoff.md
- Explorer M3_3: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_3\handoff.md

Your exclusive file write ownership:
- apps/web/src/design-system/motion/MotionSystem.jsx
- apps/web/src/design-system/motion/motion-3d.css
- apps/web/src/features/tutor/timetable.css
- apps/web/src/design-system/iconAnimations.css
- apps/web/src/features/tutor/TutorWallet.jsx
- apps/web/src/features/tutor/tutor-stitch.css
- apps/web/src/features/learner/learner-classes.css
