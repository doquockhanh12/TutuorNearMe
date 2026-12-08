# S1 V4.3 · khóa đề OAuth, phiên và chấp thuận

Bản ứng dụng và DB dùng cùng cấu hình `c67c019`. Các test Auth HTTP chạy PostgreSQL 17 cô lập và fixture provider. Các test trình duyệt chạy Chromium desktop.

- Google callback khác trình duyệt, hết hạn, đã dùng và hủy từ màn nhà cung cấp không cấp phiên. Email phụ trùng không làm nhập UID; chỉ vai trò tự liên kết mới dùng được Google.
- Sau onboarding Google, số chính đã xác minh vẫn chưa cho đăng nhập bằng mật khẩu. Thêm vai trò dùng lại eKYC theo UID, chấp thuận riêng và không sao ví hoặc thông báo. Cookie phiên hợp lệ có HttpOnly, SameSite và không khai Domain. Console Super Admin không tải tài nguyên hoặc widget của Học viên và Gia sư.
- Hash điều khoản không khớp, phiên bản cũ và thiếu chấp thuận thứ hai giữ trạng thái onboarding. Lượt rộng đầu đạt cả 29 ca METHOD nhưng ca policy vượt thời hạn fixture 5 giây khi chạy cùng Chromium. Lượt đầy đủ SIGNUP có thời hạn riêng 20 giây, giữ nguyên mọi assertion.
- `TF-IDENTITY-04` đỏ đúng tại màn bảo mật. Fixture trả trạng thái chờ duyệt, nhưng sau tải lại trang không có trạng thái cho người dùng xem. Ca đã khóa yêu cầu ba màn đối chiếu qua đọc, với trạng thái chờ duyệt, xác minh, từ chối và lỗi 500. [Baseline eKYC](identity-baseline.txt)

[HTTP Auth](http-auth.txt) · [HTTP Policy](http-policy.txt) · [Desktop](desktop.txt)
