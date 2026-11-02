# Kiểm kê độ phủ biểu tượng TutorNearMe — bộ 130 icon

Ngày kiểm kê: 02/11/2026. Chỉ xét luồng người dùng **Learner** và **Tutor**, không tính Admin/SuperAdmin.

## Phương pháp

- Mẫu số: **156 điểm chạm nghiệp vụ có khả năng cần minh họa**, chọn từ các component và trạng thái trực tiếp trong source. Đây không phải mọi click/API hoặc mọi trạng thái lỗi.
- Khớp chính xác: mã icon diễn đạt trực tiếp hành động/trạng thái. Dùng gần nghĩa: icon có thể tái sử dụng nhưng chưa chuyên biệt. Thiếu: không có icon phù hợp.
- Độ phủ chính xác = khớp chính xác / tổng; độ phủ khả dụng = (khớp chính xác + dùng gần nghĩa) / tổng.
- Kết quả phản ánh **độ phủ ngữ nghĩa tài nguyên**, không chứng minh tính năng hoạt động thật hoặc hiệu quả trực quan. Lựa chọn điểm chạm là đánh giá định tính, không phải một phép đo tự động toàn bộ code.

## Kết quả

**Khớp chính xác:** 124/156 = **79.5%**; **có thể dùng thêm proxy:** 30/156; **chưa phù hợp:** 2/156.

**Độ phủ khả dụng (kể cả gần nghĩa): 98.7%.**

Loại trừ danh sách môn học để kiểm tra độ nhạy: chính xác 108/140 = 77.1%; khả dụng 98.6%.

| Nhóm | Mẫu số | Khớp | Gần nghĩa | Thiếu | Chính xác | Khả dụng |
|---|---:|---:|---:|---:|---:|---:|
| Xác thực | 10 | 6 | 3 | 1 | 60% | 90% |
| Hồ sơ | 16 | 11 | 5 | 0 | 68.8% | 100% |
| Tìm kiếm | 15 | 12 | 3 | 0 | 80% | 100% |
| Môn học | 16 | 16 | 0 | 0 | 100% | 100% |
| Đăng tin | 11 | 8 | 3 | 0 | 72.7% | 100% |
| Ghép lớp | 14 | 10 | 4 | 0 | 71.4% | 100% |
| Học tập | 23 | 22 | 1 | 0 | 95.7% | 100% |
| Tài chính | 17 | 13 | 4 | 0 | 76.5% | 100% |
| An toàn | 13 | 11 | 2 | 0 | 84.6% | 100% |
| Giao tiếp hỗ trợ | 14 | 8 | 5 | 1 | 57.1% | 92.9% |
| Danh hiệu | 7 | 7 | 0 | 0 | 100% | 100% |


## So sánh theo vai trò

Các điểm chạm áp dụng cho cả hai vai trò được tính trong từng nhóm vai trò nên không cộng hai mẫu số này để ra tổng 156.

| Vai trò | Số điểm chạm | Khớp chính xác | Gần nghĩa | Thiếu | Chính xác | Khả dụng |
|---|---:|---:|---:|---:|---:|---:|
| learner | 91 | 74 | 15 | 2 | 81.3% | 97.8% |
| tutor | 85 | 62 | 21 | 2 | 72.9% | 97.6% |

## Những chỗ cần vẽ/chuẩn hóa thêm

- **Xác thực / Đặt lại mật khẩu sau xác thực**: đang dùng gần nghĩa forgot_password — nguồn: apps/web/src/features/auth/ResetPasswordPage.jsx
- **Xác thực / Đăng xuất Learner**: đang dùng gần nghĩa profile_settings — nguồn: apps/web/src/features/learner/LearnerHeader.jsx
- **Xác thực / Đăng xuất Tutor**: đang dùng gần nghĩa profile_settings — nguồn: apps/web/src/features/tutor/TutorSidebar.jsx
- **Xác thực / Hiển thị lỗi đăng nhập**: chưa có icon chuyên biệt — nguồn: apps/web/src/features/auth/LoginPage.jsx
- **Hồ sơ / Cập nhật địa chỉ**: đang dùng gần nghĩa classroom_location — nguồn: apps/web/src/features/learner/LearnerAccountPanel.jsx
- **Hồ sơ / Sửa thông tin cá nhân**: đang dùng gần nghĩa profile_settings — nguồn: apps/web/src/features/tutor/TutorPages.jsx
- **Hồ sơ / Video giới thiệu**: đang dùng gần nghĩa video_call — nguồn: apps/web/src/features/tutor/TutorPages.jsx
- **Hồ sơ / Bằng cấp bị từ chối**: đang dùng gần nghĩa identity_rejected — nguồn: apps/web/src/features/tutor/TutorCredentialsPanel.jsx
- **Hồ sơ / Xem tài liệu xác thực**: đang dùng gần nghĩa reading_materials — nguồn: apps/web/src/features/tutor/TutorCredentialsPanel.jsx
- **Tìm kiếm / Lọc môn học**: đang dùng gần nghĩa search_filters — nguồn: apps/web/src/features/learner/LearnerSearch.jsx
- **Tìm kiếm / Lọc trình độ**: đang dùng gần nghĩa search_filters — nguồn: apps/web/src/features/learner/LearnerSearch.jsx
- **Tìm kiếm / Sắp xếp kết quả**: đang dùng gần nghĩa search_filters — nguồn: apps/web/src/features/learner/LearnerSearch.jsx
- **Đăng tin / Công bố gói môn dạy**: đang dùng gần nghĩa offerings — nguồn: apps/web/src/features/tutor/TutorOfferingsSection.jsx
- **Đăng tin / Chỉnh sửa gói môn dạy**: đang dùng gần nghĩa profile_settings — nguồn: apps/web/src/features/tutor/TutorOfferingsSection.jsx
- **Đăng tin / Thiết lập lịch tìm gia sư**: đang dùng gần nghĩa schedule — nguồn: apps/web/src/features/learner/LearnerPostClass.jsx
- **Ghép lớp / Tìm tin học viên**: đang dùng gần nghĩa search_filters — nguồn: apps/web/src/features/tutor/TutorClassSearch.jsx
- **Ghép lớp / Ứng tuyển chờ phản hồi**: đang dùng gần nghĩa applications — nguồn: apps/web/src/features/tutor/TutorClassSearch.jsx
- **Ghép lớp / Chấp nhận yêu cầu lớp học**: đang dùng gần nghĩa success_badge — nguồn: apps/web/src/features/tutor/TutorPages.jsx
- **Ghép lớp / Từ chối yêu cầu lớp học**: đang dùng gần nghĩa application_rejected — nguồn: apps/web/src/features/tutor/TutorPages.jsx
- **Học tập / Đính kèm nội dung buổi học**: đang dùng gần nghĩa reading_materials — nguồn: apps/web/src/features/tutor/LessonLearningRecord.jsx
- **Tài chính / Khóa ký quỹ do tranh chấp**: đang dùng gần nghĩa finance_dispute — nguồn: apps/web/src/features/wallet/LessonCompletionPanel.jsx
- **Tài chính / Không đủ số dư**: đang dùng gần nghĩa empty_wallet — nguồn: apps/web/src/features/learner/LearnerWallet.jsx
- **Tài chính / Lịch sử giao dịch**: đang dùng gần nghĩa history — nguồn: apps/web/src/features/learner/LearnerWallet.jsx
- **Tài chính / Thu nhập chờ đối soát**: đang dùng gần nghĩa escrow_held — nguồn: apps/web/src/features/wallet/TutorEarningsPanel.jsx
- **An toàn / Chia sẻ hành trình với người thân**: đang dùng gần nghĩa safety_trip — nguồn: apps/web/src/features/tutor/TutorTimetable.jsx
- **An toàn / Ảnh minh chứng điểm danh**: đang dùng gần nghĩa lesson_evidence — nguồn: apps/web/src/features/wallet/AttendanceCapture.jsx
- **Giao tiếp hỗ trợ / Chưa có thông báo mới**: đang dùng gần nghĩa notification_bell — nguồn: apps/web/src/components/NotificationBell.jsx
- **Giao tiếp hỗ trợ / Kháng cáo đang xét duyệt**: đang dùng gần nghĩa user_appeal — nguồn: apps/web/src/features/appeals/UserAppealsPage.jsx
- **Giao tiếp hỗ trợ / Kháng cáo được chấp nhận**: đang dùng gần nghĩa success_badge — nguồn: apps/web/src/features/appeals/UserAppealsPage.jsx
- **Giao tiếp hỗ trợ / Kháng cáo bị từ chối**: đang dùng gần nghĩa identity_rejected — nguồn: apps/web/src/features/appeals/UserAppealsPage.jsx
- **Giao tiếp hỗ trợ / Đính kèm tài liệu trong chat**: đang dùng gần nghĩa reading_materials — nguồn: apps/web/src/features/chat/MessagesPage.jsx
- **Giao tiếp hỗ trợ / Tin nhắn gửi lỗi**: chưa có icon chuyên biệt — nguồn: apps/web/src/features/chat/MessagesPage.jsx

## Độ phủ trên giao diện và hạn chế

- Chỉ số file: **130/130 tài nguyên tồn tại và có assetStatus=ready**, được kiểm tra kích thước và SHA-256.
- Chỉ số tích hợp trực tiếp: hiện không phát hiện màn hình Learner/Tutor import/JSX component TNMIcon; cần lập kế hoạch gắn icon đúng ngữ cảnh. **Không đồng nhất tỷ lệ icon sẵn sàng với tỷ lệ xuất hiện trong UI.**
- Những thao tác thuần điều hướng, checkbox, trạng thái xác nhận giao dịch hoặc khẩn cấp phù hợp với Lucide, chữ trạng thái và thông báo hơn là ảnh soft-clay 3D.
- Một số luồng (gia hạn, đổi/hủy lịch, phòng học online, hành trình/SOS demo, một số tệp/bài tập) không có API triển khai trong chế độ API; có icon không có nghĩa là API đã sẵn sàng.
- Chỉ số ngữ nghĩa ở trên không kiểm tra hình có bị rò nền, bị cắt mép, quá giống icon khác hoặc có phù hợp kích thước màn hình di động không. Cần visual QA/kiểm duyệt riêng.

## Danh mục kiểm chứng

| # | Nhóm | Vai trò | Điểm chạm | Mã icon | Đánh giá | File nguồn |
|---:|---|---|---|---|---|---|
| 1 | Xác thực | both | Đăng nhập | login_security | exact | apps/web/src/features/auth/LoginPage.jsx |
| 2 | Xác thực | learner | Đăng ký người học | signup_account | exact | apps/web/src/features/auth/RegistrationPage.jsx |
| 3 | Xác thực | tutor | Đăng ký gia sư | signup_account | exact | apps/web/src/features/auth/RegistrationPage.jsx |
| 4 | Xác thực | both | Xác minh số điện thoại/OTP | otp_verification | exact | apps/web/src/features/auth/PhoneAuthModal.jsx |
| 5 | Xác thực | both | Khôi phục mật khẩu | forgot_password | exact | apps/web/src/features/auth/ResetPasswordPage.jsx |
| 6 | Xác thực | both | Đặt lại mật khẩu sau xác thực | forgot_password | proxy | apps/web/src/features/auth/ResetPasswordPage.jsx |
| 7 | Xác thực | both | Tài khoản bị khóa | account_locked | exact | apps/web/src/features/auth/LoginPage.jsx |
| 8 | Xác thực | learner | Đăng xuất Learner | profile_settings | proxy | apps/web/src/features/learner/LearnerHeader.jsx |
| 9 | Xác thực | tutor | Đăng xuất Tutor | profile_settings | proxy | apps/web/src/features/tutor/TutorSidebar.jsx |
| 10 | Xác thực | both | Hiển thị lỗi đăng nhập | — | missing | apps/web/src/features/auth/LoginPage.jsx |
| 11 | Hồ sơ | learner | Hồ sơ người học | learner_profile | exact | apps/web/src/features/learner/LearnerAccountPanel.jsx |
| 12 | Hồ sơ | learner | Vai trò phụ huynh | parent_guardian | exact | apps/web/src/features/learner/LearnerAccountPanel.jsx |
| 13 | Hồ sơ | learner | Cập nhật địa chỉ | classroom_location | proxy | apps/web/src/features/learner/LearnerAccountPanel.jsx |
| 14 | Hồ sơ | tutor | Hồ sơ gia sư | tutor_profile | exact | apps/web/src/features/tutor/TutorPages.jsx |
| 15 | Hồ sơ | learner | Xem hồ sơ gia sư công khai | tutor_profile | exact | apps/web/src/features/learner/TutorProfilePage.jsx |
| 16 | Hồ sơ | tutor | Sửa thông tin cá nhân | profile_settings | proxy | apps/web/src/features/tutor/TutorPages.jsx |
| 17 | Hồ sơ | tutor | Video giới thiệu | video_call | proxy | apps/web/src/features/tutor/TutorPages.jsx |
| 18 | Hồ sơ | tutor | Tải bằng cấp | credential_upload | exact | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 19 | Hồ sơ | tutor | Bằng cấp chờ xét duyệt | credential_pending | exact | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 20 | Hồ sơ | tutor | Bằng cấp đã xác minh | certificate_verified | exact | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 21 | Hồ sơ | tutor | Bằng cấp bị từ chối | identity_rejected | proxy | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 22 | Hồ sơ | tutor | Lỗi tải tài liệu | document_upload_error | exact | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 23 | Hồ sơ | tutor | Yêu cầu xóa tài liệu | document_deletion_requested | exact | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 24 | Hồ sơ | tutor | Tiến trình xóa tài liệu | document_purging | exact | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 25 | Hồ sơ | tutor | Xem tài liệu xác thực | reading_materials | proxy | apps/web/src/features/tutor/TutorCredentialsPanel.jsx |
| 26 | Hồ sơ | tutor | Danh tính gia sư đã xác minh | id_verified | exact | apps/web/src/features/tutor/TutorVerification.jsx |
| 27 | Tìm kiếm | learner | Tìm gia sư | find_tutor | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 28 | Tìm kiếm | learner | Bộ lọc gia sư | search_filters | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 29 | Tìm kiếm | learner | Lọc môn học | search_filters | proxy | apps/web/src/features/learner/LearnerSearch.jsx |
| 30 | Tìm kiếm | learner | Lọc trình độ | search_filters | proxy | apps/web/src/features/learner/LearnerSearch.jsx |
| 31 | Tìm kiếm | learner | Lọc học phí | fixed_price | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 32 | Tìm kiếm | learner | Lọc học trực tuyến | video_call | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 33 | Tìm kiếm | learner | Lọc học trực tiếp | in_person_lesson | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 34 | Tìm kiếm | learner | Lọc bán kính | distance_radius | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 35 | Tìm kiếm | learner | Sắp xếp kết quả | search_filters | proxy | apps/web/src/features/learner/LearnerSearch.jsx |
| 36 | Tìm kiếm | learner | Bản đồ gia sư | classroom_location | exact | apps/web/src/features/learner/LearnerMapPage.jsx |
| 37 | Tìm kiếm | learner | Lưu gia sư yêu thích | favorite | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 38 | Tìm kiếm | learner | So sánh ứng viên gia sư | compare_tutors | exact | apps/web/src/features/learner/LearnerMyClasses.jsx |
| 39 | Tìm kiếm | learner | Không có kết quả phù hợp | empty_search | exact | apps/web/src/features/learner/LearnerSearch.jsx |
| 40 | Tìm kiếm | learner | Xem chi tiết gia sư | tutor_profile | exact | apps/web/src/features/learner/TutorProfilePage.jsx |
| 41 | Tìm kiếm | learner | Xem gói môn dạy | offering_detail | exact | apps/web/src/features/learner/TutorProfilePage.jsx |
| 42 | Môn học | learner | Toán học | mathematics | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 43 | Môn học | learner | Ngữ văn | literature | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 44 | Môn học | learner | Vật lý | physics | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 45 | Môn học | learner | Hóa học | chemistry | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 46 | Môn học | learner | Sinh học | biology | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 47 | Môn học | learner | Lịch sử | subject_history | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 48 | Môn học | learner | Địa lý | geography | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 49 | Môn học | learner | Tiếng Anh | english | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 50 | Môn học | learner | Tin học lập trình | computer_science | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 51 | Môn học | learner | Kinh tế kinh doanh | economics_business | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 52 | Môn học | learner | Âm nhạc | music | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 53 | Môn học | learner | Hội họa | art | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 54 | Môn học | learner | Nhảy múa | dance | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 55 | Môn học | learner | Thể thao võ thuật | sports_martial_arts | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 56 | Môn học | learner | Cờ vua | chess | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 57 | Môn học | learner | Kỹ năng mềm | soft_skills | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 58 | Đăng tin | learner | Đăng tin tìm gia sư | post_class | exact | apps/web/src/features/learner/LearnerPostClass.jsx |
| 59 | Đăng tin | tutor | Gia sư đăng tin tìm lớp | post_class | exact | apps/web/src/features/tutor/TutorPostClass.jsx |
| 60 | Đăng tin | learner | Quản lý tin tìm gia sư | learner_class_post | exact | apps/web/src/features/learner/LearnerMyClasses.jsx |
| 61 | Đăng tin | tutor | Tạo gói môn dạy | create_offering | exact | apps/web/src/features/tutor/TutorOfferingsSection.jsx |
| 62 | Đăng tin | tutor | Công bố gói môn dạy | offerings | proxy | apps/web/src/features/tutor/TutorOfferingsSection.jsx |
| 63 | Đăng tin | tutor | Lưu trữ gói môn dạy | offering_archived | exact | apps/web/src/features/tutor/TutorOfferingsSection.jsx |
| 64 | Đăng tin | tutor | Danh sách gói môn dạy trống | empty_offerings | exact | apps/web/src/features/tutor/TutorOfferingsSection.jsx |
| 65 | Đăng tin | tutor | Chỉnh sửa gói môn dạy | profile_settings | proxy | apps/web/src/features/tutor/TutorOfferingsSection.jsx |
| 66 | Đăng tin | learner | Tin đăng bị ẩn | post_hidden | exact | apps/web/src/features/learner/LearnerMyClasses.jsx |
| 67 | Đăng tin | tutor | Báo tin tìm lớp đáng ngờ | suspicious_class_post | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 68 | Đăng tin | learner | Thiết lập lịch tìm gia sư | schedule | proxy | apps/web/src/features/learner/LearnerPostClass.jsx |
| 69 | Ghép lớp | tutor | Tìm tin học viên | search_filters | proxy | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 70 | Ghép lớp | tutor | Nộp đơn ứng tuyển | application_submit | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 71 | Ghép lớp | tutor | Rút đơn ứng tuyển | application_withdrawn | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 72 | Ghép lớp | tutor | Ứng tuyển chờ phản hồi | applications | proxy | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 73 | Ghép lớp | tutor | Ứng tuyển bị từ chối | application_rejected | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 74 | Ghép lớp | tutor | Ứng tuyển được chọn | application_selected | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 75 | Ghép lớp | learner | Xem danh sách ứng viên | compare_tutors | exact | apps/web/src/features/learner/LearnerMyClasses.jsx |
| 76 | Ghép lớp | learner | Chọn gia sư nhận lớp | application_selected | exact | apps/web/src/features/learner/LearnerMyClasses.jsx |
| 77 | Ghép lớp | learner | Ghép lớp thành công | class_matched | exact | apps/web/src/features/learner/LearnerMyClasses.jsx |
| 78 | Ghép lớp | tutor | Chưa có ứng tuyển | no_applications | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 79 | Ghép lớp | learner | Gửi yêu cầu trực tiếp | direct_tutor_request | exact | apps/web/src/features/learner/TutorRequestForm.jsx |
| 80 | Ghép lớp | tutor | Nhận yêu cầu lớp học | review_request | exact | apps/web/src/features/tutor/TutorPages.jsx |
| 81 | Ghép lớp | tutor | Chấp nhận yêu cầu lớp học | success_badge | proxy | apps/web/src/features/tutor/TutorPages.jsx |
| 82 | Ghép lớp | tutor | Từ chối yêu cầu lớp học | application_rejected | proxy | apps/web/src/features/tutor/TutorPages.jsx |
| 83 | Học tập | learner | Lịch học Learner | schedule | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 84 | Học tập | tutor | Lịch dạy Tutor | schedule | exact | apps/web/src/features/tutor/TutorTimetable.jsx |
| 85 | Học tập | learner | Thời khóa biểu trống | empty_timetable | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 86 | Học tập | learner | Cảnh báo trùng lịch | schedule_conflict | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 87 | Học tập | tutor | Buổi học đang diễn ra | lesson_in_progress | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 88 | Học tập | tutor | Phòng học trực tuyến | video_call | exact | apps/web/src/features/tutor/LessonLearningRecord.jsx |
| 89 | Học tập | tutor | Buổi học trực tiếp | in_person_lesson | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 90 | Học tập | tutor | Lớp học nhóm | group_study | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 91 | Học tập | tutor | Lớp học một kèm một | one_on_one_tutoring | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 92 | Học tập | tutor | Tài liệu buổi học | reading_materials | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 93 | Học tập | tutor | Giao bài tập | homework_assignment | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 94 | Học tập | learner | Nộp bài tập | homework_submission | exact | apps/web/src/features/learner/LearnerClassDetail.jsx |
| 95 | Học tập | tutor | Chấm điểm bài tập | homework_graded | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 96 | Học tập | tutor | Đánh giá tiến độ | progress_growth | exact | apps/web/src/features/tutor/TutorClassDetail.jsx |
| 97 | Học tập | tutor | Nộp minh chứng hoàn thành | lesson_evidence | exact | apps/web/src/features/wallet/LessonCompletionPanel.jsx |
| 98 | Học tập | learner | Xác nhận hoàn thành | completion_review | exact | apps/web/src/features/wallet/LessonCompletionPanel.jsx |
| 99 | Học tập | learner | Buổi học hoàn tất | completed_lesson | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 100 | Học tập | learner | Đánh giá chất lượng buổi học | lesson_rating | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 101 | Học tập | learner | Đổi lịch buổi học | lesson_reschedule | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 102 | Học tập | learner | Hủy buổi học | lesson_cancelled | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 103 | Học tập | learner | Gia hạn khóa học | course_renewal | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 104 | Học tập | tutor | Đính kèm nội dung buổi học | reading_materials | proxy | apps/web/src/features/tutor/LessonLearningRecord.jsx |
| 105 | Học tập | tutor | Ghi nhận người học vắng | learner_absence | exact | apps/web/src/features/tutor/LessonLearningRecord.jsx |
| 106 | Tài chính | learner | Ví Learner | wallet_balance | exact | apps/web/src/features/learner/LearnerWallet.jsx |
| 107 | Tài chính | tutor | Ví Tutor | wallet_balance | exact | apps/web/src/features/tutor/TutorWallet.jsx |
| 108 | Tài chính | learner | Nạp tiền | wallet_deposit | exact | apps/web/src/features/learner/LearnerWallet.jsx |
| 109 | Tài chính | tutor | Rút tiền | wallet_withdraw | exact | apps/web/src/features/tutor/TutorWallet.jsx |
| 110 | Tài chính | learner | Học phí đã thỏa thuận | fixed_price | exact | apps/web/src/features/learner/TutorRequestForm.jsx |
| 111 | Tài chính | learner | Giữ học phí yêu cầu học | escrow_held | exact | apps/web/src/features/wallet/RequestFunding.jsx |
| 112 | Tài chính | learner | Học phí ký quỹ đang giữ | escrow_held | exact | apps/web/src/features/wallet/LessonCompletionPanel.jsx |
| 113 | Tài chính | learner | Hoàn tiền lớp học | tuition_refund | exact | apps/web/src/features/wallet/LessonCompletionPanel.jsx |
| 114 | Tài chính | tutor | Giải ngân gia sư | tutor_payout | exact | apps/web/src/features/wallet/TutorEarningsPanel.jsx |
| 115 | Tài chính | tutor | Thu nhập gia sư | earnings_wallet | exact | apps/web/src/features/wallet/TutorEarningsPanel.jsx |
| 116 | Tài chính | learner | Biên nhận giao dịch | receipt_invoice | exact | apps/web/src/features/learner/LearnerWallet.jsx |
| 117 | Tài chính | learner | Tranh chấp học phí | finance_dispute | exact | apps/web/src/features/wallet/LessonCompletionPanel.jsx |
| 118 | Tài chính | learner | Khóa ký quỹ do tranh chấp | finance_dispute | proxy | apps/web/src/features/wallet/LessonCompletionPanel.jsx |
| 119 | Tài chính | learner | Không đủ số dư | empty_wallet | proxy | apps/web/src/features/learner/LearnerWallet.jsx |
| 120 | Tài chính | learner | Ví chưa có giao dịch | empty_wallet | exact | apps/web/src/features/learner/LearnerWallet.jsx |
| 121 | Tài chính | learner | Lịch sử giao dịch | history | proxy | apps/web/src/features/learner/LearnerWallet.jsx |
| 122 | Tài chính | tutor | Thu nhập chờ đối soát | escrow_held | proxy | apps/web/src/features/wallet/TutorEarningsPanel.jsx |
| 123 | An toàn | tutor | Hành trình tới lớp | safety_trip | exact | apps/web/src/features/tutor/TutorTimetable.jsx |
| 124 | An toàn | tutor | Chia sẻ hành trình với người thân | safety_trip | proxy | apps/web/src/features/tutor/TutorTimetable.jsx |
| 125 | An toàn | tutor | Check in bằng minh chứng | attendance_checkin | exact | apps/web/src/features/wallet/AttendanceCapture.jsx |
| 126 | An toàn | tutor | Check out bằng minh chứng | attendance_checkout | exact | apps/web/src/features/wallet/AttendanceCapture.jsx |
| 127 | An toàn | tutor | Ảnh minh chứng điểm danh | lesson_evidence | proxy | apps/web/src/features/wallet/AttendanceCapture.jsx |
| 128 | An toàn | tutor | Nút SOS khẩn cấp | emergency_sos | exact | apps/web/src/features/tutor/TutorTimetable.jsx |
| 129 | An toàn | tutor | Học viên vắng mặt | learner_absence | exact | apps/web/src/features/tutor/LessonLearningRecord.jsx |
| 130 | An toàn | learner | Gia sư vắng mặt | tutor_absence | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 131 | An toàn | learner | Nộp minh chứng khiếu nại vắng mặt | dispute_evidence | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 132 | An toàn | learner | Kháng nghị quyết định chuyên cần | user_appeal | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 133 | An toàn | learner | Báo cáo sự cố buổi học | report_issue | exact | apps/web/src/features/learner/LearnerSchedule.jsx |
| 134 | An toàn | tutor | Báo cáo lớp đáng ngờ | suspicious_class_post | exact | apps/web/src/features/tutor/TutorClassSearch.jsx |
| 135 | An toàn | tutor | Cảnh báo xung đột thời khóa biểu | schedule_conflict | exact | apps/web/src/features/tutor/TutorTimetable.jsx |
| 136 | Giao tiếp hỗ trợ | both | Hộp thư tin nhắn | messages | exact | apps/web/src/features/chat/MessagesPage.jsx |
| 137 | Giao tiếp hỗ trợ | both | Gửi tin nhắn | student_message | exact | apps/web/src/features/chat/MessagesPage.jsx |
| 138 | Giao tiếp hỗ trợ | both | Lời mời học trong hội thoại | custom_offer_chat | exact | apps/web/src/features/chat/CustomOfferCard.jsx |
| 139 | Giao tiếp hỗ trợ | both | Hộp thư trống | empty_messages | exact | apps/web/src/features/chat/MessagesPage.jsx |
| 140 | Giao tiếp hỗ trợ | both | Chuông thông báo | notification_bell | exact | apps/web/src/components/NotificationBell.jsx |
| 141 | Giao tiếp hỗ trợ | both | Chưa có thông báo mới | notification_bell | proxy | apps/web/src/components/NotificationBell.jsx |
| 142 | Giao tiếp hỗ trợ | both | Nộp đơn kháng cáo | user_appeal | exact | apps/web/src/features/appeals/UserAppealsPage.jsx |
| 143 | Giao tiếp hỗ trợ | both | Kháng cáo đang xét duyệt | user_appeal | proxy | apps/web/src/features/appeals/UserAppealsPage.jsx |
| 144 | Giao tiếp hỗ trợ | both | Kháng cáo được chấp nhận | success_badge | proxy | apps/web/src/features/appeals/UserAppealsPage.jsx |
| 145 | Giao tiếp hỗ trợ | both | Kháng cáo bị từ chối | identity_rejected | proxy | apps/web/src/features/appeals/UserAppealsPage.jsx |
| 146 | Giao tiếp hỗ trợ | both | Trung tâm trợ giúp | trusted_support | exact | apps/web/src/features/public/HelpCenterPage.jsx |
| 147 | Giao tiếp hỗ trợ | both | Báo cáo vấn đề | report_issue | exact | apps/web/src/features/public/HelpCenterPage.jsx |
| 148 | Giao tiếp hỗ trợ | both | Đính kèm tài liệu trong chat | reading_materials | proxy | apps/web/src/features/chat/MessagesPage.jsx |
| 149 | Giao tiếp hỗ trợ | both | Tin nhắn gửi lỗi | — | missing | apps/web/src/features/chat/MessagesPage.jsx |
| 150 | Danh hiệu | tutor | Huy hiệu thân thiện | badge_friendly | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 151 | Danh hiệu | tutor | Huy hiệu nền nếp | badge_orderly | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 152 | Danh hiệu | tutor | Huy hiệu tận tụy | badge_dedicated | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 153 | Danh hiệu | tutor | Hạng ưu tú | rank_elite | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 154 | Danh hiệu | tutor | Hạng truyền lửa | rank_inspiring | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 155 | Danh hiệu | tutor | Danh hiệu gia sư của năm | rank_tutor_of_the_year | exact | apps/web/src/features/wallet/LessonAdjudicationPanel.jsx |
| 156 | Danh hiệu | tutor | Xem thành tích chung | trophy_reward | exact | apps/web/src/features/tutor/TutorPages.jsx |

