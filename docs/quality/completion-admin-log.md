# Admin completion execution log

## UI-COMP-A01 — Finance filter
- RED CONFIRMED: payouts and escrow retained a matching row after a no-match search. The ledger tab completed after the hot reload; no independent RED claimed for that tab.
- Fix: derive filtered views from the same canonical payout, escrow and ledger arrays; counters and empty states use filtered rows.
- Targeted browser test: `completion-admin-audit.spec.js --grep UI-COMP-A01`: 3 passed (39.3s).
- Invariant: search changes the displayed financial records, never financial totals or runtime entities.

## UI-COMP-A02 — Derived platform revenue
- RED CONFIRMED: fresh state expected 0, UI showed 1,250,000.
- Fix: remove invented fixed addition; honor a zero fee percentage with nullish handling.
- Targeted browser test: `completion-admin-audit.spec.js --grep UI-COMP-A02`: 1 passed (26.0s).
- Invariant: platform revenue is earned disbursed escrow fees, not illustrative money.

## UI-COMP-A03 — Accessible form labels
- RED CONFIRMED for Subjects, Locations and Settings: visible labels did not identify their controls.
- Fix: connect names/categories/cities and every settings input with htmlFor/id.
- Targeted browser: 3 passed (14.6s).
- Invariant: each visible form label is an accessible name, supporting keyboard and browser interaction.

## UI-COMP-A04 — Readable rating rule
- RED CONFIRMED: literal LaTeX markup appeared in Settings.
- Fix: readable ≥ 4.9/5 copy.
- Targeted browser: 1 passed (7.2s).

## UI-COMP-A05 — Operational time validation
- RED CONFIRMED: `not-a-time` replaced persisted 22:00 and UI reported success.
- Fix: validate HH:MM, numeric fee bounds, 45/90-minute duration and integer warning threshold before save/audit; root owns domain guard.
- Targeted browser: 1 passed (7.0s).

## UI-COMP-A11 — Payout action hit targets
- RED CONFIRMED: approve left 1207.05 fell outside its own cell left 1250.06.
- Fix: adequate scrollable table width and stacked, bounded action controls in the financial action column.
- Targeted browser: 1 passed (25.4s), bounds + elementFromPoint + real click + persisted approval/audit assertions retained.

## Appeals feature (not regression RED)
- Tests written before UI integration. Two-party evidence shares the existing evidence form; actions require explicit confirmation and root-owned domain validation.
- Test locator correction: use combobox role for escrow control; generic getByLabel also matched textarea content containing the same words. Product assertions unchanged.
- Full linked verdict recheck: refund/disburse/split + uploaded-card preview: 4 passed (43.0s). Seed escrow has no Lesson link, so feature tests intentionally link the existing escrow and existing canonical Lesson in deterministic setup; production never guesses an unrelated escrow. Split uses canonical partially_refunded status and asserts exact 50% refund.
- Two-party browser journey: 1 passed (13.9s), Tutor submission → Learner evidence response → Admin sees both independent submissions.
- Account reason UI validation/status work, but missing central suspension audit exposed by the new log assertion; root owns its fix.

## Admin projections and current-test alignment
- Shared financial selector subtracts per-Lesson settled allocations from held escrow and sums actual settlement platform fees without double counting. Dashboard and Finance use the same projection.
- Dashboard now reads canonical live Lessons, adds earned platform revenue/open appeals/SOS counts; matching SOS event+notification is one incident.
- Dashboard browser metric test passed (24.0s).
- Legacy unit test correction (approved Master behavior): valid canonical roles and actual moderation gates; fee tier derives from completed Lessons and profile performance, not actor flags; no invented 99% punctuality; selection waits for deposit without money/Lesson mutation; reporter can respond while an unrelated account remains denied.
- Targeted `node --test tests/adminOmnichannel.test.js tests/appeals.test.js tests/marketplaceBidding.test.js`: 25 passed, 0 failed, 0 skipped, 1036.48ms.
