# Quyết toán khi lớp đã đủ điều kiện

Kiểm tra bản dựng desktop cục bộ B8 với hai tình huống theo đặc tả API 4.10 và 4.14. Dữ liệu giả lập, không dùng tài khoản hay tiền thật. Tác vụ kiểm tra điều chỉnh đồng hồ trong cơ sở dữ liệu cô lập để đi qua các mốc thời gian.

- Với lớp không có tranh chấp, kiểm tra khóa học phí, hoàn tất buổi học, thời hạn quyết toán và mức phí đã chốt cho lớp. Đối chiếu các bút toán với số dư và thu nhập của gia sư.
- Với lớp có khiếu nại, khoản tiền vẫn bị giữ sau công bố phán quyết và sau lần xác nhận đầu tiên. Sau khi hai bên cùng xác nhận, lớp chưa hoàn thành nghĩa vụ vẫn chưa thể quyết toán.
- Khi hồ sơ đã đóng và lớp đủ điều kiện, thử quyết toán tại thời điểm một giây sau khi chốt lớp. Yêu cầu lặp tại mốc 24 giờ và sau đó vẫn trả về cùng giao dịch. Chỉ có một giao dịch được ghi sổ, tổng hai vế bằng 0. Thu nhập khớp phí đã chốt.
- Lần chạy chẩn đoán ban đầu kỳ vọng phải chờ đủ 24 giờ ở cả hai tình huống. Đã sửa kỳ vọng của ca mới sau khi đối chiếu điều 4.14. Kiểm tra yêu cầu nộp trễ nhận lỗi xung đột và không tạo hồ sơ mới. Mã lỗi cụ thể của nhánh đó vẫn cần đối chiếu trước khi xác nhận toàn bộ E07.

Kết quả này chỉ xác nhận FIN-12.

## Bằng chứng

- [b8-payout.tap](b8-payout.tap) · 14/14 ca đạt
- [w15-e07second.tap](w15-e07second.tap) · 1/1 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
