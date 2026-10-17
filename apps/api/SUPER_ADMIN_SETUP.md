# Super Admin – TutorNearMe

## Quyền và API

Super Admin là vai trò `super_admin`, KHÔNG được kế thừa vai trò `admin`.
Trang quản lý ở `/super-admin` (API mode).
Các endpoint yêu cầu phiên đăng nhập hợp lệ và `@Roles('super_admin')`:

| Method | Endpoint | Mô tả |
| --- | --- | --- |
| GET | /api/super-admin/admins | Danh sách Admin có tìm kiếm, lọc trạng thái, phân trang |
| POST | /api/super-admin/admins | Đăng ký tài khoản Admin trực tiếp bằng tên, email và mật khẩu ban đầu |
| PATCH | /api/super-admin/admins/:id/lock | Chuyển Admin `active -> suspended` |
| PATCH | /api/super-admin/admins/:id/unlock | Chuyển Admin `suspended -> active` |

Tài khoản Admin mới được tạo từ form Super Admin bằng Supabase Auth Admin API và được gán vai trò Admin trong bảng ứng dụng. Không có API công khai cho phép tự đăng ký Admin hoặc Super Admin.
Không được xóa cứng Admin, thay đổi role, hay cấp quyền Super Admin qua giao diện.

## 1. Database migration

File: `sql/super-admin-setup.sql`. Chạy dưới vai trò database operator sau khi review.
Đã áp dụng migration `super_admin_management_v1`, sau đó `super_admin_direct_registration_v1` cho Supabase Staging và production.

Migration:
- Cho phép `super_admin` trong `public.users.role` (tối đa 1 tài khoản Super Admin).
- Tạo các hàm quyền hạn hẹp trong schema **không công khai** `tnm_private`, gồm `super_admin_create_registered` và `super_admin_set_status`.
- Chỉ cấp `EXECUTE` các hàm này cho `tnm_backend`, KHÔNG cấp UPDATE tổng quát trên `public.users`. Quyền thực thi luồng mời cũ đã bị thu hồi.
- Ghi Audit Log trong cùng transaction với cập nhật hoặc tạo Admin.

## 2. Khởi tạo một tài khoản Super Admin gốc

**Không lưu email hoặc mật khẩu gốc vào git**. Chạy một lần, từ máy vận hành đáng tin cậy.

Tệp: `bootstrap-super-admin.mjs`.

Biến môi trường bắt buộc (đưa qua secret manager hoặc session riêng):
- `SUPABASE_URL`: Supabase API base URL theo dự án đích.
- `SUPABASE_SERVICE_ROLE_KEY`: khóa Auth Admin, chỉ tồn tại ở máy chủ.
- `BOOTSTRAP_DATABASE_URL`: PostgreSQL operator có quyền chèn `public.users`, không phải `tnm_backend`.
- `SUPER_ADMIN_EMAIL`: email của chủ tài khoản Super Admin.
- `SUPER_ADMIN_PASSWORD`: mật khẩu tạm ban đầu, không ghi trong script.
- `SUPER_ADMIN_NAME`: tùy chọn, tên hiển thị.

Chạy từ `apps/api`:

```bash
node bootstrap-super-admin.mjs
```

Script:
1. Từ chối nếu đã có tài khoản `role='super_admin'`.
2. Tạo người dùng qua **Supabase Auth Admin API**, để Supabase tự hash mật khẩu.
3. Trong transaction, tạo `public.users` với role `super_admin` và ghi Audit Log.
4. Không in hoặc lưu mật khẩu.

**Cảnh báo:** Supabase Auth và PostgreSQL không nằm trong cùng transaction. Nếu tạo Auth thành công nhưng ghi bảng `public.users` thất bại, phải đối chiếu và khôi phục thủ công trước khi chạy lại. Không tự động tạo trùng người dùng.

Sau lần khởi tạo, xóa biến mật khẩu khỏi shell/secret manager tạm, đổi mật khẩu nếu từng chia sẻ qua hội thoại, và bật MFA cho tài khoản đặc quyền.

## 3. Đăng ký Admin mới từ giao diện

Đường dẫn `/super-admin` hiển thị form gồm họ tên, email, mật khẩu ban đầu và xác nhận mật khẩu. Frontend chỉ gửi tên, email và mật khẩu (không gửi lại mật khẩu xác nhận).

Backend cần `SUPABASE_SERVICE_ROLE_KEY` trong secret store, tuyệt đối không đặt trong `VITE_*`, mã nguồn frontend hoặc localStorage. `POST /api/super-admin/admins` dùng Auth Admin API `POST /auth/v1/admin/users` với `email_confirm: true` rồi ghi `public.users` và Audit Log qua hàm `tnm_private.super_admin_create_registered`.

Mật khẩu phải có 12–128 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt. Không ghi mật khẩu vào `public.users`, Audit Log hoặc response. Email được đánh dấu xác thực bởi Super Admin khi tạo; cần bảo đảm địa chỉ email và người nhận thực sự được kiểm tra nội bộ. Người nhận tài khoản phải đổi mật khẩu ban đầu và bật MFA.

Supabase Auth và database ứng dụng không thể commit nguyên tử. Nếu tạo Auth thành công nhưng DB ghi thất bại, Backend trả 503 và yêu cầu đối soát thủ công trước khi thực hiện lại. Không tự động xóa Auth user sau lỗi kết nối không rõ kết quả.

Hệ thống Auth thường của TutorNearMe dùng cookie HttpOnly, CSRF và kiểm tra role/status từ DB. Tài khoản Admin bị khóa không thể thực hiện các request đăng nhập/ủy quyền tiếp theo, kể cả JWT cũ còn hạn.

## 4. Kiểm thử trước khi đưa vào vận hành

- Super Admin chỉ truy cập trang/API Super Admin và các endpoint xác thực cần thiết.
- Admin thường, Tutor và Learner nhận 403 ở API Super Admin.
- Admin bị khóa không tiếp tục dùng API sau transaction commit.
- API list chỉ trả role Admin với phân trang `limit <= 50`.
- Thao tác sai trạng thái, không đúng người dùng và lý do không đủ dài bị từ chối.
- Audit Log phải rollback đồng thời khi cập nhật thất bại.
- Đăng ký tạo tài khoản trực tiếp, không phụ thuộc SMTP cho thao tác tạo; phải kiểm thử đăng nhập và thay đổi mật khẩu sau đó.

**Giới hạn hiện tại:** MFA bắt buộc và quy trình khôi phục nếu mất tài khoản Super Admin là hai bước vận hành cần cấu hình và kiểm thử riêng; chúng chưa được triển khai như một luồng UI trong dự án.