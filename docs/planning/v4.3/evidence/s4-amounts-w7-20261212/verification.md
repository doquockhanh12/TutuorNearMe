# Verification (s4-amounts-w7-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- Local desktop simulator with PayOS off and S1_API_DIST=tmp/s3-integrated/apps/api/dist-v16. Source commit 5b49220. Run payout-limits-e07-01 passed 13/13 and web-regression-result passed 42/42. The approved SDD candidate verified all 235 previously locked files. Two unapproved Rewards drafts remain outside that candidate.
- FIN-01 checks 0, missing, a negative value, 9007199254740993 and hundredths. FIN-06 covers invalid input, the 1 and 5000000 limits, repeat submit during a pending response, and preserving 12345 VND and operationId on a controlled 429 followed by successful retry.
- FIN-17 uses a tutor with settled earnings from four confirmed lessons. Whole payouts run in TE-E07-01. A 0.50 VND request first receives a 409 quote without preselection. Editing clears it. Declining returns 200 no_payout. Accepting receives 503 with a request ID. Neither choice starts processing or changes the journal. No live donation is asserted.

## Inputs
- `docs/planning/v4.3/evidence/s4-amounts-w7-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-amounts-w7-20261212/payout-limits-e07-01.tap` | sha256: `de8506fbd25f6c097fd08d55e5e0ae0d6e407717fbbbb06613e5bc6613285238`
- `docs/planning/v4.3/evidence/s4-amounts-w7-20261212/web-regression-result.json` | sha256: `975bcfbdd9ce713346c7c76dc1ef4514f09269af01c104da107a8e2848dcd00b`

## Reports
- `docs/planning/v4.3/evidence/s4-amounts-w7-20261212/report-01-payout-limits-e07-01-tap.json`
