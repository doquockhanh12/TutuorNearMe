# Scheduling — API specification

> Ưu tiên: **P0** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Phân biệt chọn lịch cố định khi tạo request với **hủy/đổi lịch ngoại lệ** sau xác nhận theo chính sách. Không cho thương lượng giá; đổi lịch chỉ chọn slot còn mở được server xác nhận, giữ snapshot giá.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [LES-01](#les-01) | `GET /api/lessons` | Source implemented; live pending |
| [LES-02](#les-02) | `GET /api/lessons/:lessonId` | Source implemented; live pending |
| [LES-03](#les-03) | `PATCH /api/lessons/:lessonId/notes` | Đề xuất |
| [LES-04](#les-04) | `POST /api/lessons/:lessonId/complete` | Đề xuất |
| [SCH-01](#sch-01) | `POST /api/lessons/:lessonId/cancel` | Đề xuất |
| [SCH-02](#sch-02) | `POST /api/lessons/:lessonId/reschedule` | Đề xuất |

## Chi tiết từng API

<a id="les-01"></a>
### LES-01 — `GET /api/lessons`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Lịch theo quyền owner/participant, không trả lesson của user khác.
- [ ] **Đúng quyền:** learner/tutor chỉ participant.
- [ ] **Input:** range, status, page.
- [ ] **Output:** 200 lesson schedule summaries.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** date window bounded, timezone; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="les-02"></a>
### LES-02 — `GET /api/lessons/:lessonId`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` — unit/HTTP + DB read integration PASS; credentialed live verification pending.
**Contract hiện hành:** [Read-only batch](../READ_ONLY_API_CONTRACTS.md); không coi là DONE/Production Ready. Backlog acceptance gates phía dưới vẫn cần review cho phần chưa chốt.

- [ ] **Chốt hợp đồng:** Bảo vệ note, địa chỉ, thông tin học viên và hồ sơ liên quan.
- [ ] **Đúng quyền:** participant hoặc admin được phép.
- [ ] **Input:** lessonId.
- [ ] **Output:** 200 detail, fee snapshot, status.
- [ ] **Lỗi:** 403/404.
- [ ] **Chứng minh:** IDOR cross-role; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="les-03"></a>
### LES-03 — `PATCH /api/lessons/:lessonId/notes`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Cho sửa ghi chú thuộc buổi học của tutor; chốt ai được đọc.
- [ ] **Đúng quyền:** tutor participant + CSRF.
- [ ] **Input:** privateNote hoặc teachingNote.
- [ ] **Output:** 200 updated note.
- [ ] **Lỗi:** 400/403/404.
- [ ] **Chứng minh:** rich-text sanitization, version conflict; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="les-04"></a>
### LES-04 — `POST /api/lessons/:lessonId/complete`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chỉ confirmed/upcoming -> completed; phải idempotent và không settle escrow hai lần.
- [ ] **Đúng quyền:** tutor participant + CSRF.
- [ ] **Input:** lessonId, optional notes.
- [ ] **Output:** 200 completed lesson.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** transaction + review/payment side effects; thêm unit + HTTP test + E2E theo rủi ro.

- [ ] Kiểm tra chỉ Tutor participant được complete, trạng thái lesson hợp lệ, không ghi completed hai lần.
- [ ] Settlement escrow phát sinh tối đa một lần và lỗi phải có recovery/outbox rõ ràng.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="sch-01"></a>
### SCH-01 — `POST /api/lessons/:lessonId/cancel`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Hủy buổi học theo chính sách, không tự chỉnh học phí.
- [ ] **Đúng quyền:** Learner/Tutor participant + CSRF.
- [ ] **Input:** lessonId, cancellationCode, reason, Idempotency-Key.
- [ ] **Output:** 200 lesson cancelled + refund/compensation projection.
- [ ] **DB mapping:** `lessons, lesson_cancellations, confirmed_schedule_slots, escrows`.
- [ ] **Bảo mật / edge cases:** Snapshot chính sách, tính số giờ trước buổi, ledger refund atomic/idempotent.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="sch-02"></a>
### SCH-02 — `POST /api/lessons/:lessonId/reschedule`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Đổi lịch ngoại lệ qua slot cố định còn trống; **không thương lượng**.
- [ ] **Đúng quyền:** Learner/Tutor participant theo policy + CSRF.
- [ ] **Input:** targetAvailabilitySlotId; expectedVersion.
- [ ] **Output:** 200 lịch mới nếu đủ điều kiện và policy cho phép.
- [ ] **DB mapping:** `lessons, lesson_reschedules, confirmed_schedule_slots, tutor_availability_slots`.
- [ ] **Bảo mật / edge cases:** Giữ nguyên học phí đã chốt; không đề xuất giờ tự do; optimistic locking + conflict.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Đổi lịch không phải thương lượng:** một lần đổi chỉ là chuyển sang **slot còn trống do hệ thống công bố**, không sửa mức giá. Nếu sản phẩm cuối không hỗ trợ đổi lịch sau xác nhận, đánh dấu API này `DROPPED` thay vì xây cho đủ số lượng.
- [ ] Trạng thái `reschedule_pending` chỉ nếu policy thực sự cho phép; tránh tạo state tự nghĩ từ UI.
- [ ] Kiểm tra xử lý lần gửi đồng thời với complete/cancel.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
