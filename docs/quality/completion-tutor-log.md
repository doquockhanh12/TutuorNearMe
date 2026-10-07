# Tutor completion — observed regression checkpoints

2026-10-06. Existing approved data and shared domain IDs are preserved. New feature tests are not described as regression RED.

## UI-COMP-T01 — account wallet identity

- Symptom: canonical Tutor sees 0 đ and cannot withdraw despite approved account balance.
- Root cause: public profile ID `quoc-bao` was used as wallet key instead of account ID `demo-tutor`.
- Invariant: profiles/lessons use public Tutor IDs; wallet ownership uses authenticated account IDs.
- Regression test: `apps/web/tests/e2e/completion-tutor-audit.spec.js`, `UI-COMP-T01 Tutor Wallet resolves the canonical account balance`.
- RED CONFIRMED: expected 1.250.000 đ, received 0 đ. Targeted green: 1 passed (50.9s).
- Files: `TutorWallet.jsx`. Prevention: never fall back to another demo user's wallet.

## UI-COMP-T02 / T03 — payout keyboard and labels

- Root cause: portal lacked focus handling and visible labels were not associated with fields.
- Invariant: modal captures/traps focus, Escape closes and restores focus; all fields have labels.
- RED CONFIRMED: focus outside dialog, Escape did not close; named account textbox absent.
- Fix: existing `useDialogFocus`, explicit input IDs/htmlFor. Also removed invented bank account defaults.
- Tests: same E2E file, both T02 tests and T03 label test. Targeted green: 3 passed (40.6s).
- Prevention: reuse focus hook for every portal, do not infer usable accessibility from visual labels.

## UI-COMP-T06 / T07 — private applications and notifications

- Root cause: role check allowed every Tutor to see `demo-tutor` applications/notifications.
- Invariant: private entities are selected by current stable account ID, never role-wide demo fallback.
- RED CONFIRMED: another Tutor saw one canonical application and private notification.
- Fix: exact account ownership filter. Tests: same E2E file, T06/T07. Targeted green: 2 passed (12.8s).
- Files: `TutorClassSearch.jsx`, `NotificationBell.jsx`.

## UI-COMP-T09 — Income navigation

- Root cause: wallet navigation replaced approved Income entry.
- Invariant: wallet and derived Income remain distinct accessible destinations.
- RED CONFIRMED: no `/tutor/income` link. Added Income item without removing wallet.
- Test: same E2E file, T09. Targeted green: 1 passed (24.7s).

## UI-COMP-T04 / T05 — accidental SOS and truthful simulation

- Root cause: instantaneous click triggered SOS; dialog claimed real GPS/SMS delivery despite local simulation.
- Invariant: activate only after three seconds of pointer/keyboard hold; disclose local simulation.
- RED CONFIRMED: click opened alertdialog; demo disclosure absent.
- Fix: cancellable `SosHoldButton`, shared focus hook and honest SOS copy; no automatic external phone/SMS.
- Tests: same E2E file T04/T05. Targeted green: 2 passed (13.1s).
- Prevention: verify activation and truthful messaging together; never test real emergency calls.

## UI-COMP-T10 — mobile modal titles hidden by close control

- Symptom: payout/share headings rendered under the close button at 390px; page overflow checks passed.
- Root cause: absolute close control had no reserved space in modal header.
- Invariant: title bounds cannot intersect the close target at desktop/tablet/mobile.
- RED CONFIRMED: title right edge 350px exceeded close left edge 322px for both dialogs.
- Fix: reserve 36px on both headers. Test: `tutor-completion-flows.spec.js`, three `TUTOR-QA all connected Tutor screens and dialogs remain usable` tests, explicit title/close bounds.
- Prevention: inspect the actual screenshot and control overlap, not just modal/page bounds. Also assert inner timetable scroll reaches its end; a selector yielding zero elements must not silently pass QA.

## Legacy test setup aligned with approved Master flow

- `walletSafetySchedule.test.js`: WSS-003 now funds a real linked escrow before cancellation. Numeric 50%/100% compensation assertions preserved. Target: 5 passed, 0 failed, 0 skipped (1945.1875ms).
- `e2eUserJourneys.test.js`: J1 supplies explicit Tutor roles, candidate selection creates an awaiting-deposit thread before negotiation, and four concrete future available sessions are funded. Runtime test setup exercises genuine 30-completed/5-star/99%-punctuality tier rather than a display-only flag. Four linked lessons and the new shared request are asserted; all nine original seed request IDs must survive. J3 cancellation also funds a linked escrow. Original money/outcome assertions preserved; no approved fixture edited. Target: 4 passed, 0 failed, 0 skipped (357.7917ms).

## New Tutor flow checkpoints

- Share-trip local route/mobile controls + two-sided student card persistence: 2 passed (15.6s). API dependencies initially unavailable, then re-run after provider implementation; no regression RED claim.
- Withdrawal: 1 passed (16.9s), persisted after reload.
- Progress/material/learner review: 1 passed (15.9s). Controlled runtime setup links an existing canonical learner to the existing operational lesson, which otherwise has no learnerId; unlinked lessons intentionally cannot invent reviewer identity.
- Tier/runtime active catalogs: 1 passed (34.7s).
- Help opens private canonical Admin support thread: 1 passed (10.4s).
