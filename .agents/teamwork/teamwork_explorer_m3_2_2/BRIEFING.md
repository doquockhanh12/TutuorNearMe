# BRIEFING — 2026-11-03T05:45:00Z

## Mission
Analyze locator failure in `income.spec.js` (tests 2 & 7) vs `schedule-readonly-and-overlap.spec.js` on timetable block interaction, and formulate a harmonization strategy.

## 🔒 My Identity
- Archetype: explorer
- Roles: Teamwork explorer (Read-only investigation: analyze problems, synthesize findings, produce structured reports)
- Working directory: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_explorer_m3_2_2
- Original parent: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Milestone: M3 (Timetable Block Interaction Harmonization)

## 🔒 Key Constraints
- Read-only investigation — do NOT implement
- Target only `apps/web` and tests
- Do NOT break readonly schedule rules or geometry
- Strictly adhere to AGENTS.md and PROJECT.md contracts

## Current Parent
- Conversation ID: ec0d6f15-8838-4a77-9c9d-d884a5e5edfd
- Updated: not yet

## Investigation State
- **Explored paths**:
  - `apps/web/src/features/scheduling/WeeklyTimeline.jsx` (lines 47, 556-634)
  - `apps/web/src/features/tutor/TutorTimetable.jsx` (lines 37-38, 197-204, 222-229)
  - `apps/web/src/features/tutor/LessonDetailModal.jsx` (lines 87-109, 180-197)
  - `apps/web/tests/e2e/income.spec.js` (tests 2 & 7)
  - `apps/web/tests/e2e/schedule-readonly-and-overlap.spec.js` (lines 4-31)
  - `apps/web/tests/e2e/official-timetable-five-oclock.spec.js` (lines 50-54)
  - `apps/web/tests/e2e/completion-tutor-audit.spec.js` (lines 97-101)
  - `apps/web/tests/e2e/timetable-history.spec.js` (lines 25-30, 60-85, 95-100)
- **Key findings**:
  - Exact locator failure in `income.spec.js`: tests 2 & 7 expect lesson blocks to be `<button>` elements (`getByRole('button')`) and test 7 requires clicking the block to open `LessonDetailModal` and click "Đánh dấu hoàn tất".
  - In `WeeklyTimeline.jsx:47`, `const BlockContent = readOnly ? 'div' : 'button'` forces `<div>` when `readOnly` is true. Furthermore, `onClick` is disabled when `readOnly` is true.
  - In `TutorTimetable.jsx:197`, `onBlockClick` was omitted, so `selectedLesson` is never populated and `LessonDetailModal` never renders.
  - This was introduced in commit `832dd84` to satisfy `schedule-readonly-and-overlap.spec.js:18, 25` (`expect(calendar.locator('button')).toHaveCount(18)` and `expect(page.locator('.lesson-detail-modal')).toHaveCount(0)`).
  - This created a direct specification contradiction with `income.spec.js`, `completion-tutor-audit.spec.js`, and `timetable-history.spec.js`, which all depend on lesson blocks being clickable buttons that open `LessonDetailModal`.
- **Unexplored areas**: None. Root cause, commit history, and technical impact across all test suites fully uncovered.

## Key Decisions Made
- Formulate a 5-component harmonization strategy in `handoff.md` detailing component adjustments (`TutorTimetable.jsx`, `WeeklyTimeline.jsx`) and test harmonization (`schedule-readonly-and-overlap.spec.js`).

## Artifact Index
- `BRIEFING.md` — Situational awareness
- `progress.md` — Liveness heartbeat
- `handoff.md` — Final 5-component report
