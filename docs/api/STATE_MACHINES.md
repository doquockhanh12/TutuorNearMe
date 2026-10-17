# State machines & business invariants

> Các cột `proposal` phía dưới là định hướng cần duyệt đối với backend; không suy status enum từ UI demo. Schema V3 có nhiều cột String (không phải enum Prisma), cần tra cứu CHECK constraints SQL khi code.

## Request — `tutoring_requests.status`

| From | Event | To | Điều kiện |
|---|---|---|---|
| pending | tutor accept | accepted | tutor owner, all locked slots valid, atomic lessons/booking |
| pending | tutor reject | rejected | tutor owner, reason policy |
| pending | learner cancel | cancelled | learner owner, không đồng thời accept |
| accepted/rejected/cancelled | accept/reject lại | `409` hoặc idempotent return | **Quyết định trước khi code** |

- [x] Giá và lịch đã xác định trước khi tạo request, không có bước đàm phán.
- [x] D-07: Accept **toàn bộ** buổi trong request một cách atomic, không partial accept; failure rollback tất cả.
- [ ] Chặn giao dịch accept race giữa hai request trùng availability bằng DB transaction/constraints.

## Lesson — `lessons.status`

| From | Event | To đề xuất | Quy tắc |
|---|---|---|---|
| scheduled | complete | completed | chỉ Tutor tham gia, sau DB ends_at, idempotent; **không tạo settlement/escrow/ledger** |
| scheduled | cancel | cancelled | actor & cutoff/policy, refund theo ledger |
| scheduled | reschedule exception | scheduled (new slot) | slot cố định còn trống, giá không thay đổi, audit history |
| completed/cancelled | repeat event | denied/idempotent | không đổi tiền/lịch ngoài policy |

- [ ] Chốt chính xác status text từ CHECK constraints trong DB V3; `confirmed_schedule_slots.status` có thể khác `lessons.status`.
- [ ] `lesson_reschedules` và `lesson_cancellations` là audit entity, không làm nguồn sự thật thứ hai.

## Tutor identity verification — `public_users.identity_verification_status` và `user_identity_documents.verification_status`

| Trạng thái đề xuất | Event | Next | Điều kiện |
|---|---|---|---|
| unverified | start onboarding | pending | tutor chưa verified |
| pending | submit/upload | pending | OCR và kiểm tra evidence |
| pending | verified by approved process | verified | đủ bằng chứng, chống trùng, đúng chủ |
| pending | reject | rejected | lý do, retry policy |
| rejected | resubmit/correction | pending | version mới, giữ audit |

- [x] OCR trích xuất dữ liệu tự động, **không** tự tăng sang `verified` chỉ vì OCR đọc được.
- [x] Các trường CCCD verified immutable qua profile PATCH; correction có approval path.
- [ ] Quyết định nhà cung cấp verification, bước kiểm chống giả, KYC retry limit, policy người chưa đủ tuổi.
- [ ] Duyệt `tutor_profiles.moderation_status` riêng sau khi danh tính đã verified.

## Payment, escrow, payout — dự thảo

- [ ] `payment_intents`: created → pending/paid/failed/refunded theo event nhà cung cấp được ký và reconciliation.
- [ ] `escrows`: pending_funding → funded/held → settled/refunded theo policy và ledger, không mint tiền trên client.
- [ ] `payout_requests`: created → processing → completed/rejected; protected against duplicate or double debit.
- [ ] Xác nhận states từ SQL V3/check constraints + provider; không tự áp dụng các tên trạng thái trên vào DB.
- [ ] Mọi side effect phải idempotent; event deduplication/unique DB; dùng transaction/outbox khi cần.

## Appeals/Admin — dự thảo

- [ ] Appeal pending → in_review → accepted/rejected; một quyết định có reason/audit và action xác định.
- [ ] Review moderation, tài khoản bị tạm khóa phải có actor, reason, timestamp.
- [ ] Policy không có trạng thái `counter_offer`/`negotiation` nào.
## Confirmed booking and Tutor free-slot invalidation — D-07

Tutor sở hữu **một lịch rảnh chung** cho mọi offering, mỗi slot có thời gian tự chọn; không có giới hạn 45/90 phút. Lớp Tutor tạo: Learner chọn nguyên slot đủ dài, Tutor Accept tạo lesson bắt đầu đầu slot với duration offering, invalidates toàn bộ slot. Lớp Learner tạo: Learner cố định giờ/giá, Tutor apply không cần khớp ranh giới giờ, chỉ Learner Accept mới invalidates các slot rảnh bị chồng lấn. Không tự tạo slot dư. Không overwrite confirmed lessons. All-or-nothing, transaction, idempotency, audit history. Xem [D-07](USER_APPROVED_RULES.md).
