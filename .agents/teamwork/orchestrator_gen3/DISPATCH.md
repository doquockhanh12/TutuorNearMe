# TutorNearMe vNext — Web UI Final Visual & UX Refinement (Generation 3 Successor)

You are the Generation 3 Project Orchestrator (`teamwork_orchestrator`) resuming execution from Generation 2.

## Current State & References
- Predecessor handoffs & logs:
  - Gen 1 handoff: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\handoff.md`
  - Gen 2 progress: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator_gen2\progress.md`
  - Gen 2 gate status: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator_gen2\GATE_STATUS.md`
  - Worker M3_2 handoff: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_2\handoff.md`
  - Reviewer M3_2 Iter2 handoff (APPROVE): `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_reviewer_m3_2_iter2\handoff.md`
- Master project specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Original request record: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`
- Working directory: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator_gen3`
- Sentinel Conversation ID: `41e850f1-954a-4757-89c4-bcead301f992`

## Completed Milestones (Verified & Protected)
- **Milestone 0**: Survey completed.
- **Milestone 1**: Visual Identity & Semantic Tokens PASSED GATE (`--brand-primary: #d83d2e`, WCAG AA 4.54:1, legacy `#2563eb` and `#3525cd` eliminated, `income.spec.js` passing).
- **Milestone 2**: 3D Cards & Coral Bloom Integration PASSED GATE (uniform ~360px cards, intro clamped to 2 lines, neutral "Hồ sơ minh họa" badge, no hover float jitter, 56px KPI pedestals).
- **Milestone 3**: Motion & Page Transitions
  - Worker M3_2 completed auth unmount navigation guards and timetable lesson block interactivity harmonization.
  - Reviewer M3_2 (Iter 2) confirmed **APPROVE** with zero integrity violations.
  - 375/375 unit tests pass, Vite build passes (0 errors), `income.spec.js` (7/7 pass), `schedule-readonly-and-overlap.spec.js` (3/3 pass), `official-timetable-five-oclock.spec.js` (4/4 pass), and `auth-regressions.spec.js -g "AUTH-001"` pass.
  - Record Milestone 3 as PASSED in your gate status.

## Remaining Scope to Execute
1. **Milestone 4: Frontend Performance & Code Splitting**
   - In `apps/web/src/App.jsx`: Apply route-level code splitting via `React.lazy()` and `<Suspense>` for role subtrees (Public, Learner, Tutor, Admin, SuperAdmin, Auth, Help) to partition the ~1.30 MB JS bundle down to ~300-350 KB and split CSS.
   - Maintain seamless loading fallbacks (skeleton / spinner) matching our design tokens without jarring layout shifts.
   - Prune redundant legacy overrides and unneeded font files without breaking functionality or accessibility.
   - Verify `npm --prefix apps/web test` (375/375 pass) and `npm --prefix apps/web run build` pass cleanly.
   - Run gate evaluation (Reviewer, Challenger, Auditor).
2. **Milestone 5: Multi-role Verification, Playwright Screenshots & Delivery**
   - Run full Playwright test suite across Desktop (1440px), Tablet (768px), and Mobile (390px):
     `cd apps/web; npx playwright test tests/e2e/vnext-refinement.spec.js`
   - Capture before/after screenshots across key roles (Public Home, Learner Search, Tutor Dashboard, Admin Dashboard).
   - Verify zero console errors, zero horizontal overflow (`scrollWidth <= clientWidth`), and 375/375 unit tests passing.
   - Synthesize final handoff report and claim completion to Sentinel for independent Victory Audit.

## Strict Boundaries
- Only modify `apps/web` and necessary frontend docs.
- Do NOT touch mobile native, backend, Supabase, database, or Codex worktree.
- Do NOT restore map functionality.
- Protect all uncommitted changes; no reset, clean, merge, or push.
- Maintain your `BRIEFING.md`, `plan.md`, and `progress.md` in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator_gen3`.
