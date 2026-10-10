# Tutors — API specification

> Ưu tiên: **P0** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Gia sư tự công bố giá niêm yết, thời lượng, lịch mở. Learner chỉ chọn lịch/giá đang có, không đề xuất giờ hoặc giá mới. Mọi thay đổi về phí/lịch về sau chỉ áp dụng giao dịch mới, không hồi tố.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [TUT-01](#tut-01) | `GET /api/tutors` | Đề xuất |
| [TUT-02](#tut-02) | `GET /api/tutors/:tutorId` | BLOCKED: public/learner + visibility policy |
| [TUT-03](#tut-03) | `GET /api/tutors/:tutorId/availability` | Đề xuất |
| [TUT-04](#tut-04) | `GET /api/tutors/me/profile` | Source implemented; live pending |
| [TUT-05](#tut-05) | `PATCH /api/tutors/me/profile` | Đề xuất |
| [TUT-06](#tut-06) | `PUT /api/tutors/me/availability` | Đề xuất |

## Chi tiết từng API

<a id="tut-01"></a>
### TUT-01 — `GET /api/tutors`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chỉ tutor được công khai/duyệt; filter AND/OR đúng spec UI đã thống nhất.
- [ ] **Đúng quyền:** Public hay learner: cần quyết định.
- [ ] **Input:** query/search, disciplineIds, areaIds, availableTime, feeMin/feeMax, page/cursor.
- [ ] **Output:** 200 paginated public tutor cards.
- [ ] **Lỗi:** 400/429.
- [ ] **Chứng minh:** pagination bounded, prevent PII exposure; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="tut-02"></a>
### TUT-02 — `GET /api/tutors/:tutorId`
**Trạng thái:** `BLOCKED` (chưa tồn tại trong Controller; chưa chốt Public/Learner và điều kiện hiển thị approved/identity). Xem [audit batch GET](../READ_ONLY_API_CONTRACTS.md).
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Đọc thông tin công khai về môn, khu vực, học phí, lịch, mô tả; ẩn thông tin private.
- [ ] **Đúng quyền:** Public hay learner: cần quyết định.
- [ ] **Input:** tutorId.
- [ ] **Output:** 200 public tutor profile.
- [ ] **Lỗi:** 404.
- [ ] **Chứng minh:** approval visibility, allowlist response; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="tut-03"></a>
### TUT-03 — `GET /api/tutors/:tutorId/availability`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Hiển thị phần lịch đã trừ buổi confirmed, không lộ lessonId hoặc learner PII.
- [ ] **Đúng quyền:** Public hay learner: cần quyết định.
- [ ] **Input:** tutorId, week/date range.
- [ ] **Output:** 200 bookable ranges/slots.
- [ ] **Lỗi:** 400/404.
- [ ] **Chứng minh:** timezone; server authoritative availability; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="tut-04"></a>
### TUT-04 — `GET /api/tutors/me/profile`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Tải hồ sơ editable của tutor hiện tại.
- [ ] **Đúng quyền:** tutor.
- [ ] **Input:** access cookie.
- [ ] **Output:** 200 owned tutor profile.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** scope by authUserId -> userId; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="tut-05"></a>
### TUT-05 — `PATCH /api/tutors/me/profile`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Session minutes 45/90 theo UI hiện tại; cần map DB V3, versioning tránh overwrite.
- [ ] **Đúng quyền:** tutor + CSRF.
- [ ] **Input:** bio, offerings, disciplines, levels, baseFeeMinor, area, sessionMinutes; không sửa legal_name/date_of_birth hoặc verification_status.
- [ ] **Output:** 200 profile phiên bản mới.
- [ ] **Lỗi:** 400/401/403/409.
- [ ] **Chứng minh:** không cho client tự approve; thêm unit + HTTP test + E2E theo rủi ro.

- [ ] `feeMinor` và `sessionMinutes` chỉ người có quyền quản lý hồ sơ đặt theo allowlist và ràng buộc DB; thay đổi không đổi các request/lesson đã lưu.
- [ ] Trạng thái verification/approval tuyệt đối không nhận từ body client.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="tut-06"></a>
### TUT-06 — `PUT /api/tutors/me/availability`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Thay đổi phải validate overlap và không xóa committed lessons; concurrency-safe.
- [ ] **Đúng quyền:** tutor + CSRF.
- [ ] **Input:** date/week, saved ranges từ 06:00–24:00.
- [ ] **Output:** 200 saved bookable ranges.
- [ ] **Lỗi:** 400/403/409.
- [ ] **Chứng minh:** timezone, transaction, boundary time; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
