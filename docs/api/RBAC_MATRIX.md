# API access and ownership — minimal security matrix

[Đặc tả API Google Docs](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) quyết định nghiệp vụ; file này chỉ là kiểm soát phân quyền, không tạo task mới.

| Loại tài nguyên | Quyền truy cập tối thiểu |
|---|---|
| Public catalog/Offering/Tutor card | Chỉ trường public theo auth/moderation policy, không lộ PII/địa chỉ học |
| Learner Class Post, requests, saved offerings | Creator/participant đã xác thực; không lộ lớp, lựa chọn của người khác |
| Tutor Offering và lịch đề xuất | Tutor chủ sở hữu; publish/read projection đúng quyền; không có shared Tutor availability chuẩn |
| Confirmed Lessons, attendance photos, learning records | Đúng Learner/Tutor của Lesson; admin chỉ theo quyền nghiệp vụ, audit |
| Wallet, escrow, earnings, payouts | User tự xem dữ liệu của mình; admin có quyền tài chính được phê duyệt; transaction và ledger không cho client quyết định |
| Messages, notifications, appeals, disputes | Participant/recipient/authorized reviewer, giới hạn evidence visibility |
| Admin moderation, restriction, decisions, audit | Active admin có quyền liên quan; super_admin không ngầm kế thừa mọi quyền tài chính; chống self-escalation |
| KYC evidence | Ngoài scope nghiệp vụ API hiện tại; private, không mở hay giả verified |

Mọi endpoint kiểm tra actor từ authentication, service/DB kiểmtra object ownership, trạng thái active, idempotency và audit đối với mutation nhạy cảm. Test anonymous/cross-user/cross-role/suspended. Không nới RLS/grants hoặc bypass auth để vượt regression.
