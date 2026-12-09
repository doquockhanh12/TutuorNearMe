# S2 · Pha 1 · Upload, xác nhận và xóa video Gia sư

Chromium 1440×900 với cặp API `1662a69`, Web `3bb6e3f`, GoTrue và PostgreSQL cô lập. Lượt baseline đạt 1/1. Ca có người sở hữu, tài khoản khác, Học viên và khách, một video WebM tổng hợp và Storage cô lập. Ca kiểm quyền, CSRF, dữ liệu đầu vào, replay theo mã thao tác, xác nhận thiếu tệp, hàng đợi, F5, nội dung thu hồi và xóa.

Ca baseline dùng kết quả codec từ fixture có chủ đích. Nó kiểm worker job và receipt trong DB qua hợp đồng hàng đợi, rồi thử xem byte video trên giao diện. Bằng chứng chuyển mã thật thuộc phần chưa đóng của `TUT-19` và `FLOW-MEDIA`. Lượt đầu dừng ở setup vì thiếu đường dẫn bản Web cho browser fixture. Lượt chạy lại trên cùng bản dựng đạt. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Baseline](baseline.txt)
