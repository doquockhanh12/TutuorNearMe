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
