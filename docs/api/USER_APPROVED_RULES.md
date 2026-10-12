# Quyết định nghiệp vụ đã chốt — nguồn ưu tiên cao nhất cho API V2

> Ngày hiệu lực: 10/10/2026. Đây là điều chỉnh **theo quyết định mới của người dùng**, có quyền ưu tiên hơn các mô tả demo/negotiation/guardian cũ trong frontend docs hoặc schema. Không tự sửa DB từ tài liệu này.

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
