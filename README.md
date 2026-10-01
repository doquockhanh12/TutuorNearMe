# TutorNearMe – Frontend prototype

TutorNearMe là đồ án website tìm gia sư sinh viên theo khu vực (hyperlocal). Project hiện là **frontend-only interactive prototype**, tách rõ ba luồng giao diện **Người học/Phụ huynh**, **Gia sư**, **Admin** và dùng chung nền tảng thiết kế.

## Nguồn thiết kế hiện hành

- `reference/final/homepage/`, `reference/final/learner/`, `reference/final/tutor/` là nguồn visual cao nhất; ba folder này được giữ nguyên để đối chiếu.
- `DESIGN_SOURCE_OF_TRUTH.md` và `DESIGN.md` mô tả hệ màu sống động và Nunito/Nunito Sans hiện hành. Thiết kế Editorial Utility xanh rêu đã deprecated.
- `docs/design/FIGMA_ANALYSIS.md` giữ findings Figma làm tham chiếu cấu trúc.

## Nguồn đầu vào đã tổng hợp

- Đề tài số 4 trong sheet `2_Goi_y_de_tai`: **TutorNearMe – Gia sư sinh viên hyperlocal**.
- Sơ đồ 3 luồng công việc do nhóm cung cấp.
- Figma hiện tại: dùng chủ yếu làm **tham chiếu bố cục / information architecture**, không khóa màu sắc hiện tại.

## Cách dùng project

1. Đọc `PROJECT_BRIEF.md` và `DESIGN.md` ở thư mục gốc.
2. Đọc `docs/planning/MVP_SCOPE.md` để biết phạm vi bắt buộc.
3. Xem route và hướng dẫn chạy tại `apps/web/README.md`.
4. Các luồng UI nằm trong `apps/web/src/features/public`, `learner`, `tutor`, `admin`; mock data ở `apps/web/src/data`.
5. Thành phần thực sự dùng chung đặt trong `apps/web/src/components`, token tại `apps/web/src/styles/tokens.css`.

## Stack đã chốt

Frontend dùng **React, JavaScript, Vite, React Router, CSS thuần và Lucide Icons**. Dữ liệu hiện là mock/local state; không có backend, database hay API thật.

Ba landing public và các route sản phẩm demo hiện nằm trong `apps/web`. Xem [hướng dẫn chạy app](apps/web/README.md). Ghi chú skeleton full-stack cũ được lưu tại `docs/archive/LEGACY_SCAFFOLD.md`, không phải cấu trúc đang triển khai.

## Nguyên tắc thiết kế quan trọng

- Giữ **bố cục và cách tổ chức thông tin** tốt từ Figma hiện tại.
- Finalized references quyết định bảng màu và typography hiện hành.
- Ba luồng có thể khác về mật độ và cảm giác sử dụng, nhưng phải cùng một brand/design system.
- Không để AI tự phát minh toàn bộ màn hình mà không đọc `docs/screens/SCREEN_INVENTORY.md`.
