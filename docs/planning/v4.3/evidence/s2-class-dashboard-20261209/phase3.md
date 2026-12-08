# S2 · Pha 3 · Tuyến lớp desktop và liên kết buổi học

API `1cba2a0` và Web `dce932e` chạy trên Chromium 1440×900, GoTrue và PostgreSQL cô lập. Fixture đăng hai tin, ghép và giữ học phí bằng sổ cái test cho một tin. Backend tạo đúng bốn buổi. Hai lượt đọc trạng thái hoàn tất và vắng mặt ngoài S2 dùng fixture, chỉ cho đúng bốn buổi `scheduled` của Học viên trong ca. API lớp, yêu cầu và danh sách buổi chạy thật trên DB cô lập. [Bản dựng](build.json) · [Native 3/3](desktop.txt)

- `WEB-028` mở cả tin đang tuyển và lớp đã ghép, giữ quyền và dữ liệu sau F5. Tin mở chưa chốt Gia sư, 0 buổi. Lớp đã ghép mở đủ bốn buổi đúng thứ tự, với tiến độ 0/4.
- `WEB-029` đọc lớp đã ghép và các buổi chính thức của từng yêu cầu. Dashboard và chi tiết cùng hiện tiến độ 0/4. Sau F5, liên kết vẫn mở đúng lớp và loại tin đang tuyển.
- `WEB-052` Gia sư phụ trách thấy đúng lớp, đủ bốn buổi và liên kết không đổi sau tải lại. Gia sư khác, Học viên và khách không đọc được dữ liệu tuyến này.
- `LRN-29` ca Web mở buổi 51 từ trang dữ liệu thứ hai và đổi đúng buổi. Liên kết sai hiện buổi mặc định và đúng bài tập. Native đã kiểm nút từ thời khóa biểu mở đúng Lesson và giữ sau F5. [Web 9/9, gồm LGC-06 và bookmark](web.txt) · [Native mở buổi từ lịch](../s2-student-declaration-20261209/native-regression.txt)

Cổng hợp đồng S0 đạt 10/10. [S0](s0.txt)
