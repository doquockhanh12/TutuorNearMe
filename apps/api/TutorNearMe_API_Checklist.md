# TutorNearMe — API Checklist & Acceptance Tracker

> **Snapshot:** 10/10/2026 · Backend `apps/api` (NestJS 12 / Prisma 7 / Supabase Auth) · Đối chiếu `$ie106` trên branch `feature/nestjs-backend`.
> **Mục đích:** dùng làm tài liệu theo dõi công việc, review thiết kế API và kiểm thử; **không** phải xác nhận hệ thống đã đủ an toàn để triển khai production.
> **Lưu ý:** Trang React `/login`, `/tutor/dashboard`, `/admin/...` là frontend routes, **không phải** REST API. Những chức năng mới ở phần backlog là **đề xuất cần duyệt**, chưa tồn tại trong Controller.

## 0. Quy ước đánh dấu và tổng quan

- `[x]` nghĩa là đã quan sát trực tiếp trong source ở thời điểm snapshot, hoặc có bằng chứng được nêu rõ; không mặc định đồng nghĩa E2E/production PASS.
- `[ ]` nghĩa là chưa hoàn thành, chưa xác minh độc lập hoặc cần quyết định tiếp. Chỉ chuyển sang `[x]` khi lưu được bằng chứng.
- **Code hiện có:** 12 REST endpoints = 6 Auth + 3 Catalog + 2 Health + 1 root. Không suy từ UI thành backend routes.
- **Test:** người thực hiện đã báo local test/build/lint thành công trước đó; `$ie106` chưa cung cấp execution records, nên checklist kiểm thử với Supabase thật vẫn để trống.
- **Quyền mặc định:** `SupabaseAuthGuard` là global, chỉ route có `@Public()` được bỏ qua JWT; `CsrfGuard` vẫn bảo vệ POST/PATCH/PUT/DELETE, kể cả trên `@Public()`.
- **Phân quyền RBAC:** `RolesGuard` đã đăng ký, nhưng hiện **chưa có** `@Roles(...)` trong các controller Auth/Catalog/Health; các quyền nghiệp vụ và quyền sở hữu bản ghi chưa được kiểm chứng.

| Nhóm | Endpoint đã khai báo | Tình trạng |
|---|---:|---|
| Authentication & Session | 6 | Có source; HTTP tests dùng mock external services |
| Catalog | 3 | Có source; hiện yêu cầu JWT do Global Guard |
| Health | 2 | Có source; hiện yêu cầu JWT do Global Guard |
| Root | 1 | NestJS starter route; hiện yêu cầu JWT |
| Nghiệp vụ Learner/Tutor/Admin | 0 | Backlog — tên route/contract bên dưới là đề xuất |

### Checklist chung để một API được coi là DONE

- [ ] Route và method được duyệt; naming/versioning nhất quán.
- [ ] Actor và rule `@Public()` / `@Roles()` được quyết định; mặc định deny.
- [ ] DTO/query schema, type, phân trang, filter và validation rõ ràng.
- [ ] Response schema, HTTP status, error format, lỗi nghiệp vụ được thống nhất.
- [ ] Object-level authorization theo `request.auth.userId`, không tin `userId/role` từ client.
- [ ] Bảo vệ CSRF/Origin với cookie-auth cho mọi thao tác thay đổi dữ liệu.
- [ ] Rate limiting hợp lý, log/audit không lộ password, JWT, refresh token.
- [ ] Unit tests + HTTP integration tests cho success/failure/boundary.
- [ ] Test với DB và Auth thật ở staging, gồm account khác/role khác.
- [ ] Tài liệu API được cập nhật, có người review và bằng chứng (commit/test logs).

## 1. AUTH — những endpoint đang có trong source

**Bảo mật phiên hiện tại:** HttpOnly Cookies; development: `tnm_access_dev` (path `/`), `tnm_refresh_dev` (path `/api/auth`), `tnm_csrf_dev` (path `/`). Production: cookie prefix `__Host-`/`__Secure-`, `Secure`, `SameSite=Lax`; frontend nhận **CSRF token trong JSON**, không nhận JWT/refresh token. Trong `CsrfService` nonce + HMAC-SHA256 gắn với binding anonymous hoặc Supabase `sessionId`; TTL CSRF 60 phút. CSRF không thay thế idempotency.

### AUTH-01 — `GET /api/auth/csrf`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/auth/auth.controller.ts#getAnonymousCsrf`  
**Mục đích:** Khởi tạo CSRF anonymous trước login/refresh/logout khi chưa có access JWT hợp lệ.  
**Đối tượng/quyền:** Public (`@Public`); không yêu cầu access token. Throttling 30 lần/60 giây/IP.  
**Đầu vào:** Không có body. Cookies hiện có có thể bị ghi đè nonce CSRF.  
**Đầu ra:** HTTP 200 JSON `{ "csrfToken": "..." }` cùng Set-Cookie nonce HttpOnly, `Cache-Control: no-store`.  
**Lỗi dự kiến/đã xử lý:** 429 khi vượt rate; 500/503 khi cấu hình hoặc hạ tầng lỗi.  
**Bảo mật/quy tắc:** GET miễn CSRF check; Origin của các phương thức ghi được kiểm tra ở bước tiếp theo. Cookie nonce là thành phần cần thiết để verify chữ ký.  

- [x] Endpoint và metadata `@Public()` đã có.
- [x] Test HTTP kiểm tra Set-Cookie HttpOnly và no-store có trong source.
- [ ] Kiểm thử browser thật với Vite localhost và same-origin production.
- [ ] Chốt hành vi khi nhiều tab: GET anonymous có thể thay cookie nonce của tab khác.

### AUTH-02 — `GET /api/auth/csrf/session`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/auth/auth.controller.ts#getSessionCsrf`  
**Mục đích:** Cấp CSRF token gắn với Supabase session của user đã đăng nhập.  
**Đối tượng/quyền:** Private; cần access JWT hợp lệ (global auth guard). Throttling 30/60 giây/IP.  
**Đầu vào:** Access cookie; không body.  
**Đầu ra:** HTTP 200 `{ "csrfToken": "..." }` và nonce cookie mới.  
**Lỗi dự kiến/đã xử lý:** 401 nếu không có/hết hạn JWT, 403 nếu tài khoản bị khóa, 429.  
**Bảo mật/quy tắc:** Dùng `request.auth.sessionId` đã verify, không lấy ID từ client.  

- [x] Guard xác thực trước khi Controller nhận `request.auth`.
- [ ] Bổ sung bài HTTP test riêng cho token bound session.
- [ ] Test token phiên A không dùng được với phiên B và không làm hỏng tab đồng thời.

### AUTH-03 — `POST /api/auth/login`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/auth/auth.controller.ts#login; src/auth/dto/sign-in.dto.ts`  
**Mục đích:** Đăng nhập bằng email/password qua Supabase Auth, chỉ cấp phiên cho `public.users` hợp lệ và `active`.  
**Đối tượng/quyền:** Public (`@Public`), bắt buộc Origin + CSRF anonymous. Throttling 5/60 giây/IP.  
**Đầu vào:** JSON `{ "email": "name@example.com", "password": "..." }`; không gửi `role`.  
**Đầu ra:** HTTP 200 `{ "user": { "id": "...", "role": "learner|tutor|admin" }, "csrfToken": "..." }`; Set-Cookie access+refresh+CSRF HttpOnly.  
**Lỗi dự kiến/đã xử lý:** 400 DTO sai/thừa field, 401 mật khẩu/JWT hoặc user mapping không hợp lệ, 403 inactive/role sai, 429, 503 upstream.  
**Bảo mật/quy tắc:** JWT được xác minh JWKS trước khi đọc `public.users`; role lấy từ DB, không nhận từ frontend; không trả raw tokens.  

- [x] Login handler, DTO validation và cookie writer đã có.
- [x] HTTP mocked tests cho CSRF, login, validation, cookie có trong source.
- [ ] E2E thực tế: Supabase user ↔ public.users mapping ↔ quyền đăng nhập.
- [ ] Bổ sung chống enumeration, lockout/abuse theo account + IP + audit.
- [ ] Quyết định MFA/aal, email verified, hoạt động tài khoản trước production.

### AUTH-04 — `POST /api/auth/refresh`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/auth/auth.controller.ts#refresh`  
**Mục đích:** Đổi refresh token thành access/refresh token mới sau khi access JWT hết hạn.  
**Đối tượng/quyền:** Public đối với access JWT, nhưng **không** public theo nghĩa bỏ qua CSRF. Throttling 20/60 giây/IP.  
**Đầu vào:** Refresh cookie (`path=/api/auth`), Origin chính xác và anonymous CSRF cookie/header; không cần body.  
**Đầu ra:** HTTP 200 cùng shape `{ user, csrfToken }` như login; set cặp access+refresh cookie mới (refresh-token rotation).  
**Lỗi dự kiến/đã xử lý:** 401 thiếu/invalid refresh, 403 CSRF/role/status, 429, 503.  
**Bảo mật/quy tắc:** Không giữ refresh token cũ; lần refresh phải kiểm tra DB status+JWT mới; retry/concurrent refresh dễ gây race.  

- [x] Route và `refreshSession()` hiện có.
- [x] HTTP mock test cho expired access + valid refresh có trong source.
- [ ] E2E Supabase thực, rotate cookie và xử lý token bị reuse.
- [ ] Khóa refresh đồng thời giữa nhiều tab, tránh double-rotation và lệch CSRF nonce.
- [ ] Test expired/missing access; expired/missing refresh; suspended user.

### AUTH-05 — `POST /api/auth/logout`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/auth/auth.controller.ts#logout; src/auth/auth-session.service.ts#revokeSession`  
**Mục đích:** Đăng xuất trên thiết bị hiện tại, cố gắng thu hồi session Supabase, sau đó xóa cookies.  
**Đối tượng/quyền:** Public đối với access JWT, bắt buộc Origin+anonymous CSRF. Throttling 10/60 giây/IP.  
**Đầu vào:** Access cookie (có thể hết hạn) và/hoặc refresh cookie; không body.  
**Đầu ra:** HTTP 204, không body; `Set-Cookie` xóa access, refresh và CSRF với đúng path.  
**Lỗi dự kiến/đã xử lý:** 403 CSRF, 429; upstream failure có thể trả 503 dù cookies local đã được clear.  
**Bảo mật/quy tắc:** `revokeSession()` thử access token, fallback refresh khi access hết hạn; Supabase JWT cũ vẫn có thể valid đến hạn exp.  

- [x] Route, `finally clearSession` và best-effort revocation đã có.
- [x] Test HTTP mock kiểm tra cookies bị xóa đã có trong source.
- [ ] E2E xác nhận session Supabase thật bị thu hồi (không chỉ client cookie).
- [ ] Test refresh hết hạn, lỗi mạng, logout nhiều lần và nhiều tab.
- [ ] Quyết định chính sách revoke lỗi: trả 503 dù local cookies đã clear.

### AUTH-06 — `GET /api/auth/me`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/auth/auth.controller.ts#getMe`  
**Mục đích:** Khôi phục thông tin phiên tối thiểu khi người dùng tải/reload web.  
**Đối tượng/quyền:** Private: access JWT hợp lệ, user active trong DB; default throttling 120/60 giây/IP.  
**Đầu vào:** Access cookie; không body.  
**Đầu ra:** HTTP 200 `{ "user": { "id": "...", "role": "learner|tutor|admin" } }`; `Cache-Control: no-store`.  
**Lỗi dự kiến/đã xử lý:** 401 chưa login/JWT expired, 403 user suspended/disabled, 429.  
**Bảo mật/quy tắc:** Không trả password, JWT, refresh token; không dùng endpoint này thay cho object ownership check.  

- [x] Route và đọc `request.auth` đã có.
- [x] Mock HTTP test xác minh 401/200 có trong source.
- [ ] Test account bị suspended sau khi đã đăng nhập.
- [ ] Thiết kế thông tin profile mở rộng ở API hồ sơ riêng, không trộn Auth.

## 2. CATALOG — endpoint đã có

> **Lưu ý quan trọng:** `CatalogController` hiện **không có `@Public()`**, nên cả ba GET bên dưới đang yêu cầu access JWT qua global `SupabaseAuthGuard`. Cần quyết định có công khai cho trang đăng ký / tìm kiếm hay không; không tự thay đổi khi chưa review.

### CAT-01 — `GET /api/catalog/disciplines`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/catalog/catalog.controller.ts#getDisciplines; catalog.service.ts#getDisciplines`  
**Mục đích:** Trả danh sách lĩnh vực/môn học đang hoạt động để sử dụng trong tìm kiếm và hồ sơ.  
**Đối tượng/quyền:** Hiện tại private do global guard; chưa có role restriction riêng.  
**Đầu vào:** Không nhận body/query trong code hiện tại.  
**Đầu ra:** HTTP 200 array `[{ id, name, slug, level_scheme, supports_age_filter }]`, sắp `sort_order ASC`, `name ASC`.  
**Lỗi dự kiến/đã xử lý:** 401/403 từ AuthGuard, 429, 500 khi DB lỗi.  
**Bảo mật/quy tắc:** Chỉ `is_active=true`; dữ liệu đọc chỉ là các field được select.  

- [x] Prisma `disciplines.findMany` và định dạng fields đã có.
- [ ] Quyết định catalog này nên `@Public()` cho trang đăng ký không.
- [ ] Test empty list, sort order, DB connection, role/no-auth.

### CAT-02 — `GET /api/catalog/education-levels`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/catalog/catalog.controller.ts#getEducationLevels; catalog.service.ts#getEducationLevels`  
**Mục đích:** Trả danh mục cấp học để chọn khi tìm gia sư/khai báo hồ sơ.  
**Đối tượng/quyền:** Hiện tại private do global guard.  
**Đầu vào:** Không có query/body.  
**Đầu ra:** HTTP 200 array `[{ id, parent_id, code, name, sort_order, is_selectable }]` theo `sort_order ASC`.  
**Lỗi dự kiến/đã xử lý:** 401/403, 429, 500 DB.  
**Bảo mật/quy tắc:** Chỉ `is_active=true`; `is_selectable` giúp frontend khóa nhóm cha không thể chọn.  

- [x] Prisma `education_levels.findMany` đã có.
- [ ] Duyệt quyền truy cập công khai hay private.
- [ ] Test phân cấp parent_id, duplicate code và thứ tự kết quả.

### CAT-03 — `GET /api/catalog/skill-levels`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/catalog/catalog.controller.ts#getSkillLevels; catalog.service.ts#getSkillLevels`  
**Mục đích:** Trả danh mục mức kỹ năng/kiến thức.  
**Đối tượng/quyền:** Hiện tại private do global guard.  
**Đầu vào:** Không có query/body.  
**Đầu ra:** HTTP 200 array `[{ id, code, name, sort_order }]`, `sort_order ASC`.  
**Lỗi dự kiến/đã xử lý:** 401/403, 429, 500 DB.  
**Bảo mật/quy tắc:** Chỉ `is_active=true`.  

- [x] Prisma `skill_levels.findMany` đã có.
- [ ] Duyệt trạng thái Public/private.
- [ ] Test danh sách rỗng, sorting và response shape.

## 3. HEALTH & ROOT — endpoint đã có

### SYS-01 — `GET /api/health`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/health/health.controller.ts#check`  
**Mục đích:** Liveness/health cơ bản cho backend.  
**Đối tượng/quyền:** Hiện tại private do global guard; có thể gây bất tiện cho monitor/load balancer.  
**Đầu vào:** Không body.  
**Đầu ra:** HTTP 200 `{ "status": "ok", "service": "tutornearme-api", "timestamp": "ISO-8601" }`.  
**Lỗi dự kiến/đã xử lý:** 401 nếu không cookie, 429.  
**Bảo mật/quy tắc:** Không chứa thông tin DB; cân nhắc @Public cho liveness và giữ rate limit.  

- [x] Route trả timestamp và status đã có.
- [ ] Quyết định public health cho monitor.
- [ ] Kiểm tra monitoring kịch bản không có auth.

### SYS-02 — `GET /api/health/db`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/health/health.controller.ts#checkDatabase`  
**Mục đích:** Readiness/kiểm tra kết nối PostgreSQL bằng `SELECT 1`.  
**Đối tượng/quyền:** Hiện tại private do global guard; nên cân nhắc chỉ nội bộ/vận hành.  
**Đầu vào:** Không body.  
**Đầu ra:** HTTP 200 `{ "status": "ok", "database": "connected", "timestamp": "ISO-8601" }` khi query thành công.  
**Lỗi dự kiến/đã xử lý:** 401/403, 429, 500 khi Prisma/DB lỗi.  
**Bảo mật/quy tắc:** Không tiết lộ connection string; không mở public tùy tiện.  

- [x] `$queryRaw` SELECT 1 đã có.
- [ ] Xác định policy readiness theo hạ tầng (internal/private).
- [ ] Test DB unavailable và readiness response mapping.

### SYS-03 — `GET /api`
**Trạng thái:** ✅ Route đã implement  
**Nguồn:** `src/app.controller.ts#getHello; src/app.service.ts`  
**Mục đích:** Starter endpoint mặc định của NestJS.  
**Đối tượng/quyền:** Hiện tại private do global guard.  
**Đầu vào:** Không có.  
**Đầu ra:** HTTP 200 chuỗi trả bởi `AppService.getHello()` (nội dung không cần làm public contract).  
**Lỗi dự kiến/đã xử lý:** 401 nếu không login; 429.  
**Bảo mật/quy tắc:** Không cần cho nghiệp vụ TutorNearMe.  

- [x] Root route đã khai báo.
- [ ] Quyết định xóa starter route, thay bằng info endpoint hay giữ để debug.
- [ ] Nếu giữ thì test không lộ thông tin nhạy cảm.

## 4. API BACKLOG — chưa implement, cần xác nhận contract trước khi code

**Chú ý:** mọi route và JSON field ở mục 4 đều là **đề xuất để lập kế hoạch**, không phải API đã có. Các mô tả lấy từ luồng chức năng của `docs/planning/PRODUCT_SPEC.md` và `docs/architecture/ARCHITECTURE.md` (frontend hiện chủ yếu là mock); phải kiểm tra lại schema V3, permission và quy tắc nghiệp vụ trước khi triển khai. Không tự xem UI demo là business rule production.

### 4.1 Identity, đăng ký, xác minh tài khoản

#### ID-01 — `POST /api/auth/register/learner` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Tạo Supabase Auth identity + mapping `public.users` learner; không nhận role admin từ client.
- [ ] **Đúng quyền:** Public + anonymous CSRF.
- [ ] **Input:** email, password, tên, loại learner/parent; dữ liệu tối thiểu.
- [ ] **Output:** 201/202 trạng thái cần xác minh; không trả JWT trước khi xác minh.
- [ ] **Lỗi:** 400 validation; 409 duplicate (nếu thống nhất); 429.
- [ ] **Chứng minh:** thống nhất giao dịch 2 hệ thống, email confirmation, tránh user orphan; thêm unit + HTTP test + E2E theo rủi ro.

#### ID-02 — `POST /api/auth/register/tutor` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Đăng ký tutor chỉ với role được cấp server-side; không tự trở thành tutor đã phê duyệt.
- [ ] **Đúng quyền:** Public + anonymous CSRF.
- [ ] **Input:** email, password, tên, thông tin khởi tạo gia sư.
- [ ] **Output:** 201/202 + hồ sơ ở trạng thái chờ kiểm duyệt (cần quyết định).
- [ ] **Lỗi:** 400/409/429.
- [ ] **Chứng minh:** chặn user tự set role/approval, tài liệu identity; thêm unit + HTTP test + E2E theo rủi ro.

#### ID-03 — `POST /api/auth/password/forgot` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Yêu cầu Supabase gửi link reset; không tiết lộ email tồn tại.
- [ ] **Đúng quyền:** Public + anonymous CSRF.
- [ ] **Input:** email.
- [ ] **Output:** 202 generic message.
- [ ] **Lỗi:** 400/429/503.
- [ ] **Chứng minh:** anti-enumeration, rate limit email+IP; thêm unit + HTTP test + E2E theo rủi ro.

#### ID-04 — `POST /api/auth/password/reset` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Hoàn tất reset sau khi xác minh one-time recovery token; invalidates sessions nếu policy yêu cầu.
- [ ] **Đúng quyền:** Public/one-time reset capability + CSRF policy riêng.
- [ ] **Input:** recovery code/token theo link + new password.
- [ ] **Output:** 200/204.
- [ ] **Lỗi:** 400/401/429.
- [ ] **Chứng minh:** chốt redirect allowlist và chống token leak; thêm unit + HTTP test + E2E theo rủi ro.

#### ID-05 — `POST /api/auth/email/verify` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Hoàn tất xác minh email; không tự nâng role.
- [ ] **Đúng quyền:** Người giữ verification token.
- [ ] **Input:** verification token/code.
- [ ] **Output:** 200/204 + status verified.
- [ ] **Lỗi:** 400/401/429.
- [ ] **Chứng minh:** one-time token, replay prevention; thêm unit + HTTP test + E2E theo rủi ro.

### 4.2 Hồ sơ người dùng & quan hệ phụ huynh

#### USR-01 — `GET /api/users/me/profile` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Đọc profile public.users liên quan userId; field PII theo allowlist.
- [ ] **Đúng quyền:** learner/tutor/admin.
- [ ] **Input:** access cookie.
- [ ] **Output:** 200 profile của chính user.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** không trả identity document/secret fields; thêm unit + HTTP test + E2E theo rủi ro.

#### USR-02 — `PATCH /api/users/me/profile` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chỉ sửa allowlisted fields của current user; email/phone verification theo flow riêng.
- [ ] **Đúng quyền:** learner/tutor/admin + CSRF.
- [ ] **Input:** displayName, phone, địa chỉ, metadata được phép sửa.
- [ ] **Output:** 200 updated profile.
- [ ] **Lỗi:** 400/401/403/409.
- [ ] **Chứng minh:** email/phone re-verification, ownership; thêm unit + HTTP test + E2E theo rủi ro.

#### USR-03 — `GET /api/users/me/saved-tutors` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Danh sách gia sư đã lưu chỉ thuộc current learner.
- [ ] **Đúng quyền:** learner + CSRF GET not required.
- [ ] **Input:** pagination, filters.
- [ ] **Output:** 200 paginated tutor summaries.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** no cross-account leak, stable order; thêm unit + HTTP test + E2E theo rủi ro.

#### USR-04 — `PUT /api/users/me/saved-tutors/:tutorId` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Lưu gia sư idempotent theo current user.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId path.
- [ ] **Output:** 200/204.
- [ ] **Lỗi:** 400/401/403/404.
- [ ] **Chứng minh:** dedupe, unknown tutor; thêm unit + HTTP test + E2E theo rủi ro.

#### USR-05 — `DELETE /api/users/me/saved-tutors/:tutorId` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Bỏ lưu chỉ đối tượng thuộc learner đang đăng nhập.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId path.
- [ ] **Output:** 204.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** idempotency; thêm unit + HTTP test + E2E theo rủi ro.

### 4.3 Tutor discovery & hồ sơ gia sư

#### TUT-01 — `GET /api/tutors` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chỉ tutor được công khai/duyệt; filter AND/OR đúng spec UI đã thống nhất.
- [ ] **Đúng quyền:** Public hay learner: cần quyết định.
- [ ] **Input:** query/search, disciplineIds, areaIds, availableTime, feeMin/feeMax, page/cursor.
- [ ] **Output:** 200 paginated public tutor cards.
- [ ] **Lỗi:** 400/429.
- [ ] **Chứng minh:** pagination bounded, prevent PII exposure; thêm unit + HTTP test + E2E theo rủi ro.

#### TUT-02 — `GET /api/tutors/:tutorId` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Đọc thông tin công khai về môn, khu vực, học phí, lịch, mô tả; ẩn thông tin private.
- [ ] **Đúng quyền:** Public hay learner: cần quyết định.
- [ ] **Input:** tutorId.
- [ ] **Output:** 200 public tutor profile.
- [ ] **Lỗi:** 404.
- [ ] **Chứng minh:** approval visibility, allowlist response; thêm unit + HTTP test + E2E theo rủi ro.

#### TUT-03 — `GET /api/tutors/:tutorId/availability` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Hiển thị phần lịch đã trừ buổi confirmed, không lộ lessonId hoặc learner PII.
- [ ] **Đúng quyền:** Public hay learner: cần quyết định.
- [ ] **Input:** tutorId, week/date range.
- [ ] **Output:** 200 bookable ranges/slots.
- [ ] **Lỗi:** 400/404.
- [ ] **Chứng minh:** timezone; server authoritative availability; thêm unit + HTTP test + E2E theo rủi ro.

#### TUT-04 — `GET /api/tutors/me/profile` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Tải hồ sơ editable của tutor hiện tại.
- [ ] **Đúng quyền:** tutor.
- [ ] **Input:** access cookie.
- [ ] **Output:** 200 owned tutor profile.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** scope by authUserId -> userId; thêm unit + HTTP test + E2E theo rủi ro.

#### TUT-05 — `PATCH /api/tutors/me/profile` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Session minutes 45/90 theo UI hiện tại; cần map DB V3, versioning tránh overwrite.
- [ ] **Đúng quyền:** tutor + CSRF.
- [ ] **Input:** name, disciplines, levels, feePerSession, area, bio, sessionMinutes.
- [ ] **Output:** 200 profile phiên bản mới.
- [ ] **Lỗi:** 400/401/403/409.
- [ ] **Chứng minh:** không cho client tự approve; thêm unit + HTTP test + E2E theo rủi ro.

#### TUT-06 — `PUT /api/tutors/me/availability` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Thay đổi phải validate overlap và không xóa committed lessons; concurrency-safe.
- [ ] **Đúng quyền:** tutor + CSRF.
- [ ] **Input:** date/week, saved ranges từ 06:00–24:00.
- [ ] **Output:** 200 saved bookable ranges.
- [ ] **Lỗi:** 400/403/409.
- [ ] **Chứng minh:** timezone, transaction, boundary time; thêm unit + HTTP test + E2E theo rủi ro.

### 4.4 Yêu cầu học & thương lượng

#### REQ-01 — `POST /api/requests` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Tạo request thuộc learner và tutor đã chọn; validate slot, future clock, session duration.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** tutorId, disciplines, goals, modes, areas, concrete proposals, session fee snapshot.
- [ ] **Output:** 201 `{ id, status, ... }`.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** DB transaction, race prevention, input server validation; thêm unit + HTTP test + E2E theo rủi ro.

#### REQ-02 — `GET /api/requests` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Learner thấy của mình; tutor thấy request liên quan, không lộ tài khoản khác.
- [ ] **Đúng quyền:** learner/tutor, chỉ owned/assigned.
- [ ] **Input:** status, page, date range.
- [ ] **Output:** 200 paginated requests.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** query scope server-side; thêm unit + HTTP test + E2E theo rủi ro.

#### REQ-03 — `GET /api/requests/:requestId` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Trả chi tiết nếu là learner/tutor được liên kết hoặc role có quyền.
- [ ] **Đúng quyền:** participant hoặc admin có quyền.
- [ ] **Input:** requestId.
- [ ] **Output:** 200 request detail + allowed actions.
- [ ] **Lỗi:** 401/403/404.
- [ ] **Chứng minh:** test IDOR dùng request ID người khác; thêm unit + HTTP test + E2E theo rủi ro.

#### REQ-04 — `POST /api/requests/:requestId/cancel` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chỉ cancel pending theo behavior UI; transaction kiểm tra chuyển trạng thái.
- [ ] **Đúng quyền:** learner owner + CSRF.
- [ ] **Input:** requestId, optional reason.
- [ ] **Output:** 200/204 changed status.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** retry/idempotency, race with tutor accept; thêm unit + HTTP test + E2E theo rủi ro.

#### REQ-05 — `POST /api/requests/:requestId/accept` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Atomic accept tạo lessons, khóa/xác minh overlap và cập nhật availability; tránh accept lặp.
- [ ] **Đúng quyền:** tutor assigned + CSRF.
- [ ] **Input:** requestId, selected proposal IDs nếu flow cho chọn.
- [ ] **Output:** 200 accepted + linked lessons.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** DB unique/transaction; double-click/replay; thêm unit + HTTP test + E2E theo rủi ro.

#### REQ-06 — `POST /api/requests/:requestId/reject` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Reject chỉ khi state cho phép, không đồng nghĩa tutor cancellation.
- [ ] **Đúng quyền:** tutor assigned + CSRF.
- [ ] **Input:** requestId, reason nếu bắt buộc.
- [ ] **Output:** 200/204 rejected.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** audit status transition; thêm unit + HTTP test + E2E theo rủi ro.

### 4.5 Lessons, timeline, reviews

#### LES-01 — `GET /api/lessons` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Lịch theo quyền owner/participant, không trả lesson của user khác.
- [ ] **Đúng quyền:** learner/tutor chỉ participant.
- [ ] **Input:** range, status, page.
- [ ] **Output:** 200 lesson schedule summaries.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** date window bounded, timezone; thêm unit + HTTP test + E2E theo rủi ro.

#### LES-02 — `GET /api/lessons/:lessonId` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Bảo vệ note, địa chỉ, thông tin học viên và hồ sơ liên quan.
- [ ] **Đúng quyền:** participant hoặc admin được phép.
- [ ] **Input:** lessonId.
- [ ] **Output:** 200 detail, fee snapshot, status.
- [ ] **Lỗi:** 403/404.
- [ ] **Chứng minh:** IDOR cross-role; thêm unit + HTTP test + E2E theo rủi ro.

#### LES-03 — `PATCH /api/lessons/:lessonId/notes` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Cho sửa ghi chú thuộc buổi học của tutor; chốt ai được đọc.
- [ ] **Đúng quyền:** tutor participant + CSRF.
- [ ] **Input:** privateNote hoặc teachingNote.
- [ ] **Output:** 200 updated note.
- [ ] **Lỗi:** 400/403/404.
- [ ] **Chứng minh:** rich-text sanitization, version conflict; thêm unit + HTTP test + E2E theo rủi ro.

#### LES-04 — `POST /api/lessons/:lessonId/complete` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chỉ confirmed/upcoming -> completed; phải idempotent và không settle escrow hai lần.
- [ ] **Đúng quyền:** tutor participant + CSRF.
- [ ] **Input:** lessonId, optional notes.
- [ ] **Output:** 200 completed lesson.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** transaction + review/payment side effects; thêm unit + HTTP test + E2E theo rủi ro.

#### REV-01 — `GET /api/tutors/:tutorId/reviews` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Không trả private moderation notes hay hidden reviews.
- [ ] **Đúng quyền:** Public hoặc authenticated.
- [ ] **Input:** tutorId, page.
- [ ] **Output:** 200 public approved reviews.
- [ ] **Lỗi:** 404.
- [ ] **Chứng minh:** sorting, published visibility; thêm unit + HTTP test + E2E theo rủi ro.

#### REV-02 — `POST /api/lessons/:lessonId/review` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chỉ học xong mới review; chống review trùng; ownership.
- [ ] **Đúng quyền:** learner participant + CSRF.
- [ ] **Input:** stars, content.
- [ ] **Output:** 201 review, moderation state.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** unique per lesson/learner, abuse filtering; thêm unit + HTTP test + E2E theo rủi ro.

### 4.6 Wallet, escrow, thanh toán — cần review bảo mật riêng

#### PAY-01 — `GET /api/wallet/me` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chỉ số dư của chính user; tách confirmed funds vs illustration.
- [ ] **Đúng quyền:** learner/tutor.
- [ ] **Input:** access cookie.
- [ ] **Output:** 200 balance/currency/available vs held.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** ledger is source of truth; numeric money handling; thêm unit + HTTP test + E2E theo rủi ro.

#### PAY-02 — `GET /api/wallet/me/transactions` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Trả giao dịch thuộc user; không tiết lộ provider credentials.
- [ ] **Đúng quyền:** learner/tutor.
- [ ] **Input:** page/date/status.
- [ ] **Output:** 200 paginated immutable ledger.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** scope + ledger reconciliation; thêm unit + HTTP test + E2E theo rủi ro.

#### PAY-03 — `POST /api/payments/intents` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Backend tính lại amount theo authoritative state; không tin amount browser.
- [ ] **Đúng quyền:** learner + CSRF.
- [ ] **Input:** requestId, amount, currency, idempotency key.
- [ ] **Output:** 201 payment intent client-safe fields.
- [ ] **Lỗi:** 400/403/409/429.
- [ ] **Chứng minh:** payment provider secret backend only; idempotency required; thêm unit + HTTP test + E2E theo rủi ro.

#### PAY-04 — `POST /api/payments/webhooks/provider` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Verify chữ ký raw body, event dedupe, atomic ledger update; không sử dụng public CSRF thông thường.
- [ ] **Đúng quyền:** provider signed request (không phải user AuthGuard).
- [ ] **Input:** raw payload + signature.
- [ ] **Output:** 2xx acknowledgement theo contract provider.
- [ ] **Lỗi:** 400/401/409/5xx.
- [ ] **Chứng minh:** design specific exemption for global guards with strict signature verification, replay protection; thêm unit + HTTP test + E2E theo rủi ro.

### 4.7 Chat, hỗ trợ, thông báo

#### MSG-01 — `GET /api/conversations` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Không lộ chat tài khoản khác; appeal-only session theo policy.
- [ ] **Đúng quyền:** learner/tutor/admin support theo quyền.
- [ ] **Input:** page.
- [ ] **Output:** 200 owned participant conversations.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** participant scope, pagination; thêm unit + HTTP test + E2E theo rủi ro.

#### MSG-02 — `GET /api/conversations/:id/messages` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Kiểm quyền tham gia trước khi đọc tin nhắn.
- [ ] **Đúng quyền:** conversation participant.
- [ ] **Input:** cursor, limit.
- [ ] **Output:** 200 chronological messages.
- [ ] **Lỗi:** 403/404.
- [ ] **Chứng minh:** IDOR, pagination; thêm unit + HTTP test + E2E theo rủi ro.

#### MSG-03 — `POST /api/conversations/:id/messages` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Validate kích thước, sanitize/anti-spam; realtime là giai đoạn riêng.
- [ ] **Đúng quyền:** conversation participant + CSRF.
- [ ] **Input:** text, attachments refs.
- [ ] **Output:** 201 created message.
- [ ] **Lỗi:** 400/403/404/429.
- [ ] **Chứng minh:** attachment ownership and rate limit; thêm unit + HTTP test + E2E theo rủi ro.

#### NTF-01 — `GET /api/notifications` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Thông báo cá nhân từ sự kiện nghiệp vụ.
- [ ] **Đúng quyền:** authenticated.
- [ ] **Input:** status/page.
- [ ] **Output:** 200 owned notifications.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** no cross-user leak; thêm unit + HTTP test + E2E theo rủi ro.

#### NTF-02 — `PATCH /api/notifications/:id/read` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Mark read idempotent chỉ thông báo của user.
- [ ] **Đúng quyền:** owner + CSRF.
- [ ] **Input:** notificationId.
- [ ] **Output:** 200/204.
- [ ] **Lỗi:** 403/404.
- [ ] **Chứng minh:** race/idempotency; thêm unit + HTTP test + E2E theo rủi ro.

### 4.8 Admin & moderation

#### ADM-01 — `GET /api/admin/users` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Tra cứu account với PII tối thiểu; log truy cập nếu cần.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** role/status/search/page.
- [ ] **Output:** 200 paginated users.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** admin guard plus granular permissions; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-02 — `PATCH /api/admin/users/:id/status` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Suspend/enable đúng transition; ghi audit, không cho self-escalation.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** status, reason, optional review ID.
- [ ] **Output:** 200 updated account status.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** admin privilege review, protect last admin; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-03 — `GET /api/admin/tutors/pending` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Trả hồ sơ chờ duyệt với PII theo quyền.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** status/page.
- [ ] **Output:** 200 tutor verification queue.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** reviewer evidence access; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-04 — `POST /api/admin/tutors/:id/approve` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Approve tutor only after verifying submitted evidence; audit reviewer.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** reason/decision, expectedVersion.
- [ ] **Output:** 200 updated approval status.
- [ ] **Lỗi:** 403/404/409.
- [ ] **Chứng minh:** no trust in client-supplied approval; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-05 — `GET /api/admin/reviews` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Trả review cần xử lý và link tới lesson/reporter được phép.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** moderationStatus/page.
- [ ] **Output:** 200 moderation queue.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** restrict PII; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-06 — `PATCH /api/admin/reviews/:id/moderation` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Approve/hide review, audit trail, không xóa bằng chứng gốc.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** action, reason.
- [ ] **Output:** 200 updated moderation status.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** consistent statuses; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-07 — `GET /api/admin/issues` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Điều tra sự cố, request/lesson liên quan nếu quyền hợp lệ.
- [ ] **Đúng quyền:** admin.
- [ ] **Input:** status/type/page.
- [ ] **Output:** 200 issue list.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** PII redaction; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-08 — `POST /api/appeals` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Chống duplicate pending, validate ownership và evidence.
- [ ] **Đúng quyền:** learner/tutor (policy for suspended users needed) + CSRF.
- [ ] **Input:** issueId, reason, evidenceRefs.
- [ ] **Output:** 201 pending appeal.
- [ ] **Lỗi:** 400/403/409.
- [ ] **Chứng minh:** upload malware/size policy; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-09 — `POST /api/admin/appeals/:id/decision` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Không giải ngân/hoàn tiền trừ khi chọn hành động hợp lệ theo ledger.
- [ ] **Đúng quyền:** admin + CSRF.
- [ ] **Input:** accept/reject, reason, proposed actions.
- [ ] **Output:** 200 reviewed appeal and audit.
- [ ] **Lỗi:** 400/403/404/409.
- [ ] **Chứng minh:** transaction, idempotent actions, dual control where appropriate; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-10 — `GET /api/admin/finance/ledger` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Đối soát payment/escrow, không dùng dữ liệu demo làm sổ cái.
- [ ] **Đúng quyền:** admin finance permission.
- [ ] **Input:** filters/page.
- [ ] **Output:** 200 read-only ledger report.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** no balance mutation via GET; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-11 — `GET /api/admin/audit-logs` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Truy vết hành động quyền cao; ẩn PII không cần thiết.
- [ ] **Đúng quyền:** admin audit permission.
- [ ] **Input:** actor/time/action/page.
- [ ] **Output:** 200 immutable audit entries.
- [ ] **Lỗi:** 401/403.
- [ ] **Chứng minh:** tamper resistance, retention; thêm unit + HTTP test + E2E theo rủi ro.

#### ADM-12 — `PATCH /api/admin/settings` **(đề xuất; chưa tồn tại)**
- [ ] **Chốt hợp đồng:** Không cấu hình secrets/key qua API này; audit mọi thay đổi.
- [ ] **Đúng quyền:** admin privileged + CSRF.
- [ ] **Input:** allowlisted settings + expectedVersion.
- [ ] **Output:** 200 configuration version.
- [ ] **Lỗi:** 400/403/409.
- [ ] **Chứng minh:** rollback and validate against schema; thêm unit + HTTP test + E2E theo rủi ro.

## 5. Rủi ro/việc bắt buộc rà soát trước khi công bố Auth hoàn tất

- [ ] **P0 — JWT signing mode:** `SupabaseJwtVerifier` chỉ chấp nhận JWT ký bất đối xứng `ES256/RS256` qua JWKS. Xác nhận Supabase project thực tế không phát HS256 token; E2E live login cần PASS.
- [ ] **P0 — Signup / account provisioning:** Backend chưa có API register và đồng bộ Supabase `auth.users` ↔ `public.users`. Frontend demo đăng ký không phải đăng ký backend.
- [ ] **P0 — Role & object-level authorization:** Controller hiện chưa gắn `@Roles()` theo nghiệp vụ; khi thêm business APIs bắt buộc kiểm role và record ownership ở service/DB.
- [ ] **P0 — CSRF lifecycle và concurrency:** `GET /csrf` có thể thay nonce cookie của tab khác; refresh/logout yêu cầu anonymous token và có thể race khi refresh đồng thời. Cần thiết kế và test nhiều tab.
- [ ] **P0 — Prod deploy hardening:** TLS thật, reverse proxy same-origin, `Secure` cookies, kiểm cấu hình `NODE_ENV` và `APP_ORIGIN`, không lộ secrets. Kiểm chính sách proxy IP cho throttling.
- [ ] **P1 — Public Catalog/Health policy:** Global Auth Guard hiện khiến catalog, health, root private. Chỉ đánh dấu `@Public()` với endpoint được duyệt; `/health/db` có thể giữ internal.
- [ ] **P1 — Throttling phân tán:** `@nestjs/throttler` memory storage mặc định giới hạn theo tiến trình/IP; multi-instance cần shared storage phù hợp.
- [ ] **P1 — Refresh revocation thực tế:** Kiểm Supabase refresh rotation/reuse, revocation sau logout; access JWT cũ có thể còn valid đến exp.
- [ ] **P1 — E2E auth/DB thật:** Mock HTTP tests không chứng minh external Supabase JWKS, DB RLS/ownership hoặc cookie behavior trên production domain.
- [ ] **P1 — Env/template:** Cập nhật `.env.example` mô tả `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `CSRF_HMAC_KEY`, `APP_ORIGIN` (không điền secret thật).
- [ ] **P1 — Auth errors & security observability:** Chuẩn hóa 400/401/403/429/503, no sensitive logs, alert brute force, audit privileged changes.
- [ ] **P2 — MFA / OAuth / recovery:** Bổ sung theo scope sản phẩm; không giả định mock OTP hoặc mock social là cơ chế an toàn.

## 6. Quy trình kiểm thử & bằng chứng

### 6.1 Local source, build, lint, unit/HTTP mock

```powershell
cd D:\IE106_tutor_near_me\apps\api
npm run build
npm run lint
npm test
npm test -- test/auth-http.security.spec.ts test/auth-rate-limit.spec.ts
```

- [ ] Lưu ngày chạy, Git commit SHA, OS/Node, log build/lint/tests; không commit secrets hoặc access/refresh tokens.
- [ ] Đối chiếu 8 HTTP security tests (mock external services) và 1 throttling test với bản code vừa sửa.
- [ ] Kiểm thử thêm GET CSRF session, trạng thái tài khoản bị suspended, CSRF token giữa hai session, refresh race.

### 6.2 Staging / E2E (tài khoản và dữ liệu kiểm thử, không dùng user thật)

- [ ] Đăng nhập user Supabase test ↔ mapping public.users active ↔ cookie đúng domain/path.
- [ ] Login invalid password, unknown user, disabled/suspended, unknown business role.
- [ ] JWT giả/sai signature/sai aud/iss/kid/hết hạn; JWKS rotation và network timeout.
- [ ] POST không Origin, Origin lạ, cross-site, CSRF thiếu/sai/session khác.
- [ ] Refresh token rotation, expired access, concurrent refresh 2 tabs, logout revoke.
- [ ] Rate limit 5/min login, reset window, correct client IP qua trusted proxy.
- [ ] Không lộ JWT/refresh token trong JSON, logs, URL, localStorage.
- [ ] RBAC Learner/Tutor/Admin và IDOR các tài nguyên cần quyền owner (khi có API nghiệp vụ).
- [ ] CORS dev chỉ đúng frontend origin; prod same-origin HTTPS, Cookie Secure/HSTS.

### 6.3 Bảng ghi nhận lần review

| Ngày | Nhóm API | Commit | Build | Unit/HTTP | Live E2E | Người review | Kết luận/vấn đề |
|---|---|---|---|---|---|---|---|
| _YYYY-MM-DD_ | _AUTH / CAT / SYS_ | _SHA_ | _PASS/FAIL_ | _PASS/FAIL_ | _PASS/FAIL/NA_ | _Tên_ | _Link log/issue_ |

## 7. Theo dõi tiến độ theo batch

- [x] Tạo Global JWT AuthGuard / JWKS verifier / cookie config / RolesGuard
- [x] Tạo CSRF Service + Guard, HMAC và các unit test
- [x] Tạo Auth Controller cho 6 endpoint nêu ở mục 1
- [x] Rate Limiting bằng `@nestjs/throttler` và mock HTTP tests
- [ ] Fix lint warnings đã bàn giao; lưu log lint cuối cùng
- [ ] Xác minh JWT/JWKS với Supabase project thật
- [ ] Xác minh login/refresh/logout E2E trên staging + cookie browser
- [ ] Hoàn thiện Signup + password recovery + session lifecycle nhiều tab
- [ ] Chốt public/private Catalog & Health
- [ ] Thiết kế CRUD và nghiệp vụ V3 theo từng bounded context
- [ ] Tích hợp frontend React khi UI tương đối ổn định
- [ ] Rà soát bảo mật & triển khai production

---

**Cách cập nhật:** `✅ Route đã implement` chỉ phản ánh code trong Controller tại snapshot. Muốn chuyển API sang **DONE**, đánh dấu thêm các checklist triển khai/bảo mật/kiểm thử ở từng mục và ghi link commit/test logs. API ở mục 4 chưa được duyệt nên không tự tạo migration/endpoint dựa trên bảng kế hoạch này.
