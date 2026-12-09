# S2 · Pha 3 · Lịch và tìm lớp trên Website desktop

Ca đã khóa chạy trên Chromium với Web `c7e1b3b` ở chế độ API. Bộ desktop đạt 10/10, gồm 6/6 pháp lý. [Bản dựng](../s2-tutor-desktop-controls-20261209/timetable-build.json) · [Desktop](desktop.txt)

- `LRN-31` mở đủ tám buổi ở mỗi cấu hình 1440×900 sáng và 1024×900 tối. Các buổi trùng có hai ô riêng. Đầu cột giữ đúng vị trí khi cuộn, đến được ngày cuối và 24:00. Enter mở chi tiết và Escape trả focus. Hộp thoại không che nội dung bằng nút Đóng.
- `TUT-08` đối chiếu truy vấn lọc, trang 1 → 2 → 1, khoảng cách và thời gian từ API, cùng trạng thái kết quả thiếu và nguồn HERE lỗi. Đơn gửi đến đúng ID lớp và phần theo dõi đọc đúng cùng ID đơn, lớp và Gia sư. Bản này sử dụng fixture HTTP, cùng bằng chứng native về truy vấn và phạm vi lớp đã ghi. [Danh sách API native](../s2-class-list-20261208/phase3.md) · [Ứng tuyển native](../s2-class-lifecycle-20261209/phase3.md)
- `TUT-13` khi API Lesson trả 503, lịch không hiển thị buổi cũ hoặc dữ liệu minh họa và phục hồi buổi chính thức khi API hoạt động lại. Ca khóa `TUT-14` trên cùng Web kiểm các đường dẫn thay thế và mở trực tiếp đúng Lesson. Ca native từng kiểm bốn buổi theo thứ tự máy chủ. [TUT-14](../s2-tutor-desktop-controls-20261209/timetable-acceptance.md) · [Lịch native](../s2-student-declaration-20261209/native-regression.txt)
