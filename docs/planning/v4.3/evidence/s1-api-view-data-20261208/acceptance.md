# S1 V4.3 · nghiệm thu dữ liệu và lỗi API

Bản dựng `c67c019-web-374db155f9c8adc9-api-2218cb9b7c0f00ba-db-1c6034ea312b0673` có 397 file Website. SHA-256 Website `374db155f9c8adc9107557f681c52cfe1c892c0c710f8552f85dfd4e66a478e8`, API `2218cb9b7c0f00bafe97cd5404c57351b758c98f816c7ae50df17a979e90d029`, migration recovery `1c6034ea312b06735ef0fc4f53d4a63bda8683fb6afeb124a845569601a87a5d`.

- `CORE-01` kiểm null và thiếu học phí, VND số 0, số nguyên lớn, nhãn giao dịch chưa biết và danh sách API trống. Dữ liệu sai cấu trúc có lỗi nguồn. [Unit](unit-after.txt)
- `CORE-05` kiểm ánh xạ 10 mã HTTP, ẩn nội dung lỗi nội bộ, AbortSignal và hủy dữ liệu Learner đến trễ sau chuyển Tutor. [Unit](unit-after.txt) · [Desktop](web-after.txt)

Unit đạt 45/45, Desktop đạt 15/15 và cổng S0 đạt 10/10. Hai lượt E02 đầu dừng ở 403 khi tạo sự kiện từ Tutor, trước khi mở thử nghiệm SSE. Trên cùng bản dựng, E02-03 đạt khi chạy riêng và E02 đạt 5/5 khi chạy trọn sau khi thêm chẩn đoán fixture. [E02](e02-after.txt) · [S0](s0-after.txt)
