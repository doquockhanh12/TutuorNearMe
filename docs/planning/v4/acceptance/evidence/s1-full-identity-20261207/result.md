# S1 · Ranh giới định danh Website

Bản dựng `s1-desktop-8134f8e72c56adf81204` dùng Website API mode và Nest với profile tổng hợp. Công thức SHA-256 kết hợp HTML Vite và các module Identity/Auth đã biên dịch. Lệnh HTTP chỉ chạy trên app fixture cô lập.

- `s1-full-identity-web` đạt 3/3. Quét source Website và thu request trên trang hồ sơ Gia sư, hồ sơ Học viên và ví Học viên trước/sau F5. Website chỉ GET trạng thái eKYC. Hồ sơ Gia sư có nút làm mới trạng thái và hướng dẫn xác minh trên ứng dụng di động. Endpoint khởi tạo Web cũ đã bỏ. Luồng báo lỗi đăng ký 503 giữ biểu mẫu API.
- `s1-full-identity-api` đạt 16/16. Các route nhận chứng từ kiểm phiên và vai trò. Hai route nội bộ yêu cầu thông tin xác thực proxy độc lập với session Website. Nest trả 404 cho hai đường dẫn dành cho transport của nhà cung cấp.
- S0 kiểm lại 11/11. Chỉ đóng 15 mục ranh giới có đủ ca zero-call và tài liệu phạm vi. `API-083` và `TE-E01-04` còn cần bằng chứng trạng thái DB xuyên tầng trong lượt E01.

[Log HTTP](api.log.txt) · [Log Website](web.log.txt)
