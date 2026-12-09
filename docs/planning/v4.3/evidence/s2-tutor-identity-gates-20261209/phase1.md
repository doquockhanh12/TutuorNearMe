# TUT-03 · Pha 1 · Phân quyền Gia sư trên desktop

Baseline Chromium 1440×900 dùng Web `c7e1b3b` chế độ API và bốn trạng thái tài khoản tổng hợp. Ba trạng thái đạt gồm chưa xác minh, chờ duyệt và đã xác minh. Trạng thái bị giới hạn đến đúng trang hỗ trợ, nhưng trình duyệt vẫn gửi các lượt đọc ngoài quyền và nhận HTTP 403. Giữ lượt đọc trợ giúp và khiếu nại đúng quyền trong lần sửa. [Bản dựng](../s2-tutor-desktop-controls-20261209/timetable-build.json) · [Baseline 3/4](baseline.txt)

Ca dùng fixture HTTP để cô lập frontend. API đã kiểm quyền thực tế trên DB cô lập ở S1, gồm quyền hỗ trợ nghĩa vụ cũ và từ chối hồ sơ, yêu cầu, tài liệu và SSE đối với phiên bị giới hạn. [Quyền API](../s1-auth-boundaries-20261208/scope-live.txt)
