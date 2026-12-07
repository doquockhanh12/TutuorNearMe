# S1 V4.3 · khóa đề khôi phục mật khẩu của UID

Run `s1-v43-recovery-before-20261208` trên source `b9fcc26`, PostgreSQL 17 loopback đã chạy các migration và fixture email/SMS. Các ca lấy điều kiện từ M01, M03–M05 của đặc tả Auth. [Đặc tả Auth qua mục nguồn của manifest](../../integration-manifest.json)

- `AV-43` đỏ tại HTTP reset. Quên mật khẩu trả 202 đúng hợp đồng, nhưng reset qua email chính đã xác minh của UID chỉ có Google nhận 401 thay vì 200. Truy vấn tìm đích chỉ chấp nhận grant `email_password`, nên yêu cầu này trở thành flow không có UID trước cả bước xác minh email.
- `AV-44/45/46` xanh. SĐT chính xác minh được qua OTP tổng hợp, mật khẩu dùng được trên quyền có sẵn, SID cũ mất hiệu lực. Flow hết hạn và email phụ nhận 401; không gọi xác minh tương ứng.

Ca Google kiểm tra mật khẩu mới lưu ở cấp UID, các quyền vẫn chỉ có Google, đăng nhập bằng email sau đó chỉ hiển thị vai trò đang khóa cho phương thức này và yêu cầu chọn vai trò không cấp app session. [Kết quả bản nền](http-before.txt)

Sau lần chạy đầu có sửa migration, ca Google qua được bước reset và xác nhận chức năng chọn vai trò trả mã `AUTH_FLOW_INVALID` khi phương thức chưa cho phép chọn vai trò. Mã này khớp hợp đồng 401 của API chọn vai trò. Khóa đề sửa mã kỳ vọng và kiểm tra trực tiếp không có `Set-Cookie`. Lượt chạy cùng lúc với Chromium cũng có 503 không ổn định khi lặp flow, nên fixture S1 cấp tối đa 10 giây để kết nối PostgreSQL loopback và 20 giây cho ca gỡ quyền đồng thời. Mặc định kết nối của những bộ test khác giữ 1,5 giây.

Ở lượt chạy tiếp theo, `T-API-205` vượt 35 giây trong khi hai lần trước đạt với đúng assertion. Fixture HTTP đổi từ mở kết nối PostgreSQL mới ở từng RPC sang pool bốn kết nối. Mỗi lượt mượn vẫn đặt `tnm_backend`; các giao dịch song song được giữ trên kết nối riêng. [Lỗi thời hạn](fixture-deadline.txt)
