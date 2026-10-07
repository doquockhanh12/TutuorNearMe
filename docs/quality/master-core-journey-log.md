# Master core journey browser evidence

Date: 2026-10-07. Frontend-only interactive demo; no real payment, banking, backend, or cross-device claim.

## Scope

Added `apps/web/tests/e2e/master-core-journey.spec.js`, one continuous UI case:

1. Canonical Learner `minhanh` creates an English post with two concrete future 45-minute sessions and the canonical Tutor's 220,000 VND session fee.
2. The post remains pending and is absent from the Tutor marketplace before Admin approval.
3. Canonical Admin approves the new post; canonical Tutor `giabao` sees it and applies.
4. Learner selects that application. Post becomes `awaiting_deposit`; no Lesson or balance deduction is created at selection.
5. Learner sends a private message in the conversation linked to that post; Tutor reads the same message and sends an offer with those exact sessions.
6. Learner confirms deposit from the existing canonical wallet. The accepted offer, matched post, Request, two Lessons, and escrow carry the same linked IDs and snapshot fee.
7. Tutor opens and completes those exact dated/time-labelled Lessons through the timetable. Only their escrow allocations settle; unrelated escrow records remain equal.
8. Tutor submits a 100,000 VND demo payout using the canonical demo bank details. Admin approves that same payout ID; approval does not deduct the already held amount again.
9. Learner sees both completed Lessons, opens their completed details, and reloads. Request/Lesson/escrow/offer IDs, fees, final balances and completed state remain consistent.

## State and identity integrity

- One reset before the journey, using `createDemoState` and the existing `resetDemo` helper.
- Fixed reference clock: `2026-10-05T06:00:00+07:00`; browser timezone supplied by Playwright configuration: `Asia/Ho_Chi_Minh`.
- Desktop viewport: 1440 × 1000. Responsive and broad visual QA are separate existing suite responsibilities.
- All mutations after reset use login/logout, navigation and user-visible controls. No mid-journey localStorage writes or direct domain mutation calls.
- Storage reads provide stable IDs and accounting assertions only.
- Canonical identity, subject, grade, introductory content, fee, availability, bank details and wallet funds are reused. The prefix identifying test messages/goals is explicitly synthetic test content.
- Tutor applications and wallets use canonical account ID `demo-tutor`; Lessons use canonical public Tutor ID `quoc-bao`, as current domain source specifies.
- Captures uncaught browser page errors and requires zero.

## Observed verification

Command from `apps/web`:

```powershell
$env:E2E_BASE_URL='http://127.0.0.1:5181'
npx.cmd playwright test tests/e2e/master-core-journey.spec.js --output=test-results/master-core-journey
```

Final frozen built preview result: **1 passed in 30.3 seconds**, test duration 27.2 seconds.

`node --check tests/e2e/master-core-journey.spec.js` also passed after creation. No application source files changed for this case.

This is new continuous feature coverage, **NO INDEPENDENT RED — no product defect reproduced**. Earlier targeted iterations exposed test mistakes, not product defects: the Admin filter is a button rather than an ARIA tab; application ownership uses the account ID; lesson locators need date and the full time interval to exclude historical records. Source-confirmed chat stream/timetable labels and the completion dialog's explicit close behavior were also reflected in the test. The intended assertions and complete journey were preserved throughout.

The pass establishes this specific fresh fixture and continuous desktop UI chain. It does not replace persisted reconciliation, cancellation/no-show, appeal, responsive or full timetable hit-target verification covered elsewhere.
