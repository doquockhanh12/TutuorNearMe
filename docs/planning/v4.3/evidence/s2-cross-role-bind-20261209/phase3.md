# S2 · Pha 3 · Đăng tin, chọn Gia sư đồng thời và thời khóa biểu thật

Chromium desktop 1440×900 chạy Nest, PostgreSQL và GoTrue cô lập. Ca đã khóa đạt 1/1 trên cặp bản dựng `be86939`. Bộ kiểm thuật toán và worker đạt 76/76, gồm quy tắc đệm và định tuyến tổng hợp. [Bản dựng](../s2-direct-tracking-20261209/build.json) · [Desktop và đối soát](desktop.txt) · [Bộ xếp lịch](scheduling.txt)

- `LRN-21` hai tab chọn hai Gia sư cho cùng tin. Một lượt thành công và một lượt 409 hiển thị thông báo. Kết quả cuối giữ đúng một yêu cầu, một khoản giữ, một lịch bốn buổi cách nhau đúng một tuần và bốn phân bổ VND. Tab cũ mở chi tiết lại thấy cùng tiến độ đã chốt.
- `LRN-40` Học viên gửi form thật với một khung giờ tuần. Hai Gia sư ứng tuyển qua API. Từ class ID tạo trong form truy được request ID đã chấp nhận và đúng cặp tài khoản. Học viên và Gia sư qua F5, mở đủ bốn buổi theo thứ tự, liên kết đến đúng ID trên cả hai lịch. Trace có 0 lượt gọi chat hoặc AI.
