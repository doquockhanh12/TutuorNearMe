# Routing & Role Boundaries

React Router hiện dùng trong `apps/web/src/App.jsx`. Những route bên dưới là bản tích hợp hiện tại; các mục trong screen inventory chưa có route sẽ tiếp tục là backlog.

## Public landing

- `/` — trang chủ theo `reference/final/homepage/`.
- `/learner` — landing Người học / Phụ huynh theo `reference/final/learner/`.
- `/tutor` — landing tuyển gia sư theo `reference/final/tutor/`; không phải dashboard.

## Public / Learner

- `/learner/search`
- `/tutors/:id`
- `/requests/new`
- `/requests`
- `/requests/:id`

`/requests/:id` chứa trạng thái buổi học và form review demo khi đã hoàn tất. Login/Register, lesson detail và review route riêng vẫn nằm trong inventory/backlog.

## Tutor

- `/tutor/dashboard`
- `/tutor/profile`
- `/tutor/availability`
- `/tutor/requests`
- `/tutor/requests/:id`
- `/tutor/lessons`

Môn dạy, mức phí và khu vực hiện gộp trong `/tutor/profile`. Lesson detail riêng vẫn nằm trong inventory/backlog.

## Admin

- `/admin/login`
- `/admin/dashboard`
- `/admin/users`
- `/admin/users/:id`
- `/admin/tutors`
- `/admin/tutors/:id`
- `/admin/subjects`
- `/admin/reviews`
- `/admin/issues`
- `/admin/issues/:id`
- `/admin/locations`

Admin hiện mới có `/admin/dashboard`. Các route Admin khác trong bảng trên là **planned**, chưa được implement. Prototype không có guard/auth backend.
