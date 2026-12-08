# S1 V4.3 · Nghiệm thu chế độ dữ liệu và ranh giới phiên

Bản dựng API Website `17f12c7-web-9841dec2162f9d43-api-2218cb9b7c0f00ba-db-1c6034ea312b0673` chạy trên desktop. Cả hai bundle được tạo từ source `17f12c7`.

- `CORE-03` cả hai cấu hình API và DEMO hợp lệ, thiếu cấu hình dùng API, giá trị sai dừng bản dựng. Quét file văn bản công khai bằng ba giá trị thử dành cho biến máy chủ thu được 0 trùng khớp. Bản API hiển thị dữ liệu tài khoản và ví theo API dù localStorage có dữ liệu DEMO. Khi API trả 503, màn hình báo lỗi và không ghi thay đổi vào hai kho DEMO. Cổng nạp tiền bị vô hiệu khi provider tắt. [Desktop](desktop.txt) · [Cấu hình](mode.txt) · [SHA-256 và quét bundle](markers.jsonl)
- `AV-48` đầu vào Auth tổng hợp thiếu phiên ứng dụng bị từ chối 401, cookie phiên hợp lệ cho phép đúng tài khoản. Trên PostgreSQL đã áp migration, bốn bảng S1 trong fixture có RLS và ACL chặn quyền truy cập trực tiếp của `authenticated`. [HTTP và RLS](rls.txt)
