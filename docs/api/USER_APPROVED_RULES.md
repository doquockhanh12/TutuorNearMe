# Quyết định nghiệp vụ đã chốt — nguồn ưu tiên cao nhất cho API V2

> Cập nhật: 2026-10-13 (D-07 scheduling). Đây là điều chỉnh **theo quyết định mới của người dùng**, có quyền ưu tiên hơn các mô tả demo/negotiation/guardian cũ trong frontend docs hoặc schema. Không tự sửa DB từ tài liệu này.

## D-01. Learner = Người học / Phụ huynh

- [x] Chỉ có **một role `learner`** cho cả hai cách gọi; không có role `parent` hoặc luồng CRUD đặc thù phụ huynh.
- [x] Cùng registration, login, authorization, lưu hồ sơ, tìm gia sư và gửi request; lựa chọn nhãn UI không làm thay đổi quyền.
- [ ] `guardian_relationships` và `learner_dependents` có trong Prisma V3 nhưng **không dùng** trong API mới; xem DATABASE_MAPPING để quản lý legacy, không tự drop.
- [ ] Cập nhật dần tài liệu/frontend mock: bỏ phần mô tả parent/dependent riêng khi đưa vào backend, không tự ý sửa UI đang chờ hoàn thiện.

## D-02. Giá và lịch là cố định, không thương lượng

- [x] **Quyết định 11/10/2026:** người tạo lớp (Learner hoặc Tutor) đặt học phí cố định theo buổi cho chính lớp đó; người ứng tuyển chấp nhận đúng giá. `class_listing_prices` là nguồn chuẩn; không dùng giá môn, hồ sơ hoặc giá nền tảng. Xem [contract hiện hành](modules/CLASS_TUITION.md).
- [x] Gia sư thiết lập các slot lịch rảnh; Learner chọn từ dữ liệu đang mở. Học phí đã công bố không được sửa; snapshot Request/Lesson/tài chính được giữ riêng, bất biến.
- [x] **Không có counter-offer, deal, thương lượng lịch hoặc thương lượng học phí** qua message, request hay API riêng.
- [x] Khi request được chốt, backend snapshot học phí và các slot cụ thể, tránh giá đổi hồi tố.
- [x] Chat hỗ trợ giao tiếp, không phải hệ thống chỉnh giá hay đề xuất lịch thay thế.
- [ ] Đổi/hủy buổi sau xác nhận là **ngoại lệ theo policy**, không làm thay đổi cơ chế giá/lịch niêm yết; phạm vi ngoại lệ/điều kiện cần chốt trước khi code.
- [ ] `commercial_offers`, `offer_session_slots`, `tutoring_requests.commercial_offer_id` **tồn tại trong V3 cũ** nhưng không dùng để triển khai thương lượng. Không tự drop/migrate.

## D-03. KYC and Tutor eligibility — implementation contract

> Historical decision dated 10/10/2026 required CCCD onboarding at Tutor registration. The latest implementation changes only when registration requires verification; it preserves the evidence and correction safeguards below. Provider and workflow policy remain open.

- [x] Registration creates or repairs the minimal role-specific profile; it does not collect CCCD or require verified identity.
- [x] Ordinary Tutor setup is allowed while identity is unverified. Only operations explicitly protected by KYC guards require exact `identity_verification_status = verified`; otherwise return `403 IDENTITY_VERIFICATION_REQUIRED`. Tutor activity/discovery still requires the stated active, verified, and approved conditions.
- [x] Keep identity verification separate from Tutor moderation approval. Never accept verified status, legal name, DOB evidence, or approval from client input.
- [x] Prefill only identity fields actually extracted from explicit provider evidence. Leave unreadable or absent values empty; do not fabricate fields or provider contacts. OCR or user-entered data alone does not establish identity verification.
- [x] Extracted identity values are read-only during verification. Once verified, evidence-backed legal identity fields cannot be directly edited by the client or backend profile update.
- [x] If extracted identity is wrong, use a correction/reverification request rather than changing the verified value in place. Current DOB correction requires existing identity-document evidence and a reason.
- [ ] Real CCCD provider and anti-spoofing method, consent, storage/access/retention/deletion, provider stage policy, field editability by review stage, correction reviewer workflow, and underage handling remain undecided.

## D-05. Core API Phase 1/2 KYC and discovery matrix

- [x] Identity verification status/start, ordinary profile setup, Tutor setup, allowed listing routes, and wallet reads are not globally gated by KYC. Each route keeps its own role and active-status guards.
- [x] Learner Tutor-list discovery has no KYC gate: unverified, pending, and rejected Learners may list. Tutor detail and availability require the Learner's exact `verified` identity status.
- [x] Discovery only returns Tutors who are active, identity `verified`, and moderation `approved`.
- [x] Tutor search uses `q` for display name only, with separate `subjectId`, `disciplineId`, `educationLevelId`, and `format` filters. Area filtering remains **BLOCKED**; do not add a field.
- [x] Learner/Tutor class creation and learning-relationship mutations require verified identity. Critical writes recheck active role/status/KYC under participant locks; only guard checking at request entry is insufficient.
- See [Core API Phase 1/2 report](CORE_API_PHASE12_REPORT.md) for current route contracts and local verification limits.

## D-06. Phase 1–2 instruction and completion confirmation — 2026-10-13

- Explicit Tutor `draft` offering preparation/editing is allowed before KYC; existing offering POST remains active by default. Publication and commerce require active verified identity and independently approved Tutor moderation.
- Offering education levels are offering-specific; discipline/education/format filters match the same active offering. `class_listing_prices` remains the only price source; no fee/schedule bargaining or separate Parent role.
- Conversation initiation and fixed invitations are authorized. Server atomically creates the invitation source message and fixed offer; client cannot set another fee or propose a replacement schedule.
- Tutor notes are private to the participating Tutor. No Learner/Admin disclosure or shared teaching-note publication policy is inferred.
- **User explicitly confirmed:** only the participating Tutor may change `scheduled` to `completed` after `ends_at` using database time. The write records lifecycle status/timestamp and idempotency only, with no ledger, escrow, settlement or payment action.
- Post-confirmation cancel/reschedule/refund/compensation/settlement remain BLOCKED until their policies are approved. Cloud migration remains blocked until backup/restore, full drift and deployment gates are verified.
- [Current Phase 1–2 implementation and evidence](PHASE12_IMPLEMENTATION_REPORT_2026-10-13.md).

## D-07. Scheduling — quyết định chính thức 13/10/2026

Đây là **business contract đã duyệt cho đợt sửa API tiếp theo**, không phải bằng chứng source hiện hành đã đáp ứng.

- Mỗi Tutor có **một lịch rảnh chung cho tất cả offerings**. Tutor đăng ký **từng slot/buổi rảnh cụ thể**, tự chọn ngày, giờ bắt đầu/kết thúc; không bị buộc vào bộ thời lượng 45/90 phút hay duration hồ sơ. Không tự chia hoặc ghép các slot.
- Mỗi Tutor offering có môn, cấp học, hình thức, thời lượng buổi học và học phí **riêng**. Learner tìm/chọn đúng offering trước khi request. Giá không lấy từ Tutor profile; thời gian chọn từ lịch rảnh chung.
- **Tutor-created:** Learner chọn **nguyên slot** đã đăng ký, slot phải đủ dài so với offering. Khi Tutor Accept, buổi học bắt đầu tại **đầu slot**, kết thúc = đầu slot + duration của offering. Nếu slot dài hơn, cảnh báo Tutor rằng **toàn bộ slot gốc sẽ bị vô hiệu hóa**. Thời gian dư không tự tạo slot mới; Tutor tự đăng ký lại.
- **Learner-created:** Learner ấn định giá và từng buổi học chính xác. Tutor có thể apply khi khung giờ **không khớp tuyệt đối** với ranh giới lịch rảnh: ví dụ rảnh 18:00–20:00, Learner đặt 18:30–19:15. Tutor được **cảnh báo trước khi apply** rằng khi Learner Accept/mở lớp, toàn bộ slot rảnh chồng lấn sẽ bị vô hiệu hóa. **Apply không tiêu thụ lịch**. Khi Learner Accept, lesson giữ nguyên 18:30–19:15 cùng giá Learner; không tự tạo lịch dư.
- **Ghi đè về nghiệp vụ, giữ audit DB:** tại thời điểm Confirm/Accept, các slot rảnh gốc được chọn/chồng lấn đổi sang trạng thái không thể đặt, không hard-delete; không thay đổi hoặc ghi đè **confirmed lessons**; Tutor được chủ động tạo lại những phần rảnh không xung đột.
- **Atomic:** yêu cầu nhiều buổi phải nhận toàn bộ hoặc rollback, idempotent; lịch của tất cả offerings cùng Tutor cùng bị ảnh hưởng, chống double booking và race.
- **Chưa chốt:** lớp Learner tạo nằm **hoàn toàn ngoài** mọi lịch rảnh Tutor thì có thể apply/accept hay không. Không tự suy diễn hard gate cho trường hợp này.
- Không tự thêm cancellation/reschedule/refund, thương lượng học phí hoặc chính sách sau xác nhận.

**Tests cốt lõi:** offering Toán 150k/60 phút và Anh 200k/120 phút cùng Tutor, slot 18:00–20:00; đặt Toán -> Tutor Accept cảnh báo -> lesson 18:00–19:00, slot gốc không còn, 19:00–20:00 không tự mở. Learner-created 18:30–19:15 -> Tutor apply với slot 18:00–20:00 -> Learner Accept -> lesson theo Learner, invalidated slot gốc.

## D-04. Các nhóm còn lại được duyệt ở cấp độ phạm vi

- [x] Giữ kế hoạch backend cho hồ sơ, tìm gia sư, lịch, yêu cầu, lessons, reviews, payments/escrow/payout, chat, notifications, Admin, Catalog và Health.
- [x] Bổ sung reset/đổi mật khẩu, verify email, hủy buổi/đổi lịch theo policy, upload file riêng tư, quản lý catalog, bank/payout/financial audits theo backlog.
- [ ] **Chưa mặc nhiên duyệt** real CCCD/payment provider, production address, contracts for unimplemented APIs, cancellation/reschedule policy, and new state codes. Implemented Core API Phase 1/2 contracts are recorded in their module docs; open questions remain in DECISIONS_PENDING.
- [ ] Không sửa frontend đang được tối ưu, không đồng bộ demo thành backend tự động.

## Tuyệt đối không tái xuất hiện khi tạo API mới

- Không thêm `role=parent`, `parent` controller, phụ huynh-learner linking API.
- Không thêm counter-offer/negotiation hoặc sửa giá/lịch qua messaging. `/commercial-offers` chỉ là lời mời chấp nhận lớp đã có giá cố định, theo task tuition 11/10/2026; không phải thương lượng.
- Không cho client gửi/sửa `identity_verification_status`, legal name đã verified, CCCD hash, trạng thái phê duyệt admin.
- Không coi OCR thành công là xác minh CCCD thành công.

## D-08. Completion evidence, Learner confirmation và earnings — 17/10/2026

Theo yêu cầu trực tiếp mới nhất của người dùng, thay thế shortcut completion/settlement cũ trong D-06 cho workflow mới:

- Tutor participant chỉ nộp báo cáo và ít nhất một ảnh minh chứng sau DB `ends_at`; không tự xác nhận để giải ngân.
- Learner participant phải có assessment và xác nhận hợp lệ trước settlement thông thường. Rating chất lượng tùy chọn, không phải quy tắc tước học phí.
- Phản đối khóa escrow thành dispute; không có auto-approve khi Learner im lặng. Admin active với quyền `admin` được giải ngân toàn phần hoặc hoàn toàn phần có lý do/audit; `super_admin` không mặc nhiên có quyền này.
- Settlement/refund là một kết quả cuối atomic/idempotent; không tự sửa immutable fee/schedule, không cho client chọn số tiền/trạng thái.
- Tutor chỉ rút phần earnings đã attribution từ posted settlement có xác nhận/quyết định hợp lệ, trừ phần đang hold/đã payout. Tiền fixture/topup hoặc settlement cũ thiếu xác nhận không được cấp earning lot.
- Evidence private, quyền truy cập theo lesson, hash/metadata/server receipt time; không yêu cầu khuôn mặt/CCCD và không tin EXIF làm bằng chứng giờ chụp.
- Triển khai tài chính hiện tại chỉ trong Staging sandbox được khóa project/allowlist, không tự bật trên Production. Partial splits, penalties/compensation, post-settlement adjustment/appeal, response expiry và retention vẫn cần policy riêng; không suy ra quy tắc mới.
