# Verification (s4-notice-w5-20261212)

- Build: `s4-w5:b38665b962195aadc41790d9cb5726a7ce42c2005232a1e97281693e778132f7`
- Build SHA256: `b38665b962195aadc41790d9cb5726a7ce42c2005232a1e97281693e778132f7`

## Notes
- W5 isolated Desktop API mode using tmp/s3-integrated/apps/api/dist-v16. The first group ran 19/20 successfully. The Demo parity case initially lacked its required artifact. That case passed with the pre-existing S2_CLASS_MATRIX_DEMO_DIST=tmp/s3-integrated/v18-demo-dist. It measures Demo parity only.
- FIN-25 passed independently on W5 in s4-financial-notice.live.test.mjs. A stale classroom link reached the localized missing-class page, badge counts persisted across refresh, the next identity saw only its own notices, and no chat navigation occurred. The source fix is 22c4d75.

## Inputs
- `docs/planning/v4.3/evidence/s4-notice-w5-20261212/build-result.json` | sha256: `6d273e7d0ca251d28fcfcfa6d9deb2c4eea3ccccbaa2aef6e6bbb3097d9a0d60`
- `docs/planning/v4.3/evidence/s4-notice-w5-20261212/notice-domain-result.json` | sha256: `55afc5c6d35198050809c45bf9cc0b701207c36cd00293326623b02195af2283`
- `docs/planning/v4.3/evidence/s4-notice-w5-20261212/df-retry-01.tap` | sha256: `6a49708f810ae1a7149ffbf97ce1fb8140eaa25aba605dd6233c17fbe3442d89`
- `docs/planning/v4.3/evidence/s4-notice-w5-20261212/notice-standalone-01.tap` | sha256: `12bd3f4b185fed73188b54ea87d0ef8f00d95c82bb70bc50a33b30dcb7c2181e`

## Reports
- `docs/planning/v4.3/evidence/s4-notice-w5-20261212/report-01-notice-standalone-01-tap.json`
