# Kiểm tra xét thưởng và hiển thị kết quả

Đã đối chiếu API 4.18 và điều 4 của thể lệ Tutor Rewards. Kiểm tra ngày 15/12/2026 trên máy cục bộ.

1. Trên bản dựng B11 với PostgreSQL cô lập, học viên và gia sư cùng chấp nhận phán quyết. Khi lớp đủ điều kiện, sổ cái ghi đúng một lần. Quản trị viên tạm giữ xét thưởng cho đúng lớp đã quyết toán, sau đó gửi lại cùng thao tác. Kiểm tra trực tiếp chỉ có một quyết định và một bản ghi kiểm toán. Gia sư không được quyết định, yêu cầu không tồn tại và việc dùng lại mã thao tác với dữ liệu khác đều bị từ chối. Không sinh lượt xét ngẫu nhiên, giao dịch hoặc khoản chi mới.
2. Phần giao diện dùng một bản dựng Vite tạm từ cùng mã nguồn web, với phản hồi API giả lập theo từng trạng thái. Đã kiểm tra mốc 24 và 48 tuần, thiếu danh hiệu, đủ điều kiện, chờ xét, bị chặn và kết quả chính thức. Không hiển thị số tiền đã nhận chỉ dựa trên danh hiệu. Tài khoản gia sư chỉ đọc kết quả của mình và không có thao tác tự duyệt chi.
3. Đối chiếu bổ sung với [kết quả chạy thưởng trong môi trường cục bộ](../desktop-integration-20261214/verification.md) có trình duyệt và API thực. Kết quả không xác nhận truy cập Staging hay chuyển tiền qua nhà cung cấp thật.

## Bằng chứng

- [b11-fin21.tap](b11-fin21.tap) · 2/2 ca đạt
- [b11-reward-presentation.tap](b11-reward-presentation.tap) · 1/1 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
