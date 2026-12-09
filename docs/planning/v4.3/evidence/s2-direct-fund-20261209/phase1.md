# S2 Learner giữ học phí và hủy yêu cầu trực tiếp

- Run `s2-learner-direct-fund-baseline-20261209T050102Z` kết thúc lúc 12:01:02 ngày 09/12/2026 theo giờ Việt Nam. Lượt Node 24.22.3 dùng Chromium desktop 1440×900, múi giờ `Asia/Ho_Chi_Minh`, NestJS và GoTrue thật với PostgreSQL cô lập.
- Cặp build `s2-identity-preview-5454d77-20261209-5566c7d4378201417a970ecad0ee114da57c970f5d7972df3ead958460f04971`. API `1d2ebf88f834c3da5204afeb224f045321e26013`, Web `5454d7735108a635a96ee90cdba85d3b22f8ec8c`. Hash từng artifact theo [Bản dựng](../s2-identity-preview-20261209/build.json).
- Dữ liệu tài khoản, lớp và ví được tạo trong DB test. Nạp số dư bằng hàm ghi sổ sandbox trên DB cô lập. PayOS và gửi OTP thật được tắt trong harness. Trình duyệt và Node chặn kết nối ra ngoài loopback.

| Mục | Kết quả Pha 1 | Dữ liệu đã xác minh |
| --- | --- | --- |
| `LRN-24` | PASS, 28.4 s | Phí từ API 180.000 VND mỗi buổi × 4 buổi. Số dư 719.999 VND trả 409 `INSUFFICIENT_BALANCE`, UI có giải thích và liên kết mở ví, DB có 0 khoản giữ, 0 bút toán, 0 buổi. Khi đủ 720.000 VND, nút bị khóa trong lúc chờ phản hồi. Bấm lặp gửi một POST và thử lại sau khi giả lập mất phản hồi dùng cùng `operationId`. Chỉ có một `escrow_hold` đã ghi sổ với hai bút toán đối ứng −720.000 và +720.000 VND. Trước khi worker chạy, yêu cầu vẫn `pending`, khoản giữ `reserved` và chưa sinh buổi. Sau khi worker chạy, yêu cầu `accepted`, khoản giữ `bound`, có đúng 4 buổi cách nhau một tuần. |
| `LRN-25` | PASS, 15.1 s | Hủy yêu cầu pending khi có hoặc chưa có khoản giữ trả `cancelled`, giữ trạng thái sau tải lại và khi lặp lệnh hủy. Nhánh đã giữ phí hoàn đúng 720.000 VND một lần và không sinh buổi. Tab cũ thử hủy sau khi lịch đã chốt nhận 409. Sau tải lại, nút hủy yêu cầu biến mất, liên kết thời khóa biểu còn hoạt động và 4 ID buổi học cùng sổ cái giữ nguyên. |

[Log kết quả hai ca](baseline.txt). Lượt chạy này gồm hai ca trên và ca thử LRN-23 dùng DOM selector sai loại phần tử cho tên gói ở trang đích. Chỉ dùng hai dòng PASS LRN-24 và LRN-25 để chứng minh baseline của nhóm giữ phí và hủy yêu cầu. Cần chạy lại hai test sau khi khóa SHA của testcase và fixture dùng chung.
