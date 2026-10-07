# Cancellation and attendance completion — 2026-10-07

Scope: existing Tutor Lesson detail, canonical frontend domain and linked escrow only. Approved fixture unchanged. Master VII.2 / IV.4 is the authority for this batch; its free cancellation at least 24 hours ahead supersedes the older general Tutor-warning sentence in PRODUCT_SPEC.

## CANCEL-COMP-01 — Free Tutor cancellation

- Symptom/root cause: `cancelDomainLessonWithPenalty` added a Tutor warning for every cancellation, including at least 24 hours before the actual Lesson start.
- Invariant: at least 24 hours ahead, refund the funded linked Lesson allocation in full, restore the slot, and add neither warning nor suspension.
- Test: `tests/cancellationCompletion.test.js` — `CANCEL-COMP-01 Tutor cancellation at least 24 hours ahead adds no warning or suspension`.
- RED CONFIRMED: `node --test tests/cancellationCompletion.test.js`, 0 passed / 1 failed, warningCount actual 2 versus expected 1, 600.7387ms. Immediate same-command GREEN: 1 passed, 332.2011ms.
- Fix: the Tutor warning branch only applies below 24 hours; actual start date/time is still used for authenticated actions.

## CANCEL-COMP-02 — Configured warning enforcement

- Symptom/root cause: a Tutor cancellation from 2 to below 24 hours appended a warning but checked only the immediate under-2-hour suspension case, omitting the configured accumulated-warning threshold.
- Invariant: new warning count exceeding `systemSettings.autoSuspendThreshold` suspends the owned Tutor, matching canonical Admin warning enforcement. Below 2 hours still suspends immediately.
- Test: `tests/cancellationCompletion.test.js` — `CANCEL-COMP-02 late Tutor cancellation applies the configured warning threshold`.
- RED CONFIRMED: `node --test --test-name-pattern=CANCEL-COMP-02 tests/cancellationCompletion.test.js`, 0 passed / 1 failed, account status active versus suspended, 186.3024ms. Immediate targeted file GREEN: 2 passed, 324.7929ms.
- Fix: warning enforcement reads the same saved threshold as other domain actions.

## MASTER-NOSHOW — New feature, no regression RED claim

- `markDomainLearnerNoShow` requires explicit confirmation, owned Tutor identity, a confirmed/upcoming Lesson and the actual start time reached. Pending/completed/cancelled, early, unconfirmed, unrelated and Learner calls fail without mutation.
- The existing Lesson detail has an inline confirmation form. No-show records `status: cancelled` and `cancellationCode: learner_no_show`; it does not fabricate a completed Lesson or completed-Lesson Income.
- It settles only the linked, unsettled escrow allocation with 100% Tutor compensation and zero platform fee; replay cannot credit the wallet twice. Missing/invalid escrow leaves compensation unknown and wallets untouched.
- The timetable keeps the selected cancelled Lesson detail visible until closed so the applied outcome can be read. Cancelled blocks remain excluded from the timetable.
- Feature coverage: three `MASTER-NOSHOW` tests in `tests/cancellationCompletion.test.js`. No independent RED: this is an explicitly requested missing capability.

## Verification

- `node --test tests/cancellationCompletion.test.js tests/completionCommerce.test.js`: 15 passed, 0 failed, 0 skipped, 461.5408ms. Existing cancellation 26/5/1-hour monetary assertions, no-escrow behavior, linked completion and replay tests retained.
- Browser file: `tests/e2e/cancellation-completion.spec.js`; deterministic Asia/Ho_Chi_Minh fixed clock and canonical paid state. Includes confirmed cancellation outcomes, no-show modal/confirmation at 1440/1024/390, persisted compensation and actual Tutor→Learner offer/payment→Tutor attendance→Learner cancellation journey.
- Development browser: `E2E_BASE_URL=http://127.0.0.1:5180 npx playwright test tests/e2e/cancellation-completion.spec.js --output=test-results-cancellation-completion`: 6 passed, 0 failed, 1.7m. Both policy regressions exercised through actual controls; actual paid negotiation/deposit journey confirmed one linked attendance compensation, Tutor wallet outcome and Learner cancelled schedule after reload.
- Screenshot review found the new confirmation checkbox inherited a centered input layout; adjusted only that new checkbox label. Immediate affected rerun using `--grep="modal bounds"`: 3 passed, 27.2s. Reviewed 1440px and 390px screenshots, confirmation text/control bounds and internal bottom; hit target center remained usable. No uncaught page errors in viewport cases.
- Final unit rerun: own file 5 passed, 0 failed, 250.4438ms. Scoped `git diff --check` passed. Final built-preview outcomes and project build remain owned by the root checkpoint; they are not claimed here yet.

Files changed: `demoDomain.js` cancellation/no-show functions; narrow provider import/action bridge; `LessonLearningRecord.jsx`; one selected-Lesson lookup in `TutorTimetable.jsx`; the two new tests and this log. No backend, new route, fixture change or unrelated redesign.

Prevention: cancellation preview and eligibility must use the same concrete Lesson date/start as the action; warnings use current configuration; compensation must reference a funded linked allocation and settle once. Preserve unknown money and ownership, rather than infer either from profile price or display name.
