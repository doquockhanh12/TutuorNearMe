# Identity Verification — API specification

> Ưu tiên: **P0** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Bắt buộc với tài khoản gia sư ngay khi onboarding. OCR chỉ tạo dữ liệu gợi ý, **không thay thế xác minh danh tính**. Các trường CCCD đã xác nhận được khóa server-side; user có quyền yêu cầu đính chính.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

> **Current implementation (2026-10-12):** `start` và `status` đã có source theo [Identity integration contract](../../../apps/api/src/identity/README.md), với operation ID, owner từ AuthGuard và metadata an toàn. Những contract OCR/upload/review đề xuất dưới đây chưa phải runtime contract. User đã duyệt API additive và quyền DB giới hạn, giữ nguyên hai API cũ; hiện chưa có Regula server. Native Face capture và policy kiểm tra bằng chứng đã chuẩn bị nhưng không xác thực provider, không cấp verified và không thay thế kiểm chứng NFC/server. Các bước submit/decision vẫn chưa implement.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [KYC-01](#kyc-01) | `POST /api/identity/verification/start` | Đề xuất |
| [KYC-02](#kyc-02) | `POST /api/identity/verification/upload-session` | Đề xuất |
| [KYC-03](#kyc-03) | `POST /api/identity/verification/submit` | Đề xuất |
| [KYC-04](#kyc-04) | `GET /api/identity/verification/status` | Đề xuất |
| [KYC-05](#kyc-05) | `POST /api/identity/verification/correction` | Đề xuất |
| [KYC-06](#kyc-06) | `GET /api/admin/identity-verifications` | Đề xuất |
| [KYC-07](#kyc-07) | `POST /api/admin/identity-verifications/:id/decision` | Đề xuất |

## Chi tiết từng API

<a id="kyc-01"></a>
### KYC-01 — `POST /api/identity/verification/start`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Bắt đầu xác minh CCCD bắt buộc khi tạo tài khoản Tutor.
- [ ] **Đúng quyền:** Tutor vừa đăng ký, session onboarding + CSRF.
- [ ] **Input:** Không gửi số CCCD trong URL; onboarding transaction identifier.
- [ ] **Output:** 201 verificationId, status, upload requirements.
- [ ] **DB mapping:** `public_users, user_identity_documents`.
- [ ] **Bảo mật / edge cases:** Từ chối tạo phiên nếu role sai; giới hạn lượt thử và TTL.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="kyc-02"></a>
### KYC-02 — `POST /api/identity/verification/upload-session`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Xin URL upload riêng tư, giới hạn file, MIME, dung lượng.
- [ ] **Đúng quyền:** Tutor owner + CSRF.
- [ ] **Input:** verificationId, fileType, declaredMime, sizeBytes.
- [ ] **Output:** 200 short-lived signed upload URL và object key không đoán được.
- [ ] **DB mapping:** `user_identity_documents.storage_key; private storage`.
- [ ] **Bảo mật / edge cases:** Quét file, validate magic bytes, không public ảnh CCCD.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="kyc-03"></a>
### KYC-03 — `POST /api/identity/verification/submit`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Hoàn tất gửi CCCD; chạy trích xuất và kiểm tra danh tính phía server.
- [ ] **Đúng quyền:** Tutor owner + CSRF.
- [ ] **Input:** verificationId, uploaded object references; không tin kết quả OCR do client gửi.
- [ ] **Output:** 202 processing/pending + fields detected khi sẵn sàng theo policy.
- [ ] **DB mapping:** `user_identity_documents, user_identity_fingerprints, public_users`.
- [ ] **Bảo mật / edge cases:** Chống trùng CCCD, so khớp và phát hiện giả mạo với provider nếu có; OCR đơn thuần không phải verified.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Quy trình đề xuất, phải duyệt công nghệ:** API nhận đối tượng file đã upload bằng private signed URL, kiểm magic bytes, chạy OCR và xác minh bằng công cụ đáp ứng pháp luật/chính sách nhà cung cấp. Trích xuất legal name, date of birth và thuộc tính phù hợp; trường nhận diện được prefill và readonly theo UI. OCR confidence thấp hoặc kết quả mâu thuẫn phải báo kiểm tra thủ công, **không tự đánh verified**.
- [ ] Check trùng fingerprint ở DB và tránh lộ số định danh trong logs.
- [ ] Không gửi raw CCCD cho AI service không có hợp đồng xử lý dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="kyc-04"></a>
### KYC-04 — `GET /api/identity/verification/status`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Xem tiến độ, trường dữ liệu đọc được từ CCCD và quyền chỉnh sửa.
- [ ] **Đúng quyền:** Tutor owner.
- [ ] **Input:** Không có body; access cookie.
- [ ] **Output:** 200 {status, recognizedFields, missingFields, editableFields, reasonSafe}.
- [ ] **DB mapping:** `user_identity_documents, public_users`.
- [ ] **Bảo mật / edge cases:** Che số CCCD (chỉ last4), không trả storageKey và ảnh raw vào client.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**UX khóa trường:** client nhận `lockedFields` từ server, phân biệt `readonly-from-extraction` với `verified-locked`. Sai OCR phải có nút “Yêu cầu chỉnh sửa”, không thể bị kẹt với thông tin không đúng.
- [ ] Tên pháp lý và ngày sinh có thể hiển thị bản rút gọn phù hợp; số định danh chỉ last4 nếu thật sự cần.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="kyc-05"></a>
### KYC-05 — `POST /api/identity/verification/correction`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Yêu cầu hiệu chỉnh dữ liệu OCR bị sai hoặc cập nhật giấy tờ.
- [ ] **Đúng quyền:** Tutor owner + CSRF.
- [ ] **Input:** verificationId, field, reason; evidence qua upload riêng.
- [ ] **Output:** 202 queued; không tự ghi đè trường verified.
- [ ] **DB mapping:** `user_identity_documents, audit_logs`.
- [ ] **Bảo mật / edge cases:** Không cho sửa trực tiếp trường đã xác minh; có review, lịch sử và thông báo.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="kyc-06"></a>
### KYC-06 — `GET /api/admin/identity-verifications`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Hàng chờ kiểm tra các hồ sơ CCCD.
- [ ] **Đúng quyền:** Admin được cấp quyền identity-review.
- [ ] **Input:** status, page/cursor; tối thiểu PII.
- [ ] **Output:** 200 paginated safe review summaries.
- [ ] **DB mapping:** `user_identity_documents, public_users`.
- [ ] **Bảo mật / edge cases:** Không để reviewer tải ảnh CCCD công khai; audit từng lượt xem.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="kyc-07"></a>
### KYC-07 — `POST /api/admin/identity-verifications/:id/decision`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Xác minh/từ chối hồ sơ CCCD có bằng chứng.
- [ ] **Đúng quyền:** Admin identity reviewer + CSRF.
- [ ] **Input:** decision, reason, expectedVersion.
- [ ] **Output:** 200 status; cập nhật các trường CCCD được khóa.
- [ ] **DB mapping:** `user_identity_documents, public_users, audit_logs`.
- [ ] **Bảo mật / edge cases:** Atomic status update; chống review trùng, self-approval; cấm xác minh chỉ dựa OCR không kiểm tra.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
