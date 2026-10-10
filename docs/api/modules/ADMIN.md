# Admin — API specification

> Ưu tiên: **P1** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Admin duyệt gia sư, vận hành, danh mục và audit. Identity CCCD có hàng chờ riêng trong IDENTITY_VERIFICATION.md. Không tự cấp role admin qua đăng ký công khai.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [ADM-01](#adm-01) | `GET /api/admin/users` | Đề xuất |
| [ADM-02](#adm-02) | `PATCH /api/admin/users/:id/status` | Đề xuất |
| [ADM-03](#adm-03) | `GET /api/admin/tutors/pending` | Đề xuất |
| [ADM-04](#adm-04) | `POST /api/admin/tutors/:id/approve` | Đề xuất |
| [ADM-05](#adm-05) | `GET /api/admin/reviews` | Đề xuất |
| [ADM-06](#adm-06) | `PATCH /api/admin/reviews/:id/moderation` | Đề xuất |
| [ADM-07](#adm-07) | `GET /api/admin/issues` | Đề xuất |
| [ADM-08](#adm-08) | `POST /api/appeals` | Đề xuất |
| [ADM-09](#adm-09) | `POST /api/admin/appeals/:id/decision` | Đề xuất |
| [ADM-10](#adm-10) | `GET /api/admin/finance/ledger` | Đề xuất |
| [ADM-11](#adm-11) | `GET /api/admin/audit-logs` | Đề xuất |
| [ADM-12](#adm-12) | `PATCH /api/admin/settings` | Đề xuất |
| [ADM-13](#adm-13) | `GET /api/admin/catalog` | Đề xuất |
| [ADM-14](#adm-14) | `PATCH /api/admin/catalog/:type/:id` | Đề xuất |

## Chi tiết từng API

<a id="adm-01"></a>
### ADM-01 — `GET /api/admin/users`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Tra cứu account với PII tối thiểu; log truy cập nếu cần.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** role/status/search/page.
- [ ] **Output:** 200 paginated users.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** admin guard plus granular permissions; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-02"></a>
### ADM-02 — `PATCH /api/admin/users/:id/status`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Suspend/enable đúng transition; ghi audit, không cho self-escalation.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** status, reason, optional review ID.
- [ ] **Output:** 200 updated account status.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** admin privilege review, protect last admin; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-03"></a>
### ADM-03 — `GET /api/admin/tutors/pending`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Trả hồ sơ chờ duyệt với PII theo quyền.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** status/page.
- [ ] **Output:** 200 tutor verification queue.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** reviewer evidence access; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-04"></a>
### ADM-04 — `POST /api/admin/tutors/:id/approve`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chỉ phê duyệt hồ sơ Tutor sau khi CCCD đã verified và các bằng chứng chuyên môn cần thiết hợp lệ; lưu audit reviewer.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** reason/decision, expectedVersion.
- [ ] **Output:** 200 updated approval status.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** no trust in client-supplied approval; thêm unit + HTTP test + E2E theo rủi ro.

- [ ] Admin không thể approve nếu `identity_verification_status != verified` hoặc bằng chứng bị từ chối.
- [ ] Phê duyệt phải lưu actor, timestamp, reason và chặn admin tự duyệt khi policy cấm.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-05"></a>
### ADM-05 — `GET /api/admin/reviews`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Trả review cần xử lý và link tới lesson/reporter được phép.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** moderationStatus/page.
- [ ] **Output:** 200 moderation queue.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** restrict PII; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-06"></a>
### ADM-06 — `PATCH /api/admin/reviews/:id/moderation`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Approve/hide review, audit trail, không xóa bằng chứng gốc.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** action, reason.
- [ ] **Output:** 200 updated moderation status.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** consistent statuses; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-07"></a>
### ADM-07 — `GET /api/admin/issues`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Điều tra sự cố, request/lesson liên quan nếu quyền hợp lệ.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** status/type/page.
- [ ] **Output:** 200 issue list.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** PII redaction; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-08"></a>
### ADM-08 — `POST /api/appeals`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Chống duplicate pending, validate ownership và evidence.
- [ ] **Đúng quyền:** learner/tutor (policy for suspended users needed) + CSRF.
- [ ] **Input:** issueId, reason, evidenceRefs.
- [ ] **Output:** 201 pending appeal.
- [ ] **Lỗi:** 400/403/409.
- [ ] **Chứng minh:** upload malware/size policy; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-09"></a>
### ADM-09 — `POST /api/admin/appeals/:id/decision`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Không giải ngân/hoàn tiền trừ khi chọn hành động hợp lệ theo ledger.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** accept/reject, reason, proposed actions.
- [ ] **Output:** 200 reviewed appeal and audit.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** transaction, idempotent actions, dual control where appropriate; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-10"></a>
### ADM-10 — `GET /api/admin/finance/ledger`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Đối soát payment/escrow, không dùng dữ liệu demo làm sổ cái.
- [ ] **Đúng quyền:** admin finance permission.
- [ ] **Input:** filters/page.
- [ ] **Output:** 200 read-only ledger report.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** no balance mutation via GET; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-11"></a>
### ADM-11 — `GET /api/admin/audit-logs`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Truy vết hành động quyền cao; ẩn PII không cần thiết.
- [ ] **Đúng quyền:** admin audit permission.
- [ ] **Input:** actor/time/action/page.
- [ ] **Output:** 200 immutable audit entries.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** tamper resistance, retention; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-12"></a>
### ADM-12 — `PATCH /api/admin/settings`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Không cấu hình secrets/key qua API này; audit mọi thay đổi.
- [ ] **Đúng quyền:** admin privileged + CSRF.
- [ ] **Input:** allowlisted settings + expectedVersion.
- [ ] **Output:** 200 configuration version.
- [ ] **Lỗi:** 400/403/409.
- [ ] **Chứng minh:** rollback and validate against schema; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-13"></a>
### ADM-13 — `GET /api/admin/catalog`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Tra cứu danh mục quản trị, kể cả inactive.
- [ ] **Đúng quyền:** Admin catalog permission.
- [ ] **Input:** type, page/status.
- [ ] **Output:** 200 paginated records.
- [ ] **DB mapping:** `disciplines, subjects, education_levels, skill_levels`.
- [ ] **Bảo mật / edge cases:** Pagination, audit, không lộ dữ liệu chưa phép.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="adm-14"></a>
### ADM-14 — `PATCH /api/admin/catalog/:type/:id`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Cập nhật/ẩn danh mục theo allowlist.
- [ ] **Đúng quyền:** Admin catalog-manager + CSRF.
- [ ] **Input:** type, id, allowlisted fields, expectedVersion.
- [ ] **Output:** 200 modified record.
- [ ] **DB mapping:** `disciplines, subjects, education_levels, skill_levels`.
- [ ] **Bảo mật / edge cases:** Không xóa bản ghi đang tham chiếu trực tiếp; audit thay đổi.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
