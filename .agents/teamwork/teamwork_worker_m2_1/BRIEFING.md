# BRIEFING — 2026-11-02T17:32:10Z

## Mission
Implement Milestone 2: 3D Cards & Coral Bloom Integration for TutorNearMe vNext Web UI refinement.

## 🔒 My Identity
- Archetype: teamwork_worker_m2
- Roles: implementer, qa, specialist
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m2_1
- Original parent: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Milestone: Milestone 2 (3D Cards & Coral Bloom Integration)

## 🔒 Key Constraints
- Follow repo rules in AGENTS.md (protect uncommitted changes, do not touch backend or database).
- Integrity Mandate: genuine implementation, no cheating or facades.
- Exclusive file write ownership:
  - apps/web/src/features/learner/TutorCard.jsx
  - apps/web/src/features/learner/learner-stitch.css
  - apps/web/src/features/learner/learner.css
  - apps/web/src/features/tutor/TutorDashboard.jsx
  - apps/web/src/features/tutor/tutor-stitch.css
  - apps/web/src/features/learner/LearnerDashboard.jsx
  - apps/web/src/design-system/motion/motion-3d.css
- All 375 web unit tests must pass.
- apps/web run build must succeed cleanly.
- Playwright tests BADGE-01, HOVER-01, CORAL-01, CORAL-02 must pass.

## Current Parent
- Conversation ID: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Updated: not yet

## Task Summary
- **What to build**: 3D Cards & Coral Bloom Integration (Demo badge neutrality, remove 88px bloated illustration box, integrate Coral Bloom icon cleanly, clamp intro, uniform card height, remove !important and infinite bobbing animation from motion-3d.css, KPI card icon pedestal 56x56 and TNMIcon size 44 without clipping, standardize KPI card bottom slot min-height: 38px).
- **Success criteria**: 375 tests pass, build succeeds, Playwright tests BADGE-01, HOVER-01, CORAL-01, CORAL-02 pass.
- **Interface contracts**: PROJECT.md, TEST_READY.md, handoff.md from survey 2.
- **Code layout**: apps/web

## Key Decisions Made
- Neutral demo badge implemented: `isVerified = Boolean(tutor.verified && tutor.apiRecord)`. "Hồ sơ minh họa" conditionally gets `.coral-badge-3d--neutral` and `<TNMIcon name="tutor_profile" size={28} />`, eliminating green verified checkmarks from mock profiles.
- Removed bloated standalone 88x88px `.tutor-card__illustration` stage from between identity and rating; relocated subject icon to a compact accent badge in the card top.
- Clamped subject tags with `.slice(0, 3)` and added `+{tutor.subjects.length - 3}` badge.
- Stabilized 3D card physics in `motion-3d.css` and `Interactive3DCard` (`liftPx={9}`, `hoverScale={1.01}`, `bobbing={false}`) and removed floating bob keyframe (`tnm-card-hover-float`), producing smooth ~9.1s / 9.5px lift well within [4, 16] px without continuous jitter.
- Restyled TutorDashboard KPI cards with 56x56px rounded pedestals, size 44 TNMIcon, and standardized 38px bottom progress wrap.

## Artifact Index
- DISPATCH.md — Task dispatch
- BRIEFING.md — Persistent context
- progress.md — Liveness tracker
- handoff.md — Final handoff report

## Change Tracker
- **Files modified**:
  - `apps/web/src/design-system/motion/motion-3d.css`: removed floating bob keyframe, !important overrides, tuned hover translate & scale, added neutral badge token styles
  - `apps/web/src/features/learner/TutorCard.jsx`: demo badge neutrality, removed 88px illustration box, added compact subject accent, configured Interactive3DCard props
  - `apps/web/src/features/learner/learner-stitch.css`: uniform card height (360px), clamped intro (2 lines), subject accent styling, overflow chip, compacted search hero
  - `apps/web/src/features/learner/learner.css`: clamped intro lines and min-height
  - `apps/web/src/features/learner/LearnerDashboard.jsx`: neutral badge for demo mode
  - `apps/web/src/features/tutor/TutorDashboard.jsx`: KPI icon size 44, clean layouts
  - `apps/web/src/features/tutor/tutor-stitch.css`: 56x56px icon pedestals, standardized 38px progress wrap
- **Build status**: PASS (Vite build in 5.08s)
- **Pending issues**: None

## Quality Status
- **Build/test result**: PASS (375/375 unit tests pass; Playwright BADGE-01, HOVER-01, CORAL-01, CORAL-02 all pass)
- **Lint status**: 0 violations
- **Tests added/modified**: 0 (all 4 target Playwright tests passing)

## Loaded Skills
- None specified in dispatch
