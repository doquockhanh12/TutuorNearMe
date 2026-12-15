# Kiểm tra giao dịch đồng thời trên máy cục bộ

Hai phiên người học cùng xác nhận giữ học phí trong khi số dư chỉ đủ cho một yêu cầu. Máy chủ chỉ cho phép một giao dịch giữ tiền. Yêu cầu còn lại bị từ chối và không để lại lớp hoặc khoản giữ dở dang. Kiểm tra số dư, tổng các vế bút toán và kết quả gửi lại cùng yêu cầu trong bộ kiểm thử đặt lớp.

Với lệnh chi trả, thử gửi đồng thời, hủy, nhận thông báo lặp và mất phản hồi. Sau khi mất kết nối, giao diện tải lại trạng thái của máy chủ. Đã kiểm tra sổ cái và các lần gọi qua mô phỏng nhà cung cấp trong PostgreSQL cô lập. Không có giao dịch tiền thật.

## Bằng chứng

- [b2-payout.tap](b2-payout.tap) · 14/14 ca đạt
- [b2-wallet.tap](b2-wallet.tap) · 24/24 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
