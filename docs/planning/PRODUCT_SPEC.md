# TutorNearMe — Product spec và kế hoạch frontend

## Implementation priority và policy Figma

- **Active core batch:** hoàn thiện Learner/Tutor vertical slice theo latest user requirements, current behavior, PRODUCT_SPEC, ARCHITECTURE và React hiện tại. Learner/Tutor Figma chỉ historical/reference evidence; không tự restore structure cũ. Parity chỉ áp dụng cho màn/phần user yêu cầu rõ.
- **Admin:** planned future phase, vẫn thuộc product và giữ nguyên requirements/flow/inventory. Dashboard demo hiện có không có nghĩa Admin đã hoàn thiện. Admin Figma vẫn là active structural reference cho future Admin work cho đến khi user duyệt Admin structure/reference mới; appearance dùng current TutorNearMe visual system.
- Chi tiết thứ tự nguồn theo role tại AGENTS.md; Figma không tự thay runtime architecture hoặc tạo trạng thái Implemented.

## Learner / Parent — behavior hiện hành

- Profile request selection: môn, cấp độ (tùy chọn), hình thức và khu vực dùng button nhiều lựa chọn, đồng bộ với bản tóm tắt trong form; bỏ một lựa chọn trong form cũng bỏ trạng thái ở hồ sơ. Học tại nhà cần khu vực; online không bắt buộc khu vực.
- Lịch tuần cố định 7 cột ngày, 20 hàng 45 phút từ 07:00 đến 22:00. Chỉ ô nằm hoàn toàn trong lịch rảnh mock được chọn. Chọn nhiều ô, gộp liền nhau trong cùng ngày, giữ riêng ô cách nhau/khác ngày và tách lại khi bỏ ô giữa.
- Form không yêu cầu nhập lại môn/lịch/hình thức/khu vực, chỉ nhập mục tiêu. Request local giữ đầy đủ các lựa chọn và lịch đã gộp; chuỗi tóm tắt vẫn hỗ trợ request cũ. `/requests/new` đưa về form trong profile đúng gia sư, giữ subject/goal query khi có.

- Thẻ Search hiển thị giờ cụ thể từ `tutors.js.schedule` (ví dụ `17h–21h`); các nhóm sáng/chiều/tối/cuối tuần tiếp tục dùng cho bộ lọc. Nút Xem hồ sơ mở `/tutors/:id` thay cho quick-view modal.
- Hồ sơ gia sư hiện có thông tin, học phí, giới thiệu/phương pháp, môn/cấp độ, lịch tuần và khu vực ở trái; form gửi yêu cầu và review ở phải. Layout đã phát triển từ `reference/figma/learner/1A Tutor Detail + Request.png`, nay current implementation/behavior là nguồn thực thi, không phải hợp đồng parity với export cũ. Dùng cùng LearnerHeader, token và Nunito/Nunito Sans với Search. Chọn lịch điền form; gửi tạo yêu cầu local và mở trang trạng thái hiện có. Chi tiết bổ sung và review đều là dữ liệu demo.

- `/learner/search` giữ hero của Learner landing. Search, profile, dashboard, map và request list/detail dùng chung LearnerHeader: sticky/blur, Tìm gia sư, Góc phụ huynh, Trở thành Gia Sư, avatar/username và Đăng xuất. Header public Login/Register không được thay phiên hiển thị của các trang app.
- Avatar mở `/learner/dashboard`: hồ sơ cá nhân, địa chỉ, thống kê yêu cầu, lịch đã xác nhận và gia sư đã lưu. Default Auth destination vẫn là `/learner/search`.
- Dashboard cho phép sửa họ tên, loại người học/phụ huynh, email, điện thoại và địa chỉ dạng văn bản; có Lưu/Hủy, kiểm tra định dạng/trùng thông tin tài khoản demo. Username giữ nguyên. Sửa email/điện thoại sẽ bỏ trạng thái verified tương ứng; chưa triển khai xác minh lại tại dashboard.
- Hồ sơ cập nhật lưu trong mock auth theo account ID, phản ánh ngay trên header và giữ sau tải lại/đăng nhập lại. Giữ chế độ localStorage/sessionStorage của phiên đăng nhập; chưa đồng bộ thiết bị. Gia sư đã lưu và yêu cầu sử dụng các mock storage key hiện có, chưa phân tách theo account.
- Thanh tìm kiếm nhanh nằm dưới hero, không có “Thêm bộ lọc”. Checkbox bên trái chọn nhiều môn, khu vực, thời gian rảnh: OR trong cùng nhóm, AND giữa các nhóm; đồng bộ với thanh lọc nhanh.
- Cột hỗ trợ bên phải Search có chung nền trắng, viền, bo góc và padding với cột lọc trái; chứa map, ba bước và thông tin minh bạch. Khung map mở `/learner/map`, cho chọn hai gia sư để xem vị trí và khoảng cách **minh họa**. Không geolocation, địa chỉ thực, map API hoặc distance ranking.
- Trong My Requests, nút “Tạo yêu cầu mới” chỉ xuất hiện khi mở chi tiết một request và dẫn tới form của đúng gia sư (`/requests/new?tutor=<id>`); không hiển thị ở danh sách `/requests`.

## Auth V4 update (implemented)

- One shared login route `/login` resolves the demo role from the mock auth layer; Login has no role selector. Public registration is learner/parent at `/register` and tutor at `/tutor/register`; Admin has no public registration.
- Demo login and registration state is stored locally in the frontend. Protected product routes share `ProtectedRoute` and enforce the demo role; this is not backend authentication or authorization.
- Protected navigation preserves an internal `redirect` through login and registration. Invalid external/protocol-relative targets fall back to the authenticated role’s default destination. Learner’s current default is defined once as `LEARNER_HOME_PATH = '/learner/search'`.
- If a provider identity is already linked in the mock account data, it logs into that account and resolves its role. New provider identities enter the matching existing registration form; any provider prefill comes only from the explicit mock payload, with absent fields left blank.
- Google’s mock payload contains the approved V4 name and email and marks that email verified. Facebook’s payload contains only the approved V4 name; it does not generate an email or phone. Phone OTP uses `123456`, and a verified phone can be edited, which clears verification.
- After Google/Facebook/Phone verification, the registration page hides the entire quick-registration area and its divider. Password and confirmation remain required for every new account. Tutor subject choices follow the approved list, including DSA and `Khác`, with a conditional custom field.

Tài liệu này là nguồn behavior sản phẩm hiện hành. [`PROJECT_BRIEF.md`](../../PROJECT_BRIEF.md) giữ đề bài gốc; [`SCREEN_INVENTORY.md`](../screens/SCREEN_INVENTORY.md) giữ ID/MVP và mức triển khai; [`ARCHITECTURE.md`](../architecture/ARCHITECTURE.md) giữ routes, source và giới hạn dữ liệu. Không suy ra behavior mới từ archive.

## Phạm vi hiện tại

Tutor class discovery update (2026-10-03): mục “Học viên của tôi” trong sidebar đổi thành “Tìm học viên mới” → protected `/tutor/find-students`. Checkbox môn và khu vực hỗ trợ nhiều lựa chọn (OR trong nhóm, AND giữa nhóm); học phí dùng thanh khoảng hai đầu 0–500.000đ/giờ. Khung giờ lấy trực tiếp availability đã Lưu lịch trong workspace, không dùng draft hoặc buổi dạy. Nếu chưa có ô lịch rảnh đã lưu còn khả dụng, báo lỗi, khóa bộ lọc và dẫn tới `/tutor/timetable` để đăng ký/lưu. Kết quả cập nhật ngay; chỉ request pending có toàn bộ các giờ mock proposal trong lịch rảnh đúng ngày, không trùng buổi dạy, mới hiển thị. Trang dùng lại 6 requests và detail/accept hiện có; metadata học phí cho req-* là mock minh họa. Không tự tạo nguồn lớp thật, API hoặc dịch vụ matching.

Tutor profile/header update (2026-10-03): header workspace có icon Đăng xuất màu đỏ bên phải username, dùng logout của auth demo và về `/login`. Hồ sơ gia sư thêm thời lượng mỗi buổi, chọn 45 hoặc 90 phút; hiển thị trong preview và persist cùng hồ sơ khi bấm Lưu hồ sơ demo. Hồ sơ cũ chưa có trường này mặc định 45 phút. Lựa chọn không đổi độ dài ô 45 phút của bảng lịch, không sửa các buổi dạy đã xác nhận.

Tutor schedule update: gộp lịch rảnh/lịch dạy ở `/tutor/timetable`, thời khóa biểu 20 tiết × 45 phút từ 07:00 tới 22:00. Người dùng thêm/xóa lịch rảnh ở ô chưa có buổi dạy và bấm Lưu lịch để persist; Hủy thay đổi bỏ draft. Chấp nhận yêu cầu học từ dashboard hoặc detail tạo buổi dạy bằng cùng frontend state; payload proposal demo xác định ngày/giờ, validation tránh trùng buổi dạy và duplicate accept. Slot đã đặt không cho bật/tắt availability. Bảng và preview dashboard dùng cùng nguồn state. Đây là mô phỏng frontend, chưa phải scheduling service hoặc quy tắc matching production.

**Frontend-only interactive prototype** dùng mock data và local frontend state. Tập trung vào UI, navigation, responsive, validation phía client và tương tác có thể thử. Trạng thái yêu cầu, hồ sơ gia sư, lịch/buổi học và review chỉ phục vụ hiển thị demo; chưa phải quy tắc nghiệp vụ cuối cùng. Không triển khai auth/authorization backend, API thật, database, ORM, migration hoặc transaction.

### Core journey cần thể hiện

- **Người học / Phụ huynh:** tìm gia sư → lọc theo môn/khu vực/lịch rảnh/phí → so sánh, xem hồ sơ → gửi yêu cầu → theo dõi trạng thái → xem lịch/buổi học → đánh giá sau buổi học. Login/Register có mock frontend flow; chưa có authentication backend. Search, Filter và Results có thể chung một page.
- **Gia sư:** onboarding/login UI → tạo/sửa hồ sơ → chọn môn, mức phí, khu vực, lịch rảnh → xem yêu cầu → xem chi tiết → nhận/từ chối → theo dõi lịch đã xác nhận → đánh dấu buổi học hoàn tất. Dashboard ưu tiên agenda, pending work và availability.
- **Admin:** login UI → dashboard → quản lý người dùng, gia sư, môn học, đánh giá và tài khoản/vấn đề. List/filter/detail, duyệt hồ sơ và trạng thái phải rõ. Location management hỗ trợ dữ liệu khu vực.

Các flow trên mô tả **mục tiêu UI**, không xác nhận logic server. Màn nào chưa có route vẫn là backlog; xem [`ARCHITECTURE.md`](../architecture/ARCHITECTURE.md) để phân biệt implemented với planned.

## Yêu cầu chức năng theo vai trò

| Vai trò | UI cần có trong phạm vi core |
|---|---|
| Learner / Parent | Đăng ký/đăng nhập UI; tìm/lọc gia sư; hồ sơ; gửi và theo dõi yêu cầu; trạng thái lịch/buổi học; review sau học. |
| Tutor | Đăng ký/đăng nhập UI; hồ sơ; môn dạy; phí; khu vực; lịch rảnh; inbox/detail yêu cầu; accept/reject demo; lịch xác nhận; hoàn tất buổi học. |
| Admin | Đăng nhập UI; dashboard; user/tutor/subject/review management; xử lý tài khoản có vấn đề; khu vực hỗ trợ filter. |

MVP đề bài có auth cơ bản và quyền theo role; Auth V4 hiện mô phỏng login, registration và protected-route behavior ở frontend. Không có authentication backend, permission thật hoặc guard server. Tutoring Request và Lesson cần status rõ để badge, filter và action hiển thị đúng; không suy ra schema hay transition cuối.

## Yêu cầu chất lượng cho prototype

- Responsive desktop, tablet, mobile; filter, table, calendar và sidebar có cách reflow riêng.
- Form validation phía client; loading, empty, error và disabled states ở nơi có ích cho demo.
- Keyboard focus, contrast, mục tiêu tương tác và text dễ đọc; trạng thái không chỉ dựa vào màu.
- Shared components và semantic design tokens thống nhất; không đưa thông tin nhạy cảm vào source control.

Yêu cầu cũ về server validation, API error handling, server logging và role authorization được lưu trong lịch sử. Chúng **không phải công việc implementation của frontend-only batch**.

## Ngoài phạm vi ban đầu / phase 2

Theo yêu cầu user ngày 2026-10-03, Tutor workspace bổ sung `/tutor/map` để xem các lớp đang chờ trên bản đồ minh họa và mở yêu cầu tương ứng. Chỉ dùng mock/local state; vị trí, khoảng cách là dữ liệu demo. Nhà cung cấp Maps API và quy tắc matching thật vẫn UNKNOWN, chưa triển khai.

- Map thật, geocoding, tọa độ thực và distance matching/ranking nâng cao. Landing, Learner map và Tutor map hiện chỉ có bản đồ **minh họa local state**; không dùng map API.
- Realtime chat, learning packages, payment, student-card verification tự động.
- Notification và những màn System Settings, Logs/Permissions chỉ khi được ưu tiên sau core.

Nếu tính năng mới không hỗ trợ trực tiếp core flow, ghi vào backlog trước khi triển khai.

## Từ vựng nghiệp vụ trong mock data

Đề bài nêu `User`, `TutorProfile`, `Subject`, `Location`, `Availability`, `TutoringRequest`, `Review`. Để biểu diễn trạng thái buổi học trong UI, có thể dùng khái niệm `TutoringSession/Lesson`. Một gia sư có thể có nhiều môn/khu vực; các tên `TutorSubject` và `TutorLocation` trong draft cũ chỉ là gợi ý domain **chưa chốt**, không phải bảng dữ liệu. `ChatConversation/Message`, `LearningPackage`, `TutorVerification`, `Notification` là optional. Draft gốc được lưu nguyên văn trong archive.

## Backlog và trạng thái

| Ưu tiên | Việc cần theo dõi |
|---|---|
| Active core batch | Hoàn thiện Learner/Tutor vertical slice theo current behavior và screen inventory; responsive/visual QA; Auth V4 mock frontend flow đã implement. |
| Admin future phase | Giữ Admin product flow và inventory; triển khai sau theo Admin Figma structural evidence + current visual system, khi user ưu tiên phase Admin. Chưa completed. |
| Sau core | Map thật, verification mở rộng, chat, gói học, distance matching; không tự đưa vào prototype. |
| Quyết định nghiệp vụ còn mở | Role/auth model, request/lesson lifecycle, tutor approval và location model: chỉ mô phỏng state UI cho đến khi user chốt. |
| Bàn giao môn học | Requirement, user flow, wireframe/UI design, GitHub repository, slide, demo URL. |

Các quyết định còn mở không phải chỉ thị triển khai backend. Khác biệt dữ liệu mock hiện tại (thời lượng Register Tutor so với hồ sơ workspace, dashboard reference so với account, chưa đồng bộ request giữa role) được ghi tại ARCHITECTURE.md; không tự xem một nguồn là ghi đè nguồn còn lại.

## Checklist bàn giao

- [ ] Requirement và user flow nhất quán với screen inventory.
- [ ] Design/wireframe và bản frontend demo có thể mở bằng URL.
- [ ] GitHub repository gọn, README có hướng dẫn chạy và known limitations.
- [ ] Slide trình bày và demo URL.
- [ ] Screenshot hoặc GIF/video ngắn nếu hữu ích.
- [ ] Hướng dẫn demo accounts hiện có (`minhanh`, `giabao`, `admin` / `demo1234`); không có env bắt buộc hoặc auth backend.
