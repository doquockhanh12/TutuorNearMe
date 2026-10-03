# Screen Inventory

> **Auth implementation note:** L01, T01 and A01 all use the same shared `/login` route. There are no role-specific login pages. L02 uses `/register`; T02 uses `/tutor/register`. These pages simulate authentication in local frontend state only.

Mục tiêu của file này là ngăn AI tự đoán thiếu/đúp màn hình. ID màn hình giữ ổn định dù tên route có thể thay đổi.

## Learner / Parent

| ID | Screen | MVP |
|---|---|---|
| L01 | Login (shared route `/login`) | Yes |
| L02 | Register | Yes |
| L03 | Tutor Search / Discovery | Yes |
| L04 | Tutor Search Filters | Yes, có thể nằm trong L03 |
| L05 | Tutor Profile Detail — `/tutors/:id`, chọn nhiều môn/khu vực/hình thức; lịch 45 phút từ 7h–22h và form đồng bộ | Yes |
| L06 | Create Tutoring Request — form trong profile; `/requests/new` dẫn về gia sư đã chọn; lưu nhiều lựa chọn và lịch gộp | Yes |
| L07 | Request Confirmation | Yes |
| L08 | My Requests | Yes |
| L09 | Request Detail / Status | Yes |
| L10 | Lesson / Confirmed Schedule Detail | Yes |
| L11 | Submit Tutor Review | Yes |
| L12 | Learner Account/Profile — `/learner/dashboard`: sửa thông tin cá nhân/địa chỉ, Lưu/Hủy, thống kê yêu cầu, lịch đã xác nhận, gia sư đã lưu/bỏ lưu | Implemented prototype |

Search update: L03/L04 reuse the approved public Learner hero and header effects. Checkbox filters support multiple subjects, areas and available times. `/learner/map` is a protected, interactive demo map opened from L03; coordinates and distances are illustrative only, with no real map API or distance matching.

## Tutor

| ID | Screen | MVP |
|---|---|---|
| T01 | Login (shared route `/login`) | Yes |
| T02 | Register / Tutor Onboarding | Yes |
| T03 | Tutor Dashboard | Yes |
| T04 | Edit Tutor Profile | Yes |
| T05 | Subject Settings | Yes |
| T06 | Pricing Settings | Yes |
| T07 | Teaching Location Settings | Yes |
| T08 | Availability trong trang chung `/tutor/timetable` | Yes |
| T09 | Incoming Requests | Yes |
| T10 | Request Detail | Yes |
| T11 | Accept / Reject State | Yes |
| T12 | Confirmed Schedule / Lessons trong `/tutor/timetable` | Yes |
| T13 | Lesson Detail | Yes |
| T14 | Mark Lesson Completed | Yes |
| T15 | Tìm học viên mới — `/tutor/find-students`: nhiều môn/khu vực, khoảng học phí, lọc theo lịch rảnh đã lưu | Implemented prototype |

Tutor dashboard update (2026-10-03, corrected per user): header dùng chung trong workspace với “Tìm lớp gần tôi” → `/tutor/map`, “Tổng Quan” → `/tutor/dashboard`, avatar + username từ tài khoản demo. Body T03 và sidebar phải bám đầy đủ `reference/figma/tutor/Dashboard.png`, không chỉ lấy grouping: đủ 10 mục sidebar, greeting, 4 thẻ thống kê phía trên hai cột công việc, request có học sinh/môn/khu vực/khoảng cách/phí/mong muốn/lịch/người gửi/actions; cột phải bắt đầu ngang greeting với hồ sơ/avatar/rating/progress/facts, thu nhập và cập nhật nhanh. Chỉ thay hai khung lịch bằng một khung Lịch dạy học dùng checkbox T2–CN × Sáng/Chiều/Tối (21 ô), có chỉ dấu buổi đã lên lịch và chi tiết buổi ngay trong khung. Checkbox là availability local state; không hủy buổi học khi bỏ tick. Desktop bám bố cục ảnh; tablet/mobile reflow. Nội dung sao chép từ ảnh là mock riêng, không số liệu hoạt động thật. Những mục sidebar chưa có route dùng trạng thái chưa có màn demo, không tự mở rộng flow. `/tutor/map` vẫn là protected demo, vị trí/khoảng cách minh họa.

Tutor timetable update (2026-10-03, latest user request; supersedes the earlier separate scheduling screens): một mục sidebar **Lịch dạy học**, một trang `/tutor/timetable`; `/tutor/availability` và `/tutor/lessons` là protected redirects. Theo `2D Upcoming Teaching Timetable.png`, grid T2–CN × 20 tiết 45 phút liên tục 07:00–22:00. Ô chưa chọn → lịch rảnh draft bằng click; click lại bỏ chọn. Chỉ khi có draft khác lịch đã lưu mới hiện Lưu lịch / Hủy thay đổi. Lưu mới persist lịch rảnh. Buổi dạy do accepted mock request tạo, không thể đổi thành lịch rảnh bằng click; click xem chi tiết và action hoàn tất hiện có. Tuần trước/sau giữ draft của các tuần trong cùng lần chỉnh sửa. Dashboard chỉ preview lịch đã lưu và link tới trang chung. Giờ tự xếp là mock proposal rõ ràng trong `data/tutorSchedule.js`, không suy từ text mơ hồ; trùng lịch chặn toàn bộ acceptance, giữ request pending. Recurrence/matching server vẫn UNKNOWN và ngoài scope.

## Admin

| ID | Screen | MVP |
|---|---|---|
| A01 | Admin Login (shared route `/login`) | Yes |
| A02 | Dashboard | Yes |
| A03 | User List | Yes |
| A04 | User Detail / Account Status | Yes |
| A05 | Tutor List | Yes |
| A06 | Tutor Detail / Status | Yes |
| A07 | Subject Management | Yes |
| A08 | Review Management | Yes |
| A09 | Account Issues / Suspended Requests | Yes |
| A10 | Issue Detail | Yes |
| A11 | Location Management | Recommended/Core-support |
| A12 | Reports / Complaints | Later / Figma reference |
| A13 | System Settings | Later |
| A14 | Logs / Permissions | Later |

## Optional extension screens

- Map discovery.
- Chat.
- Learning package management.
- Student-card verification.
- Distance-based matching explanation/result.
