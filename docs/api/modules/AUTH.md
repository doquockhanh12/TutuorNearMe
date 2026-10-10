# Auth — API specification

> Ưu tiên: **P0** · Trạng thái: **Thiết kế và theo dõi** · Xem [quy tắc đã chốt](../USER_APPROVED_RULES.md).

Login/refresh/logout hiện có; account registration/recovery là backlog. Phụ huynh và người học cùng role `learner`, không tạo role `parent`. Gia sư chỉ chuyển sang khả dụng sau quy trình CCCD và chính sách duyệt hồ sơ.

> **Đọc đúng trạng thái:** “Có source” ≠ “đã kiểm thử live” ≠ “production ready”. Contract của API **đề xuất** cần review DTO/DB/test trước khi giao agent code.

## Danh sách endpoint

| ID | Method và route | Hiện trạng |
|---|---|---|
| [AUTH-01](#auth-01) | `GET /api/auth/csrf` | Có trong source |
| [AUTH-02](#auth-02) | `GET /api/auth/csrf/session` | Có trong source |
| [AUTH-03](#auth-03) | `POST /api/auth/login` | Có trong source |
| [AUTH-04](#auth-04) | `POST /api/auth/refresh` | Có trong source |
| [AUTH-05](#auth-05) | `POST /api/auth/logout` | Có trong source |
| [AUTH-06](#auth-06) | `GET /api/auth/me` | Có trong source |
| [ID-01](#id-01) | `POST /api/auth/register/learner` | Đề xuất |
| [ID-02](#id-02) | `POST /api/auth/register/tutor` | Đề xuất |
| [ID-03](#id-03) | `POST /api/auth/password/forgot` | Đề xuất |
| [ID-04](#id-04) | `POST /api/auth/password/reset` | Đề xuất |
| [ID-05](#id-05) | `POST /api/auth/email/verify` | Đề xuất |
| [ID-06](#id-06) | `POST /api/auth/password/change` | Đề xuất |
| [ID-07](#id-07) | `POST /api/auth/account/deactivate` | Đề xuất |

## Chi tiết từng API

<a id="auth-01"></a>
### AUTH-01 — `GET /api/auth/csrf`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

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

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="auth-02"></a>
### AUTH-02 — `GET /api/auth/csrf/session`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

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

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="auth-03"></a>
### AUTH-03 — `POST /api/auth/login`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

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

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="auth-04"></a>
### AUTH-04 — `POST /api/auth/refresh`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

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

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="auth-05"></a>
### AUTH-05 — `POST /api/auth/logout`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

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

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="auth-06"></a>
### AUTH-06 — `GET /api/auth/me`
**Trạng thái:** `IMPLEMENTED_IN_SOURCE` (chưa mặc định DONE)
**Trách nhiệm:** Route có trong NestJS; kiểm thử live/behavior cần lưu log.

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

**Gate còn phải kiểm chứng:**
- [ ] Live integration với DB/Supabase và browser khi liên quan.
- [ ] Test lỗi mạng, sai quyền, timeout, rate limiting, logging không lộ dữ liệu.
- [ ] Người review ký duyệt contract hiện hành với log và commit.

---

<a id="id-01"></a>
### ID-01 — `POST /api/auth/register/learner`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Tạo Supabase Auth identity + mapping `public.users` learner; không nhận role admin từ client.
- [ ] **Đúng quyền:** Public + anonymous CSRF.
- [ ] **Input:** email, password, tên hiển thị, thông tin tài khoản tối thiểu; **không** nhận trường role phân biệt phụ huynh/người học.
- [ ] **Output:** 201/202 trạng thái cần xác minh; không trả JWT trước khi xác minh.
- [ ] **Lỗi:** 400 validation; 409 duplicate (nếu thống nhất); 429.
- [ ] **Chứng minh:** thống nhất giao dịch 2 hệ thống, email confirmation, tránh user orphan; thêm unit + HTTP test + E2E theo rủi ro.

**Quy tắc đã chốt:** chỉ `learner`; giao diện có thể gọi “Người học” hoặc “Phụ huynh”, nhưng dùng cùng account, role, quyền và request ownership. Không `parent_id`, không dependent CRUD.
- [ ] Quy định khi Supabase tạo user thành công nhưng insert `public.users` thất bại: retry idempotent + compensation hoặc job reconciliation.
- [ ] Kiểm tra Supabase email confirmation, không đánh dấu xác minh khi chưa có bằng chứng.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="id-02"></a>
### ID-02 — `POST /api/auth/register/tutor`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Khởi tạo tài khoản gia sư ở trạng thái chưa đủ điều kiện hoạt động; phải hoàn tất xác minh CCCD trong onboarding, role cấp server-side; xác minh danh tính khác duyệt hồ sơ chuyên môn.
- [ ] **Đúng quyền:** Public + anonymous CSRF.
- [ ] **Input:** email, password, thông tin đăng ký tối thiểu; CCCD gửi qua luồng `KYC-*` an toàn riêng, không nhét ảnh vào JSON register.
- [ ] **Output:** 201/202 + hồ sơ ở trạng thái chờ kiểm duyệt (cần quyết định).
- [ ] **Lỗi:** 400/409/429.
- [ ] **Chứng minh:** chặn user tự set role/approval, tài liệu identity; thêm unit + HTTP test + E2E theo rủi ro.

**Quy tắc đã chốt:** ngay khi bấm tạo tài khoản gia sư, bắt buộc đi qua `KYC-01` → `KYC-07` (nếu cần review). Không bypass bằng login lại hoặc gọi API trực tiếp.
- [ ] Account được tạo với trạng thái onboarding phù hợp; `verified` CCCD và `approved` hồ sơ gia sư là hai điều kiện tách biệt.
- [ ] Khi OCR chưa đọc đủ, trường không có bằng chứng để trống và cho nhập thủ công theo quy tắc xác thực; không tự gán verified.
- [ ] Định nghĩa recover khi upload thất bại, kết nối đứt, đăng ký bỏ dở hoặc đăng ký lại.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="id-03"></a>
### ID-03 — `POST /api/auth/password/forgot`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Yêu cầu Supabase gửi link reset; không tiết lộ email tồn tại.
- [ ] **Đúng quyền:** Public + anonymous CSRF.
- [ ] **Input:** email.
- [ ] **Output:** 202 generic message.
- [ ] **Lỗi:** 400/429/503.
- [ ] **Chứng minh:** anti-enumeration, rate limit email+IP; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="id-04"></a>
### ID-04 — `POST /api/auth/password/reset`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Hoàn tất reset sau khi xác minh one-time recovery token; invalidates sessions nếu policy yêu cầu.
- [ ] **Đúng quyền:** Public/one-time reset capability + CSRF policy riêng.
- [ ] **Input:** recovery code/token theo link + new password.
- [ ] **Output:** 200/204.
- [ ] **Lỗi:** 400/401/429.
- [ ] **Chứng minh:** chốt redirect allowlist và chống token leak; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="id-05"></a>
### ID-05 — `POST /api/auth/email/verify`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Hoàn tất xác minh email; không tự nâng role.
- [ ] **Đúng quyền:** Người giữ verification token.
- [ ] **Input:** verification token/code.
- [ ] **Output:** 200/204 + status verified.
- [ ] **Lỗi:** 400/401/429.
- [ ] **Chứng minh:** one-time token, replay prevention; thêm unit + HTTP test + E2E theo rủi ro.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="id-06"></a>
### ID-06 — `POST /api/auth/password/change`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Đổi mật khẩu khi đã đăng nhập.
- [ ] **Đúng quyền:** Authenticated + CSRF.
- [ ] **Input:** currentPassword, newPassword; rules from Supabase/Auth policy.
- [ ] **Output:** 204 hoặc trạng thái cập nhật phiên.
- [ ] **DB mapping:** `auth.users qua Supabase Auth; public.users chỉ nếu metadata cần sync`.
- [ ] **Bảo mật / edge cases:** 401/400/429; yêu cầu re-auth nếu rủi ro cao.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---

<a id="id-07"></a>
### ID-07 — `POST /api/auth/account/deactivate`
**Trạng thái:** `PROPOSED` (chưa tồn tại trong Controller)
**Trách nhiệm:** Thiết kế gợi ý cần được duyệt trước khi triển khai.

- [ ] **Chốt hợp đồng:** Ngừng hoạt động tài khoản theo yêu cầu.
- [ ] **Đúng quyền:** Owner + CSRF + re-auth.
- [ ] **Input:** confirmAction; reason tùy chọn.
- [ ] **Output:** 202 accepted + trạng thái hạn chế.
- [ ] **DB mapping:** `public.users, account_restrictions, Supabase session revocation`.
- [ ] **Bảo mật / edge cases:** Yêu cầu xử lý dữ liệu và chính sách khôi phục, không xóa trực tiếp record ledger.
- [ ] **Kiểm thử:** happy path, input invalid, role sai, record của user khác, retry/race và chính sách dữ liệu.

**Acceptance gate trước khi đổi sang DONE:**
- [ ] Chốt DTO field/kiểu/nullable/range, query/filter/page và ví dụ JSON request/response.
- [ ] Chốt HTTP status và machine-readable error code cho từng case (không chỉ số 400/403/409).
- [ ] Xác định actor, tenant/object ownership, giá trị derived server-side; kiểm tra role khác, account khác.
- [ ] Mapping Prisma V3/constraints, transaction/locking/idempotency và audit nếu có mutation.
- [ ] Unit + HTTP + DB integration tests PASS, bằng chứng commit/log và review.

---
