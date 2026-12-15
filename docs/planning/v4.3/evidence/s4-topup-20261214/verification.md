# Nạp tiền và quyền sử dụng từng kênh

Chạy trình duyệt với máy chủ thật trên 127.0.0.1 và PostgreSQL riêng. Luồng ví mô phỏng kiểm tra nạp thành công, lỗi, chờ, gọi lại và tải lại trang. Kiểm tra quyền dùng tính năng khi bật và tắt, đồng thời đọc sổ cái để đối chiếu số dư và số lần ghi nhận.

Ở ca giao diện payOS, phản hồi kiểm soát trong trình duyệt cung cấp các trạng thái chờ, hết hạn và hủy. Chỉ lệnh còn hạn hiển thị liên kết thanh toán. Không mở liên kết ra ngoài, gửi giao dịch tới nhà cung cấp hoặc dùng tiền thật. Chặn tải phông từ bên ngoài. Kiểm tra kho dữ liệu trình duyệt không ghi dữ liệu tài khoản mô phỏng trong chế độ API.

## Bằng chứng

- [topup-02.tap](topup-02.tap) · 3/3 ca đạt
- [b2-wallet.tap](b2-wallet.tap) · 24/24 ca đạt
- [b2-disabled.tap](b2-disabled.tap) · 3/3 ca đạt
- [deposit-03.tap](deposit-03.tap) · 1/1 ca đạt
- [b2-payout.tap](b2-payout.tap) · 14/14 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
