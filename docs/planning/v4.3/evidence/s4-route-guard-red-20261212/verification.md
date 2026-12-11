# Verification (s4-route-guard-red-20261212)

- Build: `s4-w7:9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`
- Build SHA256: `9bd71dc33d34c48ddaa33503bdb4a8349112e53e0e1a1ffb611fc9bfd9499413`

## Notes
- Phase 1. The account-guard-04 baseline is RED by design. Anonymous navigation makes zero calls. After a learner opens /tutor/wallet or a tutor opens /learner/wallet the router redirects correctly but the shared loader still requests /api/wallet/me and /api/wallet/me/transactions on the disallowed path. These are own-session reads. There is no evidence of another account's balance being returned.
- The separate tutor-reload-04 and network-02 cases pass on W7. They assert empty cycle data matches the signed tutor and DB following a full refresh, and a 251000 VND deposit credited by the server despite the aborted browser response stays a single posting after a detail read and reload.
- Prior draft runs only: account-routes-03 shared the same server between navigation stress and F5 checks and encountered the six-open SSE throttle. Isolated server profiles now separate the scenarios, with no changes to server quotas. network-01 saw an ambiguous selector, now scoped to the actual payment detail region.
- Each test entry uses the W7 API-mode desktop server, dist-v16 API and temporary DB via TNM_S4_SIMULATED=1 and node --import ./apps/web/tests/v4/s4-profile-hook.mjs --test --test-concurrency=1. No external checkout or Staging. This baseline has no tracker proof.

## Inputs
- `docs/planning/v4.3/evidence/s4-route-guard-red-20261212/build-result.json` | sha256: `e5ee64ca8fbea4f124182c908a47318298519fd7b0929a249ddc475c73cfb838`
- `docs/planning/v4.3/evidence/s4-route-guard-red-20261212/account-guard-04.tap` | sha256: `b094af213c724880f9471b6f49fad2a3cf4b959e94b338ec60f7ce96e284d651`
- `docs/planning/v4.3/evidence/s4-route-guard-red-20261212/tutor-reload-04.tap` | sha256: `1e35fcf25fcf0bf8691c6a1c15c05b9bc3420d1f37fb9e247328c6c0f935992d`
- `docs/planning/v4.3/evidence/s4-route-guard-red-20261212/network-02.tap` | sha256: `0d7ef9b2c9f0b1c76c8d802f61b726fda8e3276e4903c2a1827ae62024472200`
- `docs/planning/v4.3/evidence/s4-route-guard-red-20261212/account-routes-03.tap` | sha256: `ce0a977a6d0d3417b1983de1efbd08974f4d356f6f3ca53b4aaa0a02b1323d50`
- `docs/planning/v4.3/evidence/s4-route-guard-red-20261212/network-01.tap` | sha256: `14631ef9e0cd88494c1a9a2b4f71dafb1eefe2614c1e8e4ea3a6fb4c4399f1fc`

## Reports
- None (archive only)
