# Learner / Chat completion evidence

## UI-COMP-L01 — Hook order on Messages navigation
- RED CONFIRMED: audit L01 browser test failed before fix because route return preceded useEffect.
- Fix: keep hooks unconditional, hide the widget only after hooks run.
- Verification: targeted Chromium test 1 passed (3.9s).
- Invariant: navigating between routes cannot change hook order.

## UI-COMP-L02 — Account-scoped private UI
- RED CONFIRMED: four browser tests exposed other-account posts, conversations, anonymous chat, and 20 lessons instead of 5 owned lessons.
- Fix: private lists require the authenticated stable owner/participant ID; no demo or anonymous fallback.
- Verification: targeted Chromium tests 4 passed.
- Invariant: unowned historical lessons are not private Learner schedule entries.

## UI-COMP-L03 / L04 / L07 — Lesson modal safety
- RED CONFIRMED: completed lessons exposed Cancel; an unrelated escrow-001 changed during refund; modal keyboard focus remained outside.
- Fix: status eligibility, exact linked held escrow only, honest unknown fee, shared dialog focus/ESC/return focus.
- Verification: 3 targeted Chromium tests passed (23.6s).
- Invariant: an unrelated class deposit cannot pay for a refund; completed lessons cannot be cancelled.

## UI-COMP-L11 / L12 / L13 / L14 — Mobile usability
- RED CONFIRMED: conversation stayed hidden after selecting a thread; Next edge at 412px on a 390px viewport; background widget intercepted the modal; profile CTA exceeded card bounds.
- Fix: explicit mobile conversation/back states, wrapping full-width step actions, widget below overlays, reflow split map into a readable single column on mobile.
- Verification: each targeted Chromium test passed immediately after its fix.
- Invariant: page-overflow success is insufficient; actual controls and hit targets must remain readable and usable.

## New approved flows (not fabricated regression RED)
- Offer payment collects concrete future bookable sessions. Existing L05/L06 assertions preserved, setup now selects valid dates for the newly approved domain contract. Targeted 2 tests passed; related L01/L05/L06 checkpoint 3 passed.
- Search uses active shared catalogs and teaching-level filter. Stable Tutor IDs preserve illustrative pin positions across sorting. New discovery E2E passed.
- Post supports Mầm non and explicit date/start/duration proposals; new E2E passed. A test used an incorrect label initially; corrected to the observed associated label `Khối lớp học viên *`, preserving the behavioral assertion.
- Learner materials now download actual persisted content, real file upload stores a submission through the domain action. New browser test passed; fabricated PDF/toast-only interactions removed.

## UI-COMP-L15 — Wallet dialog keyboard boundary
- RED CONFIRMED: `learner-wallet-completion.spec.js` focus assertion received false before the fix (`playwright-report/learner-sol-red`).
- Root cause: the QR portal never invoked the shared dialog focus/ESC/return-focus hook.
- Fix: use `useDialogFocus`, attach dialog ref/tabIndex and associate the amount label with its input.
- Verification: wallet browser suite 3 passed, 0 failed (41.2s). Includes Escape/return focus, invalid amount and cancellation preventing a credit.
- Invariant: every wallet modal traps keyboard focus and returns focus to its opener after closing.

## UI-COMP-L16 — Cancellation preview must match the domain decision
- RED CONFIRMED: a linked funded lesson five hours away displayed 100% refund because the preview used a fixed 26-hour demo value (`playwright-report/learner-sol-cancel-red`).
- Root cause: independent UI simulation controls contradicted the domain action, which used the actual lesson date/time.
- Fix: derive the preview from the canonical runtime lesson and current clock; remove fake hour controls. The modal also refreshes runtime lesson fields after a reschedule rather than retaining the selected object snapshot.
- Regression: `learner-completion-flows.spec.js` — `UI-COMP-L16 cancellation preview uses the actual lesson time and linked deposit` checks the visible 50% rule and the resulting actual wallet refund.
- Verification: targeted Chromium 1 passed, 0 failed (13.2s).
- Invariant: cancellation labels and money calculations cannot depend on separate UI-only time presets.

## Local wallet simulation (new feature, no fabricated RED)
- Replaced external bank QR URL and fabricated bank-account presentation with a local illustrative SVG and explicit “Không chuyển tiền thật”.
- Amount changes restart the three-second simulation; closing cancels it. Finite amounts >=50,000 VNĐ are required, and the modal instance can credit at most once.
- `learner-wallet-completion.spec.js` verifies no banking network requests, chosen amount credited once, invalid input blocked and Escape before completion leaves the balance unchanged.

## UI-COMP-L17 — Inactive budget controls cannot create hidden amounts
- RED CONFIRMED: selecting Thương lượng persisted 250,000 VNĐ from a hidden fixed-budget control (`playwright-report/learner-sol-budget-red`).
- Root cause: the form populated irrelevant budget fields and the domain filled absent values or converted null into zero.
- Fix: the Learner payload only supplies amounts belonging to the selected mode; other fields are explicitly null. Root domain canonicalizes the same rule.
- Regression: `learner-completion-flows.spec.js` — `UI-COMP-L17 negotiable class does not persist hidden mock budget amounts` asserts all three monetary fields remain null.
- Verification: targeted Chromium 1 passed (8.6s).
- Invariant: selecting negotiable does not mean accepting an invisible suggested budget.

## UI-COMP-L18 — Desktop offer modal must scroll its complete form
- RED CONFIRMED: cross-role concrete-offer E2E could select sessions but could not click the submit button; the button remained outside the viewport despite scrollIntoView (`playwright-report/learner-sol-flow-green`).
- Root cause: the modal had overflow hidden and only the mobile breakpoint applied a viewport max-height/scroll rule. Adding concrete selection increased form height past desktop bounds.
- Fix: the same max-height and internal vertical scroll apply at every viewport, preserving all form content.
- Regression: `learner-completion-flows.spec.js` — `UI-COMP-L18 concrete offer form remains scrollable and payable across roles` retains the full Tutor send → Learner deposit journey.
- Invariant: a modal that gains content must remain usable on desktop as well as mobile; page-level overflow does not prove its submit control is reachable.
- Verification: targeted Chromium 1 passed (12.9s); reschedule identity/modal-refresh test also passed (6.7s).

## Test corrections with preserved requirements
- Reschedule setup creates an actually owned funded future Lesson instead of opening the first historical completed Lesson. The date/identity/escrow invariants remain asserted.
- The modal-refresh assertion is scoped to the dialog because `.lesson-info-meta` also exists in background cards. This fixes selector ambiguity, not a product behavior.
- The send-offer button uses exact accessible name because the same phrase can appear in a sidebar conversation's preview text.
- Wallet modal browser QA captured both top and internally scrolled bottom at 1440/1024/390px, tested heading/close-target separation, internal overflow, ESC and runtime errors. Full six-test wallet suite passed (32.2s).

## Required incident refund reason (new approved feature)
- Added the Master reasons: absent Tutor, at least 15 minutes late, first lesson dissatisfaction. No reason is preselected; submission is disabled until the user chooses.
- The selected reason passes to the already linked held escrow allocation; no hard-coded absence/connection claim is created.
- New browser test `Learner incident refund records selected reason and only settles the linked lesson allocation` asserts the reason, exact refund, unchanged other Lesson and still-held remainder of the bundle.
- First run NOT VERIFIED: Vite HMR invalidated DemoDomainContext during the journey, raised `DemoDomainProvider missing` and destroyed the dialog. This is not product RED evidence. Final verification must use the frozen production preview.

## Browser checkpoint / visual evidence
- 28-test Learner checkpoint: 27 passed; one interrupted by live source HMR. All 17 audit assertions and all three connected-route QA widths passed. Trace proves context invalidation, not a failing cancellation invariant.
- Reviewed actual screenshots for mobile Search, Post Class, internally scrolled Lesson modal, QR modal top/bottom; desktop My Classes and QR; tablet Messages. No text/control clipping in reviewed modal views. The mobile floating chat bubble can cover the right edge/arrow of a form CTA even though its center stays usable; flagged to root for targeted QA rather than declaring perfect UI.
- Final verification must freeze writes/use production preview, then rerun the cancellation and refund journeys with page-error checks. Never treat a destroyed HMR dialog as a business-rule RED test.
