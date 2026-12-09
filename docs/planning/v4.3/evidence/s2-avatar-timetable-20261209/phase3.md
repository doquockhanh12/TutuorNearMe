# S2 · Pha 3 · Lịch Việt Nam, ảnh đại diện và xem chứng chỉ desktop

Cùng bản Web `e7ff20c` ở chế độ API, Chromium 1440×900 và fixture HTTP tổng hợp đạt 16/16. Cổng hợp đồng S0 đạt 10/10. [Bản dựng](build.json) · [Desktop](desktop.txt) · [S0](s0.txt)

- `LRN-30` dùng một thời điểm cố định rơi vào Chủ nhật UTC và Thứ hai Việt Nam. Cả hai cấu hình trình duyệt truy vấn cùng khoảng tuần Việt Nam, hiển thị buổi lúc 06:00 thứ Hai và buổi kết thúc 24:00 Chủ nhật, rồi chuyển sang đúng tuần sau.
- `TUT-20` xác nhận tệp sai giữ ảnh cũ và không ghi. Sau đổi ảnh thành công, header và hồ sơ đọc ảnh mới, kể cả F5 ở tab thứ hai. Sau xóa, cả hai về ảnh mặc định và URL Blob cũ được thu hồi. Quyền đọc ảnh hiện hành đã được kiểm với backend và DB cô lập. [Tích hợp ảnh](../s2-cross-avatar-20261208/phase3.md)
- `TUT-18` đổi chứng chỉ khi lượt đọc trước còn chờ, hủy lượt đọc cũ và mở riêng đúng ảnh PNG. Lỗi mạng hiện phản hồi, mở lại đọc được tệp. Hết phiên trong lúc xem đóng bản xem trước. Phiên Học viên mới không hiện dữ liệu của Gia sư cũ. [Baseline khóa](../s2-credential-preview-20261209/phase1.md)

Hồi quy phạm vi lịch đạt 32/32 ở bản sửa riêng. Bộ mở rộng đạt 47/49 ở cả trước và sau bản sửa lịch. Hai ca cũ là ràng buộc tĩnh điều khiển Gia sư và lỗi tìm kiếm Học viên. Bản tích hợp có bộ desktop 16/16 ở trên. [Hồi quy phạm vi lịch](timetable-units.txt) · [So sánh hồi quy mở rộng](timetable-broad.txt)
