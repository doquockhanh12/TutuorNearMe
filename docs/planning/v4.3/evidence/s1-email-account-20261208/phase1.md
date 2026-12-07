# S1 V4.3 · khóa đề xác minh email và thao tác tài khoản

Bản nền `0254bd4-web-0a66135f6a263e5f-api-43994c664e4f8fd2` dùng Chromium desktop và PostgreSQL loopback với fixture tổng hợp. Gateway email chỉ cấp một proof cho lần đăng ký đang kiểm.

- `T-API-198-WEB-SYNC` thực hiện callback thật sau khi nhập email và mật khẩu. Bản nền trả 200 và tiếp tục xác minh điện thoại qua `/api/auth/signup/verify`. Manifest V4.3 yêu cầu callback email nối `/api/auth/email/verify`. Ca đỏ ghi đúng đường dẫn, mã HTTP và bước tiếp theo. [Bản nền Website](email-before.txt)
- `T-API-198-DTO-400` xác minh thiếu `flowId` đi qua ValidationPipe và rơi xuống lỗi 401 của flow. Test yêu cầu 400 trước xử lý, rồi kiểm sai kiểu, độ dài, nhiều proof và trường ngoài hợp đồng. Kiểm trực tiếp metadata trên `AuthProofDto` xác nhận validator proof hiện tại che ràng buộc UUID kế thừa. [Bản nền HTTP](http-before.txt)
- Cùng lượt HTTP có 5 ca đạt về liên hệ phụ theo vai trò, mất phiên sau đổi mật khẩu UID, ghim ngữ cảnh khi refresh, quyền Facebook và receipt điều khoản. Có 28 ca ngoài bộ lọc. Hai ca trình duyệt đăng xuất và thêm/xóa liên hệ qua reload đạt. [Bản nền HTTP](http-before.txt) · [Thao tác Website](actions-before.txt)
