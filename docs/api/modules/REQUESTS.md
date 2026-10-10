# Requests — API specification

> Ưu tiên: **P0** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Đặt lịch theo đề xuất buổi học đã niêm yết, **giá cố định và lịch cố định**. Không có API `offer`, `counter-offer`, `deal`, `negotiation`; server chụp fee snapshot và bảo đảm transaction.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [REQ-01](#req-01) | `POST /api/requests` | Đề xuất |
| [REQ-02](#req-02) | `GET /api/requests` | Source implemented; live pending |
| [REQ-03](#req-03) | `GET /api/requests/:requestId` | Source implemented; live pending |
| [REQ-04](#req-04) | `POST /api/requests/:requestId/cancel` | Đề xuất |
| [REQ-05](#req-05) | `POST /api/requests/:requestId/accept` | Đề xuất |
| [REQ-06](#req-06) | `POST /api/requests/:requestId/reject` | Đề xuất |

## Chi tiết từng API

<a id="req-01"></a>
### REQ-01 — `POST /api/requests`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Tạo request thuộc learner và tutor đã chọn; validate slot, future clock, session duration.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId/offeringId, mục tiêu, môn/cấp độ/hình thức/khu vực và ID các lịch mở có sẵn. **Không nhận học phí tùy ý từ client**; backend đọc và chụp snapshot mức giá niêm yết.
- [ ] **Output:** 201 `{ id, status, ... }`.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** DB transaction, race prevention, input server validation; thêm unit + HTTP test + E2E theo rủi ro.

**Hợp đồng nghiệp vụ đã chốt:** giá là niêm yết theo Tutor Offering (`fee_minor`, `currency`) hoặc bảng giá hiện hành được backend xác định; giờ là slot còn mở. Backend xác minh `tutor_id`, `offering_id`, thời lượng 45/90 nếu áp dụng và chọn đúng slot.
- [ ] Phần tiền trong request được snapshot một lần (`fee_per_session_minor`); không nhận `customPrice`/`counterOffer`.
- [ ] Chặn slot quá khứ, trùng, lệch múi giờ, slot bị booked, tutor chưa verified/approved.
- [ ] `POST` có idempotency key hoặc chính sách retry chống request trùng.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="req-02"></a>
### REQ-02 — `GET /api/requests`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Learner thấy của mình; tutor thấy request liên quan, không lộ tài khoản khác.
- [ ] **Đúng quyền:** learner/tutor, chỉ owned/assigned.
- [ ] **Input:** status, page, date range.
- [ ] **Output:** 200 paginated requests.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** query scope server-side; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="req-03"></a>
### REQ-03 — `GET /api/requests/:requestId`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Trả chi tiết nếu là learner/tutor được liên kết hoặc role có quyền.
- [ ] **Đúng quyền:** participant hoặc admin có quyền.
- [ ] **Input:** requestId.
- [ ] **Output:** 200 request detail + allowed actions.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** test IDOR dùng request ID người khác; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="req-04"></a>
### REQ-04 — `POST /api/requests/:requestId/cancel`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chỉ cancel pending theo behavior UI; transaction kiểm tra chuyển trạng thái.
- [ ] **Đúng quyền:** learner owner + CSRF.
- [ ] **Input:** requestId, optional reason.
- [ ] **Output:** 200/204 changed status.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** retry/idempotency, race with tutor accept; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="req-05"></a>
### REQ-05 — `POST /api/requests/:requestId/accept`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Atomic accept tạo lessons, khóa/xác minh overlap và cập nhật availability; tránh accept lặp.
- [ ] **Đúng quyền:** tutor assigned + CSRF.
- [ ] **Input:** requestId, requestId; chốt cách xác nhận các slot đã chọn trong request. Không cho tutor đàm phán/đặt mức giá hay lịch thay thế qua endpoint này.
- [ ] **Output:** 200 accepted + linked lessons.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** DB unique/transaction; double-click/replay; thêm unit + HTTP test + E2E theo rủi ro.

**Giao dịch cần atomic:** kiểm tutor sở hữu request, trạng thái pending, toàn bộ các slot đã chốt còn hợp lệ, tạo `confirmed_schedule_slots` và `lessons`, cập nhật request và lịch, snapshot học phí; lỗi ở bất kỳ bước nào thì rollback.
- [ ] Hành động lặp không nhân đôi `lessons`; hai request cạnh tranh một slot chỉ một thành công.
- [ ] Không chấp nhận body thay phí hay thêm slot tùy ý.
- [ ] Chốt quy tắc nhận tất cả slot trong request hay cho chọn subset; mặc định chưa cho code subset nếu chưa duyệt.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="req-06"></a>
### REQ-06 — `POST /api/requests/:requestId/reject`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Reject chỉ khi state cho phép, không đồng nghĩa tutor cancellation.
- [ ] **Đúng quyền:** tutor assigned + CSRF.
- [ ] **Input:** requestId, reason nếu bắt buộc.
- [ ] **Output:** 200/204 rejected.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** audit status transition; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
