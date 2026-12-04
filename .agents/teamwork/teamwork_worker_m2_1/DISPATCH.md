## 2026-11-02T17:32:10Z

You are Worker M2 for TutorNearMe vNext Web UI refinement.
Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m2_1

First, read `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`, `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`, `d:\IE106_tutor_near_me_redesign\.agents\teamwork\TEST_READY.md`, and especially the Survey 2 report: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_survey_2\handoff.md`.
Follow repo rules in AGENTS.md (protect uncommitted changes, do not touch backend or database).

DO NOT CHEAT. All implementations must be genuine. DO NOT hardcode test results, create dummy/facade implementations, or circumvent the intended task. A teamwork_auditor will independently verify your work. Integrity violations WILL be detected and your work WILL be rejected.

Your exclusive file write ownership:
- `apps/web/src/features/learner/TutorCard.jsx`
- `apps/web/src/features/learner/learner-stitch.css`
- `apps/web/src/features/learner/learner.css`
- `apps/web/src/features/tutor/TutorDashboard.jsx`
- `apps/web/src/features/tutor/tutor-stitch.css`
- `apps/web/src/features/learner/LearnerDashboard.jsx`
- `apps/web/src/design-system/motion/motion-3d.css`

Your task: Implement Milestone 2 (3D Cards & Coral Bloom Integration):
1. In `TutorCard.jsx`:
   - Demo Badge Neutrality:
     ```jsx
     <span className={`coral-badge-3d ${tutor.verified ? 'coral-badge-3d--verified' : 'coral-badge-3d--neutral'}`}>
       {Boolean(tutor.verified) ? (
         <TNMIcon name="certificate_verified" size={28} confirmed={true} decorative />
       ) : (
         <TNMIcon name="tutor_profile" size={28} decorative />
       )}
       {tutor.apiRecord ? 'Hồ sơ từ API' : 'Hồ sơ minh họa'}
     </span>
     ```
     Ensure "Hồ sơ minh họa" does NOT receive green verified styling.
   - Layout Rebalancing & Dead Space Removal:
     Remove the bloated standalone 88x88px `.tutor-card__illustration` box from between tutor identity and rating.
     Integrate the Coral Bloom subject icon (size 36–40px) as an accent badge in the header or next to subject tags.
     Clamp `.tutor-card__intro` to 2 lines (`-webkit-line-clamp: 2`).
     Ensure uniform ~390px card height across the 3-column discovery grid.
2. In `motion-3d.css`:
   - Lines 104-116: Remove `!important` from `transform`.
   - Remove `animation: tnm-card-hover-float 2.6s ease-in-out infinite alternate;` on hover. Cards must lift stably without continuous bobbing oscillation or hover jitter.
   - Designate Framer Motion (`Interactive3DCard`) as the sole owner of 3D tilt and spring transforms.
3. In `TutorDashboard.jsx` & `tutor-stitch.css`:
   - Update `.tutor-stitch-kpi-card__icon` container in `tutor-stitch.css` from 32px to 56px x 56px with proper pedestal styling, and render `<TNMIcon size={44}>` in `TutorDashboard.jsx` so icons are not clipped.
   - Standardize KPI card bottom slots with `min-height: 38px` so baselines align across the row.
4. Verify by running:
   - `npm --prefix apps/web test` (ensure all 375 tests pass)
   - `npm --prefix apps/web run build` (ensure clean build)
   - `cd apps/web; npx playwright test tests/e2e/vnext-refinement.spec.js -g "BADGE|HOVER|CORAL"` (ensure BADGE-01, HOVER-01, CORAL-01, CORAL-02 all pass)
5. Document all edits and verification outputs in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m2_1\handoff.md`.
6. Send a message to orchestrator when complete.
