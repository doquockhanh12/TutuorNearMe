# S2 · Pha 3 · Tuyến lịch và chi tiết lớp Gia sư

Ca đã khóa đạt 1/1 trên Chromium 1440×900, GoTrue và PostgreSQL cô lập. Bộ pháp lý đạt 6/6, gồm `LGC-06`. Giới hạn kích thước kiểm theo phạm vi desktop do người dùng chốt. [Bản dựng](build.json) · [Desktop](desktop.txt) · [LGC](lgc.txt)

- `WEB-050` xác nhận alias và đích chính xác sau F5. Ba KPI khớp dữ liệu. Bốn buổi đã ký quỹ đều xuất hiện theo thứ tự thời gian, mở được và dẫn đến đúng ID buổi học.
- `WEB-053` kiểm F5, tiến độ 0/4, đủ bốn tab buổi và nội dung mở theo tab đã chọn. Khách, Học viên và Gia sư ngoài lớp bị chặn theo đúng phạm vi. Không phát sinh lỗi JavaScript, console lỗi nghiệp vụ hay lượt gọi lịch dùng chung đã ngừng.
- Hai phản hồi trạng thái sau buổi dùng fixture theo đúng ID và phiên Gia sư. Dữ liệu lịch, quyền đọc lớp, tiến độ và điều hướng lấy từ ứng dụng chạy với DB test.
