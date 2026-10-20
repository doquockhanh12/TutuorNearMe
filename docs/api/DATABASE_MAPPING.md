# TutorNearMe — Database/API mapping (technical reference)

Nguồn yêu cầu: [Bản đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit). File chỉ là bản đồ dữ liệu, **không phải chính sách nghiệp vụ hoặc tác vụ Codex**. Các bảng legacy có thể vẫn tồn tại, không được sử dụng chúng để áp đặt quy tắc cũ.

| Domain | Tables/Models cần xác minh theo Prisma/SQL hiện tại |
|---|---|
| Users/auth | `public_users`, `learner_profiles`, `user_addresses`, session/auth tables |
| Tutor/Offerings | `tutor_profiles`, `tutor_offerings`, `tutor_subjects`, `tutor_levels` |
| Class/Requests | `class_posts`, `class_listing_prices`, `tutoring_requests`, `request_schedule_slots`, application/invitation tables |
| Lesson/calendar | `lessons`, `confirmed_schedule_slots`, `lesson_cancellations`, `lesson_reschedules`, `lesson_reviews` |
| Wallet/escrow | `financial_accounts`, `ledger_transactions`, `ledger_entries`, `escrows`, `escrow_allocations`, `payout_requests`, payment events |
| Messaging | `conversations`, `conversation_participants`, `messages`, `notifications` |
| Admin/appeals | `issues`, `appeals`, `appeal_evidence`, `account_restrictions`, `audit_logs` |
| Legacy/out-of-scope | `tutor_availability_slots`, `guardian_relationships`, CCCD/identity tables |

**Chốt ngữ nghĩa:** Tutor Offering có lịch đề xuất riêng, không có lịch rảnh chung Tutor làm authority. Lịch xác nhận chỉ là Lesson. Lớp tạo theo chu kỳ 4 tuần, kiểm tra toàn bộ lịch và travel-time; batch 1 giây tối ưu thu nhập/FCFS; check-in/out ảnh/vị trí; escrow và khiếu nại 24 giờ sau kết thúc lớp. Danh hiệu/cảnh cáo tính từng lớp theo đặc tả.

**Các bảng mới** (attendance events, warnings/tier histories, booking batches) chỉ được tạo khi audit cho thấy cần; không giả rằng đã có. Không drop dữ liệu legacy chỉ vì đã thay đặc tả. Sử dụng schema thực và migration history để xác nhận table/constraint/RLS. Không tự sửa Production.
