# S1 V4.3 · khóa đề thay đổi thông tin đăng nhập chính

Bản nền `5cb5479-web-4e5a471cd40d5333-api-63d0399b5cf4a5ed`. Trình duyệt desktop và PostgreSQL loopback dùng dữ liệu tổng hợp. Các thử thách email và OTP dùng fixture.

- Website đổi SĐT qua các nút thật và phục hồi flow sau reload. Bản nền lộ trạng thái `waiting_role_consents`. Sau khi nhận xác nhận thành công, màn hình vẫn giữ SĐT cũ tới lần reload. Ca đỏ kiểm chung hai sai lệch bằng nhãn trạng thái và số điện thoại hiển thị. [Website bản nền](website-before.txt)
- HTTP với DB đã chạy migration kiểm CSRF, context, DTO, nonce trình duyệt và thao tác lặp. Hai vai trò cùng UID xác nhận riêng trước khi nhà cung cấp nhận yêu cầu. API giữ email cũ đến khi proof hợp lệ, sau đó ghi đúng một lần, thu hồi phiên chịu ảnh hưởng và giữ phiên của UID khác. [HTTP bản nền](http-before.txt)
