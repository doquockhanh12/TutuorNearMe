# Quyết định còn mở trước khi giao Codex / AI Agent triển khai

> **Đã chốt** nằm ở [USER_APPROVED_RULES](USER_APPROVED_RULES.md). Chỉ các câu hỏi bên dưới còn mở; không để agent tự suy ra.

## P0 — chặn triển khai nếu chưa được quyết định

- [ ] **KYC provider:** nhà cung cấp OCR + identity verification/liveness/anti-spoof, phạm vi pháp lý và khả năng xác minh CCCD Việt Nam.
- [ ] **KYC data governance:** consent/minimum collection, thời gian lưu ảnh, quyền xem, encryption keys, xóa, audit, xử lý trường hợp giấy tờ không xác thực được và người chưa đủ tuổi.
- [ ] **KYC onboarding:** Có cho user account pending đăng nhập vào màn KYC trong khi profile bị khóa? Nếu không thì cách resume upload và khôi phục đăng ký?
- [ ] **KYC editable:** Sau OCR field nào read-only ngay, trường nào chờ đối chiếu, quy trình correction, yêu cầu reviewer tách khỏi OCR.
- [ ] **Tutor approval:** Duyệt chuyên môn thủ công/auto sau khi CCCD verified, ai được phê duyệt, khi bị rejected thì retry?
- [x] **Nguồn giá chuẩn đã chốt 11/10/2026:** `class_listing_prices`; người tạo Learner/Tutor class đặt học phí cố định theo buổi. Không giá môn/hồ sơ/nền tảng; không negotiation; snapshot tài chính bất biến. Xem [Class Tuition](modules/CLASS_TUITION.md).
- [ ] **Request nhiều slot:** accept toàn bộ hoặc một phần (theo yêu cầu hiện tại, không cho đổi giá/giờ trong response).
- [ ] **Transactions:** isolation/locking/idempotency scheme và unique DB khi đồng thời book một slot.
- [ ] **Auth live:** Xác thực Supabase JWT signing mode, user provisioning, refresh multi-tab/CSRF lifecycle, cookie browser staging.

## P1 — chốt trước khi code module tương ứng

- [ ] **Đổi lịch ngoại lệ:** Cho phép hay không? Nếu cho phép, actor, deadline, tần suất, slot mới, điều kiện consent; không thương lượng giá.
- [ ] **Chính sách hủy/refund:** cutoff, phí nền tảng, tutor cancellation, compensation, settlement và policy version.
- [ ] **Payments:** nhà cung cấp, cơ chế nạp/giữ/rút, webhook signature, reconcile, ngân hàng và refund.
- [ ] **Admin quyền chi tiết:** permissions trong DB, identity/finance/catalog/audit access và self-approval.
- [ ] **Phân loại public/private:** Catalog GET, liveness/readiness, tutor public profile, reviews.
- [ ] **Transport/API:** OpenAPI versioning, response envelope, pagination schema, typed error codes.
- [ ] **Ưu tiên giao diện:** frontend demo đang chỉnh, không tự tích hợp API vào UI nếu chưa yêu cầu.

## P2 — điều chỉnh theo quy mô

- [ ] Realtime messaging, attachment service, notification email/push, retention.
- [ ] Shared rate limit store, queue/outbox, audit retention, observability.
- [ ] MFA và OAuth/Google/Facebook/phone OTP nếu triển khai thật (hiện chỉ demo UI).

## Nhật ký chốt quyết định

| ID | Chủ đề | Giá trị quyết định | Ngày | Người duyệt | Tài liệu ảnh hưởng |
|---|---|---|---|---|---|
| D-01 | Learner=Parent | Same role/flow | 2026-10-10 | User | ALL |
| D-02 | Giá/lịch | Fixed/no bargaining | 2026-10-10 | User | TUT/REQ/SCH/PAY/MSG |
| D-03 | CCCD | Tutor registration mandatory + OCR prefill + lock recognized/verified fields | 2026-10-10 | User | AUTH/KYC/USERS/ADMIN |
| _TBD_ | _Topic_ | _Decision_ | _Date_ | _Reviewer_ | _Affected modules_ |
