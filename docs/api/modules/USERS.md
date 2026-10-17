# Users — API specification

## Implementation record — 2026-10-13

Owned Learner saved-tutor GET/PUT/DELETE now exist; setup/discovery eligibility remains separate from KYC-gated relationship writes. Generic shared profile update is not invented. See [current production report](../PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](../openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> Ưu tiên: **P1** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Người học/Phụ huynh là cùng một actor `learner`. Không xây quan hệ giám hộ hoặc tài khoản parent riêng theo quyết định mới. `legal_name` và `date_of_birth` đã xác thực CCCD không chỉnh qua profile API.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [USR-01](#usr-01) | `GET /api/users/me/profile` | Source implemented; live pending |
| [USR-02](#usr-02) | `PATCH /api/users/me/profile` | Đề xuất |
| [USR-03](#usr-03) | `GET /api/users/me/saved-tutors` | Đề xuất |
| [USR-04](#usr-04) | `PUT /api/users/me/saved-tutors/:tutorId` | Đề xuất |
| [USR-05](#usr-05) | `DELETE /api/users/me/saved-tutors/:tutorId` | Đề xuất |

## Chi tiết từng API

<a id="usr-01"></a>
### USR-01 — `GET /api/users/me/profile`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Đọc profile public.users liên quan userId; field PII theo allowlist.
- [ ] **Đúng quyền:** learner/tutor/admin.
- [ ] **Input:** access cookie.
- [ ] **Output:** 200 profile của chính user.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** không trả identity document/secret fields; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="usr-02"></a>
### USR-02 — `PATCH /api/users/me/profile`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chỉ sửa allowlisted fields của current user; email/phone verification theo flow riêng.
- [ ] **Đúng quyền:** learner/tutor/admin + CSRF.
- [ ] **Input:** displayName, phone, địa chỉ và field được phép; tuyệt đối không cho cập nhật trực tiếp legal_name, date_of_birth, ID number đã đối chiếu CCCD.
- [ ] **Output:** 200 updated profile.
- [ ] **Lỗi:** 400/401/403/409.
- [ ] **Chứng minh:** email/phone re-verification, ownership; thêm unit + HTTP test + E2E theo rủi ro.

- [ ] Không tin field `legalName`, `identityNumber`, `dateOfBirth`, `verified` từ body; nếu đã KYC verified chỉ cập nhật qua quy trình correction.
- [ ] Khóa ở frontend **không phải** lớp kiểm soát duy nhất: DTO allowlist + kiểm quyền backend.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="usr-03"></a>
### USR-03 — `GET /api/users/me/saved-tutors`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Danh sách gia sư đã lưu chỉ thuộc current learner.
- [ ] **Đúng quyền:** learner + CSRF GET not required.
- [ ] **Input:** pagination, filters.
- [ ] **Output:** 200 paginated tutor summaries.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** no cross-account leak, stable order; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="usr-04"></a>
### USR-04 — `PUT /api/users/me/saved-tutors/:tutorId`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Lưu gia sư idempotent theo current user.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId path.
- [ ] **Output:** 200/204.
- [ ] **Lỗi:** 400/401/403/404.
- [ ] **Chứng minh:** dedupe, unknown tutor; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="usr-05"></a>
### USR-05 — `DELETE /api/users/me/saved-tutors/:tutorId`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Bỏ lưu chỉ đối tượng thuộc learner đang đăng nhập.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId path.
- [ ] **Output:** 204.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** idempotency; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
