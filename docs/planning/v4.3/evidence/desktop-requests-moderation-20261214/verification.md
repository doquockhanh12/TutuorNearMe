# Từ danh sách yêu cầu đến lớp học và kiểm duyệt tin

Kết quả kiểm tra trên desktop với API và cơ sở dữ liệu cục bộ. Dùng tài khoản và dữ liệu thử độc lập. So sánh toàn bộ tệp của bản dựng giao diện trước khi tổng hợp.

- Với một lớp đặt qua gói dạy, học viên mở chi tiết từ trang Yêu cầu, mở đủ bốn buổi, tải lại, rồi mở lại từng buổi. Ở cả hai lần trang gọi đúng API yêu cầu học ngay từ đầu. Liên kết cũ trỏ thẳng tới buổi 3 không mang thông tin nguồn vẫn mở đúng, sau khi API tin lớp trả 404 và API yêu cầu trả 200.
- Gửi tin lớp chứa đường dẫn ngoài, xác nhận trạng thái chờ kiểm duyệt. Quản trị viên mở hàng chờ, xem chi tiết, chọn từ chối, nhập lý do và xác nhận. Máy chủ trả 200, trạng thái kiểm duyệt khi đọc lại là đã từ chối. Khi tải lại, tin không còn trong hàng chờ.

Bằng chứng này không xác nhận các nhánh còn lại của toàn bộ quy trình kiểm duyệt hoặc trạng thái phát hành.

[Phản hồi HTTP, thời lượng và mã băm bản dựng](observations.json)
