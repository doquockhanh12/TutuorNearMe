# Original User Request

## Parameters

[skip-interview]
How this run was launched; not part of the task.

## Initial Request — 2026-11-02T15:33:43Z

bạn là Gemini Argon 4 bạn sẽ là người điều phối chính, tiếp tục phân chia task cho các Gemini 3.8 Flash High hoàn thiện công việc yêu cầu sau. Liên tục kiểm tra công việc và điều hướng cho các subagents, nếu cái nào chạy lệch với yêu cầu thì lập tức chỉnh lại. Cùng nhau cho ra một kết quả cuối cùng sau
# TutorNearMe vNext — Final Visual & UX Refinement

Tiếp tục hoàn thiện Web UI vNext trên branch `redesign-vnext`, trong Worktree `D:\IE106_tutor_near_me_redesign`.

Bản hiện tại đã có 3D hover, scroll animations và Coral Bloom tích hợp thực tế. **Không redesign lại từ đầu.** Hãy nâng chất lượng thiết kế và khắc phục các vấn đề còn tồn tại dưới đây.

Đọc `PRODUCT.md`, `DESIGN.md` và các tài liệu design vNext trước khi chỉnh sửa.

## 1. Hoàn thiện Visual Identity — Ưu tiên cao nhất

Website vẫn sử dụng xanh/indigo làm màu thương hiệu chính (`--brand-primary: var(--indigo-600)`, `#2563EB`), khiến giao diện còn giống phiên bản cũ.

- Xây dựng hệ semantic color tokens mới, hài hòa với 130 Coral Bloom icons.
- Đồng bộ màu sắc giữa Public, Learner, Tutor, Admin và SuperAdmin.
- Kiểm tra CSS legacy và các giá trị hardcoded đang ghi đè design system.
- Cải thiện backgrounds, borders, shadows, CTA và trạng thái tương tác.
- Không đơn giản thay toàn bộ màu xanh bằng màu coral; cần một bảng màu cân bằng, hiện đại, premium và có bản sắc riêng.
- Giữ màu cảnh báo, xác minh, tài chính và trạng thái nghiệp vụ đúng ngữ nghĩa.

## 2. Tinh chỉnh 3D Cards & Layout

Các Tutor Cards hiện đã nâng khoảng 15px và nghiêng theo chuột, nhưng bố cục còn nhiều khoảng trắng, icon minh họa chưa được kết hợp thật tinh tế với thông tin.

- Tối ưu bố cục, tỷ lệ nội dung và visual hierarchy của TutorCard, ClassCard, FeatureCard và DashboardCard.
- Giữ hiệu ứng nâng, tilt, floating, layered shadows và spring return rõ ràng.
- Cân đối kích thước Coral Bloom với avatar, mô tả, học phí và CTA.
- Tránh card quá cao, trống trải hoặc làm giảm khả năng so sánh nhiều gia sư.
- Không để animation gây chồng thẻ, cản trở click hoặc rung giật khi hover.
- Chỉnh badge “Hồ sơ minh họa” sang kiểu trung tính; không gây hiểu nhầm là đã xác minh.

Ưu tiên chỉnh đúng component và design tokens thay vì chồng thêm các CSS overrides.

## 3. Coral Bloom — Visual Integration

Giữ nguyên toàn bộ 130 PNG và registry hiện có.

- Tận dụng các illustration 3D làm điểm nhấn thực sự trên các màn hình phù hợp.
- Duy trì kích thước dễ nhận diện: card khoảng 56–96px, hero lớn hơn theo bố cục, badge khoảng 28–40px.
- Tinh chỉnh pedestal, depth shadows, spacing và icon animations.
- Không ép thêm icon vào khu vực không phù hợp hoặc sử dụng icon trạng thái khi backend chưa xác nhận.
- Kiểm tra ảnh tải thành công, không bị méo, cắt hoặc giảm chất lượng.

## 4. Motion & Page Transitions

Giữ hệ thống scroll reveal hai chiều và 3D hover hiện tại, nhưng hoàn thiện:

- Chuyển trang mượt có phối hợp giữa trạng thái rời trang và vào trang, không chỉ fade-in đơn giản.
- Animation cho filter results, tabs, dialogs, drawers và các thay đổi trạng thái.
- Scroll reveal/stagger tự nhiên, không nhấp nháy khi cuộn nhanh.
- Hạn chế hiệu ứng ở bảng dữ liệu, WeeklyTimeline, tài chính và Admin workflows.
- Không làm reset form state, scroll restoration, focus, navigation hoặc business logic.

**Đặc biệt kiểm tra xung đột animation:** `Interactive3DCard` sử dụng Framer Motion, trong khi CSS có các quy tắc `transform: ... !important` và keyframe floating. Phải xác định một animation owner rõ ràng cho mỗi phần tử, tránh CSS và Framer Motion cùng điều khiển transform gây ghi đè hoặc giật.

## 5. Frontend Performance

Production build hiện tại có JavaScript bundle chính khoảng 1.30 MB (346 KB gzip) và CSS khoảng 465 KB (78 KB gzip).

- Đánh giá và triển khai route-level code splitting/lazy loading khi phù hợp.
- Giảm CSS trùng lặp và các legacy overrides không còn cần thiết.
- Tối ưu render của card grids và scroll observers.
- Không tạo quá nhiều animation hoặc listener trên danh sách dài.
- Giữ hiệu ứng mượt trên laptop cấu hình thấp.
- Hỗ trợ `prefers-reduced-motion`.

Không hy sinh tính năng hoặc accessibility chỉ để giảm bundle.

## 6. Verification & Delivery

Kiểm tra trực tiếp bằng browser/Playwright trên desktop, tablet và mobile web.

Bắt buộc xác minh:
- Visual consistency trên các vai trò.
- TutorCard hover/tilt và scroll reveal thực tế.
- Route transition và bảo toàn state.
- Coral Bloom rendering.
- Build, unit tests, route verification và các E2E regression liên quan.
- Không có lỗi console nghiêm trọng hoặc horizontal overflow.

**Giới hạn nghiêm ngặt:**
- Chỉ chỉnh sửa `apps/web` và tài liệu frontend cần thiết.
- Không sửa mobile native, backend, Supabase, database hoặc Worktree Codex.
- Không khôi phục chức năng bản đồ.
- Không làm mất bất kỳ nghiệp vụ nào, đặc biệt WeeklyTimeline, forms, wallets, chat, moderation và RBAC.
- Bảo vệ toàn bộ thay đổi chưa commit; không reset, clean, tự merge hoặc push.

Tự chủ động phân tích và thực hiện cải tiến, không cần xin duyệt từng điều chỉnh CSS nhỏ.

Chỉ kết luận hoàn thành khi có **ảnh chụp giao diện thực tế trước/sau, kết quả kiểm thử, danh sách thay đổi và những hạn chế còn lại**.

**Mục tiêu cuối cùng:** TutorNearMe phải có nhận diện thị giác rõ ràng khác phiên bản cũ, Coral Bloom nổi bật, bố cục đẹp và cân đối, card 3D sống động, scroll/page transitions mượt, hiệu năng tốt và bảo toàn toàn bộ chức năng website.


## Follow-up — 2026-11-02T21:12:02Z

Quota has been reset and server restarted. Please resume the Teamwork execution right where we left off (Milestone 3: Motion & Page Transitions, followed by Milestone 4: Frontend Performance / Route Code Splitting, and Milestone 5: Final Verification & Before/After Delivery). Check your state files (`PROJECT.md`, `GATE_STATUS.md`, `progress.md`) and revive or spawn workers as needed to complete the remaining milestones cleanly.
