# Nghiệm thu S1 · grant đầu tiên khi đăng ký

Bản dựng `2ebdfae-web-1181e42afd548093-api-8f9e3924d3a10efe` sử dụng Website chế độ API, PostgreSQL và phiên thử trong loopback. GoTrue xác minh mã SMS tổng hợp cho ca đăng ký SĐT. Ca email và Google mô phỏng phần nhà cung cấp tại gateway, còn phiên, lựa chọn vai trò, quyền nghiệp vụ và bản ghi grant đi qua API và DB.

- `AV-01` đăng ký Tutor bằng Google, xác minh SĐT, tải lại để tiếp tục và kích hoạt đúng grant Google.
- `AV-02` đăng ký Learner bằng email, xác minh email và SĐT, tải lại để tiếp tục và kích hoạt đúng grant mật khẩu email.
- `AV-03` đăng ký Tutor bằng SĐT và OTP. Sau activation và lần đăng nhập tiếp theo, DB có đúng một grant mật khẩu SĐT.
- `AV-06` các ca đạt thử yêu cầu activate khi chưa có eKYC đã xác minh và ngày sinh, rồi thử trước sinh nhật 18 tuổi. Tài khoản giữ phiên onboarding đến khi đủ điều kiện theo lịch Việt Nam.

Lượt chạy có ba ca đạt. Ca TE-E01-01 dành cho Learner vượt thời hạn thực thi của runner và không được dùng làm bằng chứng đạt trong báo cáo này. [Log đăng ký](registration.txt)
