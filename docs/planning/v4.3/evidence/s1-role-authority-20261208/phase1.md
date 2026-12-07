# S1 V4.3 · khóa đề phân biệt phiên và quyền trên tài khoản đích

Bản nền `649c138-web-3d47ce8ccd81da22-api-63d0399b5cf4a5ed` chạy API và PostgreSQL loopback với dữ liệu tổng hợp. Tiêu chí yêu cầu 401 cho phiên hoặc proof không hợp lệ, 409 cho context không khớp và 403 hoặc 404 cho tài nguyên đích ngoài quyền. [Tiêu chí phạm vi](../../auth-context-errata.md)

- `T-API-195-SCOPE-OWN` gửi yêu cầu chuyển bằng phiên và CSRF hợp lệ. Tài khoản đích không được phép cần phản hồi chung 403, gồm cả ID không tồn tại và account của UID khác. Bản nền trả 401. Ca còn kiểm DTO, xác nhận mật khẩu, thay context, thu hồi phiên cũ và số phiên đích tạo ra trong hai yêu cầu đồng thời.
- `T-API-208-SCOPE-OWN` dùng phiên hợp lệ của một UID khác cùng nonce của trình duyệt sở hữu flow. Bản nền trả 401. Ca yêu cầu 403 vì tài khoản hiện tại không có quyền chấp thuận flow đó. Ca thiếu proof riêng vẫn phải trả 401 và ca context khác trả 409. [Hai ca đỏ HTTP](http-before.txt)
