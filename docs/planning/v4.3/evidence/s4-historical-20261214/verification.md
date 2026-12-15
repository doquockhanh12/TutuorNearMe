# Đọc thu nhập và bảo toàn các giao dịch đã ghi sổ

Đã chạy ứng dụng desktop ở chế độ API với PostgreSQL cục bộ, OTP và nhà cung cấp thanh toán mô phỏng. Dữ liệu của từng lần chạy độc lập với tài khoản và sổ cái thực.

- FIN-15 kiểm tra các nguồn thu đã ghi sổ, biên thời gian, loại các khoản chờ xử lý, đang giữ hoặc đã hoàn. Trình duyệt đối chiếu sao kê và chi tiết thu nhập khi đổi múi giờ thiết bị giữa Việt Nam và UTC.
- FIN-18 kiểm tra biểu phí tại thời điểm đặt từng lớp. Trường hợp lớp cũ thiếu dữ liệu phải hiển thị “Chưa xác định”. Quản trị viên chỉ xem phí chuẩn. Đối chiếu từng số dư với các bút toán đã ghi sổ.
- FIN-23 so sánh dữ liệu trước và sau khi đọc, tải lại và thực hiện giao dịch mới trên cùng môi trường. Số dư cũ, mã bút toán, mức phí đã chốt và giao dịch đang chờ được bảo toàn. Chỉ các thao tác được yêu cầu mới sinh giao dịch. Kiểm tra lại cả học phí thực nhận và phần phí nền tảng.

Kết quả áp dụng cho bản dựng ghi tại đây. Chưa kiểm tra giao dịch ngoài môi trường cục bộ.

## Bằng chứng

- [b6-history.tap](b6-history.tap) · 5/5 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
