## 2026-11-02T15:35:15Z
Sender: 41e850f1-954a-4757-89c4-bcead301f992 (parent)

bạn là Gemini Argon 4 bạn sẽ là người điều phối chính, tiếp tục phân chia task cho các Gemini 3.8 Flash High hoàn thiện công việc yêu cầu sau. Liên tục kiểm tra công việc và điều hướng cho các subagents, nếu cái nào chạy lệch với yêu cầu thì lập tức chỉnh lại. Cùng nhau cho ra một kết quả cuối cùng sau
# TutorNearMe vNext — Final Visual & UX Refinement

Tiếp tục hoàn thiện Web UI vNext trên branch `redesign-vnext`, trong Worktree `D:\IE106_tutor_near_me_redesign`.

Bản hiện tại đã có 3D hover, scroll animations và Coral Bloom tích hợp thực tế. **Không redesign lại từ đầu.** Hãy nâng chất lượng thiết kế và khắc phục các vấn đề còn tồn tại dưới đây.

Đọc `PRODUCT.md`, `DESIGN.md` và các tài liệu design vNext trước khi chỉnh sửa.

## 1. Hoàn thiện Visual Identity — Ưu tiên cao nhất
- Xây dựng hệ semantic color tokens mới, hài hòa với 130 Coral Bloom icons.
- Đồng bộ màu sắc giữa Public, Learner, Tutor, Admin và SuperAdmin.
- Kiểm tra CSS legacy và các giá trị hardcoded đang ghi đè design system.
- Cải thiện backgrounds, borders, shadows, CTA và trạng thái tương tác.
- Không đơn giản thay toàn bộ màu xanh bằng màu coral; cần một bảng màu cân bằng, hiện đại, premium và có bản sắc riêng.
- Giữ màu cảnh báo, xác minh, tài chính và trạng thái nghiệp vụ đúng ngữ nghĩa.

## 2. Tinh chỉnh 3D Cards & Layout
- Tối ưu bố cục, tỷ lệ nội dung và visual hierarchy của TutorCard, ClassCard, FeatureCard và DashboardCard.
- Giữ hiệu ứng nâng, tilt, floating, layered shadows và spring return rõ ràng.
- Cân đối kích thước Coral Bloom với avatar, mô tả, học phí và CTA.
- Tránh card quá cao, trống trải hoặc làm giảm khả năng so sánh nhiều gia sư.
- Không để animation gây chồng thẻ, cản trở click hoặc rung giật khi hover.
- Chỉnh badge “Hồ sơ minh họa” sang kiểu trung tính; không gây hiểu nhầm là đã xác minh.

## 3. Coral Bloom — Visual Integration
- Tận dụng các illustration 3D làm điểm nhấn thực sự trên các màn hình phù hợp.
- Duy trì kích thước dễ nhận diện: card khoảng 56–96px, hero lớn hơn theo bố cục, badge khoảng 28–40px.
- Tinh chỉnh pedestal, depth shadows, spacing và icon animations.
- Không ép thêm icon vào khu vực không phù hợp hoặc sử dụng icon trạng thái khi backend chưa xác nhận.
- Kiểm tra ảnh tải thành công, không bị méo, cắt hoặc giảm chất lượng.

## 4. Motion & Page Transitions
- Chuyển trang mượt có phối hợp giữa trạng thái rời trang và vào trang, không chỉ fade-in đơn giản.
- Animation cho filter results, tabs, dialogs, drawers và các thay đổi trạng thái.
- Scroll reveal/stagger tự nhiên, không nhấp nháy khi cuộn nhanh.
- Hạn chế hiệu ứng ở bảng dữ liệu, WeeklyTimeline, tài chính và Admin workflows.
- Không làm reset form state, scroll restoration, focus, navigation hoặc business logic.
- Đặc biệt kiểm tra xung đột animation: `Interactive3DCard` sử dụng Framer Motion, trong khi CSS có các quy tắc `transform: ... !important` và keyframe floating.

## 5. Frontend Performance
- Đánh giá và triển khai route-level code splitting/lazy loading khi phù hợp.
- Giảm CSS trùng lặp và các legacy overrides không còn cần thiết.
- Tối ưu render của card grids và scroll observers.
- Không tạo quá nhiều animation hoặc listener trên danh sách dài.
- Giữ hiệu ứng mượt trên laptop cấu hình thấp.
- Hỗ trợ `prefers-reduced-motion`.

## 6. Verification & Delivery
- Kiểm tra trực tiếp bằng browser/Playwright trên desktop, tablet và mobile web.
- Bắt buộc xác minh: Visual consistency trên các vai trò, TutorCard hover/tilt và scroll reveal, Route transition và bảo toàn state, Coral Bloom rendering, Build, unit tests, route verification và các E2E regression liên quan, Không có lỗi console nghiêm trọng hoặc horizontal overflow.
- Giới hạn nghiêm ngặt: Chỉ sửa `apps/web` và tài liệu frontend cần thiết. Không sửa mobile native, backend, Supabase, database hoặc Worktree Codex. Không khôi phục chức năng bản đồ. Bảo vệ toàn bộ uncommitted changes.
