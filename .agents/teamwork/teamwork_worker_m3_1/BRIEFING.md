# BRIEFING — 2026-11-02T22:06:00Z

## Mission
Milestone 3: Motion System & Page Transitions. Implement coordinated page transitions with FrozenRouteOutlet, natural ScrollReveal with once:true, single transform ownership on timetable cards, data-dense workflow motion restraint, instant ledger tab switching in TutorWallet, and tiered reduced motion.

## 🔒 My Identity
- Archetype: teamwork_worker
- Roles: implementer, qa, specialist
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_1
- Original parent: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Milestone: Milestone 3

## 🔒 Key Constraints
- Exclusive file write ownership:
  - `apps/web/src/design-system/motion/MotionSystem.jsx`
  - `apps/web/src/design-system/motion/motion-3d.css`
  - `apps/web/src/features/tutor/timetable.css`
  - `apps/web/src/design-system/iconAnimations.css`
  - `apps/web/src/features/tutor/TutorWallet.jsx`
  - `apps/web/src/features/tutor/tutor-stitch.css`
  - `apps/web/src/features/learner/learner-classes.css`
- Do NOT modify files outside assigned scope.
- DO NOT CHEAT: Genuine implementations only, no dummy facades, real behavior.
- All 375 tests must pass, Vite build clean, E2E tests verified.

## Current Parent
- Conversation ID: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Updated: 2026-11-02T22:06:00Z

## Task Summary
- **What to build**:
  1. FrozenRouteOutlet + AnimatePresence page transitions with deferred scroll restoration, zero content flash, zero form resets.
  2. ScrollReveal natural 3D motion: once: true unobserve default, wider 200px/160px rootMargin, transition-delay: 0s on inview, refined ScrollReveal component.
  3. Motion restraint on data views: isExcludedFromMotion updated with actual JSX class names, timetable KPI cards CSS hover transform removed, continuous icon bobbing restrained in tables/ledgers, TutorWallet transaction ledger simplified for instant tab switching, tiered reduced motion in tutor-stitch.css and learner-classes.css.
- **Success criteria**:
  - `npm --prefix apps/web test` (all 375 tests pass) — PASS (9.26s)
  - `npm --prefix apps/web run build` (clean Vite build, 0 errors) — PASS (1.88s)
  - `official-timetable-five-oclock.spec.js` (all 4 tests pass) — PASS
  - `motion-3d-verification.spec.js` (MOTION-3D-01, 03, 04, 05 pass) — PASS

## Change Tracker
- **Files modified**:
  - `apps/web/src/design-system/motion/MotionSystem.jsx`: Added FrozenRouteOutlet, AnimatePresence wait, updated ScrollReveal isInView, updated isExcludedFromMotion & Interactive3DCard restraint check.
  - `apps/web/src/design-system/motion/motion-3d.css`: Neutralized CSS animation on .tnm-route-wrapper, cleared transition-delay on inview, updated Section 6 motion restraint selectors.
  - `apps/web/src/features/tutor/timetable.css`: Removed competing hover transform on .timetable-kpi-card:hover so Interactive3DCard owns transform.
  - `apps/web/src/design-system/iconAnimations.css`: Restrained continuous floating/bobbing icons in data-dense table/ledger/timetable workflows.
  - `apps/web/src/features/tutor/TutorWallet.jsx`: Replaced StaggerGroup/StaggerItem with standard ul/li in ledger for instant tab switches.
  - `apps/web/src/features/tutor/tutor-stitch.css`: Replaced blanket transition:none with tiered reduced motion.
  - `apps/web/src/features/learner/learner-classes.css`: Replaced blanket transition:none with tiered reduced motion.
- **Build status**: PASS (Vite 8 build in 1.88s)
- **Pending issues**: none

## Quality Status
- **Build/test result**: 375 unit tests pass (100%), clean build
- **Lint status**: clean
- **Tests added/modified**: Verified against official-timetable-five-oclock.spec.js, timetable-regressions.spec.js, income.spec.js, motion-3d-verification.spec.js

## Loaded Skills
- Source: d:\IE106_tutor_near_me_redesign\.agents\skills\page-transition-animation\SKILL.md
- Source: d:\IE106_tutor_near_me_redesign\.agents\skills\accessible-animation\SKILL.md
- Source: d:\IE106_tutor_near_me_redesign\.agents\skills\60fps-animation\SKILL.md

## Key Decisions Made
- Used FrozenRouteOutlet snapshot state to freeze exiting route React tree during AnimatePresence exit, preventing React Router context swap flash.
- Deferred window.scrollTo(0,0) to incoming route mount, preventing visual snap during exit phase.
- Cleared transition-delay to 0s on inview in motion-3d.css to make 3D card tilt and hover immediate.
- Simplified transaction history in TutorWallet to eliminate 200ms+ stagger delay when switching ledger filter tabs.
- Maintained strict write boundary: only modified files in assigned ownership.

## Artifact Index
- `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_1\handoff.md`
