# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Learner / Phụ huynh:** Tìm gia sư và gói môn dạy theo môn học, trình độ, giá, hình thức học và địa chỉ; đăng tin tìm lớp, gửi yêu cầu, quản lý lịch học/bài tập, nhắn tin và theo dõi ví, học phí, giao dịch.
- **Tutor (sinh viên, giáo viên, người có chuyên môn):** Tạo hồ sơ, gói dạy/lớp dạy, quản lý ứng tuyển và lịch chính thức; quản lý chứng chỉ, giấy tờ và video giới thiệu theo quyền riêng tư/quy trình kiểm duyệt hiện hành; điểm danh, bài tập, thu nhập và các tính năng an toàn được hệ thống hỗ trợ. Giới hạn hiện tại cho video hồ sơ: tối đa 10 video/Tutor, tối đa 5 phút/video.
- **Admin / SuperAdmin:** Quản lý người dùng, lớp học, môn học, khiếu nại, tài chính, hồ sơ cần kiểm duyệt và quyền quản trị theo API/RBAC thực tế; không suy diễn quyền duyệt, tìm kiếm hay phân công hồ sơ ngoài quy trình được triển khai.

## Product Purpose

TutorNearMe là nền tảng kết nối gia sư với người học/phụ huynh, giúp việc tìm người dạy, quản lý lịch học, trao đổi và thanh toán minh bạch, thuận tiện hơn. Các cơ chế xác minh, ký quỹ và hỗ trợ an toàn nhằm **giảm thiểu rủi ro**, không phải cam kết loại bỏ hoàn toàn gian lận hoặc sự cố.

## Positioning

**Một nền tảng gia sư thân thiện, minh bạch và coi trọng sự tin cậy.** Trải nghiệm phải giúp người dùng hiểu rõ trạng thái hồ sơ, lịch học, học phí, yêu cầu và quyền thao tác.

- **Tài chính:** Hiển thị chính xác số dư, khoản giữ/giải ngân, hoàn tiền và tranh chấp theo dữ liệu/trạng thái thực tế; không tự khẳng định một giao dịch đã hoàn tất.
- **Xác minh:** Chứng chỉ, giấy tờ và thông tin xác minh chỉ được hiển thị/công khai theo quyền riêng tư và quyết định kiểm duyệt thực tế. Không mặc định mọi Tutor đều là sinh viên hoặc phải nộp cùng một loại giấy tờ.
- **An toàn:** Các chức năng báo cáo, điểm danh, chia sẻ trạng thái hành trình và SOS phải mô tả đúng khả năng của hệ thống; không hứa hẹn theo dõi thời gian thực hoặc phản hồi từ trung tâm điều hành nếu chưa được chứng minh.

## Operating Context

- Hệ thống ứng dụng web thích ứng cao (Responsive Web Application) phục vụ trên mọi kích thước màn hình: Desktop (1440px), Laptop (1024px), Tablet (768px), và Mobile Web (390px, 320px).
- Hoạt động trong bối cảnh giao tiếp trực tiếp giữa người dạy và người học thông qua hệ thống Tin nhắn & Chat tích hợp, cho phép gửi các lời mời dạy kèm tùy chỉnh (`CustomOfferCard`) gắn với lịch học cụ thể.

## Capabilities and Constraints

### Năng lực cần thể hiện trong Web UI
- **Khám phá gia sư/lớp:** Tìm kiếm, lọc, so sánh, xem hồ sơ/gói dạy và gửi yêu cầu dựa trên dữ liệu thật; địa chỉ thể hiện bằng văn bản, không qua bản đồ.
- **WeeklyTimeline:** Lịch 7 ngày; mốc 05:00 chỉ để hiển thị; khung giờ sử dụng 06:00–24:00; chống chồng lịch, hỗ trợ cuộn đến 24:00; lịch dạy chính thức của Tutor chỉ xem. Giữ nguyên những quy tắc tương tác đã kiểm thử.
- **Vòng đời lớp/buổi học:** Đăng tin Learner, tạo gói dạy Tutor, ứng tuyển/lựa chọn, lịch học, bài tập, điểm danh và xử lý trạng thái theo khả năng API hiện tại.
- **Chat, ví, ký quỹ và khiếu nại:** Tin nhắn, lời mời, số dư, nạp/rút, khoản giữ tiền, quyết toán, hoàn tiền, tranh chấp và kháng cáo theo contract thực tế. Các phương thức thanh toán demo phải được ghi rõ là mô phỏng; không tự hứa hẹn giải ngân tự động hay hỗ trợ thanh toán thật.
- **Hồ sơ và an toàn:** Chứng chỉ/giấy tờ/video có giới hạn, quyền riêng tư và trạng thái kiểm duyệt; báo cáo sự cố, chia sẻ trạng thái chuyến đi và SOS theo những chức năng thực sự hiện có.
- **Admin / SuperAdmin:** Quản lý dữ liệu và duyệt/xử lý hồ sơ theo quyền hạn và cơ chế phân công hiện hành, không tự mở rộng khả năng truy cập.

### Ranh giới sản phẩm và kỹ thuật
- **Không có bản đồ:** Không có Google Maps/Mapbox/Leaflet, marker, tuyến đường hoặc các route `/learner/map`, `/tutor/map`. Duy trì trường địa chỉ dạng văn bản và các bộ lọc hợp lệ không phụ thuộc bản đồ.
- **Chỉ frontend web:** Chỉ tái thiết kế `apps/web` (bao gồm responsive trong trình duyệt điện thoại). Không chỉnh sửa ứng dụng mobile native, backend API, database, Supabase Cloud hoặc Worktree Codex.
- **Không phát minh nghiệp vụ:** UI chỉ thể hiện trạng thái/khả năng đã được backend xác nhận; thay đổi presentation không được làm sai API payload, permission, dữ liệu hoặc workflow.

## Brand Commitments

- **Thương hiệu:** TutorNearMe — **Playful Premium × Modern EdTech**, thân thiện, tươi sáng, có chiều sâu nhưng đủ rõ ràng cho học tập, quản trị và tài chính.
- **Tài sản nhận diện:** 130 Coral Bloom PNG minh họa 3D nhiều màu, bảo toàn cùng `apps/web/src/design-system/iconRegistry.js` và `TNMIcon.jsx`; sử dụng nổi bật ở hero, discovery, dashboard, card và empty state. Icon nhỏ phục vụ thao tác có thể là vector. Không dùng PNG 3D ở kích thước khó nhận biết.
- **Màu sắc:** Tạo hệ màu thương hiệu thống nhất, hài hòa với Coral Bloom; **không bắt buộc một cặp mã coral cụ thể** và không để hệ màu xanh/indigo cũ tiếp tục chi phối do token/CSS legacy. Màu trạng thái thành công, cảnh báo, tiền và xác minh phải giữ ý nghĩa thực tế.
- **Cảm giác 3D:** Các card phù hợp (đặc biệt thẻ gia sư) có nhiều lớp chiều sâu, shadow và hover lift nổi bật (gợi ý 12–18px) kèm tilt/floating tinh tế; không dịch chuyển layout hoặc làm khó nhấn CTA.
- **Motion bắt buộc:** Scroll-triggered reveal/stagger/exit khi hợp lý, chuyển trang mượt có phối hợp, tương tác nút/card/modal/filter và trạng thái tải/lỗi/thành công. Không chỉ hover nhích 1–2px. Hạn chế chuyển động ở Admin, lịch học và tài chính; hỗ trợ reduced motion.
- **Cỡ minh họa tham chiếu:** Status artwork khoảng 28–40px; card 56–96px; hero khoảng 112–180px hoặc lớn hơn nếu bố cục/chất lượng cho phép. Ưu tiên dễ nhận diện hơn áp một kích cỡ cho mọi vị trí.
- **Chất lượng:** Tối ưu hiệu năng, responsive web, keyboard/focus và animation bằng transform/opacity; không cần WebGL/3D engine để tạo card nổi. Bảo toàn mọi chức năng nghiệp vụ trong redesign.

## Evidence on Hand

- **Coral Bloom:** Registry, `TNMIcon.jsx` và danh mục 130 PNG 3D nhiều màu trong `apps/web/public/assets/icons/coral-bloom/static/`; kiểm tra integrity bằng `iconRegistry.test.js` và manifest.
- **Routes:** `docs/design/WEB_REDESIGN_ROUTE_BASELINE.json` hiện liệt kê 52 URL patterns (đã loại hai route bản đồ), bao gồm alias/redirect, không phải 52 màn hình độc lập.
- **Kiểm thử:** Có build, unit/component tests, route verification và Playwright E2E cho các hành trình đa vai trò, lịch học, ví, Admin. Chỉ kết luận PASS khi có kết quả chạy cụ thể trên đúng commit/môi trường; không sử dụng số liệu hoặc tỷ lệ PASS lịch sử như bằng chứng nghiệm thu hiện tại.
- **Nguồn chuẩn:** `AGENTS.md`, `DESIGN.md`, `docs/design/WEB_REDESIGN_BLUEPRINT.md`, `docs/design/FEATURE_PRESERVATION.md`; nghiệp vụ và quyền hạn đối chiếu API contract hiện hành. `PRODUCT.md` chỉ cung cấp bối cảnh sản phẩm/thiết kế, không tự tạo thêm quy tắc backend.

## Product Principles

1. **Minh bạch:** Hồ sơ, danh tính, tiền, lịch học và các trạng thái chỉ được hiển thị đúng với dữ liệu và quyền thực tế.
2. **Toàn vẹn lịch học:** Bảo toàn quy tắc chống trùng, giới hạn thời gian và thời khóa biểu chính thức chỉ đọc.
3. **Sinh động nhưng có chủ đích:** Coral Bloom, 3D cards, scroll animation và chuyển trang mượt phải dễ nhận thấy, không lấn át nội dung hay hiệu suất thao tác.
4. **Zero regressions:** Tái thiết kế toàn bộ Web UI/UX mà không làm mất tính năng, thay đổi nghiệp vụ hoặc mở rộng quyền ngoài phạm vi đã chốt.

## Accessibility & Inclusion

- **Mục tiêu WCAG 2.2 AA khi khả thi:** Tương phản, ngữ nghĩa HTML, điều hướng bàn phím, quản lý focus/dialog, nhãn nhập liệu và trạng thái hỗ trợ screen reader.
- **Reduced motion:** Không để animation che nội dung; tôn trọng `prefers-reduced-motion`, hạn chế parallax/float khi người dùng yêu cầu giảm chuyển động.
- **Responsive web:** 320/390/768/1024/1440px+; không tràn ngang ngoài ý muốn, touch targets phù hợp. Đây là giao diện web trên trình duyệt, **không phải ứng dụng mobile native**.
