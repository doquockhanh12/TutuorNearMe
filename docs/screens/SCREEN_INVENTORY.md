# Screen Inventory

ID được giữ ổn định. **MVP** là mức ưu tiên sản phẩm, **Trạng thái** là mức triển khai hiện tại; Yes không có nghĩa đã có page riêng. Route chính xác nằm trong [ARCHITECTURE.md](../architecture/ARCHITECTURE.md), behavior trong [PRODUCT_SPEC.md](../planning/PRODUCT_SPEC.md).

Learner/Tutor ưu tiên current implementation/behavior; Figma chỉ historical/reference evidence trừ parity cụ thể do user yêu cầu. Admin đã có các màn operational được liệt kê dưới đây; phần chưa triển khai vẫn Planned. Admin Figma tiếp tục là active structural evidence đến khi user duyệt reference mới. Một frame Figma không có nghĩa screen đã implement.

## Learner / Parent

Visual authority từ 2026-10-12: latest Google Stitch project `16580336374153964739` cho các màn Learner được mapping trong [Learner Stitch implementation](../design/LEARNER_STITCH_IMPLEMENTATION_2026-10-12.md). Các màn không có reference giữ presentation hiện tại; không suy rộng sang Tutor/Admin/Auth. Tất cả interaction trong batch vẫn dùng mock/local state, không xác nhận KYC hoặc thanh toán thật.

| ID | Screen | MVP | Trạng thái / route |
|---|---|---|---|
| L01 | Login | Yes | Implemented, shared `/login` |
| L02 | Register | Yes | Implemented `/register` |
| L03 | Tutor Search / Discovery | Yes | Stitch redesign `/learner/search`; search theo tên, cards, sắp xếp và lưu gia sư demo; không hiển thị tọa độ/khoảng cách giả |
| L04 | Search Filters | Yes | Tích hợp L03; nhiều môn/cấp độ/thời gian demo, hình thức và học phí; area/radius BLOCKED |
| L05 | Tutor Profile Detail | Yes | Implemented `/tutors/:id`; bảng 7 ngày gọn, chỉ chọn buổi có sẵn, đồng bộ form L06 |
| L06 | Create Tutoring Request | Yes | Form trong L05; `/requests/new` redirect tới profile |
| L07 | Request Confirmation | Yes | Tích hợp L09 sau submit; chưa có page riêng |
| L08 | My Requests | Yes | Implemented `/requests` |
| L09 | Request Detail / Status | Yes | Implemented `/requests/:id` |
| L10 | Confirmed Schedule / Lesson Detail | Yes | Thông tin lịch trong L09; xem lịch tổng quan tại `/learner/schedule` |
| L11 | Submit Tutor Review | Yes | Form trong L09 khi Hoàn tất; đánh giá 2 chiều trong domain |
| L12 | Learner Account/Profile | Recommended | Stitch redesign `/learner/dashboard`; sửa hồ sơ/địa chỉ, chỉ số owned state; KYC/bank chưa tích hợp |
| L13 | Bản đồ gia sư gần bạn | Approved demo extension | `/learner/map` giữ shell và thông báo BLOCKED; không có Stitch map reference hoặc dữ liệu địa lý đủ dùng |
| L14 | Đăng tin lớp học mới | Yes (Omnichannel) | Stitch redesign `/learner/post-class`; giá cố định mỗi buổi, lịch cụ thể, preview và xác nhận trước khi lưu local |
| L15 | Quản lý lớp & So sánh gia sư | Yes (Omnichannel) | Stitch redesign `/learner/my-classes`; lớp thuộc tài khoản, ứng viên và link hồ sơ canonical; chọn local chờ đặt cọc |
| L16 | Lịch học & Phòng học Online | Yes (Omnichannel) | Implemented `/learner/schedule`; phòng học demo, file/tiến độ, hủy/đổi lịch, linked refund, review và gia hạn 4/8/12 |
| L17 | Ví học viên & Ký quỹ Escrow | Yes (Omnichannel) | Stitch redesign `/learner/wallet`; metrics/chart từ ledger owned, lịch sử cuộn nội bộ, nạp demo chỉ sau xác nhận thủ công; không QR/timer tự ghi tiền |
| L18 | Chi tiết lớp đã đăng | Yes (Omnichannel) | Implemented protected `/learner/classes/:id`; Stitch reference, kiểm tra owner, buổi học/học phí snapshot/tài liệu/ghi chú thực có trong local state |

Các trang Learner đã mapping dùng consumer navigation Stitch, Plus Jakarta Sans và palette lavender/indigo; tablet/mobile reflow riêng. Các trang ngoài mapping giữ LearnerHeader mặc định. L16 vẫn dùng WeeklyTimeline chung, có cuộn ngang/dọc, lane riêng khi trùng lịch và cảnh báo conflict; không thay Tutor timetable.

## Tutor

| ID | Screen | MVP | Trạng thái / route |
|---|---|---|---|
| T01 | Login | Yes | Shared `/login`, không role selector |
| T02 | Register / Onboarding | Yes | `/tutor/register`; checklist động trong Dashboard, upload hai mặt thẻ tại profile |
| T03 | Dashboard | Yes | Implemented `/tutor/dashboard` |
| T04 | Edit Tutor Profile | Yes | Implemented `/tutor/profile` |
| T05 | Subject Settings | Yes | Tích hợp T04; quản trị danh mục trong `/admin/subjects` |
| T06 | Pricing Settings | Yes | Tích hợp T04; chưa có page riêng |
| T07 | Teaching Location Settings | Yes | Tích hợp T04; quản trị trong `/admin/locations` |
| T08 | Availability | Yes | Chỉnh availability range, Lưu/Hủy trong `/tutor/timetable` |
| T09 | Incoming Requests | Yes | Implemented `/tutor/requests` |
| T10 | Request Detail | Yes | Implemented `/tutor/requests/:id` |
| T11 | Accept / Reject State | Yes | Action trong dashboard/request/detail |
| T12 | Confirmed Schedule / Lessons | Yes | Lesson theo ngày/giờ cụ thể, chung `/tutor/timetable` với T08 |
| T13 | Lesson Detail & Tutor Safety Shield | Yes (Omnichannel) | Modal; Moving/Check-in/Check-out, giữ SOS 3s nội bộ demo; share-trip `/safety/trip`, không SMS/GPS/hotline tự động |
| T14 | Mark Lesson Completed | Yes | Action trong timetable/detail hiện có |
| T15 | Tìm học viên mới (Marketplace) | Approved demo extension | Implemented `/tutor/find-students`; cảnh báo lừa đảo đa cấp, bảng tin lớp, modal ứng tuyển tính phí sàn |
| T16 | Tìm lớp gần tôi | Approved demo extension | Implemented `/tutor/map`, bản đồ minh họa |
| T17 | Thu nhập | Approved demo extension | Implemented protected `/tutor/income`; monthly summary, SVG 6 tháng |
| T18 | Ví gia sư & Rút tiền ngân hàng | Yes (Omnichannel) | Implemented `/tutor/wallet`; lệnh rút demo, ledger và phí theo tier/config snapshot, distinct với T17 Income |

## Chat & Hỗ trợ (Cross-Role)

| ID | Screen | MVP | Trạng thái / route |
|---|---|---|---|
| M01 | Tin nhắn & Chat Commerce | Yes (Omnichannel) | Implemented `/messages` & `FloatingChatWidget`; Custom Offer Card, cọc ký quỹ tự động |
| H01 | Trung tâm Trợ giúp & An toàn | Yes (Omnichannel) | Implemented `/help`; FAQ và private support chat demo; không hotline/bảo hiểm vận hành thật |

## Admin

| ID | Screen | MVP | Trạng thái |
|---|---|---|---|
| A01 | Admin Login | Yes | Shared `/login`, không `/admin/login` |
| A02 | Dashboard | Yes | Implemented `/admin/dashboard`; cảnh báo SOS khẩn cấp, thẻ số dư Escrow, duyệt nhanh |
| A03 | User List | Yes | Implemented `/admin/users` |
| A04 | User Detail / Account Status | Yes | Drawer trong A03 |
| A05 | Tutor List | Yes | Implemented `/admin/tutors` |
| A06 | Tutor Detail / Status | Yes | Drawer trong A05 |
| A07 | Subject Management | Yes | Implemented `/admin/subjects`; bảng môn học, filter, drawer thêm/sửa |
| A08 | Review Management | Yes | Implemented `/admin/reviews`; moderation và drawer |
| A09 | Account Issues / Suspended Requests | Yes | Implemented `/admin/issues`; dùng chung A12 |
| A10 | Issue Detail | Yes | Drawer trong A09/A12; lịch sử báo cáo hai bên |
| A11 | Location Management | Recommended/Core-support | Implemented `/admin/locations`; bảng quận/huyện, filter, drawer thêm/sửa |
| A12 | Reports / Complaints | User-approved | Implemented `/admin/issues`, báo cáo/cảnh cáo theo account ID |
| A13 | System Settings | Later | Implemented `/admin/settings`; cấu hình phí sàn 10%/7%, 45/90p, giờ tối đa 22h, ngưỡng khóa >3 |
| A14 | Logs / Permissions | Later | Implemented `/admin/logs`; nhật ký Audit Trail hoạt động hệ thống |
| A15 | Appeal Review | User-approved extension | Implemented `/admin/appeals`; bằng chứng hai bên, confirmed demo account/escrow/review actions và audit |
| A-CLASSES | Kiểm duyệt tin đăng lớp học | Yes (Omnichannel) | Implemented `/admin/classes`; duyệt/từ chối bài đăng lớp từ học viên, kiểm tra gian lận |
| A-FINANCE | Tài chính Escrow & Rút tiền | Yes (Omnichannel) | Implemented `/admin/finance`; két ký quỹ Escrow, phê duyệt lệnh rút tiền ngân hàng gia sư |

## Kháng cáo — approved extension (2026-10-05)

`/appeals` là trang dùng chung cho Learner/Tutor gửi và theo dõi kháng cáo; form yêu cầu sự cố thuộc bên bị báo cáo, nội dung giải trình, bằng chứng và cam kết trung thực. Tài khoản bị khóa có thể xác thực phiên chỉ dành cho kháng cáo; không mở product routes. Không renumber screen IDs hiện có.
