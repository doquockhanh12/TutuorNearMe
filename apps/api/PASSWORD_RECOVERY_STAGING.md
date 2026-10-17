# Password recovery on Staging (TutorNearMe)

The backend already provides:

- `POST /api/auth/password/forgot` with `{"email":"..."}` (202, generic response).
- `POST /api/auth/password/reset` with `{"tokenHash":"...","newPassword":"..."}` (204 on success).
- `POST /api/auth/password/change` with current/new password for signed-in users (204 on success).

The web UI exposes `/reset-password` and supports both one-time token hashes and Supabase's default recovery-session fragment. For the latter it sends `recoveryAccessToken` to the same reset endpoint. The backend verifies its JWT signature, requires the provider-signed `amr` recovery method, checks the active session/account, and revokes the temporary session. An ordinary login token cannot authorize this reset.

## Required Staging configuration

1. In `apps/api/.env` (not committed), configure:
   `FRONTEND_URL=http://127.0.0.1:5173`
   `AUTH_RECOVERY_REDIRECT_URL=http://127.0.0.1:5173/reset-password`
2. In Supabase Staging (`axluynjbepziayabjlnv`), Authentication → URL Configuration:
   add `http://127.0.0.1:5173/reset-password` to the allowed Redirect URLs.
3. The default Supabase Reset Password email is supported. Alternatively, configure a direct one-time token-hash link:
   ```html
   <a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=recovery">Đặt lại mật khẩu</a>
   ```
   Keep the rest of the email template and security notices. This custom link reaches the frontend directly instead of using `{{ .ConfirmationURL }}`, which redirects with access/refresh tokens in a URL fragment.
4. Restart the NestJS process after env changes. Request a **new** password-recovery email; old links retain their old format.

## Manual smoke test (without Docker)

- On `http://127.0.0.1:5173/login`, enter a Staging account email and select “Quên mật khẩu?”.
- Open the **new** Staging recovery email. It must reach `http://127.0.0.1:5173/reset-password`, with either `?token_hash=...` or the default recovery fragment. A redirect to `localhost:3000` indicates an incorrect Auth allow list/site URL.
- The reset page should immediately remove the token from the browser address bar. Enter a new, distinct password (12–128 characters), confirm, submit.
- On success, return to `/login` and sign in using the new password.
- Verify expired/reused links fail; never share recovery URLs or screenshots containing tokens.

## Security boundaries

- Never use `SUPABASE_SERVICE_ROLE_KEY` in the browser.
- The reset API validates the one-time recovery token with Supabase, checks the authenticated identity, and revokes its temporary session.
- No unauthenticated password reset by email or by a generic login JWT is exposed.
- This setup is **Staging-only**. Production must use its own HTTPS frontend URL, template configuration, and allow list.

## Rà soát ngày 17/10/2026 — chỉ đọc Staging, không chạy ứng dụng/test

Đã sửa source; chưa xác minh chạy thành công. Không chạy Docker, server, build,
lint, unit/integration/E2E; không sửa `.env`, database, grants, RLS hoặc SMTP.

### Bằng chứng và giới hạn

- Log Auth Staging trong 08:15–08:50 UTC (15:15–15:50 UTC+7) có recover 200,
  verify 200, password grant 200 và logout 204; không có `/user` trong tập log đó.
  Không suy ra mật khẩu đã được đổi chỉ từ verify/logout.
- Source cũ giới hạn tất cả fetch ở 8 giây, ngắn hơn hai yêu cầu recover khoảng
  10 giây được báo cáo. Riêng recover nay dùng 30 giây; login/refresh/verify/logout
  và cập nhật mật khẩu vẫn dùng 8 giây. Không tự retry request nào.
- Kết nối chỉ đọc bằng DATABASE_URL Staging hiện có thất bại ngay ở kết nối,
  SQLSTATE `XX000`: `(EAUTHQUERY) unsupported or invalid secret format`.
  Vì vậy chưa tới `auth02_session_lookup`, registry hoặc account lookup. Đây là
  bằng chứng lỗi kết nối hiện tại, không phải bản replay các HTTP request cũ.
- Catalog Staging xác nhận `tnm_backend` có LOGIN/CONNECT, EXECUTE lookup và
  SELECT các cột account/registry cần thiết. Role không hết hạn; generation có
  một dòng; không thấy binding thiếu barrier hoặc thiếu public user. Metadata này
  không chứng minh transaction ghi revocation chạy được bằng role runtime.
- MCP từ chối SET ROLE: `42501 permission denied to set role "tnm_backend"`.
  Không đổi quyền để vượt qua. Kết nối trực tiếp role runtime bị lỗi pooler trên,
  nên chưa kiểm chứng được RLS/ghi/locking/rollback thực tế.

### Contract lỗi và logging

Envelope giữ `statusCode/error/code/message/requestId`. Lỗi reset/change có thể
thêm `passwordUpdate` = `not_started | rejected | confirmed | unknown` và
`sessionCleanup` = `{local: confirmed|not_enabled|not_confirmed,
upstream: confirmed|not_confirmed}`. `operationErrorCode` giữ phân loại lỗi gốc
khi cleanup cũng thất bại. Chỉ trả 204 khi cập nhật thành công và cleanup đủ điều
kiện đã xác nhận; không đổi lỗi không chắc chắn thành thành công.

- `AUTH_RECOVERY_OUTCOME_UNKNOWN`: gửi email timeout, email vẫn có thể được gửi;
  kiểm tra hộp thư/thư rác, đợi trước khi yêu cầu lại.
- `AUTH_RECOVERY_AUTH_UNAVAILABLE`: lỗi kết nối Auth; không khẳng định email chưa gửi.
- `AUTH_RECOVERY_DELIVERY_UNAVAILABLE`: Auth trả lỗi gửi email; phải xem Auth/SMTP
  logs để kết luận SMTP hay lỗi upstream khác, không tự suy đoán từ HTTP 500.
- `AUTH_SESSION_VALIDATION_UNAVAILABLE`, `AUTH_REGISTRY_UNAVAILABLE`,
  `AUTH_ACCOUNT_LOOKUP_UNAVAILABLE`: phân biệt bước sau password grant.
- `AUTH_SESSION_CLEANUP_UNCONFIRMED`: không công bố thành công; frontend đọc
  `passwordUpdate` để hướng dẫn đúng. Unknown: thử đăng nhập mật khẩu mới trước
  khi xin link khác. Confirmed nhưng cleanup chưa đủ: liên hệ hỗ trợ.

Backend ghi requestId, stage, các mã lỗi/SQLSTATE và trạng thái đã whitelist;
không ghi raw exception, stack, SQL, email, mật khẩu hoặc token. Frontend không
render raw exception; không tự refresh/replay reset và khóa gửi lại token sau
một lần submit. Recovery 401 không đăng xuất một session khác đang mở.

### Cấu hình cần xử lý thủ công — chỉ project axluynjbepziayabjlnv

1. **Pooler/credential của tnm_backend (BLOCKED):** xác nhận username pooler đúng
   dạng `tnm_backend.axluynjbepziayabjlnv`, role LOGIN, hạn dùng và secret của role
   hợp lệ. Nếu cần đổi secret, quản trị viên phải thực hiện theo quy trình quản lý
   secret, đồng bộ DATABASE_URL và percent-encode password. Không dùng password
   của role postgres, service-role key, đổi role runtime hoặc cấp SELECT toàn bảng
   để chữa lỗi. Role hiện không hết hạn; hướng dẫn Supabase khuyên liên hệ hỗ trợ
   khi EAUTHQUERY vẫn xảy ra trong trường hợp này:
   https://supabase.com/docs/guides/troubleshooting/supavisor-connection-error-fatal-eauthquery-unsupported-or-invalid-secret-format-d23dd4
2. **Custom SMTP:** Supabase Auth → Email/SMTP settings: Sender email phải thuộc
   domain đã verified tại nhà cung cấp; Sender name là nhãn hiển thị. Host/port,
   username/password và TLS theo cấu hình nhà cung cấp. Lỗi Resend 550 domain
   chưa verified cần xác minh DNS/domain hoặc chọn Sender email ở domain đã được
   xác minh. Không hardcode sender/SMTP credentials trong source. Sau khi được
   phép kiểm tra, đối chiếu Auth delivery log và provider log cùng thời điểm; 200
   recover không chứng minh email đã đến inbox. Không tự sửa SMTP trong đợt này.
3. **Callback/Origin:** FRONTEND_URL và callback dùng đúng `http://127.0.0.1:5173`,
   allow list chính xác `/reset-password`. Browser gọi `/api` qua Vite proxy;
   không đổi sang gọi chéo nguồn localhost:3000. Proxy timeout triển khai phải
   lớn hơn 30 giây cộng chi phí xử lý để không cắt recover sớm.

### Test cases đã bổ sung/cập nhật, chưa thực thi

- Riêng recover chờ 30 giây; các grant vẫn 8 giây; timeout/network/delivery được
  phân biệt, mỗi lần thao tác chỉ gọi upstream một lần.
- Sai mật khẩu, email chưa confirmed và user không tồn tại cùng mã login chung;
  bốn app roles chỉ nhận cookie sau hai lần xác minh admission.
- DB fail trước update + local cleanup fail + upstream logout 204: giữ nguyên
  lỗi gốc, passwordUpdate=not_started, không gọi PUT user.
- Update thành công nhưng cleanup fail; update timeout; weak password; verify
  chưa rõ kết quả; default recovery JWT và hash một lần; ordinary login JWT bị từ chối.
- Không tạo cookie khi admission fail, clear cookie một phần, thử local denial
  nếu provider cleanup không xác nhận; không thay đổi refresh/logout-all barriers.
- Envelope/lỗi tiếng Việt, requestId, redaction; public reset 401 không xóa CSRF
  của session hiện có; không tự replay mutation.

**Chưa xác minh:** gửi Gmail thực, đổi mật khẩu thực, đăng nhập mật khẩu mới,
runtime Prisma với role tnm_backend, session cleanup transaction, concurrency,
refresh đa tab và browser cookie/CSRF. Chỉ chạy các bước này khi được cho phép;
không có PASS runtime hoặc tuyên bố production-ready trong đợt sửa source này.
