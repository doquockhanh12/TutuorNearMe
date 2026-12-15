# Kiểm tra lại sau khi khôi phục thông tin đối soát

Trên cùng một bản dựng, ba nhóm kiểm thử dùng API và cơ sở dữ liệu cục bộ, tài khoản giả, mô phỏng nhà cung cấp tiền và OTP. Các ca lỗi mạng và phản hồi được kiểm soát được ghi rõ trong từng nhật ký.

- Quản trị viên đọc bảng tài chính, mở chi tiết, kiểm tra mã tài khoản và số nguyên có dấu của từng bút toán, đối chiếu số dư và xét quyền. Kiểm tra hiển thị Quỹ khi chưa đăng nhập, số dư bằng 0 và lỗi dịch vụ.
- Kiểm tra lịch sử ví, phí lớp, các khoản đang giữ, thời gian ghi nhận thu nhập, đối chiếu bút toán và tính bất biến sau khi đọc và tải lại.
- Kiểm tra chấm dứt lớp và luồng hồ sơ sau quyết toán giữa học viên với quản trị viên.

Biên bản chỉ bao gồm các ca đã chạy, chưa phải xác nhận phát hành.

## Bằng chứng

- [b7-finance.tap](b7-finance.tap) · 34/34 ca đạt
- [b7-history.tap](b7-history.tap) · 5/5 ca đạt
- [b7-s5.tap](b7-s5.tap) · 2/2 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
