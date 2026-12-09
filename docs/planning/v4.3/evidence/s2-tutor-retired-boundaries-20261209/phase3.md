# TUT-21 · Pha 3 · Ranh giới chức năng Gia sư trên desktop

Hai ca đã khóa đạt trên Chromium 1440×900, Web `c7e1b3b` chế độ API. Cả sáu ca pháp lý đạt, gồm `LGC-06`. Khách và Học viên bị chuyển đúng đích; Gia sư vào lịch chính thức sau F5. Website đọc buổi theo phiên và gửi bộ lọc lớp khi người dùng xác nhận. Trace ghi 0 lượt gọi lịch dùng chung đã ngừng. [Bản dựng](../s2-tutor-desktop-controls-20261209/timetable-build.json) · [Desktop 8/8](desktop.txt)

Tuỳ chọn dạy thử hiện thông báo chưa hỗ trợ và không phát sinh ghi. Lượt giả lập HTTP 501 đối với đăng Offering hiển thị lỗi, giữ nháp và không chuyển sang trạng thái thành công. Ca API độc lập trước đó xác nhận cả GET và PUT của lịch dùng chung trả 410. [Native 410](../s2-offer-lifecycle-20261208/live.txt)
