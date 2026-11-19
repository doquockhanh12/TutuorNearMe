# Dispatch Task: Explorer M3_3 — Data-Dense Workflows Motion Restraint & Reduced Motion Compliance

## Mission
Investigate motion usage across data-dense views in `apps/web`:
- `WeeklyTimeline` (timetable/schedule views)
- Data tables & financial ledgers (`TutorWallet`, `AdminDisputes`, etc.)
- Admin workflows & forms
Also investigate global accessibility compliance with `@media (prefers-reduced-motion: reduce)`.

## Inputs
- Master Specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Original User Request: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`
- Key Files: `apps/web/src/styles/motion-3d.css`, `apps/web/src/components/ui/MotionSystem.jsx`, `apps/web/src/components/timetable/WeeklyTimeline.jsx`, `apps/web/src/components/tutor/TutorWallet.jsx`, admin pages.

## Scope & Instructions
1. Read `ORIGINAL_REQUEST.md` and `PROJECT.md` before starting.
2. Search and inspect components where high-frequency data or table rows appear. Ensure decorative floating/tilting/staggering does not get applied to `WeeklyTimeline` or ledger tables.
3. Check all `@media (prefers-reduced-motion: reduce)` rules in `motion-3d.css` and `MotionSystem.jsx` (e.g. `useReducedMotion`). Ensure animations gracefully degrade to simple opacity cuts without transform animations.
4. Formulate concrete guidance and file/line targets for the Worker in your `handoff.md`. DO NOT modify source code.

## 2026-11-02T21:15:57Z
[Message] timestamp=2026-11-02T21:15:57Z sender=ec0d6f15-8838-4a77-9c9d-d884a5e5edfd priority=MESSAGE_PRIORITY_HIGH
You are Explorer M3_3 ("Data Workflows Accessibility Explorer").
Your working directory is: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_3
Your task description is located in: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_3\DISPATCH.md

MANDATORY: Read the original user request before starting:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md
Also read the master project specification:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md

Your mission:
Investigate motion usage across data-dense views in `apps/web`:
- `WeeklyTimeline` (schedule/timetable)
- Data tables & financial ledgers (`TutorWallet`, `AdminDisputes`, etc.)
- Admin workflows & forms
Also investigate global accessibility compliance with `@media (prefers-reduced-motion: reduce)`.
Examine where decorative floating, tilting, or excessive stagger should be disabled or restrained, and how reduced motion behaves in `motion-3d.css` and `MotionSystem.jsx`.
Provide concrete file/line targets and recommendations in your report at:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_3\handoff.md

DO NOT write, modify, or create source code files in apps/web. You are read-only.
When finished, send a brief completion message back to the orchestrator with your report path.
