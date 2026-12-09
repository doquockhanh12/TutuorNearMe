# S2 · Pha 3 · Dashboard, lớp dạy và lịch chính thức của Gia sư

Chromium desktop 1440×900 dùng Website `17b23e2` chế độ API với dữ liệu tổng hợp. Hai ca TUT-12 khóa đạt, cùng ca lỗi nguồn tổng hợp. LGC đạt 6/6, S0 desktop 2/2, transport và session 7/7. [Bản dựng](build.json) · [Desktop](desktop.txt) · [LGC](lgc.txt) · [S0 desktop](s0-desktop.txt) · [Transport và session](s0-static.txt)

- Lớp đang dạy, lớp hoàn tất và yêu cầu chờ hiện với phạm vi riêng. Khi chuyển tab, yêu cầu và lớp hoàn tất giữ dữ liệu. Máy chủ tiếp tục lọc và phân trang các buổi của tab đang xem. Số đếm cho các tab khác dùng trang tổng hợp đầu tiên, phạm vi này được ghi rõ trên giao diện.
- Dashboard và lịch kiểm đúng buổi thuộc Gia sư, lịch chính thức không đưa yêu cầu chưa chốt vào. Liên kết mở đúng chi tiết và tiến độ. Lỗi 503 riêng cho trang tổng hợp ẩn số đếm bị ảnh hưởng, dữ liệu tab chính tiếp tục hiển thị.
