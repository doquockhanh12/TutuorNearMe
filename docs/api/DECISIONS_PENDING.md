# Quyết định còn mở trước khi giao Codex / AI Agent triển khai

## Implementation record — 2026-10-13

The latest Phase 1–2 task authorizes offering drafts/per-offering catalog, conversation initiation, fixed invitations and Tutor-private notes. The user separately confirmed participating-Tutor scheduled→completed after DB ends_at with no financial side effects; see [approved D-06](USER_APPROVED_RULES.md#d-06-phase-12-instruction-and-completion-confirmation--2026-10-13). These are implemented in source; actual verification is recorded in the [Phase 1–2 report](PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md). Account deactivation obligations/retention, shared-note publication, accepted-lesson cancellation/rescheduling/refund/settlement and provider/Cloud/browser gates remain open. The older production report is dated evidence, not current deployment proof.

> **Đã chốt** nằm ở [USER_APPROVED_RULES](USER_APPROVED_RULES.md). Chỉ các câu hỏi bên dưới còn mở; không để agent tự suy ra.

## Scheduling đã chốt 13/10/2026

**Không còn pending:** một lịch rảnh Tutor chung; từng slot dài tùy chỉnh; thời lượng và giá riêng theo offering; Tutor-created lấy đầu slot; Learner-created giữ giờ Learner và không bắt buộc trùng ranh giới slot; toàn bộ slot bị ảnh hưởng không còn khả dụng chỉ khi Confirm/Accept; phần dư không tự chia; không ghi đè confirmed lessons; nhiều buổi atomic. Xem [D-07](USER_APPROVED_RULES.md).

**Còn pending:** Có cho Tutor apply lớp do Learner tạo khi toàn bộ buổi học nằm ngoài mọi slot rảnh của Tutor không? Chưa có quyết định rõ; không tự khóa hoặc cho phép bằng suy diễn.

## P0 — open policy or deployment gates

- [ ] **KYC provider:** nhà cung cấp OCR + identity verification/liveness/anti-spoof, phạm vi pháp lý và khả năng xác minh CCCD Việt Nam.
- [ ] **KYC data governance:** consent/minimum collection, thời gian lưu ảnh, quyền xem, encryption keys, xóa, audit, xử lý trường hợp giấy tờ không xác thực được và người chưa đủ tuổi.
- [ ] **KYC provider stages and field editability:** decide what is read-only at each provider/reviewer stage and who may confirm, reject, or reopen a correction. Current extracted-DOB correction behavior does not resolve the complete review workflow.
- [ ] **Tutor approval policy:** who may approve/reject a Tutor profile, review evidence, and retry policy. Current API keeps identity verification and moderation separate; discovery requires both verified identity and approved profile.
- [x] **Nguồn giá chuẩn đã chốt 11/10/2026:** `class_listing_prices`; người tạo Learner/Tutor class đặt học phí cố định theo buổi. Không giá môn/hồ sơ/nền tảng; không negotiation; snapshot tài chính bất biến. Xem [Class Tuition](modules/CLASS_TUITION.md).
- [x] **Core API transaction/retry contract:** creation DTOs require UUIDv4 `operationId`; actor/key/payload hash and receipt commit atomically with the business write. Booking acceptance confirms the whole fixed schedule under ordered locks. See [Class Tuition](modules/CLASS_TUITION.md).
- [ ] **Remaining transaction gates:** production concurrency/RLS verification and transaction designs for future modules such as payments remain open.
- [ ] **Auth cloud/browser:** verify production Supabase JWT configuration, refresh across tabs, CSRF lifecycle, cookie staging, and user provisioning after cloud rollout. Local synthetic DB validation is not live verification.
- [ ] **Tutor discovery area filter:** remains **BLOCKED** by the user's latest instruction (“Giữ BLOCKED, không thêm field mới”). Do not add an area field until separately approved.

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
| D-03 | CCCD | Historical registration-onboarding timing; current endpoint KYC/discovery matrix is in D-05; provider stages, governance, and reviewer workflow remain open | 2026-10-10 / 2026-10-12 implementation | User / implementation record | AUTH/KYC/TUTORS |
| D-07 | Scheduling | Shared Tutor slots, creator-owned schedule, invalidation on confirmation, no automatic residual slots | 2026-10-13 | User | Tutor/Requests/Classes/Lessons |