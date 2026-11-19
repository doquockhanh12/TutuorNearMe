# BRIEFING — 2026-11-02T15:49:00Z

## Mission
Survey and evaluate 3D Cards, Coral Bloom Integration & Layouts for TutorNearMe vNext Web UI refinement.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigation, synthesis
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_survey_2
- Original parent: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Milestone: Survey Phase 1

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Abide by AGENTS.md guardrails: preserve existing uncommitted work, do not scan entire repo, cite exact lines and paths.
- Write handoff.md in working directory and notify parent agent via send_message.

## Current Parent
- Conversation ID: 30f64620-88f1-4f59-b9cc-c88b3a3cd5c5
- Updated: 2026-11-02T15:47:49Z

## Investigation State
- **Explored paths**:
  - `apps/web/src/features/learner/TutorCard.jsx`
  - `apps/web/src/features/public/PublicPieces.jsx`
  - `apps/web/src/features/learner/learner.css`
  - `apps/web/src/features/learner/learner-stitch.css`
  - `apps/web/src/features/learner/LearnerMyClasses.jsx`
  - `apps/web/src/features/learner/LearnerDashboard.jsx`
  - `apps/web/src/features/tutor/TutorDashboard.jsx`
  - `apps/web/src/features/tutor/TutorClasses.jsx`
  - `apps/web/src/features/tutor/TutorClassSearch.jsx`
  - `apps/web/src/features/tutor/tutor-stitch.css`
  - `apps/web/src/features/tutor/class-search.css`
  - `apps/web/src/design-system/motion/MotionSystem.jsx`
  - `apps/web/src/design-system/motion/motion-3d.css`
  - `apps/web/src/design-system/TNMIcon.jsx`
  - `apps/web/src/design-system/iconAnimations.css`
  - `apps/web/src/design-system/iconRegistry.js`
  - `apps/web/src/design-system/iconRegistry.test.js`
  - `apps/web/src/features/public/public.css`
  - `apps/web/src/styles/global.css`
- **Key findings**:
  1. Competing animation owners: Framer Motion in `Interactive3DCard` vs CSS `transform: ... !important;` and `animation: tnm-card-hover-float` in `motion-3d.css`.
  2. Hover jitter: Lifting card 15-20px moves the card out from under the cursor at the edge, causing infinite mouseenter/mouseleave oscillation. Floating keyframe makes CTA button a moving target.
  3. "Hồ sơ minh họa" misleading badge: Styled with `.tutor-card__verified.coral-badge-3d` which hardcodes emerald green background (`#ecfdf5`), border, and `#065f46` text, giving users the visual illusion of a verified profile.
  4. TutorCard layout unbalance: A separate 88x88px `.tutor-card__illustration` box sits directly in the center of the card, breaking the hierarchy, competing with the avatar, and driving card height up to >500px.
  5. Coral Bloom 130 PNG integrity: 100% verified (4/4 tests pass). However, container clipping occurs (e.g. 68px icon placed in 32px box in `TutorDashboard.jsx`).
- **Unexplored areas**: None within the assigned survey scope.

## Key Decisions Made
- Fully documented 5 core investigation points.
- Formulated concrete remediation plan for Implementer agent.

## Artifact Index
- DISPATCH.md — record of incoming dispatch
- progress.md — live progress and heartbeat
- handoff.md — final structured 5-component report
