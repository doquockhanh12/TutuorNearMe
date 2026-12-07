# S1 desktop staging · Pha 1

Ứng viên nền `desktop-staging-a3fd017ef3d3c6447858` chạy Website API mode và Nest trên máy kiểm thử, kết nối Supabase staging `gxplhjprdiomwdrmjwge` bằng vai trò `tnm_backend`. Fixture là một UID tổng hợp có email và số điện thoại chính đã xác minh. Bài kiểm SMTP thay thế giao thư bằng liên kết do Supabase Auth staging phát hành cho fixture.

| Run | Kết quả nền |
| --- | --- |
| `s1-desktop-2026-12-07T110510989Z` | Form quên mật khẩu trả 202. Thao tác đổi mật khẩu bằng liên kết vừa phát hành nhận 401 `AUTH_RECOVERY_LINK_INVALID`. |
| `s1-desktop-2026-12-07T110655544Z` | Supabase xác minh cùng loại liên kết trả 200. JWT do đúng issuer staging ký ES256, AMR là `otp`. Phiên kiểm tra đã logout 204. |
| `s1-desktop-method-baseline` | 4/5 ca S1 METHOD đỏ ở bước dựng fixture vì SQL mới từ chối ghi mật khẩu theo vai trò. Fixture đã chuyển sang UID và ca đăng nhập chọn vai trò rõ ràng. Chạy lại 5/5 đạt trước khi sửa source. |
| `s1-desktop-recovery-red` | 2 ca đỏ có chủ đích, 26 ca đạt. Ca mới khóa xác minh liên kết trực tiếp và PKCE được Supabase đổi lấy phiên. Token tự gửi vẫn phải chứng minh AMR khôi phục. Cả hai ca đỏ vì gateway ép AMR khôi phục lên phản hồi vừa đổi từ Supabase. |
