## 2026-11-02T15:51:19Z
You are the E2E Test Writer for TutorNearMe vNext Web UI refinement.
Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_test_writer_e2e_1

First, read `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md` and `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`.
Follow repo rules in AGENTS.md (do not modify existing business logic, do not edit backend/database).

Your scope:
1. Establish `TEST_INFRA.md` at `d:\IE106_tutor_near_me_redesign\.agents\teamwork\TEST_INFRA.md` (and project root if applicable) covering the Feature Inventory across Tiers 1-4 (Feature Coverage, Boundaries, Cross-feature roles, Real-world flows).
2. Author opaque-box Playwright E2E tests in `tests/e2e/vnext-refinement.spec.js` exercising:
   - Visual tokens: Brand primary resolves to the new warm coral token (not #2563eb / indigo 600) across public, learner, tutor, admin.
   - Demo profile badge: "Hồ sơ minh họa" displays neutral styling without verified green color or verified icon.
   - 3D card hover: card lifts stably without infinite hover floating keyframe or edge jitter.
   - Coral Bloom illustrations: 3D icons render cleanly without image 404s or container distortion.
   - No horizontal overflow (scrollWidth <= clientWidth) at desktop (1440px), tablet (768px), and mobile (390px).
3. Verify existing unit tests (`npm --prefix apps/web test`) and run the test harness to confirm your new specs compile cleanly.
4. When complete, create `TEST_READY.md` with test runner commands and coverage summary.
5. Write your handoff to `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_test_writer_e2e_1\handoff.md` and notify the orchestrator with send_message.
