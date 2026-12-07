# S1 · Cổng định danh Website · Pha 1

Baseline `6e2bb98`, tracker xác nhận 11/174 mục S1 và khóa 10 tệp V4.2. Chạy Nest qua HTTP với adapter dữ liệu và nhà cung cấp tổng hợp. Chromium chạy Website API mode của bản dựng bàn giao `s1-desktop-d8827f351a2fc629bd52`.

- `s1-full-identity-api-red` có 16/16 ca định danh đạt. Route dành cho ứng dụng di động từ chối khách và Admin, route cấp quyền nội bộ từ chối khi thiếu thông tin xác thực proxy, route trực tiếp của nhà cung cấp nằm ngoài Nest Website. Ca đọc trạng thái lấy đúng account trong phiên.
- `s1-full-identity-web-red` đạt 1/3. RED có chủ đích ở kiểm tra mã nguồn và CTA hồ sơ Gia sư vì Web còn gọi `POST /api/identity/verification/start`. Ca Web nhận lỗi đăng ký 503 giữ đúng trạng thái biểu mẫu.
- Oracle giữ endpoint GET trạng thái, yêu cầu không gọi API xử lý chứng từ từ Web và giữ nguyên phạm vi eKYC ứng dụng di động. Việc 429 gặp 500 ở fixture Auth cũ được ghi riêng để kiểm thử lại theo cổng chọn vai trò mới.
