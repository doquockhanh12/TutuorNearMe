# S2 · Pha 3 · Xếp lịch đồng thời

Chromium desktop 1440×900, PostgreSQL và GoTrue cô lập. Ca native đã khóa đạt 1/1. Bộ lập lịch API đạt 76/76. [Bản dựng Nest và Website](../s2-direct-tracking-20261209/build.json) · [Desktop native](native.txt) · [Bộ lập lịch API](scheduler.txt)

Hai yêu cầu đồng thời vào cùng lô. Khi các lịch cách nhau 14 phút, một yêu cầu được xếp đủ bốn buổi và bốn phân bổ, yêu cầu còn lại được hoàn lại toàn bộ khoản giữ. Lịch cách 15 phút được xếp đủ buổi và phân bổ. Kiểm thử điều phối tại nhà dùng phản hồi HERE tổng hợp theo hướng di chuyển và xác nhận dữ liệu định tuyến truyền vào bộ lập lịch.
