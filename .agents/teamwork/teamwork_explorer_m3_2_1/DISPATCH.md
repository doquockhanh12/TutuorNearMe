# Dispatch Task: Explorer M3_2_1 — Auth Redirect Query Stripping Fix Analysis

## Mission
Analyze the exact race condition identified by Reviewer M3_2 where `<ProtectedRoute>` in `apps/web/src/features/auth/AuthNavigation.jsx` and `<TutorRegisterRedirect>` in `apps/web/src/App.jsx` re-render during the 220ms `<AnimatePresence mode="wait">` exit animation, stripping `?redirect=` query parameters.
Propose the exact, non-breaking guard implementation so `income.spec.js` test 4 (`Income route preserves auth redirect`) and `auth-regressions.spec.js` (`AUTH-001`) pass 100%.

## Inputs
- Master Specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Gate Failure Details: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator_gen2\GATE_STATUS.md`
- Reviewer M3_2 Report: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_reviewer_m3_2\handoff.md`
- Target Files: `apps/web/src/features/auth/AuthNavigation.jsx`, `apps/web/src/App.jsx`

Report your findings and exact diff in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1\handoff.md`.


## 2026-11-02T22:31:25Z
You are Explorer M3_2_1 ("Auth Redirect Query Stripping Explorer").
Your working directory is: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1
Your task description is located in: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1\DISPATCH.md

MANDATORY: Read the original user request before starting:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md
Also read the master project specification:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md
Also read Reviewer M3_2's report:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_reviewer_m3_2\handoff.md

Your mission:
Analyze the race condition in `apps/web/src/features/auth/AuthNavigation.jsx` and `apps/web/src/App.jsx` where `<ProtectedRoute>` and `<TutorRegisterRedirect>` re-render during the 220ms exit animation, causing `<Navigate to="/login" replace />` to strip the `?redirect=` query parameter.
Formulate the exact, non-breaking guard fix and verify the fix strategy.
Deliver your report and proposed diff in:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_1\handoff.md
Send a brief completion message back to the orchestrator when finished.
