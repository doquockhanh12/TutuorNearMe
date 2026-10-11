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

## D-03. Gia sư phải xác minh CCCD ngay khi đăng ký

- [x] Gia sư bắt đầu đăng ký sẽ được dẫn đến onboarding CCCD bắt buộc. Tài khoản chưa hoàn tất identity verification **không được hoạt động như gia sư đã xác minh**.
- [x] Ảnh CCCD được xử lý an toàn qua backend/provider được duyệt. Hệ thống trích xuất tên pháp lý, ngày sinh và trường có thể đọc/đối chiếu; tuổi **tính từ ngày sinh** tại thời điểm dùng, không lưu tuổi cố định.
- [x] Trường nào trích xuất được sẽ tự điền và hiển thị *read-only* trong bước xác minh. Khi xác nhận verified, các trường danh tính có bằng chứng được khóa sửa trực tiếp **cả frontend và backend**.
- [x] Trường chưa đọc được thì để trống cho người dùng bổ sung theo quy tắc được phép; không tự bịa nội dung, không đánh dấu verified vì người dùng tự nhập.
- [x] Nếu OCR sai phải có nút “Yêu cầu chỉnh sửa/xác minh lại”; không khóa nhầm người dùng vào dữ liệu sai.
- [x] **OCR không phải là bằng chứng CCCD thật**. Cần cơ chế xác minh danh tính độc lập/đối chiếu chống giả mạo, nhà cung cấp và phương pháp cần chốt.
- [ ] Chốt chính sách lưu trữ CCCD, quyền truy cập, thời hạn, xóa dữ liệu, consent, quy trình sửa/xác minh lại, và cách xử lý người dùng chưa đủ tuổi theo chính sách/pháp luật áp dụng.
- [ ] Phân biệt `identity_verification_status` (danh tính) với `tutor_profiles.moderation_status` (duyệt gia sư).

## D-04. Các nhóm còn lại được duyệt ở cấp độ phạm vi

- [x] Giữ kế hoạch backend cho hồ sơ, tìm gia sư, lịch, yêu cầu, lessons, reviews, payments/escrow/payout, chat, notifications, Admin, Catalog và Health.
- [x] Bổ sung reset/đổi mật khẩu, verify email, hủy buổi/đổi lịch theo policy, upload file riêng tư, quản lý catalog, bank/payout/financial audits theo backlog.
- [ ] **Chưa mặc nhiên duyệt** provider CCCD, provider thanh toán, địa chỉ production, DTO JSON cuối cùng, policy hủy/đổi, các state code mới. Trước khi code phải chốt trong DECISIONS_PENDING.
- [ ] Không sửa frontend đang được tối ưu, không đồng bộ demo thành backend tự động.

## Tuyệt đối không tái xuất hiện khi tạo API mới

- Không thêm `role=parent`, `parent` controller, phụ huynh-learner linking API.
- Không thêm counter-offer/negotiation hoặc sửa giá/lịch qua messaging. `/commercial-offers` chỉ là lời mời chấp nhận lớp đã có giá cố định, theo task tuition 11/10/2026; không phải thương lượng.
- Không cho client gửi/sửa `identity_verification_status`, legal name đã verified, CCCD hash, trạng thái phê duyệt admin.
- Không coi OCR thành công là xác minh CCCD thành công.
