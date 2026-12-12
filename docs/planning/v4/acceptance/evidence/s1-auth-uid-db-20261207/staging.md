# Migration Auth theo UID trên Supabase staging

Ngày 07/12/2026. Dự án `gxplhjprdiomwdrmjwge`. Kết nối MCP Supabase dùng OAuth và giới hạn ở dự án staging. PostgreSQL xác nhận vai trò chạy là `postgres`.

## Kiểm tra phạm vi và chạy thử

- Trước cập nhật có 16 role account, 16 grant và 1 UID Learner/Tutor có nhiều bản ghi băm khác nhau. Không có bảng mật khẩu theo UID. Các bảng và hàm nền cần thiết đã hiện diện.
- Đã chạy thử cả bốn migration cùng script dọn mật khẩu trong một giao dịch. Mọi kiểm tra trong giao dịch đạt. Truy vấn sau rollback xác nhận chưa có bảng mật khẩu theo UID và chưa ghi bốn phiên bản vào lịch sử migration.

## Áp dụng và kiểm chứng

Giao dịch đã commit cả bốn migration và bước dọn đúng 1 UID. Giao dịch kiểm tra trường `auth.users.encrypted_password` của UID này đã rỗng, phiên gắn với UID đã bị thu hồi, và UID không được cấp credential thay thế tự động. Giao dịch giữ số tài khoản theo vai trò và số grant như trước.

| Phiên bản | Migration | SHA-256 khớp tệp SQL sau chuẩn hóa xuống dòng |
| --- | --- | --- |
| `20261129133000` | `auth_v5_role_activation` | `8c46a8ce482ced463a19e8013fe4c9bed6693404b88aac5f9a5ed553b2a1c158` |
| `20261129136000` | `auth_v5_same_uid_identity_reuse` | `7d8107b6cc9bc4661c0180ba21fb1d33260aec71f95d8d9f10bcf51ea4ce2607` |
| `20261207090000` | `auth_web_uid_selection` | `95fe779107f6380468accac4e7c081f5cb2d43219e70799563fa51f101022b1e` |
| `20261207100000` | `auth_uid_password_storage` | `d36c710e651cffd905732b76f6606efcc30d87c243b416c2bb91861783d23552` |

Truy vấn độc lập sau commit xác nhận 16 role account, 16 grant, 9 credential theo UID và 0 bản ghi mật khẩu Learner/Tutor còn nằm ở bảng theo vai trò. Bảng mật khẩu dùng khóa chính `auth_user_id`, bật và cưỡng chế RLS. `anon`, `authenticated` và `tnm_backend` đều thiếu quyền đọc trực tiếp. Các bảng kích hoạt vai trò và tái sử dụng eKYC đã hiện diện.

Tracker V4.2 xác minh 10 tệp baseline, 18 tệp trong khóa SDD và S0 đạt 37/37. Đợt này kiểm chứng thay đổi database staging. S1 vẫn chưa nghiệm thu toàn lát.
