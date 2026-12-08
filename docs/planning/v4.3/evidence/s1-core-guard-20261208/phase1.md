# S1 V4.3 · khóa đề phân cách bản API và cổng dữ liệu

API và DEMO được build từ source `17f12c7`. Ca desktop lấy thông tin và số dư từ API, sau lỗi 503 không dùng tài khoản hay số dư đã gieo vào hai kho DEMO. Cổng nạp tiền bị vô hiệu khi provider tắt. Lỗi đầu tiên ở locator tên “Nạp tiền” trùng với nút lọc giao dịch. Khoanh locator vào thẻ số dư rồi chạy lại 4/4. [Desktop](desktop.txt)

Ca `AV-48` sử dụng input Auth tổng hợp. Yêu cầu thiếu application session hợp lệ trả 401, còn cookie app đã đăng ký mở đúng account. PostgreSQL có RLS và không cấp quyền đọc/ghi trực tiếp cho role `authenticated` trên các tài nguyên S1 đã kiểm. [HTTP và quyền DB](rls.txt)

Ca `TF-SIGNUP-04` mở bảo mật sau khi đăng nhập lại với vai trò vừa kích hoạt. So account context thực, quyền phương thức trên API và trạng thái eKYC đã lưu. Ca chạy lại cùng toàn bộ E01.
