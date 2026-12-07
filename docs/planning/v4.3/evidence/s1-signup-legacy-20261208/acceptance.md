# Nghiệm thu S1 · ca đăng ký Legacy

Bản dựng `5cb5479-web-4e5a471cd40d5333-api-63d0399b5cf4a5ed` dùng Website ở chế độ API, Chromium desktop và DB loopback. Các kênh xác minh dùng dữ liệu tổng hợp và fixture riêng theo từng nhà cung cấp.

- `AUTH-01` đăng ký Tutor bằng Google, Learner bằng email và Tutor bằng SĐT chạy ở ba lượt tạo UID mới. Google và email đều xác minh SĐT chính trước khi provision. SĐT qua OTP và mật khẩu ở form đăng ký. Mỗi UID chỉ có một grant ban đầu đúng phương thức, chưa bật trong onboarding và chỉ bật sau activation. [Nhật ký E01](../s1-credential-feedback-20261208/e01-e02-after.txt) · [Điều kiện đăng ký](../s1-credential-feedback-20261208/acceptance.md)
- `AUTH-02` kiểm trạng thái trước và sau kích hoạt. Website tải lại giữ đúng bước và ví trả 403 khi chưa đủ hồ sơ. Các ca kiểm thiếu eKYC, thiếu ngày sinh, trước và đúng mốc 18 tuổi, thiếu khai báo, thiếu hoặc hết hiệu lực văn bản. Hai yêu cầu tạo cùng vai trò trên một UID chỉ tạo một account. Gửi chấp thuận song song cùng thao tác chỉ ghi một biên nhận, và kích hoạt đồng thời chỉ ghi một lần. [Nhật ký HTTP](signup-http.txt) · [Nhật ký E01](../s1-credential-feedback-20261208/e01-e02-after.txt)
