# Verification (s4-api-reads-w4-20261212)

- Build: `s4-w4:cae87f2aa81eddc72e6b97ceacea51acc78979ea97fefad56b74548bcd6cc6ff`
- Build SHA256: `cae87f2aa81eddc72e6b97ceacea51acc78979ea97fefad56b74548bcd6cc6ff`

## Notes
- The desktop build contains commit 99ccee7's wallet change and the W3 Admin screen. The backend is tmp/s3-integrated/apps/api/dist-v16. PayOS stayed disabled. Only the isolated simulator classified the temporary loopback database as eligible. The original profile ran separately against the same binaries.
- The first combined wallet/admin run passed 13 wallet cases. The three Admin cases failed in the setup hook. Their dedicated retry passed all three. The combined read and authority run then passed all 17 cases. SDD verified 235 hashes at c92d7be. Web regression passed 42 cases and TE-E07-01 passed once.
- Admin read evidence maps the first dedicated retry case to authenticated reads, invalid identifiers, query bounds, access denials and posted journal comparisons. Cases two and three verify desktop tabs, reload, and class reconciliation failure with a request ID. Case one of wallet-combined-03 additionally verifies signed Admin and SuperAdmin role separation for these routes.
- Wallet cases 3 and 6 through 11 cover deposit and posted balance reads, own and foreign IDs, query edge conditions, pagination and role-specific history. The outages-detail run covers 15 desktop failures, including two payment detail controls and the wallet transaction loading fix. For API-021 the outage check is in the Admin retry.
- For API-297 and API-298 the real browser followed request funding and made zero direct legacy calls. Direct checks on a bound four-lesson class returned 409 and 403 with unchanged rows and hold. Original profile settlement returned 503 with no ledger change. This is evidence from the isolated Staging/Test simulator, not a deployment.

## Inputs
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/build-result.json` | sha256: `574fb1be12cb9dbdfa09e21a08d5aa8126823de26dfd40cb722dc401815437bd`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/wallet-combined-03.tap` | sha256: `912fb346fdfafdf872762425e853a9971b0a42a830e7f55cbd5ddd1878d1edfe`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/guards-original-02.tap` | sha256: `e363135a738e6a176a3679076dc9c041ea3aef97da1fb4d698b0c883f0cdfb67`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/admin-retry-result.json` | sha256: `750ca22426cc0f8c7e09f3bb1679df55a77c9ca5bf34adc74283e109dea2c413`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/outages-detail-result.json` | sha256: `e74ed9182bff4c6f7974f314a177d738bb40a38d80223094eea40e7a385f7216`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/wallet-admin-result.json` | sha256: `cb2c3e9f327994369cea311340b7eaea70ae3a76c014461223babc3fd2dd611c`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/web-regression-result.json` | sha256: `750e3a378ff3712efb315ed005f799ea0e26e87b4644c0c15e956c5ed1c29eaf`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/e07-01-result.json` | sha256: `e32a9a7abfed86f2649c4be83e7908da29fe3a7e8c997867bdb7d88ed3269f26`

## Reports
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/report-01-wallet-combined-03-tap.json`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/report-02-guards-original-02-tap.json`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/report-03-admin-retry-result-json.json`
- `docs/planning/v4.3/evidence/s4-api-reads-w4-20261212/report-04-outages-detail-result-json.json`
