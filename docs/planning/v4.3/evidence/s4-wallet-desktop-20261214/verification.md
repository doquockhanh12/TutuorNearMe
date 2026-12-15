# S4 · Ví, quyền sở hữu và chi trả trên máy tính

Chạy trên Windows x64 ở 1440 × 900 với GoTrue và PostgreSQL 17 cục bộ, tài khoản giả, chế độ API. Bài có cờ mô phỏng dùng chữ ký nhà cung cấp thử nghiệm. Nhóm kiểm tra nhà cung cấp bị tắt không nạp mô phỏng. Không gửi tiền thật.

- FIN-02 đối chiếu số dư khả dụng VND từ sổ cái. Bài giao diện thay riêng hai trường tạm giữ và đang xử lý trong phản hồi GET để kiểm tra ba trạng thái có giá trị, thiếu dữ liệu và số 0. Bài lịch sử dùng 22 giao dịch mỗi vai trò, chuyển trang, mở chi tiết và tải lại. Xem [lỗi ban đầu](../s4-wallet-red-20261214/verification.md).
- FIN-03 kiểm tra đăng xuất, vào lại bằng tài khoản khác trên cùng tab, danh sách không còn dữ liệu tài khoản cũ. Mã giao dịch khác chủ và mã không tồn tại cho cùng kết quả 404 sau khi bỏ mã truy vết ngẫu nhiên.
- FIN-09 kiểm tra thiếu tiền, hai yêu cầu chọn gia sư đồng thời, một lớp, bốn buổi, một khoản giữ cân bằng và gửi lại an toàn. TE-E04-01 đối chiếu các buổi trên cả hai thời khóa biểu.
- API-269, API-270 và FIN-16 kiểm tra phiên, CSRF, quyền sở hữu, dữ liệu đầu vào, số dư khả dụng để rút, trạng thái chưa xác nhận, gửi lại, hủy đồng thời, đối soát và tải lại. Bài kiểm tra tắt chi trả bao gồm phần lẻ dưới 1 đồng và mã 503 khi cần nhà cung cấp.
- Một lượt trước đã hết thời gian khi chọn vai trò. Lần chạy riêng và lần chạy lại trọn nhóm ví đều đạt. Kiểm tra khung chữ phát hiện phần liên kết xác nhận học phí bị tràn. Không dùng lượt kiểm tra bố cục này để ký duyệt UI hoặc đóng S4.

## Bằng chứng

- [wallet-green-02.tap](wallet-green-02.tap) · 15/15 ca đạt
- [payout-green-01.tap](payout-green-01.tap) · 14/14 ca đạt
- [payout-disabled-02.tap](payout-disabled-02.tap) · 3/3 ca đạt
- [rank-class-01.tap](rank-class-01.tap) · 5/5 ca đạt
- [actions-red-01.tap](actions-red-01.tap) · 0/1 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
