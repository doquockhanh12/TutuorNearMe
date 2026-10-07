# Config completion log — 2026-10-06

Scope: approved Master integration, frontend-only. The immutable `demoReferenceData.js` was not edited.

## Changes

- Tutor registration reads the active runtime Admin subject catalog and configured session durations/default. Existing runtime choices are retained; reconciliation adds absent approved registration choices (all original 17), preserving disabled and renamed default rows by stable ID. `Khác` retains its existing explicit free-text field. Current Admin subject edits govern subsequent registration.
- `configuration.js` validates new/changed saved Tutor availability against Admin `maxStartHour` and new duration choices against `sessionDurations`. Unchanged legacy availability and the Tutor's current legacy duration remain saveable. Validity/overlap and ownership checks still apply. Profile/session-setting writes reject newly disallowed durations.
- Approving a Tutor with two uploaded front/back card files (image/PDF, nonempty base64 data, <=500 KB per file) grants the verified badge. Approval without those uploads does not create a badge. Existing approved fixture verification is preserved. This is local demo document review; no external identity verification or server upload is claimed.
- Admin approval/rejection, review moderation, issue update/warning/dismissal, class moderation and payout processing use the existing role-guarded audited mutation bridge. The log records acting Admin, target, action, details and timestamp in the same runtime store.
- Learner proposal projection derives current Tutor tier and fee percentage from canonical completed lessons/rating/punctuality. Historical settlement fee snapshots remain unchanged. Canonical Gia Bảo no longer claims Top-Rated while punctuality is unknown.

## Regression evidence

- Genuine RED: the uploaded-card approval Node assertion observed `verified=false` after approval. Fixed; all 5 config tests pass.
- Genuine RED: browser hiding a review did not create a persisted `HIDE_REVIEW` audit entry. Fixed through the guarded bridge; browser assertion is GREEN.
- Genuine RED: canonical Gia Bảo proposal displayed both `Top-Rated` and `Đúng giờ: Chưa có dữ liệu`. Fixed through live tier projection; browser assertion is GREEN.
- New catalog/settings integrations have coverage; no artificial before-change RED is claimed.
- `node --test apps/web/tests/configCompletion.test.js apps/web/tests/adminDomain.test.js apps/web/tests/demoDomain.test.js`: 70/70 PASS. Final focused config rerun: 5/5 PASS.
- `E2E_BASE_URL=http://127.0.0.1:5180 npx playwright test tests/e2e/config-completion.spec.js --output=test-results/config-completion`: 4/4 PASS in 12.8 seconds. Tests cover Admin-configured registration at 1440x900 and 390x900, preserved internal redirect, no horizontal page overflow, persisted review audit, canonical proposal tier.
- Full-page registration screenshots at both widths were opened and visually reviewed. All visible fields, subject names, configured 90-minute selection and buttons remain readable within their containers; mobile stacks controls and subject choices. Screenshots: `apps/web/test-results/config-completion/registration-1440.png` and `registration-390.png`.
- Initial browser test retries exposed an encoding/replacement mistake and an overly broad desktop login-link locator; both corrected before final GREEN. No full browser suite was run by this agent.

## Files

- `apps/web/src/features/auth/RegistrationPage.jsx`
- `apps/web/src/features/domain/DemoDomainContext.jsx`
- `apps/web/src/features/domain/demoDomain.js`
- `apps/web/src/features/domain/configuration.js`
- `apps/web/tests/configCompletion.test.js`
- `apps/web/tests/e2e/config-completion.spec.js`

App files frozen after targeted checks for root build/preview/full verification. Calendar hit targets, all Admin operation paths, and final compiled acceptance are owned by the root verification batch; this narrow result does not claim those full checks.
