# Verification (s4-charity-race-w3-20261212)

- Build: `s4-w3:3b0c3bf1c6cd422bbeaa9805bab855870dcb64cfb27495de0f55cf6ea45020ea`
- Build SHA256: `3b0c3bf1c6cd422bbeaa9805bab855870dcb64cfb27495de0f55cf6ea45020ea`

## Notes
- Desktop only, simulated loopback with PayOS disabled. The API build was tmp/s3-integrated/apps/api/dist-v16. No production or provider actions.
- WEB-021 and WEB-027 use cases 4 through 8. Guests see the introduction without a balance fetch. Signed users see the real isolated zero. A controlled 503 shows unavailable with no fallback. A separate controlled decimal checks display. The Tutor-specific 503 still needs coverage. This run does not certify the Staging API.
- DV-24 reuses the unchanged filtered run s4-funding-race-01 from docs/planning/v4.3/evidence/s4-funding-race-20261212. Two sessions competed for 720000 VND. Exactly one succeeded and a replay preserved the same hold, while the other received 409 and had no ledger entry.

## Inputs
- `docs/planning/v4.3/evidence/s4-charity-race-w3-20261212/build-result.json` | sha256: `233f752f4b6fb8a1fee765ffdb4abe0b16138a8da9adbf92e1c9401933bab644`
- `docs/planning/v4.3/evidence/s4-charity-race-w3-20261212/dv24.tap` | sha256: `1a3a68a89fdd54301ed3fceee8830b903a8c96545fd508d2d7f33fb2a49fe95b`
- `docs/planning/v4.3/evidence/s4-charity-race-w3-20261212/rewards-admin-result.json` | sha256: `7a50c6707069bf26fb73d7a0a0bd37bf9f93b843e61b9a414a301207b720589c`

## Reports
- `docs/planning/v4.3/evidence/s4-charity-race-w3-20261212/report-01-dv24-tap.json`
- `docs/planning/v4.3/evidence/s4-charity-race-w3-20261212/report-02-rewards-admin-result-json.json`
