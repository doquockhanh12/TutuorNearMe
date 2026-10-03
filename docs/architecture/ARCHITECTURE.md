# Architecture và routing — frontend prototype

## Auth V4 update (implemented)

- Shared login: `/login`; learner/parent registration: `/register`; tutor registration: `/tutor/register`.
- `AuthFrame` resets scroll to the top before paint on every Router navigation into Auth, including a link to the current Auth route. Redirect queries are preserved.
- `features/auth/` owns the demo auth context, route helpers, pages, provider buttons and OTP modal. `ProtectedRoute` wraps the learner, tutor and admin product routes and checks the demo role.
- Mock auth persists in localStorage when Remember login is enabled, otherwise sessionStorage. Learner profile updates replace the matching demo account by ID and preserve the active storage mode. This is frontend-only state, not secure authentication or server authorization.
- `LEARNER_HOME_PATH` in `features/auth/authUtils.js` is the single default learner destination (`/learner/search`). Tutor and admin defaults are their dashboards.
- Internal `redirect` paths survive protected-route → login → registration; external, protocol-relative, backslash and auth-loop targets are rejected. A tutor redirect to a protected tutor route uses tutor registration when provider identity is new.
- Provider payloads are limited to fields in `MOCK_PROVIDER_PAYLOADS`; Google’s named/email payload is inherited from the approved V4 reference and marks the email verified. Facebook supplies only the reference name. Phone uses demo OTP `123456`.
- Provider verified fields remain editable and lose verified status after edits. New accounts always set a TutorNearMe password. Quick registration and its divider disappear after provider verification.
- Demo credentials: `minhanh`, `giabao`, or `admin` with `demo1234`.
- `/admin/login` is not a route; A01 is the shared `/login` screen.

Giai đoạn hiện tại chỉ có **một ứng dụng React/Vite tại `apps/web`**. Không có backend, API client, database, auth guard server-side hay authorization thực. Scaffold full-stack cũ được giữ nguyên văn trong [`PROJECT_HISTORY.md`](../archive/PROJECT_HISTORY.md) để tra cứu, không phải cấu trúc đang chạy.

## Cấu trúc source

Tutor class discovery: `TutorClassSearch.jsx` dùng TutorShell và shared workspace state; route `/tutor/find-students` yêu cầu role tutor. `data/tutorClassSearch.js` chứa metadata explicit của 6 request demo, lọc multi-select/fee và đối chiếu đầy đủ các slot với saved availability theo ngày, loại ô có lesson. Không dùng draft lịch. Không có availability khả dụng thì khóa controls/báo lỗi; kết quả mở detail hiện có. Tests: `node --test src/data/tutorClassSearch.test.js` từ `apps/web`.

Tutor scheduling: `TutorWorkspaceState.jsx` chia sẻ requests, lessons và availability đã lưu, persist trong `tnm.tutor.workspace.v2`. Lần đầu migrate request statuses từ hai kho mock cũ và các checkbox day-part đã lưu; seed/proposal giờ cụ thể ở `data/tutorSchedule.js`. Learner tạo request bằng cách chuyển weekly ranges thành `proposals` có ngày ISO và phút bắt đầu/kết thúc cụ thể ngay tại thời điểm gửi; `proposedLessons` dùng nguyên các ngày đã lưu khi Tutor accept. Request seed cũ vẫn dùng `requestProposals` làm dữ liệu demo tương thích. `TutorTimetable.jsx` giữ draft riêng, chỉ save mới cập nhật availability trong provider; accepted request cập nhật request/lesson/occupied availability trong một local state update. `/tutor/timetable` là trang lịch duy nhất, hai URL legacy `/tutor/availability` và `/tutor/lessons` redirect có protected role. Sidebar chỉ có một mục lịch; dashboard preview và request/detail/map dùng cùng provider. Grid 140 ô/tuần, khung giờ 07:00–22:00 liên tục, mỗi ô 45 phút; responsive cuộn bảng có sticky ngày/giờ. Lịch demo được tạo cho tuần hiện tại, không tự suy diễn recurrence qua tuần sau.

`ProfileChoices.jsx` and `ProfileCalendar.jsx` share the selection state owned by `TutorProfilePage`. `profileSelection.js` defines the 07:00–22:00 grid, availability checks and same-day contiguous-slot merging. The request form derives its summary from that state and persists multiple subjects, levels, formats, areas and merged ranges in local demo storage, while retaining legacy summary strings for existing request screens. `/requests/new` delegates to the profile form with query prefills preserved. Helper tests: `node --test tests/profileSelection.test.js` from `apps/web`.

`features/learner/TutorProfilePage.jsx` renders `/tutors/:id` using `LearnerHeader`, `profile.css` and the Search tokens. `TutorRequestForm.jsx` writes to the existing demo learner request storage and navigates to `/requests/:id`. Weekly slots in `data/tutors.js` are shared with Search cards; `data/tutorProfiles.js` holds explicit demo profile details, schedule formatting and illustrative reviews. The public Tutor record `quoc-bao` is canonically mapped by `accountId: 'demo-tutor'` to the demo account `giabao` / Trần Gia Bảo; retain the public ID because profile details, reviews and local requests reference it. Search profile actions use Router links, without a quick-view modal.

```text
apps/web/src/
  App.jsx, main.jsx       React Router và entry point
  components/             primitive dùng chung giữa role
  data/                   mock data; tutors.js là nguồn hồ sơ gia sư gốc
  features/public/        homepage, Learner landing, Tutor acquisition, public chrome
  features/auth/          shared mock auth, registration pages, protected-route helpers, OTP modal
  features/learner/       search, tutor detail, dashboard/account editing, map, request pages
  features/tutor/         dashboard, sidebar, profile, timetable, requests, shared mock schedule state
  features/admin/         operational dashboard
  hooks/                  localStorage demo và dialog keyboard focus
  styles/                 semantic tokens, reset, global và shared flow styles
```

Mock data ở `src/data`; local state/localStorage chỉ phục vụ tương tác và đi qua route/reload trong prototype. `reference/final/*` quyết định appearance cho các trang tương ứng. Learner/Tutor dùng current React + current product behavior theo user requirements/PRODUCT_SPEC/ARCHITECTURE; Figma chỉ historical/reference evidence, không tự restore structure cũ. Admin future screens dùng active Admin Figma structural evidence cho đến khi user duyệt structure/reference mới, cùng current visual system; existing Admin React dùng ở phần tương thích. [`FIGMA_ANALYSIS.md`](../design/FIGMA_ANALYSIS.md) bảo tồn cả hai loại evidence. Policy này không thay runtime routes, state hoặc implemented/planned status. Public Learner, Tutor workspace và Admin có shell riêng. Không xem trạng thái demo là business rule cuối.

## Route đã implement

| Khu vực | Route | Nội dung |
|---|---|---|
| Public Auth | `/login`, `/register`, `/tutor/register` | Shared role-resolving mock login; Learner/Parent and Tutor registration. |
| Public | `/` | Trang chủ theo `reference/final/homepage/`. |
| Public Learner | `/learner` | Landing Người học/Phụ huynh theo `reference/final/learner/`. |
| Public Tutor | `/tutor` | Landing tuyển gia sư theo `reference/final/tutor/`; **không phải** dashboard. |
| Learner product | `/learner/search`, `/learner/dashboard`, `/learner/map`, `/tutors/:id`, `/requests/new`, `/requests`, `/requests/:id` | Tìm/lọc, dashboard với hồ sơ/địa chỉ chỉnh sửa, lịch/yêu cầu và gia sư đã lưu; bản đồ minh họa, hồ sơ gia sư, tạo và theo dõi yêu cầu. `LearnerAccountPanel` dùng `DemoAuthContext.updateProfile` để cập nhật mock account theo ID, giữ phiên lưu hiện tại và bỏ verified khi email/phone đổi; `dashboard.css` được scope riêng. `/requests/:id` chứa trạng thái buổi học và form review demo khi hoàn tất. |
| Tutor workspace | `/tutor/dashboard`, `/tutor/profile`, `/tutor/timetable`, `/tutor/map`, `/tutor/find-students`, `/tutor/requests`, `/tutor/requests/:id` | Profile, yêu cầu và bảng lịch dạy/lịch rảnh chung; map minh họa và tìm học viên theo lịch rảnh đã lưu. Hai URL lịch cũ redirect tới timetable. Môn, phí, khu vực hiện gộp trong `/tutor/profile`. |
| Admin workspace | `/admin/dashboard` | Dashboard vận hành demo. |

All learner product routes listed above are protected for the learner role, tutor workspace routes for tutor, and Admin dashboard for admin. Unauthenticated users are redirected to `/login?redirect=...`; after login/registration a safe destination is restored, otherwise the role default is used.

## Planned trong screen inventory, chưa implement

- Learner lesson detail và review route riêng.
- Tutor onboarding mở rộng, subject/pricing/location settings riêng và lesson detail riêng.
- Admin `/admin/users`, `/admin/users/:id`, `/admin/tutors`, `/admin/tutors/:id`, `/admin/subjects`, `/admin/reviews`, `/admin/issues`, `/admin/issues/:id`, `/admin/locations`; các màn reports/settings/logs để sau core. A01 uses the shared `/login` route; `/admin/login` is not implemented.

Xem [`SCREEN_INVENTORY.md`](../screens/SCREEN_INVENTORY.md) để biết ID/MVP của từng màn. Danh sách planned chỉ là hướng điều hướng dự kiến; không tạo route giả hoặc ngầm khẳng định chức năng đã chạy.

## Ranh giới dữ liệu và UI hiện tại

- `LearnerHeader` được reuse tại Search, profile, Dashboard, map và request list/detail/error. Header dựa vào mock auth hiện tại, không dùng các action Login/Register của public marketing. `LearnerPages.jsx` giữ footer public nhưng không thay đổi phiên đăng nhập.
- Nút tạo request nằm ở detail, truyền `tutor` vào `/requests/new`; không có nút này ở list. Khi thiếu query tutor, route legacy vẫn fallback về hồ sơ demo đầu tiên; đây là behavior hiện tại, không phải cơ chế chọn tutor mới.
- `tnm.savedTutors` và `tnm.learnerRequests` là kho demo chung trên trình duyệt; chưa phân tách theo account. `tnm.tutor.workspace.v2` chứa state Tutor riêng và `tnm.tutorProfile` chứa hồ sơ workspace riêng. Không có pipeline đồng bộ request Learner → Tutor → Admin.
- Account Tutor từ Register có `duration` (60/90/120/khác); hồ sơ workspace riêng có `sessionMinutes` (45/90). Chưa đồng bộ hoặc thống nhất hai field này; quyết định hợp nhất là UNKNOWN. Ô timetable luôn là 45 phút, không phụ thuộc hai field.
- Header Tutor lấy user từ auth; greeting/profile summary/income trong dashboard còn dùng dữ liệu reference demo cố định. Không coi các con số hoặc danh tính minh họa đó là hồ sơ tài khoản đã đồng bộ.
