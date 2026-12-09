# S2 · Pha 1 · Lịch Học viên và bộ lọc Gia sư desktop

Chromium dùng bản Web `c7e1b3b` ở chế độ API và dữ liệu tổng hợp. [Bản dựng](../s2-tutor-desktop-controls-20261209/timetable-build.json)

- `LRN-31` đạt 1/1 ở 1440×900 sáng và 1024×900 tối. Lịch đủ bảy cột, các buổi trùng có ô riêng và cuộn đến 24:00. Tám buổi ở mỗi bề mặt được mở bằng bàn phím rồi trả focus. [Baseline](learner-schedule-baseline.txt)
- `TUT-08` đạt 2/2 ở 1440×900. Query đúng bộ lọc, đổi trang rồi đổi lọc quay về trang đầu. Khoảng cách và thời gian lấy từ phản hồi API. Dữ liệu chưa xác định và lỗi nguồn có trạng thái riêng. Đơn và chi tiết mở đúng tin. [Baseline](marketplace-baseline.txt)
- `TUT-13` đạt 1/1 ở 1440×900. API lịch trả 503 thì chỉ hiện lỗi nguồn, không giữ buổi cũ hoặc sinh buổi minh họa. Lượt đọc phục hồi đúng buổi. [Baseline](tutor-outage-baseline.txt)
