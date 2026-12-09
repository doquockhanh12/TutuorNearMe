# S2 · Pha 3 · Xác nhận, đánh giá, báo vắng và kháng cáo

Cặp Nest và Website dựng từ mã nguồn triển khai `396131f`. Chromium desktop 1440×900. Kiểm thử API và migration đạt 141/141, bổ sung HTTP đạt 13/13. Bộ desktop đối chiếu hợp đồng đạt 29/29, ca báo vắng native đạt 1/1 và hồi quy S0 đạt 10/10. [Bản dựng](build.json) · [API](lesson-api.txt) · [HTTP](lesson-http.txt) · [Desktop](lesson-desktop.txt) · [Native](absence-native.txt) · [S0](s0.txt)

- `LRN-32` xác nhận hoặc từ chối trên đúng buổi, gửi revision từ máy chủ và hỏi đủ hai câu khi dữ liệu điểm danh yêu cầu. Bộ migration kiểm thay đổi trạng thái và giao dịch, giữ nguyên khoản giữ khi bấm xác nhận.
- `LRN-33` kiểm tranh chấp trước hạn một mili giây, tại hạn và sau hạn, ngoài quyền, xung đột revision và trạng thái escrow từ máy chủ.
- `LRN-34` đọc điều kiện từ buổi học thuộc Học viên, đánh giá đúng Gia sư của buổi, kiểm cập nhật cùng đánh giá trong cửa sổ cho phép và giữ bản đã lưu sau chốt lớp.
- `LRN-35` gửi báo vắng qua HTTP thật trên PostgreSQL và GoTrue cô lập, xác nhận dữ liệu sau tải lại. Kiểm riêng điều hướng kháng cáo vào đúng buổi và mã sự cố từ API, cùng nội dung giải thích về đổi lịch.

Bộ browser xác nhận, tranh chấp, đánh giá và kháng cáo dùng phản hồi API tổng hợp có đồng hồ cố định. Bộ API chạy các hàm nghiệp vụ trên PostgreSQL cô lập hoặc PGlite và dùng fixture xác thực trong các ca hợp đồng. PayOS giữ tắt.
