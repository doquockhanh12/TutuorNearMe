# BRIEFING — 2026-11-02T21:36:00Z

## Mission
Investigate ScrollReveal and 3D motion in motion-3d.css & MotionSystem.jsx to eliminate blank card flashing on fast scroll, analyze setting default once: true, and removing 480ms blur filter transition.

## 🔒 My Identity
- Archetype: explorer
- Roles: investigator, synthesis
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2
- Original parent: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Milestone: M3_2 ScrollReveal 3D Motion

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Do NOT write, modify, or create source code files in apps/web
- Write only to working directory .agents/teamwork/teamwork_explorer_m3_2/

## Current Parent
- Conversation ID: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Updated: 2026-11-02T21:35:06Z

## Investigation State
- **Explored paths**:
  - `apps/web/src/design-system/motion/motion-3d.css`
  - `apps/web/src/design-system/motion/MotionSystem.jsx`
  - `apps/web/src/features/public/HomePage.jsx`
  - `apps/web/src/features/learner/LearnerSearch.jsx`
  - `apps/web/src/features/learner/TutorCard.jsx`
  - `apps/web/src/features/tutor/TutorWallet.jsx`
  - `apps/web/src/App.jsx`
  - `apps/web/tests/e2e/motion-3d-verification.spec.js`
  - Peer reports: `teamwork_explorer_m3_1/handoff.md`, `teamwork_explorer_m3_3/handoff.md`
- **Key findings**:
  - Blank card flashing on fast scroll has 4 distinct drivers:
    1. `ViewportMotionOrchestrator` observes all 22 selectors without `once: true`, continually re-setting `data-scroll-state="out-below"` (`opacity: 0.08`) on exit.
    2. Sibling stagger delays (`--stagger-idx * 35ms` up to 210ms) leave entering cards at `opacity: 0.08` long after entering the viewport.
    3. Double observation: Framer Motion `<ScrollReveal>` / `<StaggerGroup>` / `<Interactive3DCard>` and CSS `ViewportMotionOrchestrator` compete on the same nodes.
    4. 480ms blur filter transition legacy: blur transitions require software rasterization and GPU layer re-allocation, causing compositor pipeline stalls.
  - Fixes formulated: Default `once: true` on cards/items with unobserve; expand observer rootMargin to `180px 0px 140px 0px`; reset `transition-delay: 0s` on `inview`; allow explicit opt-in for reversible scroll on public showcase sections.
- **Unexplored areas**: None within M3_2 scope. Ready for report delivery.

## Key Decisions Made
- Clear demarcation between `once: true` cards/items and opt-in two-way scroll sections.
- Exclude elements with `.tnm-scroll-reveal`, `.tnm-stagger-group`, and `.teaching-timetable` from `ViewportMotionOrchestrator` to prevent double-observation.

## Artifact Index
- DISPATCH.md — Task instructions and dispatch log
- BRIEFING.md — Persistent state and working memory
- progress.md — Liveness heartbeat
- handoff.md — Final investigation report
