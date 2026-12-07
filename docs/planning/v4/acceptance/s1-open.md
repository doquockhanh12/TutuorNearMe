# Quyết định OPEN của S1

## Mật khẩu cũ khi hợp nhất thông tin đăng nhập theo UID

**OPEN — Chờ quyết định về dữ liệu đã có.** API §4.15, Auth V5 §2.1 và Legacy `AUTH-10` / `AV-44` quy định một mật khẩu theo UID. Grant đăng nhập vẫn cấp riêng cho từng tài khoản Learner hoặc Tutor. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Đặc tả Auth V5](https://docs.google.com/document/d/1Vxa74mgNXzPyTBm1TXIqhF834UWwzEfkKKtCco66F2o/edit)

Baseline đang chọn tài khoản theo vai trò khi tìm đích khôi phục. SQL đổi và đặt lại mật khẩu cập nhật `password_record` và thu hồi phiên theo `account_id`. Test hiện hành còn kiểm tra mật khẩu vai trò còn lại tiếp tục hiệu lực. Với UID cũ đã dùng hai mật khẩu, đặc tả chưa nêu cách chọn hoặc đặt lại mật khẩu chung. [Luồng khôi phục](../../../../apps/api/src/auth/auth-flow.service.ts#L694) · [SQL đặt lại mật khẩu](../../../../supabase/migrations/20261112055342_auth_v5_runtime_identity_flows.sql#L261) · [SQL đổi mật khẩu](../../../../supabase/migrations/20261111105513_auth_v5_account_identity_credentials_sessions.sql#L390) · [Test hiện hành](../../../../apps/api/src/auth/auth-v5-runtime.migration.spec.ts#L491)

Quyết định tác động `API-196`, `API-200`, `API-205`–`API-207`, `FLOW-METHOD`, `TE-E02-04`, `AUTH-10` và `AV-44`. Cần xác nhận cách xử lý cặp mật khẩu cũ và kiểm tra cả hai vai trò sau chuyển đổi. Đề xuất buộc UID có hai mật khẩu khác nhau đặt lại qua định danh chính đã xác minh, giữ mọi grant đang có. Các ca độc lập của S1 tiếp tục được chuẩn bị và chạy.
