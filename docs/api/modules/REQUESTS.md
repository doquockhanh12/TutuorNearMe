# Requests — API specification

> Ưu tiên: **P0** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Đặt lịch theo buổi học đã niêm yết, **giá cố định do người tạo lớp đặt và lịch cố định**. Không counter-offer/deal/negotiation. Commercial invitation chỉ dùng giá lớp đã có, không chọn giá độc lập. Xem [Class Tuition](CLASS_TUITION.md) cho contract source mới nhất; server chụp fee snapshot trong transaction.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [REQ-01](#req-01) | `POST /api/requests` | Source implemented; unit/HTTP PASS; DB/live pending |
| [REQ-02](#req-02) | `GET /api/requests` | Source implemented; live pending |
| [REQ-03](#req-03) | `GET /api/requests/:requestId` | Source implemented; live pending |
| [REQ-04](#req-04) | `POST /api/requests/:requestId/cancel` | Đề xuất |
| [REQ-05](#req-05) | `POST /api/requests/:requestId/accept` | Source implemented; unit/HTTP PASS; DB/live pending |
| [REQ-06](#req-06) | `POST /api/requests/:requestId/reject` | Đề xuất |

## Chi tiết từng API

<a id="req-01"></a>
### REQ-01 — `POST /api/requests`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE`; unit/HTTP PASS; PostgreSQL execution/live pending.
**Contract hiện hành:** [Class Tuition](CLASS_TUITION.md). Gate production phía dưới không mặc nhiên hoàn tất.

- [ ] **Chốt hợp đồng:** Tạo request thuộc learner và tutor đã chọn; validate slot, future clock, session duration.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId/offeringId, mục tiêu, môn/cấp độ/hình thức/khu vực và ID các lịch mở có sẵn. **Không nhận học phí tùy ý từ client**; backend đọc và chụp snapshot mức giá niêm yết.
- [ ] **Output:** 201 `{ id, status, ... }`.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** DB transaction, race prevention, input server validation; thêm unit + HTTP test + E2E theo rủi ro.

**Nguồn học phí:** `class_listing_prices`, theo người tạo lớp. Không dùng `tutor_offerings.fee_minor`, giá môn/hồ sơ hoặc bảng giá nền tảng. Giờ là slot còn mở; backend xác minh Tutor, offering và thời lượng lớp rồi snapshot giá.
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
**Trạng thái:** `IMPLEMENTED_IN_SOURCE`; unit/HTTP PASS; PostgreSQL execution/live pending.
**Contract hiện hành:** [Class Tuition](CLASS_TUITION.md). Chấp nhận đầy đủ slot, không subset; replay accepted trả cùng Request và không tạo Lesson mới.

- [ ] **Chốt hợp đồng:** Atomic accept tạo lessons, khóa/xác minh overlap và cập nhật availability; tránh accept lặp.
- [ ] **Đúng quyền:** tutor assigned + CSRF.
- [x] **Input hiện hành:** requestId trong path, body `{}`; không sửa phí/lịch.
- [x] **Output hiện hành:** 200 `{id,status,feePerSessionMinor,currency}`; Lessons liên kết trong shared DB, được đọc qua Lessons API.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** DB unique/transaction; double-click/replay; thêm unit + HTTP test + E2E theo rủi ro.

**Giao dịch cần atomic:** kiểm tutor sở hữu request, trạng thái pending, toàn bộ các slot đã chốt còn hợp lệ, tạo `confirmed_schedule_slots` và `lessons`, cập nhật request và lịch, snapshot học phí; lỗi ở bất kỳ bước nào thì rollback.
- [ ] Hành động lặp không nhân đôi `lessons`; hai request cạnh tranh một slot chỉ một thành công.
- [ ] Không chấp nhận body thay phí hay thêm slot tùy ý.
- [x] Source giữ quy tắc V3 nhận tất cả slot; không implement subset.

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
