# S1 V4.3 · khóa đề liên hệ chính và phụ

Bản nền `26be344`, chạy HTTP Auth với PostgreSQL 17 loopback và fixture provider. Hai UID có mật khẩu tổng hợp khác nhau.

- `AV-21/22/26/38/40` cho phép hai UID lưu một liên hệ phụ trùng nhau. Email và SĐT chính của UID khác được phép thêm làm liên hệ phụ và mật khẩu của UID đang mở không đăng nhập được qua các liên hệ ấy. Hai yêu cầu nâng lên chính trả 200 thay vì 409, mặc dù định danh đã thuộc UID khác. Fixture này xác minh backend phải chặn trước khi gọi provider gửi thử thách. [HTTP bản nền](http-before.txt)
- `AV-41` đạt. Sau khi đã xác minh email chính mới, email chỉ dùng được ở vai trò đã chấp thuận. Vai trò còn lại giữ grant Google và không tự có grant cho email mới. [HTTP bản nền](http-before.txt)
- `T-API-003/203` đạt cả lần đăng nhập lại qua SĐT sau khi Học viên cấp quyền riêng, ngoài kiểm danh sách phương thức. Website desktop giữ form, hiển thị lỗi trùng riêng cho email/SĐT và không gọi xác minh sau 409. [Website bản nền](web-before.txt)

Lượt hồi quy đầu sau sửa chạy nhanh hơn do fixture dùng pool, nên các phiên thử độc lập đã chạm chung giới hạn 30 yêu cầu CSRF trong 60 giây ở IP loopback. Fixture cấp mỗi trình duyệt tổng hợp một địa chỉ từ dải dành cho tài liệu. Ứng dụng vẫn áp dụng rate limit thực và bộ `cc-rate-limit` kiểm riêng hành vi 429. [Log 429 của fixture](fixture-rate-limit.txt)

Profile IPv6 dạng `2001:db8::/64` vẫn tạo 429 khi các phiên dùng chung prefix. Fixture dùng các địa chỉ IPv4 hợp lệ từ TEST-NET-1, TEST-NET-2 và TEST-NET-3, với cùng thiết lập tin cậy proxy loopback.
