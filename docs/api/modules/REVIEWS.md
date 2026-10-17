# Reviews — API specification

## Implementation record — 2026-10-13

Approved-only review list and owned completed-lesson pending review creation now exist; creation uses a narrow private lesson lock, uniqueness and atomic receipt. Reviewer PII/moderation notes are excluded. See [current production report](../PRODUCTION_API_REPORT_2026-10-13.md) and [OpenAPI](../openapi.json) for current source/evidence; older proposal tables are historical and do not imply deployment.

> Ưu tiên: **P1** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Bình luận và đánh giá chỉ từ buổi đã hoàn tất và từ learner participant; moderation chỉ admin được phép.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [REV-01](#rev-01) | `GET /api/tutors/:tutorId/reviews` | Đề xuất |
| [REV-02](#rev-02) | `POST /api/lessons/:lessonId/review` | Đề xuất |

## Chi tiết từng API

<a id="rev-01"></a>
### REV-01 — `GET /api/tutors/:tutorId/reviews`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Không trả private moderation notes hay hidden reviews.
- [ ] **Đúng quyền:** Public hoặc authenticated.
- [ ] **Input:** tutorId, page.
- [ ] **Output:** 200 public approved reviews.
- [ ] **Lỗi:** 404.
- [ ] **Chứng minh:** sorting, published visibility; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="rev-02"></a>
### REV-02 — `POST /api/lessons/:lessonId/review`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chỉ học xong mới review; chống review trùng; ownership.
- [ ] **Đúng quyền:** learner participant + CSRF.
- [ ] **Input:** stars, content.
- [ ] **Output:** 201 review, moderation state.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** unique per lesson/learner, abuse filtering; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
