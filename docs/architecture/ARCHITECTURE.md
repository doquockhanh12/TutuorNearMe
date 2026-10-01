# Architecture và routing — frontend prototype

Giai đoạn hiện tại chỉ có **một ứng dụng React/Vite tại `apps/web`**. Không có backend, API client, database, auth guard server-side hay authorization thực. Scaffold full-stack cũ được giữ nguyên văn trong [`PROJECT_HISTORY.md`](../archive/PROJECT_HISTORY.md) để tra cứu, không phải cấu trúc đang chạy.

## Cấu trúc source

```text
apps/web/src/
  App.jsx, main.jsx       React Router và entry point
  components/             primitive dùng chung giữa role
  data/                   mock data; tutors.js là nguồn hồ sơ gia sư gốc
  features/public/        homepage, Learner landing, Tutor acquisition, public chrome
  features/learner/       search, tutor detail, request pages
  features/tutor/         dashboard, sidebar, profile, availability, requests, lessons
  features/admin/         operational dashboard
  hooks/                  localStorage demo và dialog keyboard focus
  styles/                 semantic tokens, reset, global và shared flow styles
```

Mock data ở `src/data`; local state/localStorage chỉ phục vụ tương tác và đi qua route/reload trong prototype. `reference/final/*` quyết định appearance; [`FIGMA_ANALYSIS.md`](../design/FIGMA_ANALYSIS.md) lưu evidence cấu trúc. Public Learner, Tutor workspace và Admin có shell riêng. Không xem trạng thái demo là business rule cuối.

## Route đã implement

| Khu vực | Route | Nội dung |
|---|---|---|
| Public | `/` | Trang chủ theo `reference/final/homepage/`. |
| Public Learner | `/learner` | Landing Người học/Phụ huynh theo `reference/final/learner/`. |
| Public Tutor | `/tutor` | Landing tuyển gia sư theo `reference/final/tutor/`; **không phải** dashboard. |
| Learner product | `/learner/search`, `/tutors/:id`, `/requests/new`, `/requests`, `/requests/:id` | Tìm/lọc, hồ sơ, tạo và theo dõi yêu cầu. `/requests/:id` chứa trạng thái buổi học và form review demo khi hoàn tất. |
| Tutor workspace | `/tutor/dashboard`, `/tutor/profile`, `/tutor/availability`, `/tutor/requests`, `/tutor/requests/:id`, `/tutor/lessons` | Agenda, profile, lịch rảnh, yêu cầu và lịch dạy demo. Môn, phí, khu vực hiện gộp trong `/tutor/profile`. |
| Admin workspace | `/admin/dashboard` | Dashboard vận hành demo. |

## Planned trong screen inventory, chưa implement

- Learner Login/Register, lesson detail và review route riêng.
- Tutor Login/Register/onboarding, subject/pricing/location settings riêng và lesson detail riêng.
- Admin `/admin/login`, `/admin/users`, `/admin/users/:id`, `/admin/tutors`, `/admin/tutors/:id`, `/admin/subjects`, `/admin/reviews`, `/admin/issues`, `/admin/issues/:id`, `/admin/locations`; các màn reports/settings/logs để sau core.

Xem [`SCREEN_INVENTORY.md`](../screens/SCREEN_INVENTORY.md) để biết ID/MVP của từng màn. Danh sách planned chỉ là hướng điều hướng dự kiến; không tạo route giả hoặc ngầm khẳng định chức năng đã chạy.
