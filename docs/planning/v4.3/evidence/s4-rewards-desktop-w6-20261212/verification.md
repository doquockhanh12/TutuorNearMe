# Verification (s4-rewards-desktop-w6-20261212)

- Build: `s4-w6:511cc264e6336e4d65e7fa6c7e1a0a5cc897ef3efca07136b333486d2fd8c962`
- Build SHA256: `511cc264e6336e4d65e7fa6c7e1a0a5cc897ef3efca07136b333486d2fd8c962`

## Notes
- W6 desktop 1440 by 900. Run rewards-qa-01 passed all 12 cases using tmp/s3-integrated/apps/api/dist-v16 and a temporary loopback simulator. Tests used s4-rewards-desktop.live.test.mjs, s4-rewards-routes.live.test.mjs and s4-admin-finance.live.test.mjs. Source change 04d4586 deferred the Admin review panel.
- The W3 comparison in s4-rewards-desktop-baseline-20261212 measured 1615420 initial script bytes including the 71769 byte shared Admin module. W6 initially loaded 1592230 bytes including a 47491 byte shared module. The separate 25033 byte panel loads only when opened. These are decoded response bytes.
- One local sample measured 950 ms to overview and 547 ms from activation to the queue heading, compared with 1300 ms and 228 ms on W3. Scheduling and caching can affect those timings. This establishes deferred loading, not a field speed guarantee.
- The route checks prove live calls and controlled error handling, without proving the financial outcome of either full Rewards E2E.

## Inputs
- `docs/planning/v4.3/evidence/s4-rewards-desktop-w6-20261212/build-result.json` | sha256: `d8040505bdb7c2c9a86255c98ab1ad6e42f24ecec65bbae2136eb48f8d1b3897`
- `docs/planning/v4.3/evidence/s4-rewards-desktop-w6-20261212/rewards-qa-01.tap` | sha256: `49a27176a592dd738ccab9b65c40f384e0702bacf162bf65918b9fd376727a9f`

## Reports
- None (archive only)
