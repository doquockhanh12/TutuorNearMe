# Dispatch Task: Challenger M3_2 — Empirical Verification: Timetable Geometry, Ledgers & Reduced Motion

## Mission
Adversarially and empirically stress-test Worker M3_1's changes regarding timetable geometry, ledger performance, and accessibility:
1. Timetable Geometry & Regressions:
   - Run `npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js`
   - Run `npm --prefix apps/web run test:e2e -- timetable-regressions.spec.js -g "SCHED-004"`
   - Verify that all time-axis plus buttons remain pixel-exact and no scroll displacement is applied to `.teaching-timetable`.
2. Financial Ledgers:
   - Run `npm --prefix apps/web run test:e2e -- income.spec.js`
   - Test tab switching on `TutorWallet.jsx`: confirm instant rendering without stagger queueing.
3. Accessibility:
   - Test under `prefers-reduced-motion: reduce`: verify 3D transforms and float animations are suppressed while buttons retain hover color transitions.
4. Deliver empirical verdict (`APPROVE` or `REQUEST_CHANGES`) in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_2\handoff.md`.


## 2026-11-02T22:08:22Z
You are Challenger M3_2 ("Data Workflows & Reduced Motion Challenger").
Your working directory is: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_2
Your task description is located in: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_2\DISPATCH.md

MANDATORY: Read the original user request before starting:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md
Also read the master project specification:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md
Also read Worker M3_1's completion report:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_1\handoff.md

Your mission:
Empirically stress-test data workflows, timetable geometry, and accessibility:
1. Timetable geometry: run `npm --prefix apps/web run test:e2e -- official-timetable-five-oclock.spec.js` and `npm --prefix apps/web run test:e2e -- timetable-regressions.spec.js -g "SCHED-004"`. Verify time-axis plus buttons remain pixel-exact without scroll displacement.
2. Financial ledger: run `npm --prefix apps/web run test:e2e -- income.spec.js`. Test rapid tab switching in `TutorWallet.jsx` to confirm zero stagger lag.
3. Accessibility: test with `prefers-reduced-motion: reduce` simulation to verify transforms are suppressed while button hover colors persist.
Deliver your empirical findings and verdict (`APPROVE` or `REQUEST_CHANGES`) in:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_2\handoff.md
Send a brief completion message back to the orchestrator when finished.
