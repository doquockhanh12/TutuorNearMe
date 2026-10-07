# Tutor Master completion verification — 2026-10-06

## Scope

Tutor frontend remains a local interactive prototype. This follow-up completes the suspicious class report action from Master VI.2 and repairs Wallet fee copy to use the same earned tier as bidding. The immutable reference fixture is unchanged.

### TUTOR-SAFETY — Suspicious class reports reach Admin

- The anti-scam banner previously told Tutors to report suspicious requests, but no report control existed on a class card.
- Each open approved class now offers **Báo cáo tin đáng ngờ**. Its reason dialog captures focus, supports ESC/return focus, validates the reason and calls the shared domain action. Submission creates a canonical issue and Admin notification; the same Tutor cannot create another active report for that class. The disabled submitted state survives reload.
- Admin receives the reason, reporter identity and linked class ID through the existing issue route. The report itself does not declare the account guilty or automatically hide the class. No external report, GPS, SMS or backend service is claimed.
- Invariant: all reports use `issues` in the canonical domain, ownership uses the account ID, and active-report deduplication is consistent between UI and action.
- Test: `apps/web/tests/e2e/tutor-class-report.spec.js` — `TUTOR-SAFETY suspicious class report persists once and reaches Admin with its reason`.
- RED CONFIRMED: targeted pre-fix run failed waiting for the absent **Báo cáo tin đáng ngờ** button on `post-101`. Evidence: `apps/web/playwright-report/completion-tutor/report-red/`.
- First follow-up exposed a test selector ambiguity: HTML range `<output>` elements also have `role=status`. The test now selects the report status by its text while retaining persistence/dedupe/Admin assertions. This was a test correction, not a product failure.
- Final targeted result: report cross-role E2E and Wallet earned-tier E2E **2 passed (23.7s)**, output `apps/web/playwright-report/completion-tutor/targeted-final/`.
- Report dialog responsive cases at **1440, 1024 and 390px** each passed. Actual images at `apps/web/playwright-report/completion-tutor/report/` were inspected: title/close target remain separate, reason and actions are readable, and the mobile dialog fits the viewport. The 390px marketplace image was also inspected; report/application actions wrap within each card.

### TUTOR-FLOW — Wallet uses current earned tier without rewriting history

- The Wallet page still hardcoded 10%/90% even when the canonical tier selector returned Top-Rated 7%/93%.
- Wallet now reads `selectTutorTier` for current fee and payout terms. Historical ledger descriptions and amounts retain their original fee snapshot; the generic transaction label no longer claims a fixed percentage for every historical transaction.
- Invariant: profile, bidding and Wallet current terms use the same runtime selector. Current tier changes must not recompute recorded earnings or alter the historical descriptions.
- Test: `apps/web/tests/e2e/tutor-completion-flows.spec.js` — `TUTOR-FLOW Wallet fee labels follow the same earned tier as bidding`.
- RED CONFIRMED: broad Tutor replay expected 7% but rendered hardcoded 10%/90%. Evidence: `apps/web/playwright-report/completion-tutor/recheck-final/tutor-completion-flows-TUT-16cad-same-earned-tier-as-bidding/`.
- GREEN: targeted final test passed after `TutorWallet.jsx` adopted the selector.

## Observed broader replay and remaining handoff

Command from `apps/web`, with `E2E_BASE_URL=http://127.0.0.1:5180`:

```text
npx.cmd playwright test tests/e2e/tutor-completion-flows.spec.js tests/e2e/completion-tutor-audit.spec.js --output=playwright-report/completion-tutor/recheck-final
```

That replay produced **20 passed / 1 failed (4.2m)** before the Wallet copy fix. It included all 11 existing Tutor audit cases, functional Tutor completion flows and connected-screen responsive cases at 1440/1024/390. The one failure is the Wallet tier test subsequently fixed and targeted green. Responsive captures cover dashboard, profile, timetable, find-students, requests, request detail, income and Wallet, plus share/payout modals and the end of the internal timetable scroll. These captures are evidence of the tested states; they do not substitute for the historical/persisted reconciliation checklist.

Serial full verification and refreshed Wallet screenshots are handed back to the parent QA agent. This note does not claim that final build, complete project E2E or every persisted/calendar state passed.

Changed files: `TutorClassSearch.jsx`, `class-search.css`, `TutorWallet.jsx`, `tutor-class-report.spec.js`; shared report domain changes are owned and documented by the parent agent. No commit or push performed.
