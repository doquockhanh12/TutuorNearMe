# S4 tracker proof — W2 simulator

This is a review-ready evidence mapping, not a tracker update. W2 ran in the approved V4.3 local Staging/Test simulator profile; it is not an assertion that a deployed Staging database or a real provider was used. Build and provenance are recorded in [verification.md](verification.md) and [build-result.json](build-result.json).

## Common execution identity

- Source HEAD at build: `791f5bb5802ce8493b7d983e8e78a9f0b6a90157`.
- W2 web fingerprint SHA-256: `e35d12f5429f18ac9e7a39d3f82854c75aef65bca6b7bbddd5eb29143af720ec` (404 files).
- E07-01 run: `s4-e07-01-w2-20261212-044259`; test file SHA-256 before and after `e4a8f617fbb504e0ed556a316233e8dfbbd60b74d8cdfb524bfdcfa113dd8a40`. [Metadata](s4-e07-01-w2-20261212-044259.json), [filtered TAP](s4-e07-01-w2-20261212-044259.tap): exit 0, 1/1, no skips.
- E07-02 run: `s4-e07-02-w2-20261212-044345`; test file SHA-256 before and after `f18de6d39b083c8253845c451062327fc424db70059cf49f875fdcb797afa80a`. [Metadata](s4-e07-02-w2-20261212-044345.json), [filtered TAP](s4-e07-02-w2-20261212-044345.tap): exit 0, 1/1, no skips.

## Case mapping

| ID | Input and verified observations | Result / evidence |
| --- | --- | --- |
| TE-E07-01 | A learner with 220,000 VND seeded in the isolated ledger deposits 500,000 VND; 720,000 VND is held for four lessons. Tutor payout before settlement is rejected for insufficient confirmed earnings. The controlled closeout boundary remains held at 24 hours; one tick later the clean settlement posts, the fee snapshot and double-entry ledger are checked, and a payout is cancelled before a valid simulated payout. | PASS on W2 simulator; E07-01 metadata and TAP above. Time and settlement invocation are fixture-controlled. |
| TE-E07-02 | A 10,000 VND intent receives matching signed simulator callbacks, concurrent replay and process; a bad signature returns 401 `INVALID_PROVIDER_SIGNATURE`; PayOS-off callback returns 401. One balanced credit is posted, and subsequent replay preserves the scoped state and balance. The fixture blocks non-loopback `fetch`. | PASS on W2 simulator; E07-02 metadata and TAP above. Enabled PayOS mock replay is separate. |
| T-API-268-PROFILE | Signed simulator payload matches the intent ID, 10,000 VND and currency; callback succeeds and creates one posted deposit with entries -10,000 / +10,000 VND. | PASS under the approved simulator profile, evidenced by the E07-02 run. |
| T-API-268-REPLAY | Invalid signature returns the specified 401; valid identical event is delivered concurrently and replayed again. One event and one balanced deposit remain; snapshot and learner balance do not change on subsequent replay. | PASS under the approved simulator profile, evidenced by the E07-02 run. |
| DV-22 | The same signed sandbox transaction is sent at least twice. Learner balance increases exactly once by 10,000 VND, with one posted transaction and balanced -10,000 / +10,000 entries; another replay leaves the operation, event and transaction snapshot unchanged. | PASS under the approved simulator profile, evidenced by the E07-02 run and test-file SHA above. |

The passing E07-02 test does not substitute for `T-API-267-REPLAY`, which concerns enabled PayOS in a separate isolated mock. API-306's Staging ledger requirement and the rest of S4 are outside this proof. No tracker, staging database, or production resource was modified.
