# TutorNearMe Web

Interactive prototype frontend-only dùng React, JavaScript, Vite, React Router, CSS thuần và Lucide Icons. Nunito/Nunito Sans được self-host bằng Fontsource, gồm glyph Latin và tiếng Việt.

## Chạy local

```sh
npm install
npm run dev
```

Mở URL do Vite in ra terminal. Kiểm tra production build bằng `npm run build`.

## Route hiện có

- `/` — trang chủ public theo `reference/final/homepage/`.
- `/learner` — landing Người học / Phụ huynh theo `reference/final/learner/`.
- `/tutor` — landing tuyển gia sư theo `reference/final/tutor/`; không phải dashboard.
- `/learner/search` — tìm và lọc gia sư; hồ sơ nhanh chuyển sang form yêu cầu đầy đủ.
- `/tutors/:id`, `/requests/new`, `/requests`, `/requests/:id` — hồ sơ, tạo và theo dõi yêu cầu học demo.
- `/tutor/dashboard` — xem agenda, xử lý yêu cầu, xem lịch tuần và bật/tắt lịch rảnh demo.
- `/tutor/profile`, `/tutor/availability`, `/tutor/requests`, `/tutor/requests/:id`, `/tutor/lessons` — các màn sản phẩm gia sư demo.
- `/admin/dashboard` — xem bảng vận hành, duyệt hồ sơ và đánh giá demo.

Thanh **Xem giao diện** trên các màn workspace giúp chuyển nhanh giữa ba role. Các chức năng chưa có UI không được gắn vào route giả.

## Cấu trúc

- `src/components/`: các UI primitive thực sự dùng chung.
- `src/features/public`: ba landing public, header/footer và UI dùng riêng cho public pages.
- `src/features/learner`, `tutor`, `admin`: sản phẩm theo role và CSS đặc thù.
- `src/data/`: mock data tách khỏi JSX.
- `src/hooks/`: local demo persistence dùng chung.
- `src/styles/`: semantic tokens, reset, global, tiện ích và form/list style dùng chung.
- `src/App.jsx`, `src/main.jsx`: routing và entry point.

Một số thao tác sản phẩm demo, gồm hồ sơ đã lưu và yêu cầu học, được lưu trong localStorage để đi giữa route và reload mà không mất trạng thái. Sáu hồ sơ gia sư dùng chung `src/data/tutors.js`; `src/data/public.js` chỉ chuyển dữ liệu đó sang cách trình bày landing. Các bộ lọc trên landing chỉ giữ trong local state. Không có backend hoặc API.
