# TutorNearMe — Product spec và kế hoạch frontend

## Implementation priority và policy Figma

- **Active core batch:** hoàn thiện Learner/Tutor vertical slice theo latest user requirements, current behavior, PRODUCT_SPEC, ARCHITECTURE và React hiện tại. Learner/Tutor Figma chỉ historical/reference evidence; không tự restore structure cũ. Parity chỉ áp dụng cho màn/phần user yêu cầu rõ.
- **Master completion batch:** Learner/Tutor marketplace, negotiation, shared Lesson/escrow/wallet, safety và Admin classes/finance/catalog/settings/logs được user cho phép hoàn thiện. Tất cả vẫn mô phỏng frontend. Admin Figma là active structural evidence ở phần tương thích với Master/current React; không tự phục hồi old Learner/Tutor structure.
- Chi tiết thứ tự nguồn theo role tại AGENTS.md; Figma không tự thay runtime architecture hoặc tạo trạng thái Implemented.

## Learner / Parent — behavior hiện hành

### Stitch update — 2026-10-12

Latest user instruction dùng Google Stitch project `16580336374153964739` làm visual authority cho chín nhóm màn Learner được ghi trong [mapping và báo cáo implementation](../design/LEARNER_STITCH_IMPLEMENTATION_2026-10-12.md). Palette/font/navigation/layout cũ không ghi đè các màn này. Parent vẫn là role `learner`; Tutor/Admin/Auth/public landing giữ nguyên. Những mô tả Master/negotiation legacy bên dưới chỉ là lịch sử sandbox ở các phần chưa thay; flow tạo lớp Learner hiện hành dùng **một giá cố định mỗi buổi**, không budget range hoặc negotiation.

Search listing không yêu cầu KYC trong production. Detail/availability và mutation quan hệ học cần trusted server KYC theo Core API Phase 1/2; batch này chưa kết nối API nên ghi rõ demo, không tự xác minh. Area/radius/map còn BLOCKED; `/learner/map` không hiển thị tọa độ hoặc khoảng cách giả. Ví chỉ ghi local khi người dùng xác nhận nạp demo; không timer/QR tự cộng tiền. Operation UUID của form lớp/request giữ ổn định khi retry cùng payload, nhưng chưa có server receipt/replay protection.

- Profile request selection: môn, cấp độ, hình thức và khu vực dùng button nhiều lựa chọn, đồng bộ với bản tóm tắt trong form; bỏ một lựa chọn trong form cũng bỏ trạng thái ở hồ sơ. Learner bắt buộc chọn ít nhất một cấp độ; thiếu cấp độ sẽ báo lỗi ở hồ sơ và form, không tạo request. Học tại nhà cần khu vực; online không bắt buộc khu vực.
- Lịch trong hồ sơ public hiển thị bảng 7 ngày gọn với các buổi có sẵn, không có dấu +, trục giờ chi tiết hoặc hộp sửa giờ. Learner nhấn để chọn/bỏ một hoặc nhiều buổi; form gửi yêu cầu cập nhật ngay. Mỗi khoảng bookable đã lưu được chia thành buổi 45 hoặc 90 phút theo setting Tutor, bắt đầu tại đầu khoảng; phần dư không đủ một buổi không hiển thị. Không tự thêm lịch hoặc cho Learner chọn mốc tùy ý. Mỗi proposal giữ ngày/giờ cụ thể, nằm trọn trong khoảng khả dụng, không trùng lựa chọn khác, bắt đầu không muộn hơn 22:00 và kết thúc tối đa 24:00. Màn nhỏ cuộn ngang bên trong bảng, giữ chữ và nút dễ đọc. Tutor vẫn chỉnh lịch bằng timeline riêng; registration dùng cùng thời lượng 45/90 phút.
- Form không yêu cầu nhập lại môn/lịch/hình thức/khu vực, chỉ nhập mục tiêu. Request local giữ đầy đủ các lựa chọn và proposal ngày/giờ cụ thể; chuỗi tóm tắt vẫn hỗ trợ request cũ. `/requests/new` đưa về form trong profile đúng gia sư, giữ subject/goal query khi có.

- Thẻ Search và bộ lọc sáng/chiều/tối/cuối tuần đọc public bookable ranges: `quoc-bao` dùng lịch đã lưu sau khi trừ lesson; các gia sư khác dùng adapter từ `tutors.js.schedule`. Nút Xem hồ sơ mở `/tutors/:id` thay cho quick-view modal.
- Hồ sơ gia sư dùng Stitch canonical `372889455248351157`: identity/portrait, giới thiệu, lựa chọn và lịch tuần, request sidebar/reviews. Video/history/achievement không có dữ liệu không được bịa. Chọn lịch điền form; gửi tạo yêu cầu local và mở trang trạng thái hiện có. Chi tiết bổ sung và review đều là dữ liệu demo.

- Search/profile/account/classes/schedule/wallet và Learner messages dùng navigation Stitch: tìm gia sư, lớp học, thời khóa biểu, ví, tin nhắn, đăng lớp và menu tài khoản. Map/request list/detail ngoài mapping giữ header cũ. Header public Login/Register không được thay phiên hiển thị của các trang app.
- Avatar mở `/learner/dashboard`: hồ sơ cá nhân, địa chỉ, thống kê yêu cầu, lịch đã xác nhận và gia sư đã lưu. Default Auth destination vẫn là `/learner/search`.
- Dashboard cho phép sửa họ tên, loại người học/phụ huynh, email, điện thoại và địa chỉ dạng văn bản; có Lưu/Hủy, kiểm tra định dạng/trùng thông tin tài khoản demo. Username giữ nguyên. Sửa email/điện thoại sẽ bỏ trạng thái verified tương ứng; chưa triển khai xác minh lại tại dashboard.
- Hồ sơ cập nhật lưu trong mock auth theo account ID, phản ánh ngay trên header và giữ sau tải lại/đăng nhập lại. Giữ chế độ localStorage/sessionStorage của phiên đăng nhập; chưa đồng bộ thiết bị. Gia sư đã lưu được scope theo account ID; Request dùng shared domain entity và filter learnerId, không lộ private state của account khác.
- Search dùng thanh tìm kiếm/lọc ngang, subject chips và dialog lọc nâng cao; nhiều môn/cấp độ/thời gian dùng OR trong nhóm, AND giữa nhóm. `q` tìm display name theo contract API; dữ liệu và thời gian lọc hiện là fixture demo. Cards ba cột desktop, hai cột tablet, một cột mobile.
- Search không có map/pin/khoảng cách giả hoặc bán kính hoạt động. Area/radius filtering hiển thị BLOCKED; cần dữ liệu/backend địa lý và thiết kế bổ sung trước khi triển khai.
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

Tutor class discovery update (2026-10-03): mục “Học viên của tôi” trong sidebar đổi thành “Tìm học viên mới” → protected `/tutor/find-students`. Checkbox môn và khu vực hỗ trợ nhiều lựa chọn (OR trong nhóm, AND giữa nhóm); học phí dùng thanh khoảng hai đầu 0–500.000đ/buổi. Khung giờ lấy trực tiếp các availability range đã Lưu lịch trong workspace, không dùng draft hoặc lesson. Nếu không còn range rảnh sau khi trừ lesson đã đặt, báo lỗi, khóa bộ lọc và dẫn tới `/tutor/timetable` để đăng ký/lưu. Kết quả cập nhật ngay; chỉ request pending có mọi proposal được bao phủ hoàn toàn bởi range rảnh đúng ngày và không trùng lesson mới hiển thị. Trang dùng shared pending request set và detail/accept hiện có, bao gồm request Learner mới tạo; metadata học phí legacy project từ canonical fixture. Không tự tạo nguồn lớp thật, API hoặc dịch vụ matching.

Tutor profile/header update (2026-10-03): header workspace có icon Đăng xuất màu đỏ bên phải username, dùng logout của auth demo và về `/login`. Thời lượng buổi học dùng chung giữa Tutor profile, timetable và Learner: chọn 45 hoặc 90 phút; registration có cùng hai lựa chọn; hồ sơ cũ thiếu trường này mặc định 45 phút. Thời lượng được lưu khi Lưu hồ sơ hoặc Lưu lịch, dùng để xác thực proposal Learner; các lesson đã xác nhận giữ nguyên khoảng thời gian cụ thể.

Tutor teaching levels (2026-10-04): nhóm chọn nhiều cấp độ ngay dưới Môn có thể dạy gồm Mầm Non, Tiểu Học, THCS, THPT, Đại Học. Lưu cùng hồ sơ local và hiển thị trong preview; hồ sơ cũ chưa có trường này mặc định THCS/THPT. Hồ sơ public đọc cùng mutable canonical profile (name/subjects/levels/area/fee/sessionMinutes/bio); `quoc-bao` map demo-tutor, tutor demo khác giữ seed hiện có.

Tutor schedule update: gộp lịch rảnh/lịch dạy ở `/tutor/timetable` trên timeline 7 ngày từ 06:00 đến 24:00. Availability lưu thành các range ngày và phút địa phương; thời điểm bắt đầu muộn nhất là 22:00, thời lượng buổi học dùng chung là 45 hoặc 90 phút. Người dùng thêm, sửa hoặc xóa range rồi bấm Lưu lịch; Hủy thay đổi bỏ draft. Khi gửi yêu cầu Learner chọn trước các proposal cụ thể theo ngày/giờ và thời lượng gia sư; acceptance dùng các ngày/giờ đã gửi, kiểm tra overlap và duplicate accept, rồi trừ lesson khỏi availability. Seed/migration resolve concrete proposals một lần; `requestProposals` chỉ compatibility. Accept dùng ngày/giờ đã lưu, không tính lại tuần. Dashboard period preview và Find Students đều dùng range đã lưu; Find Students chỉ hiện request khi tất cả proposal được bao phủ đầy đủ. Đây là mô phỏng frontend, chưa phải scheduling service hoặc quy tắc matching production.

Tutor lesson detail update (2026-10-04): nhấn lớp trên timetable mở modal giữa màn hình, thay phần chi tiết bên dưới lịch. Modal có môn học, người học, ngày/giờ, địa điểm, trạng thái, ghi chú và action đánh dấu hoàn tất. Lưu ghi chú lưu riêng theo lesson trong workspace local; đánh dấu hoàn tất đồng thời lưu nội dung ghi chú hiện tại và cập nhật trạng thái ngay trong modal. Lớp hoàn tất chuyển sang xám mờ, vẫn mở được để xem/sửa ghi chú; các lớp khác giữ màu hiện có. Modal hỗ trợ ESC, focus trap/return focus và cuộn nội bộ trên màn nhỏ.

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
- Realtime chat, thanh toán/ngân hàng thật, GPS/SMS, xác minh thẻ sinh viên tự động và backend permissions. Các flow chat/gói học/wallet/notification hiện chỉ chạy trong shared frontend demo state.

Nếu tính năng mới không hỗ trợ trực tiếp core flow, ghi vào backlog trước khi triển khai.

## Từ vựng nghiệp vụ trong mock data

Đề bài nêu `User`, `TutorProfile`, `Subject`, `Location`, `Availability`, `TutoringRequest`, `Review`. Để biểu diễn trạng thái buổi học trong UI, có thể dùng khái niệm `TutoringSession/Lesson`. Một gia sư có thể có nhiều môn/khu vực; các tên `TutorSubject` và `TutorLocation` trong draft cũ chỉ là gợi ý domain **chưa chốt**, không phải bảng dữ liệu. `ChatConversation/Message`, `LearningPackage`, `TutorVerification`, `Notification` là optional. Draft gốc được lưu nguyên văn trong archive.

## Backlog và trạng thái

| Ưu tiên | Việc cần theo dõi |
|---|---|
| Active core batch | Hoàn thiện Learner/Tutor vertical slice theo current behavior và screen inventory; responsive/visual QA; Auth V4 mock frontend flow đã implement. |
| Master completion | Classes/Finance/Subjects/Locations/Settings/Logs đã có React routes; tiếp tục kiểm nghiệm flow và responsive, không coi nhãn Production trong Master là chứng nhận production. |
| Sau prototype | Map thật, verification tự động, realtime chat, payment, distance matching và backend permissions. |
| Quyết định nghiệp vụ còn mở | Role/auth model, request/lesson lifecycle, tutor approval và location model: chỉ mô phỏng state UI cho đến khi user chốt. |
| Bàn giao môn học | Requirement, user flow, wireframe/UI design, GitHub repository, slide, demo URL. |

Các quyết định còn mở không phải chỉ thị triển khai backend. Canonical seed/state boundary và migration được ghi tại ARCHITECTURE.md. Historical visual reference không override canonical identity hoặc request entity.

## Checklist bàn giao

- [ ] Requirement và user flow nhất quán với screen inventory.
- [ ] Design/wireframe và bản frontend demo có thể mở bằng URL.
- [ ] GitHub repository gọn, README có hướng dẫn chạy và known limitations.
- [ ] Slide trình bày và demo URL.
- [ ] Screenshot hoặc GIF/video ngắn nếu hữu ích.
- [ ] Hướng dẫn demo accounts hiện có (`minhanh`, `giabao`, `admin` / `demo1234`); không có env bắt buộc hoặc auth backend.

## Canonical demo domain — approved Phase B (2026-10-04)

- One immutable temporary fixture `demoReferenceData.js` cung cấp seed/reference. Runtime actions đi qua shared domain provider; components không mutate fixture hoặc tạo second Request store.
- `demo-learner` / minhanh / Nguyễn Minh Anh và `demo-tutor` / giabao / Trần Gia Bảo giữ stable identity. Public Tutor quoc-bao map demo-tutor, location Thủ Đức, Tiếng Anh/IELTS, fee 220000, ĐH Ngoại thương, 4 năm kinh nghiệm theo approved canonical source.
- Learner creates request → Tutor sees chính ID đó → accept/reject phản ánh về Learner. Accept tạo linked Lessons từ concrete proposals, kiểm tra conflict; không resolve lại ngày khi Accept. Submit rechecks future clock và availability.
- Request codes pending/accepted/rejected/cancelled; status text derive. Pending warning, accepted success, rejected/cancelled danger, completed Lesson info. Tutor cancellation không được hiển thị thành rejection.
- Learner chỉ cancel pending request; không tự complete Request. Completion/review availability derive từ linked Lessons. Tutor Complete chỉ confirmed/upcoming → completed; pending/completed/cancelled bị chặn ở UI và action. Ghi chú vẫn editable, completed block xám.
- Functional fee/budget nhất quán VNĐ / buổi; không convert numeric values, không tạo parallel hourlyRate.
- Tutor Dashboard header/greeting/profile summary dùng canonical identity; pending total dùng toàn bộ owned pending requests, cards có thể hiển thị subset. Functional Income dùng shared completed Lessons theo spec bên dưới; progress vẫn là demo illustration.
- Fresh demo/test state seed từ canonical fixture. Legacy keys chỉ migration/compatibility; không xóa key cũ hoặc dùng làm source chính khi v1 tồn tại. Tests reset deterministic clock/state riêng cho mỗi case.
- Tutor đăng ký mới chỉ có dữ liệu user đã nhập; không tự invent rating/experience/formats/levels. Existing profile screen cho chỉnh levels và timetable cho lưu availability. Chưa có input teaching format cho Tutor mới; không thêm màn mới để giải quyết trong batch này.
- Giới hạn không mở rộng Admin của Phase B 2026-10-04 đã được Master completion batch mới supersede. Vẫn giữ IDs, approved fixture và invariant scheduling/Income; không mở rộng backend hoặc Maps thật. Regression invariants/test pointers nằm trong docs/quality/FRONTEND_REGRESSION_NOTES.md.

## Tutor Income — implemented

- Protected `/tutor/income`, sidebar Thu nhập dùng TutorShell hiện hành. Summary gồm tổng thu nhập tháng, số buổi tạo thu nhập và môn có thu nhập cao nhất (số tiền/số buổi).
- Income là derived projection của shared runtime Lessons: đúng Tutor ID, status completed và sessionFee là số hữu hạn. Tháng theo lesson.date; dùng current/reference date, không khóa vào tháng seed. Không dùng giá hiện tại của Tutor để tính lại lịch sử.
- Mỗi Lesson mới khi Accept snapshot request.sessionFee; fee chưa có giữ unknown. Không tạo Income store hay collection lịch sử riêng. lessonTemplates và historicalLessons chỉ seed vào cùng state.lessons. Restore v1 thêm historical ID còn thiếu, runtime cùng ID thắng; chỉ hydrate fee còn thiếu/null của operational seed có ID khớp template, không overwrite fee runtime.
- Biểu đồ SVG hiển thị 6 tháng lịch gồm tháng hiện tại và 5 tháng trước, zero khi không có thu nhập. Điểm thường xanh Tutor, max đỏ, min success green; ties cùng semantic, max bằng min giữ xanh thường. Có text month/value và nhãn cao/thấp ngoài màu.
- Chi tiết các buổi tạo thu nhập trong tháng gồm ngày, người học, môn, giờ và fee, mới nhất trước. Null learnerId dùng lesson.learner đã có; thiếu thông tin hiển thị unknown, không tạo identity.
- Dashboard total, rows tháng hiện tại và Xem thêm dùng cùng selectors/hooks; Xem thêm mở `/tutor/income`, không còn fixed +12% Income trend. Responsive table chuyển thành rows có label trên mobile.
- Đây là thống kê frontend theo buổi hoàn tất, chưa có thanh toán, số dư hoặc giao dịch thật. Backend Lesson data sau này thay provider/adapter mà không đổi selector/UI.

## Admin reports and appeals — user-approved 2026-10-05

- Dashboard: cột trái đặt **Kiểm duyệt hồ sơ** phía trên **Cần theo dõi / Báo cáo & sự cố**; cột phải giữ lớp học và đánh giá. Khi chuyển một cột trên màn nhỏ, nhóm hồ sơ/báo cáo hiển thị trước, rồi tới lớp học/đánh giá.
- Cả hai tài khoản trong đối soát có nút **Lịch sử báo cáo**: xem báo cáo đã gửi, tổng cảnh cáo đã nhận, lý do, ngày/người xử lý và sự cố liên quan nếu dữ liệu đã có. Không suy warning từ việc chỉ bị báo cáo, không invent lịch sử còn thiếu.
- Learner/Tutor tự gửi tại `/appeals`, chọn đúng sự cố mà mình là bên bị báo cáo; lý do tố cáo oan/hiểu nhầm/hoàn cảnh cần thông cảm, giải trình tối thiểu 20 ký tự, bằng chứng (link hoặc ảnh/PDF), mô tả nguồn và cam kết trung thực bắt buộc. Gửi trùng hồ sơ đang xem xét bị chặn.
- Admin tiếp nhận tại `/admin/appeals`, tìm/lọc và đối chiếu giải trình/bằng chứng độc lập của hai bên. Hai bên liên quan có quyền đọc/bổ sung hồ sơ; account không liên quan không có quyền. Kết quả/căn cứ được lưu sau reload.
- Account suspended có lối xác thực giới hạn dành riêng cho kháng cáo; không unlock Learner/Tutor workspace. Shared login/auth guard chính giữ behavior cũ.
- Theo phê duyệt Master, khi chấp nhận kháng cáo Admin có thể chọn mở khóa, giảm đúng cảnh cáo liên quan, hoàn/giải ngân/chia 50/50 đúng ký quỹ của Lesson hoặc ẩn review liên quan. Những hành động này bắt buộc xác nhận demo rõ ràng và ghi audit; acceptance không chọn hành động vẫn giữ nguyên enforcement. Không kiểm chứng bằng chứng thật trên server.

## Master completion — behavior frontend hiện hành

- Post mới chờ Admin duyệt trước khi lên Tutor marketplace. Bốn budget modes giữ dữ liệu thật người dùng nhập; trường tiền không áp dụng giữ null. Học thử là 45 phút theo quyết định user.
- Chọn ứng viên mở đúng conversation và trạng thái awaiting_deposit. Đồng ý offer phải có đủ concrete future sessions 45/90 phút nằm trọn lịch rảnh, cùng Request ID và linked Lessons. Hold tiền, booking và offer decision là một domain action; không tạo lớp/khấu trừ tiền khi dữ liệu hoặc số dư không hợp lệ.
- Wallet keyed account ID; Lessons keyed public Tutor ID. Mỗi Lesson dùng fee snapshot và allocation trong bundle escrow. Complete confirmed/upcoming giải ngân đúng allocation một lần; không giải ngân escrow khác hoặc mint compensation khi thiếu linked escrow.
- Learner đổi lịch trước ít nhất 24 giờ, giữ Lesson/Request/fee/escrow IDs. Hủy dựa trên giờ bắt đầu thực tế: ≥24h hoàn 100%, 2–<24h hoàn 50%, <2h không hoàn. Tutor hủy luôn hoàn Learner: ≥24h không cảnh cáo; 2–<24h ghi một cảnh cáo và áp dụng ngưỡng khóa đã cấu hình; <2h tạm khóa để đối soát. Tutor có thể xác nhận Learner vắng mặt từ giờ bắt đầu của confirmed/upcoming Lesson, bắt buộc lý do và xác nhận demo; kết quả cancelled/learner_no_show, chỉ bồi thường 100% allocation ký quỹ liên kết đúng buổi và đúng một lần. Không có ký quỹ liên kết thì không tự sinh tiền. Completed/cancelled không có hủy/complete/no-show lần nữa.
- Tài liệu/bài tập lưu nội dung file local tối đa 500KB/tệp, 3 tệp; tiến độ/ghi chú/review hai chiều thuộc đúng shared Lesson. Review chỉ sau completed, một lần mỗi bên. Gia hạn 4/8/12 buổi dùng fee đã thỏa thuận và concrete sessions mới.
- QR Wallet là minh họa local, đếm ngược và nạp demo sau 3 giây; không tạo mã chuyển tiền ngân hàng thật. SOS cần giữ 3 giây, chỉ ghi event/notification nội bộ; share-trip không có GPS hoặc secure link/backend. Báo cáo tin đáng ngờ gửi đúng class/account tới Admin, không tự kết luận vi phạm.
- Tier/fee hiện tại derive từ completed Lessons, rating, punctuality đã có; thiếu metric giữ unknown, không tự invent 99%. Income gross vẫn derive Lesson.sessionFee; wallet net/compensation derive escrow settlements.
- Cả ba shell dùng shared notification UI; Help mở private support conversation. Dữ liệu được persist trong canonical frontend domain, không realtime hoặc cross-device.
- Frontend-only: file lưu nội dung trong demo storage, không server upload. Tối đa 3 bằng chứng; mỗi tệp 500 KB, tổng 1 MB. Không tuyên bố dữ liệu đã xác minh hoặc application đã đủ production security.
