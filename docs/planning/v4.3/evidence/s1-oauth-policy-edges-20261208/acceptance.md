# S1 V4.3 · nghiệm thu các ca biên Google, định danh và văn bản

Bản dựng `c67c019-web-374db155f9c8adc9-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`, PostgreSQL loopback và Chromium desktop với OAuth, OTP và eKYC tổng hợp.

- `AUTH-04` thực hiện tạo và kích hoạt Learner từ Tutor đã có trên cùng UID. DB giữ riêng phương thức được chọn, hai bộ biên nhận, ví và thông báo của Tutor. Bản ghi eKYC được tham chiếu hợp lệ lúc kích hoạt. Suite HTTP xác nhận Learner chỉ dùng được Google sau khi Learner tự liên kết. [HTTP](http-auth.txt) · [Desktop](desktop.txt)
- `AUTH-08` Google đã liên kết, Google của UID khác, trùng liên hệ phụ và email chính đã liên kết ở provider được đối chiếu theo DB. Callback hết hạn, khác trình duyệt và đã dùng không gọi provider lần nữa hoặc cấp phiên. Hủy từ trang provider đưa người dùng trở lại đăng nhập. [HTTP](http-auth.txt) · [Desktop](desktop.txt)
- `AV-08` không kích hoạt khi thiếu một chấp thuận, từ chối, sai hash, phiên bản cũ hoặc phiên khác role gửi lại acceptance. Retry đúng nội dung hiện hành giữ cùng biên nhận. [HTTP](http-policy.txt) · [Policy desktop](../s1-primary-ownership-20261208/web-after.txt)
- `AV-24` sau đăng ký Google, DB có SĐT chính đã xác minh, một quyền Google và chưa có mật khẩu UID. Đăng nhập bằng SĐT nhận 401 và không tạo phiên nghiệp vụ. [Trace](av-24.json)

SIGNUP 16/16, METHOD 29/29 và kiểm bổ sung thuộc tính cookie 1/1. Kiểm giao diện OAuth 4/4, Super Admin 1/1, E01 Google 1/1 và luồng UID 1/1. [HTTP](http-auth.txt) · [Policy](http-policy.txt) · [Desktop](desktop.txt)
