# payOS wallet topups — implementation and verification

Updated: 2026-10-27. Scope: Learner/Tutor deposits and Admin payment tracking.

**Verdict: IMPLEMENTED, MIGRATED TO STAGING; LIVE DEPOSIT E2E BLOCKED. Not production-ready or certified to a banking security standard.**

## Approved contract

- Active, identity-verified Learner/Tutor accounts may create topups. No client-assigned identity status or owner.
- Minimum 10,000 VND. No business maximum or deposit fee. Amounts use canonical decimal strings; the provider's JSON-number representation is limited to `Number.MAX_SAFE_INTEGER` (9,007,199,254,740,991 VND), a technical limit.
- Credit exactly the order amount only after a valid signed bank receipt and a matching signed payOS lookup show `PAID` with the exact total paid. Under/overpayment stays pending reconciliation; no automatic credit or refund of a difference.
- The approved teaching-income fee of 10% is not a deposit fee. This change does not alter settlement/escrow fee policy or implement real payouts.
- Frontend redirects and query parameters never authorize wallet credit.

Basis: [API specification](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit), wallet sections 1.11/2.9 and Admin finance 3.8, plus the user's subsequent decisions above.

## API and frontend mapping

| Method | Endpoint | Access | Implementation / actual verification |
|---|---|---|---|
| GET | `/api/wallet/me` | Own Learner/Tutor | Existing posted-ledger balances; additive `topup` capability. Anonymous HTTP 401 checked. |
| GET | `/api/wallet/me/transactions` | Own Learner/Tutor | Reuses existing posted-ledger history, pagination and filters; no second wallet ledger. No successful authenticated live deposit flow checked. |
| GET | `/api/wallet/me/transactions/:id` | Own Learner/Tutor | Existing owned transaction detail, reused unchanged. |
| POST | `/api/payments/intents` | Active verified Learner/Tutor, cookie CSRF or verified Bearer | UUIDv4 operation receipt + durable intent committed before provider I/O. Amount/owner/state validation. Anonymous HTTP 401 checked; successful payOS checkout NOT RUN. |
| GET | `/api/payments/intents` | Own Learner/Tutor | Scoped RPC, date/status/order filters, server pagination. Live authenticated HTTP NOT RUN. |
| GET | `/api/payments/:id` | Own Learner/Tutor | Scoped payment detail. Cross-account SQL read denied in rollback test. |
| POST | `/api/payments/:id/reconcile` | Own Learner/Tutor, normal CSRF | Signed lookup and retries of that owner's persisted signed receipts only. Return parameters alone cannot create a receipt. |
| POST | `/api/requests/:requestId/fund` | Learner, existing ownership/KYC rules | Existing sandbox flow retained; payOS mode blocks the reservation with `REAL_TUITION_FUNDING_NOT_ENABLED`. |
| POST | `/api/classes/:classId/applications/:applicationId/accept` | Learner, existing ownership/KYC rules | Same shared reservation guard prevents simulated escrow from consuming real deposits. |
| POST | `/api/commercial-offers/:offerId/accept` | Learner, existing ownership/KYC rules | Same shared reservation guard; no half-committed match/reservation. |
| POST | `/api/payments/webhooks/payos` | Public transport; body HMAC required | Minimized signed receipt persisted before lookup. Invalid signature unit/HTTP checks; real provider callback NOT RUN. |
| GET | `/api/admin/finance/payments` | `admin` | Paginated topup list, provider state, review code, outstanding receipts and ledger link. No Admin balance setter. Anonymous HTTP 401 and wrong-role SQL denial checked. |

LearnerWallet and TutorWallet select the payOS panel from the backend capability, including when the old sandbox is disabled. The panel keeps a stable operation ID after ambiguous failures, provides hosted checkout and manual reconciliation, and reloads wallet data only after backend confirmation. Session storage contains only operation ID/amount/currency, never credentials. `/payments/return` routes by the authenticated role and ignores provider query parameters. Admin Finance has a payOS history tab and a link to the actual posted ledger entries.

## Persistence and money boundary

Applied to **`gxplhjprdiomwdrmjwge` only**, with migration history checked after application:

| Version | Migration | Purpose |
|---|---|---|
| `20261026161339` | `payos_wallet_topups` | Private order/intent mapping, minimized receipt metadata, narrowly granted prepare/link/read/list/event/post/admin RPCs. Reuses public payment intents, provider events and the existing ledger. |
| `20261026161848` | `payos_receipt_retry_fairness` | Bounded retry claims with `FOR UPDATE SKIP LOCKED`, five-minute leases, due-time index, owner-scoped manual retries and binding reads under the intent lock. |
| `20261026162735` | `payos_close_credited_receipts` | Atomically closes earlier received partial-payment receipts after one exact full credit; preserves processed evidence and posted ledger entries. |
| `20261026171104` | `payos_late_payment_reconciliation` | Retries newly received evidence even after the original credit; flags late differences for Admin review without changing that credit. Excess signed receipt totals block posting from a stale provider snapshot. |

- Intent/event locks serialize credit for an order. Financial account locks use deterministic account-ID order.
- A posted deposit has two balancing entries: negative payment clearing and positive user available. No balance-column updates.
- Deterministic ledger idempotency key, provider-reference uniqueness, changed-payload replay rejection and existing posted-ledger guards protect retries.
- Ledger posting, processed event, successful intent and audit write are one DB transaction. A simulated error after posting rolls back all of them.
- `payos_topups` and `payos_receipts` have RLS and FORCE RLS. PUBLIC/anon/authenticated/runtime direct table access is revoked. Runtime gets only reviewed security-definer RPCs with `search_path=pg_catalog`; internal result/owner helpers are not executable by it.
- Database functions trust the backend verification boundary. Their existence alone is not proof of an authentic bank transfer.
- Receipt retries survive process restart. Partial/overpaid receipts remain reconcilable instead of causing blind resubmission. Admin resolution of amount mismatches is deliberately not implemented without a separate approved workflow.

Recovery: stop payment writers and preserve intents/events/ledger/audit; diagnose and apply an additive fix. No down migration or data deletion after a bank payment. A managed backup restore was not exercised. **Do not re-enable the old simulator on a database containing real payOS funds.** The simulator is disabled while `PAYOS_ENABLED=true`; real escrow/payout integration remains a separate release gate.

The shared tuition reservation helper in `ClassesService` also returns `503 REAL_TUITION_FUNDING_NOT_ENABLED` in payOS mode. This covers direct-request funding and application/commercial-offer acceptance, preventing their older SQL simulator from holding real-deposit funds. Their existing sandbox behavior remains available when payOS is not selected. Existing unfunded request creation is unaffected. These booking/earnings/payout flows are not represented as ready for real money.

## Root causes fixed during review

1. Old deposit processing was a staging simulator, not a payOS integration. The new adapter does not use its fake callback/credit path.
2. SDK 2.0.5 skips response-signature verification when a successful response has no signature. A regression test reproduced the unsafe acceptance. The adapter now requires a signature, uses SDK canonicalization and constant-time HMAC comparison for API responses and webhooks. Redirects to other provider origins are rejected; SDK logs/retries are disabled.
3. Actual merchant read-only lookup returned HTTP 200, code `101`, `Mã thanh toán không tồn tại`. The initial adapter did not recognize this response and could not proceed to order creation. It now recognizes this exact response (or HTTP 404), without treating unrelated provider errors as permission to POST.
4. A full payment assembled from partial receipts left old receipts perpetually queued. PostgreSQL regression reproduced this; follow-up migration closes them atomically after valid credit.
5. The old sandbox-only deposit button condition blocked payOS UI. Both wallet buttons now honor the payOS capability; render tests cover enabled/disabled cases.
6. Three new routes were missing from the endpoint inventory. OpenAPI and the affected inventory contracts are synchronized.
7. Newly received money after an already-credited order was excluded from retry claims, and a stale lookup could overlook a newer excess receipt. PostgreSQL regression reproduced the missing retry. The fourth migration makes these receipts retryable, checks the sum of signed receipts under the order lock, and audits late differences without additional credit. The UI distinguishes the original successful credit from its outstanding reconciliation.
8. Class funding used a direct SQL reservation path outside the payment-controller simulator switch. It is now explicitly blocked in payOS mode before any reservation call, with a regression checking that no financial SQL runs at that boundary.

## Verification actually executed

| Check | Result | Evidence / limit |
|---|---|---|
| Backend `npm run build` | PASS | NestJS compilation after adapter changes. |
| Backend `npx tsc --noEmit --incremental false` | PASS | Includes the new unit-test code; no DB/migration side effect. |
| Focused backend + OpenAPI Vitest | PASS, 282 tests / 11 files | `npx vitest run src/payments/ src/wallet/ src/admin/finance/admin-finance.service.spec.ts src/classes/classes.service.spec.ts test/openapi.spec.ts --maxWorkers=1`. No claim of provider E2E from these adapters/mocks. |
| Frontend `npm run build` | PASS | Existing large-chunk warning remains. |
| Frontend focused Node tests | PASS, 77 tests | Payments API formatting/errors, existing Learner/Tutor API loaders, funding and Admin demo regressions. Demo tests are not live Admin/payment proof. |
| Frontend wallet render tests | PASS, 4 tests | `node --test tests/payos-wallet-render.test.js`; synthetic React contexts, no bank/DB claim. |
| Scoped type-aware oxlint | PASS | New provider/service/tests and affected DTO/wallet/Admin files. Final test additions checked separately. Full-repository lint not run. |
| Staging PostgreSQL rollback test | PASS, 18 checks | `apps/api/test/payos-rollback.sql`, executed against real Staging SQL. Historical synthetic intents, unverified fixture users, all rolled back. Includes under/overpaid holds, late receipts, stale lookup totals, replay, atomic rollback, balanced credit and once-only posting. Not a genuine bank receipt or multi-connection race. |
| Restricted runtime connection | PASS, 6 checks | `node test/payos-runtime.mjs`: real `tnm_backend`; direct ledger write, private table/helper access, absent actor/receipt and unverified-account creation rejected with actual SQLSTATEs. |
| Real NestJS anonymous HTTP | PASS, 4 checks | `node test/payos-anonymous-smoke.mjs`; wallet/create/Admin require login; invalid webhook rejected. The final probe enables payOS only inside that pinned test process to exercise the actual HMAC rejection path. No successful login/payment action is established. |
| Merchant read-only HTTP | CONFIRMED | Two GET lookups, HTTP 200 / provider code `101` / missing-payment description. No order created. This does not verify a real signed success response or successful credit. |
| Dedicated gateway `nginx -t` | PASS | Separate config/prefix, loopback port 19091. Initially failed due missing runtime temp/log directories; directories created, rerun passed. No Regula config edits. |
| Loopback gateway HTTP | PASS, 5 checks | `node test/payos-gateway-smoke.mjs`: fixed 303 return redirect without provider query parameters, wallet/login routes 404, webhook GET 403, oversized upload 413. No backend/provider success is implied. |
| Real checkout, bank transfer, provider callback, end-to-end balance update | BLOCKED / NOT RUN | Public webhook not active; no verified Learner/Tutor fixture. |
| Genuine multi-connection financial race / managed restore / browser checkout | NOT RUN | Sequential idempotency and lease tests do not prove concurrency or real payment acceptance. |

Post-test SQL: users **2**, payment intents **0**, ledger transactions **0**, payOS receipts **0**, payOS audit rows **0**. Authoritative balance hash before/after: `61d7088a07d71be72743dd81cfd90e3e`. Rolled-back fixture sequences may advance normally. No existing account, wallet balance, ledger or audit record was deleted or overwritten.

Local sanitized evidence is stored in Git-ignored `artifacts/staging-test/payos-verification.local.json`. No passwords, merchant secrets, cookies, tokens or raw bank messages belong in that artifact.

## Configuration and remaining gates

The three merchant secrets are now present in `apps/api/.env`; they were not printed or committed. `PAYOS_ENABLED` remains false and `PAYOS_RETURN_URL` is not yet set. Existing frontend origin is `http://127.0.0.1:5173`; no CORS/CSRF/cookie origin was weakened or changed.

Do not rotate the merchant channel/checksum key while its outstanding payments still require that key without a reviewed reconciliation/key-rotation plan. Historical funds and invoices cannot be discarded. No real-bank refund, payout, late-difference resolution or key-rotation workflow was exercised by this deposit rollout.

Prepared `infra/nginx/payos-webhook-gateway.conf` for a **separate** Nginx instance on free loopback port **19091**, with proposed public HTTPS port **10000**. It exposes only:

- POST `/api/payments/webhooks/payos` → local NestJS 3000, max 64 KiB, no proxy retries, strips cookies/authorization/forwarding headers.
- GET/HEAD `/payments/return` → a fixed 303 redirect to the existing local frontend return route, discarding all provider query parameters. This preserves the desktop browser's local login. It is a local-development return path, not a deployed public frontend or a mobile-device loopback solution.
- Other routes return 404. Request access logging is off. The Regula Nginx instance, Tailscale 443/8443 and existing Cloudflare/Codex tunnel were not changed.

**BLOCKED:** the execution policy rejected starting this gateway together with `tailscale funnel --bg --https=10000 ...`, returning only `blocked by policy`. No alternative tunnel was used to bypass that rejection. A narrower, loopback-only Nginx start was allowed and completed; the five local routing checks above passed. Public exposure was not retried. Proposed `https://desktop-2pvv6q2.tail801f9f.ts.net:10000` is **not an active/verified public endpoint**.

Once the public-ingress action is allowed, exact remaining activation sequence:

1. The dedicated loopback Nginx instance is running with prefix `artifacts/staging-test/payos-gateway/` and the checked config above. After a machine restart, start only that instance; do not reload/replace Regula.
2. Expose **only that gateway** on HTTPS 10000, then verify reachability from outside the tailnet and ensure arbitrary API routes remain inaccessible.
3. Set backend `PAYOS_RETURN_URL=<verified HTTPS gateway>/payments/return`, then `PAYOS_ENABLED=true`. Keep all three merchant keys backend-only. Restart the normal NestJS process after build; run the existing local frontend normally. These values were not written before public reachability was established.
4. Register `<verified HTTPS gateway>/api/payments/webhooks/payos` on the intended payOS channel; its signed setup callback may be acknowledged without credit for an unknown order. Webhook registration was NOT performed while the URL was unavailable.
5. Use a genuinely verified active Learner and Tutor. Current Staging SQL reports **zero** eligible accounts. Do not force KYC or fake identity/provider results.
6. Perform an explicitly approved small real transfer; verify signature, signed lookup, one posted double-entry transaction, one successful intent, owner wallet/history/Admin rows, duplicate callback and concurrency behavior. Preserve all bank/ledger evidence.

Exact local-only Nginx restart command (the runtime directories were already prepared):

```powershell
Start-Process -FilePath 'C:\tools\nginx\nginx.exe' -ArgumentList @('-p','D:/IE106_tutor_near_me/artifacts/staging-test/payos-gateway/','-c','D:/IE106_tutor_near_me/infra/nginx/payos-webhook-gateway.conf') -WindowStyle Hidden
```

The public-ingress command still requires execution outside the rejected action; it has **not** completed:

```powershell
tailscale funnel --bg --https=10000 http://127.0.0.1:19091
```

To stop only this gateway, use `C:\tools\nginx\nginx.exe -p D:/IE106_tutor_near_me/artifacts/staging-test/payos-gateway/ -c D:/IE106_tutor_near_me/infra/nginx/payos-webhook-gateway.conf -s quit`. Never stop all Nginx processes, which would interrupt Regula.

payOS provides no separate sandbox: [official environment documentation](https://payos.vn/docs/moi-truong-test/). Merchant API is [the official API](https://payos.vn/docs/api/); SDK source is [payOSHQ/payos-lib-node](https://github.com/payOSHQ/payos-lib-node). The historical staging simulator is not proof of banking integration. Production Supabase and real payout/refund providers were not accessed or modified.

## Changed files

- Backend configuration/dependency: `apps/api/.env.example`, `package.json`, `package-lock.json` (pins `@payos/node` 2.0.5).
- Payment boundary: `apps/api/src/payments/payos-provider.ts`, `payos-topup.service.ts`, `payments.controller.ts`, `payments.module.ts`, `payments.service.ts`, `dto/payment.dto.ts`.
- Consumer safety: `apps/api/src/classes/classes.service.ts` (real-deposit/simulator funding separation).
- Wallet/Admin: `apps/api/src/wallet/wallet.service.ts`, `apps/api/src/admin/admin-query.dto.ts`, `apps/api/src/admin/finance/admin-finance.controller.ts`, `admin-finance.service.ts`.
- Backend tests/evidence runners: `apps/api/src/payments/payos-provider.spec.ts`, `payos-topup.service.spec.ts`, `payment-validation.spec.ts`, `apps/api/src/wallet/wallet-summary.spec.ts`, `apps/api/test/payos-rollback.sql`, `payos-runtime.mjs`, `payos-anonymous-smoke.mjs`, `payos-gateway-smoke.mjs`.
- Frontend: `apps/web/src/App.jsx`, `api/payments.js`, `features/domain/LiveDomainContext.jsx`, `features/wallet/PayosTopupPanel.jsx`, `features/learner/LearnerWallet.jsx`, `features/tutor/TutorWallet.jsx`, `features/admin/AdminApiWorkspace.jsx`, `apps/web/tests/payments-api.test.js`, `payos-wallet-render.test.js`.
- Infrastructure: `infra/nginx/payos-webhook-gateway.conf`; ignored local Nginx validation directories under `artifacts/staging-test/payos-gateway/`.
- OpenAPI/inventory: `apps/api/test/export-openapi.mjs`, `openapi-responses.mjs`, `openapi.spec.ts`, `docs/api/openapi.json`, `PRODUCTION_ENDPOINT_INVENTORY.md`, `full-api-conformance.json` and this report.
- Four SQL migration files listed above. No Prisma model change, Docker, Production change, commit or push. Existing unrelated mobile change was preserved.
