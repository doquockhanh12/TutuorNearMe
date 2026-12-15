# Kiểm thử kết nối lớp học và hỗ trợ sau quyết toán

Bản dựng desktop dùng API và PostgreSQL cục bộ cô lập với tài khoản thử. OTP và nhà cung cấp thanh toán được mô phỏng.

- Học viên gửi yêu cầu hỗ trợ trên lớp đã quyết toán. Kiểm tra danh sách, chi tiết của chủ sở hữu và quản trị viên, chặn truy cập sai vai trò hoặc ngoài phạm vi, đối chiếu dữ liệu phản hồi và chỉ thị không lưu bộ nhớ đệm.
- Học viên yêu cầu chấm dứt lớp. Gia sư gửi từ phiên cũ, tải trạng thái mới rồi phản hồi. Học viên xác nhận đơn phương và cả hai bên kiểm tra trạng thái sau khi tải lại.

Hai kịch bản này chỉ xác nhận phạm vi nêu trên. S5 vẫn chờ đủ điều kiện nghiệm thu riêng.

## Bằng chứng

- [b4-s5.tap](b4-s5.tap) · 2/2 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
