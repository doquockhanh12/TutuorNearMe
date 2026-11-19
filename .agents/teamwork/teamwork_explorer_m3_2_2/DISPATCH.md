# Dispatch Task: Explorer M3_2_2 — Timetable Block Interaction Harmonization

## Mission
Analyze the locator failure in `income.spec.js` (tests 2 and 7) where the test looks for buttons on timetable blocks (`getByRole('button', { name: /IELTS Nguyễn Minh Anh.*2026-09-27/ })`), while `WeeklyTimeline.jsx:47` renders `<div>` when `readOnly` is true to satisfy `schedule-readonly-and-overlap.spec.js`.
Formulate a clean, non-breaking strategy that harmonizes both specifications without violating readonly schedule rules or geometry.

## Inputs
- Master Specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Target Files: `apps/web/src/features/scheduling/WeeklyTimeline.jsx`, `apps/web/src/features/tutor/TutorTimetable.jsx`, `apps/web/tests/e2e/income.spec.js`, `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js`

Report your findings in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_2\handoff.md`.
