# Dispatch Task: Challenger M3_1 — Empirical Verification: Page Transitions & ScrollReveal

## Mission
Adversarially and empirically stress-test Worker M3_1's page transitions and ScrollReveal implementation:
1. Empirically verify route navigation in browser/Playwright:
   - Does navigating between routes flash the incoming page's content during exit? (Verify `FrozenRouteOutlet` works as intended).
   - Does scroll jump to top prematurely while exiting?
   - Does changing query parameters on `/learner/search` reset active form inputs or trigger full route unmount?
2. Empirically test fast scrolling:
   - Does fast scrolling across card listings cause cards to flash as blank white outlines?
   - Does `data-scroll-state="inview"` lock revealed elements permanently (`once: true`)?
3. Run:
   `npm --prefix apps/web run test:e2e -- motion-3d-verification.spec.js`
4. Deliver empirical verdict (`APPROVE` or `REQUEST_CHANGES`) in `d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_1\handoff.md`.


## 2026-11-02T22:08:16Z
You are Challenger M3_1 ("Page Transitions & ScrollReveal Challenger").
Your working directory is: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_1
Your task description is located in: d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_1\DISPATCH.md

MANDATORY: Read the original user request before starting:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\ORIGINAL_REQUEST.md
Also read the master project specification:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\orchestrator\PROJECT.md
Also read Worker M3_1's completion report:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_worker_m3_1\handoff.md

Your mission:
Empirically stress-test page transitions and ScrollReveal:
1. Route transitions: test navigation between routes (e.g. `/`, `/learner/search`, `/tutor/timetable`, `/tutor/wallet`). Verify zero out-of-sync content flash, zero premature scroll snap, and form input preservation on search/wallet.
2. Fast scroll: verify tutor cards do not flash as blank white outlines on high-velocity scrolling and that `data-scroll-state="inview"` locks revealed elements (`once: true`).
3. Run motion tests: `npm --prefix apps/web run test:e2e -- motion-3d-verification.spec.js`
Deliver your empirical findings and verdict (`APPROVE` or `REQUEST_CHANGES`) in:
d:\IE106_tutor_near_me_redesign\.agents\teamwork\teamwork_challenger_m3_1\handoff.md
Send a brief completion message back to the orchestrator when finished.
