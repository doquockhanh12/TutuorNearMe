# Messaging — API specification

## Phase 1–2 current contract

Conversation start, fixed invitation create, safe transcript invitation metadata and pending reject/cancel now exist. Server creates custom_offer and fixed commercial offer atomically, closing the old source-message dependency. Existing text API/acceptance are retained; no negotiation, attachments or realtime provider. [Current contract and exact verification](../PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Source presence does not imply Cloud/live completion.

## Implementation record — 2026-10-13

Existing tutoring participant conversations support list/transcript/idempotent text send. Existing custom-offer transcript entries remain visible. New conversation/invitation initiation, attachments/realtime/retention are unresolved; negotiation is not implemented. See [current production report](../PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](../openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> Ưu tiên: **P2** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Chat phục vụ trao đổi hỗ trợ học tập/nhắc lịch, **không mang ý nghĩa thương lượng lại giờ và học phí**; access theo participant. Email/SMS/realtime đòi dịch vụ riêng.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [MSG-01](#msg-01) | `GET /api/conversations` | Đề xuất |
| [MSG-02](#msg-02) | `GET /api/conversations/:id/messages` | Đề xuất |
| [MSG-03](#msg-03) | `POST /api/conversations/:id/messages` | Đề xuất |
| [NTF-01](#ntf-01) | `GET /api/notifications` | Source implemented; live pending |
| [NTF-02](#ntf-02) | `PATCH /api/notifications/:id/read` | Đề xuất |

## Chi tiết từng API

<a id="msg-01"></a>
### MSG-01 — `GET /api/conversations`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Không lộ chat tài khoản khác; appeal-only session theo policy.
- [ ] **Đúng quyền:** learner/tutor/admin support theo quyền.
- [ ] **Input:** page.
- [ ] **Output:** 200 owned participant conversations.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** participant scope, pagination; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="msg-02"></a>
### MSG-02 — `GET /api/conversations/:id/messages`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Kiểm quyền tham gia trước khi đọc tin nhắn.
- [ ] **Đúng quyền:** conversation participant.
- [ ] **Input:** cursor, limit.
- [ ] **Output:** 200 chronological messages.
- [ ] **Lỗi:** 403/404.
- [ ] **Chứng minh:** IDOR, pagination; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="msg-03"></a>
### MSG-03 — `POST /api/conversations/:id/messages`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Validate kích thước, sanitize/anti-spam; realtime là giai đoạn riêng.
- [ ] **Đúng quyền:** conversation participant + CSRF.
- [ ] **Input:** text, attachments refs.
- [ ] **Output:** 201 created message.
- [ ] **Lỗi:** 400/403/404/429.
- [ ] **Chứng minh:** attachment ownership and rate limit; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="ntf-01"></a>
### NTF-01 — `GET /api/notifications`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Thông báo cá nhân từ sự kiện nghiệp vụ.
- [ ] **Đúng quyền:** authenticated.
- [ ] **Input:** status/page.
- [ ] **Output:** 200 owned notifications.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** no cross-user leak; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="ntf-02"></a>
### NTF-02 — `PATCH /api/notifications/:id/read`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Mark read idempotent chỉ thông báo của user.
- [ ] **Đúng quyền:** owner + CSRF.
- [ ] **Input:** notificationId.
- [ ] **Output:** 200/204.
- [ ] **Lỗi:** 403/404.
- [ ] **Chứng minh:** race/idempotency; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
