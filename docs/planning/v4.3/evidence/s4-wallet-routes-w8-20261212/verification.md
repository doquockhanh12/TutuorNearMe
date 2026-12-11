# Verification (s4-wallet-routes-w8-20261212)

- Build: `s4-w8:35fe358ef8a6863ebc4b1e11a0aaa9c544ff9f2de19dd04c2698b2ed0602e6f4`
- Build SHA256: `35fe358ef8a6863ebc4b1e11a0aaa9c544ff9f2de19dd04c2698b2ed0602e6f4`

## Notes
- Desktop Chromium 1440x900 only. W8 uses API mode with the isolated dist-v16 API and synthetic ledger. Approved overlay matches 4ab3ddf. SDD verifier checked 243 approved hashes after the fee test. Test-only drafts for other criteria were outside the candidate.
- Red 8203c0c reproduced both wallet requests in each opposite-role path before redirect. After the shared loader fix the S4_ROUTE_GUARD trace has empty arrays for guest and both roles. Both correct roles page through 22 postings, open details and reload without console or page errors. For WEB-064 and API-117, compare an empty private API status against a zero cycle count, signed identity, 48-week policy and desktop reload. Role, query and requestId fault tests are mandatory supporting runs. A posted cycle detail requires API-118 separately.
- FIN-05 and FIN-24: hold a process call while the server record is pending. Assert one intent and one processing action. After the server credits 251000 VND drop the browser response. Reload and open the exact payment ID. Balance and history show the single posted credit. Complementary 503, retry, amount and operationId checks are in wallet-e07-01 and s4-desktop-faults-01. Signed simulator replay, invalid signature and disabled PayOS covered by TE-E07-02. Isolated signed PayOS adapter, underpaid and mismatched data, duplicate receipt and journal are also covered on unchanged backend by s4-finance-and-fund-w7-20261212/settlement-and-hooks.log and fund-payment-contracts.log. No real provider.
- DV-25: A and B are funded either side of a signed SuperAdmin settings revision. Both settle after the rate change. Stored fees, expected exact tutor and platform postings, one journal per class, replay and zero drift are verified. The branch only changed one frontend loader between this candidate and its source commit.
- S0 affected contract and proxy suite 13/13. Web regression 42/42 includes LGC-06. Cross-screen notices and class checks 20/20 include DF-01 through DF-06 and the separate pinned V18 Demo comparison. Guard and recovery suite 6/6. Payments and wallet 25/25. Faults, simulator and payout controls 22/22. Fee change 1/1. Each run uses its named log and the build fingerprint above. The real clock, service and database are isolated per profile. The Google stylesheet is served locally for console tests.

## Inputs
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/build-result.json` | sha256: `7d180bd492a59a115eb8c742d0717cdae95b347c3eb91a8e59a2482d4faf3b65`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/guard-network-01.tap` | sha256: `1b5bb5856a65a68cbff46258b8c3b5dc6c68ae823d2081df4d105577cd0e6d0d`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/wallet-e07-01.tap` | sha256: `af43c7000e71ead3e37f27dcc313e91dcfb0c31e71e029d41587d188ad0420f0`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/s4-desktop-faults-01.tap` | sha256: `82ecc02a5fdd6dd19cdf2b7e55d4cd07e6055d87be057f1cf58d14fa1a8b9598`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/fee-change-01.tap` | sha256: `0798088bbd89ee992e0ac7be7d2586cba3b1cff11dc470686aea384c8b297faa`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/web-regression-result.json` | sha256: `32ab2326934014c8b745f52dfde190a1d039b869d5495dbf7fd104ca3592d925`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/notice-domain-result.json` | sha256: `258ed7a7e2c20e8d521cd97bc50f6a8c247a75804e59c4cb8ac2ec23056358c8`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/s0-affected-01.tap` | sha256: `4629a430957d13dc67c5b4925e09fde627f724e30bca8954d515ef995d63c9ce`

## Reports
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/report-01-guard-network-01-tap.json`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/report-02-wallet-e07-01-tap.json`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/report-03-s4-desktop-faults-01-tap.json`
- `docs/planning/v4.3/evidence/s4-wallet-routes-w8-20261212/report-04-fee-change-01-tap.json`
