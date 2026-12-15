# Xác nhận phán quyết và quản lý tài khoản quản trị

Đối chiếu bằng Playwright với máy chủ và cơ sở dữ liệu tạm trên máy này. Các tài khoản và lớp học là dữ liệu giả, thao tác tài chính dùng cấu hình mô phỏng. Tệp giao diện đã được so sánh từng byte với bản desktop. Đây là biên bản kiểm tra bổ sung, chưa chứng nhận toàn bộ S5 hay S6.

- Tạo yêu cầu khiếu nại cho một buổi học qua API. Trên trang Tài chính, quản trị viên nhận xử lý và chọn hoàn học phí. Máy chủ nhận hai thao tác ở phiên bản 1 và 2. Học viên và gia sư lần lượt mở hồ sơ và xác nhận cùng phán quyết trên trình duyệt. Khi mở lại, hồ sơ đóng theo thỏa thuận của hai bên và nút xác nhận không còn hiển thị. Chưa kiểm tra chuyển tiền thực.
- Super Admin tạo một tài khoản quản trị thử, khóa rồi mở khóa và tải lại trang sau từng lần. Danh sách phản ánh đúng trạng thái. Trang nhật ký trả dữ liệu thành công. Chưa đối chiếu từng bản ghi trong nhật ký với từng lần thay đổi.

[Phản hồi HTTP, thời lượng và mã băm bản dựng](observations.json)
