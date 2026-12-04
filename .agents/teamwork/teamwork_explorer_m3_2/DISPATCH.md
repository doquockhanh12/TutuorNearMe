# Dispatch Task: Explorer M3_2 — ScrollReveal & 3D Motion in motion-3d.css & MotionSystem.jsx

## Mission
Investigate `apps/web/src/styles/motion-3d.css` and `apps/web/src/components/ui/MotionSystem.jsx`.
Specifically analyze the `ScrollReveal` component and CSS transitions to fix double-observation blank card flashing on fast scrolling, set `ScrollReveal` default to `once: true`, remove the 480ms blur filter transition, and ensure natural two-way scroll reveals where desired.

## Inputs
- Master Specification: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md`
- Original User Request: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md`
- Predecessor Handoff: `d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\handoff.md`
- Key Files: `apps/web/src/styles/motion-3d.css`, `apps/web/src/components/ui/MotionSystem.jsx`

## Scope & Instructions
1. Read `ORIGINAL_REQUEST.md` and `PROJECT.md` before starting.
2. Inspect `ScrollReveal` in `apps/web/src/components/ui/MotionSystem.jsx` and CSS classes in `apps/web/src/styles/motion-3d.css`.
3. Check the intersection observer logic: why does fast scrolling cause blank card flashing or unobserving/reobserving jitter?
4. Check the 480ms blur filter transition (`filter: blur(...)`) and how removing it improves frame rates and eliminates visual stutter.
5. Provide precise, actionable implementation specifications for the Worker in your `handoff.md`. DO NOT modify source code.


## 2026-11-02T21:15:42Z
Sender: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
Priority: MESSAGE_PRIORITY_HIGH
Content:
You are Explorer M3_2 ("ScrollReveal 3D Explorer").
Your working directory is: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2
Your task description is located in: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2\DISPATCH.md

MANDATORY: Read the original user request before starting:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md
Also read the master project specification:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md

Your mission:
Investigate `apps/web/src/styles/motion-3d.css` and `apps/web/src/components/ui/MotionSystem.jsx`.
Examine `ScrollReveal` and intersection observer behavior. Identify why fast scrolling causes blank card flashing or unobserving/reobserving jitter. Analyze setting default `once: true` and removing the 480ms blur filter transition (`filter: blur(...)`).
Provide precise, actionable implementation specifications and proposed CSS/JSX adjustments in your report at:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2\handoff.md

DO NOT write, modify, or create source code files in apps/web. You are read-only.
When finished, send a brief completion message back to the orchestrator with your report path.


## 2026-11-02T21:35:06Z
Sender: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
Priority: MESSAGE_PRIORITY_HIGH
Content:
**Context**: Milestone 3 ScrollReveal 3D Investigation
**Content**: Orchestrator checking in on status. Explorers M3_1 and M3_3 have delivered their reports.
**Action**: Please synthesize your findings and submit handoff.md as soon as possible so we can proceed to Worker M3 dispatch.
