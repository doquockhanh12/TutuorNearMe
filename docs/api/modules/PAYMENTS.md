# Payments — API specification

## Staging sandbox implementation — 2026-10-17

The current user task explicitly authorizes a conservative money simulator for two named Staging fixture accounts only. [Wallet completion report](../WALLET_STAGING_COMPLETION_REPORT.md) records the actual migration/HTTP/browser results and limits. The older production-provider backlog below remains unimplemented for real money.

Sandbox operations/events live in private `tnm_private.wallet_sandbox_*` tables and post balanced entries into the existing Staging ledger. They are not inserted as real provider receipts or bank-verified payouts. Every API money write is disabled on Production or mismatched Auth/database projects. No public client can submit a successful payment state; the backend adapter delivers a signed raw-body callback.

Source adds: owned transaction detail, payment intent create/list/detail/process/refund, payout create/list/cancel, owned escrow list/fund/settle and signed provider webhook. Sandbox top-up maximum 5m VND, payout maximum 50m VND; KYC/active/Tutor approval and explicit fixture allowlist enforced again in SQL. Fee is zero only inside sandbox. Future hold release does not cancel a booking; real refund/cancellation/settlement policy is unchanged. Completion and financial settlement remain separate commands.

## Implementation record — 2026-10-13

Owned posted wallet/transaction reads remain available. Provider-backed money movement, escrow settlement, refunds and payouts stay blocked; this batch creates no fake financial operations. See [current production report](../PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](../openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> Ưu tiên: **P1** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

PAY-01/PAY-02 đã có source chỉ đọc theo [batch GET](../READ_ONLY_API_CONTRACTS.md); các API ghi/thanh toán còn là **backlog**, chưa triển khai cổng thanh toán thực. `BigInt` giá trị tiền minor unit do server tính, webhook phải xác minh chữ ký raw body, lưu sự kiện và ledger idempotent.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [PAY-01](#pay-01) | `GET /api/wallet/me` | Source implemented; live pending |
| [PAY-02](#pay-02) | `GET /api/wallet/me/transactions` | Source implemented; live pending |
| [PAY-03](#pay-03) | `POST /api/payments/intents` | Đề xuất |
| [PAY-04](#pay-04) | `POST /api/payments/webhooks/provider` | Đề xuất |
| [PAY-05](#pay-05) | `POST /api/payout-requests` | Đề xuất |
| [PAY-06](#pay-06) | `GET /api/payout-requests` | Đề xuất |
| [PAY-07](#pay-07) | `POST /api/payments/:paymentId/refund-request` | Đề xuất |

## Chi tiết từng API

<a id="pay-01"></a>
### PAY-01 — `GET /api/wallet/me`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Chỉ số dư của chính user; tách confirmed funds vs illustration.
- [ ] **Đúng quyền:** learner/tutor.
- [ ] **Input:** access cookie.
- [x] **Output GET hiện hành:** 200 `{data: AccountBalance[]}` từ owned user_available accounts/view, tiền dạng decimal string; không tự suy held funds. Breakdown held còn chờ mapping/policy.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** ledger is source of truth; numeric money handling; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="pay-02"></a>
### PAY-02 — `GET /api/wallet/me/transactions`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Trả giao dịch thuộc user; không tiết lộ provider credentials.
- [ ] **Đúng quyền:** learner/tutor.
- [ ] **Input:** page/date/status.
- [ ] **Output:** 200 paginated immutable ledger.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** scope + ledger reconciliation; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="pay-03"></a>
### PAY-03 — `POST /api/payments/intents`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Backend tính lại amount theo authoritative state; không tin amount browser.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** requestId hoặc escrowId, paymentMethod, Idempotency-Key; server tính amount/currency từ dữ liệu đã chốt, không tin số tiền gửi từ trình duyệt.
- [ ] **Output:** 201 payment intent client-safe fields.
- [ ] **Lỗi:** 400/403/409/429.
- [ ] **Chứng minh:** payment provider secret backend only; idempotency required; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="pay-04"></a>
### PAY-04 — `POST /api/payments/webhooks/provider`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Verify chữ ký raw body, event dedupe, atomic ledger update; không sử dụng public CSRF thông thường.
- [ ] **Đúng quyền:** provider signed request (không phải user AuthGuard).
- [ ] **Input:** raw payload + signature.
- [ ] **Output:** 2xx acknowledgement theo contract provider.
- [ ] **Lỗi:** 400/401/409/5xx.
- [ ] **Chứng minh:** design specific exemption for global guards with strict signature verification, replay protection; thêm unit + HTTP test + E2E theo rủi ro.

- [ ] `@Public` chỉ bỏ qua JWT; webhook cần exemption CSRF riêng **được giới hạn route** và HMAC/signature verification bắt buộc; không nhận update bằng webhook giả.
- [ ] Xác minh chữ ký bằng raw request body, chống replay, event ID unique, DB tx idempotent.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="pay-05"></a>
### PAY-05 — `POST /api/payout-requests`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Gia sư yêu cầu rút tiền đủ điều kiện.
- [ ] **Đúng quyền:** Tutor đã xác minh + CSRF + xác thực bổ sung nếu policy.
- [ ] **Input:** amountMinor lấy từ số dư khả dụng server; bankAccountId đã verified; Idempotency-Key.
- [ ] **Output:** 201 payoutRequest.
- [ ] **DB mapping:** `payout_requests, financial_accounts, bank_accounts, ledger_transactions`.
- [ ] **Bảo mật / edge cases:** Chống rút lặp, số dư âm, chuyển tiền đến tài khoản chưa xác minh.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="pay-06"></a>
### PAY-06 — `GET /api/payout-requests`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Xem trạng thái rút tiền của chính gia sư.
- [ ] **Đúng quyền:** Tutor owner.
- [ ] **Input:** cursor/status.
- [ ] **Output:** 200 paginated payout requests.
- [ ] **DB mapping:** `payout_requests`.
- [ ] **Bảo mật / edge cases:** Không lộ bank account number; ownership ở DB query.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="pay-07"></a>
### PAY-07 — `POST /api/payments/:paymentId/refund-request`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Đề nghị hoàn tiền theo policy, không ghi tăng số dư trực tiếp.
- [ ] **Đúng quyền:** Learner participant + CSRF.
- [ ] **Input:** reason, paymentId, Idempotency-Key.
- [ ] **Output:** 202 pending refund assessment.
- [ ] **DB mapping:** `payment_intents, ledger_transactions, escrows`.
- [ ] **Bảo mật / edge cases:** Refund chỉ khi nghiệp vụ cho phép, xử lý webhook và ledger một lần.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
