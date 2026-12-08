# S2 · Pha 1 · Hồi quy lớp, thời khóa biểu và ảnh đại diện desktop

Các ca dùng Chromium 1440×900 và cặp bản `1cba2a0`. Ca tích hợp lớp dùng GoTrue và PostgreSQL cô lập. Các ca còn lại dùng dữ liệu tổng hợp qua fixture HTTP. [Bản dựng](../s2-secondary-routes-20261209/build.json)

| Nhóm | Baseline |
| --- | --- |
| `WEB-028`, `WEB-029`, `WEB-052` | 2/3. Chi tiết lớp và lớp của Gia sư đạt quyền, F5 và đọc các buổi đã xếp. Dashboard Học viên đỏ vì thiếu GET `/api/classes` của lớp đã ghép, nên không có dữ liệu để hiển thị thẻ tiến độ. Fixture chỉ cung cấp hai lượt đọc trạng thái buổi của những lát sau cho bốn buổi tổng hợp đã xếp. API lớp, yêu cầu và danh sách buổi chạy trên DB cô lập. [Log](class-routes-baseline.txt) |
| `LRN-30` | Sai tuần ở trình duyệt đặt UTC tại mốc Chủ nhật UTC và Thứ hai Việt Nam. Trình duyệt đặt `Asia/Ho_Chi_Minh` đạt tất cả kiểm tra tại cùng thời điểm. Khóa so sánh ngày giờ, tuần truy vấn và mốc cuối ngày 24:00. [Log](timetable-baseline.txt) |
| `TUT-20` | Ảnh cũ hiện trong phần chỉnh sửa và xem trước. Header Gia sư còn thiếu ảnh đang hoạt động. Khóa kiểm tệp sai, đổi ảnh, F5 ở tab thứ hai và xóa ảnh. [Log](avatar-baseline.txt) |
| `LRN-29` | 2/2. Liên kết mở đúng buổi ở trang dữ liệu thứ hai. ID không hợp lệ hiện buổi mặc định với số thứ tự rõ ràng. Tệp bài tập chỉ thuộc buổi đang mở. [Log](lesson-link-baseline.txt) |
