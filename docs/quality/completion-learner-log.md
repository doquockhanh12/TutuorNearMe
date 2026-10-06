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
