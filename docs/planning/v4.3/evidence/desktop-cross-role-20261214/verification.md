# Kiểm tra trên giao diện ở ba vai trò

Dùng Playwright, PostgreSQL và API chạy cục bộ, với dữ liệu giả và nhà cung cấp thanh toán mô phỏng. Đã kiểm tra lại trạng thái sau thao tác trên giao diện. Các thời lượng ghi nhận bao gồm khởi tạo và dọn môi trường, không phải độ trễ của từng API.

1. Học viên mở tranh chấp từ chi tiết buổi học trong cửa sổ thời gian mô phỏng. Quản trị viên nhận hồ sơ và quyết định hoàn học phí. Sau khi học viên và gia sư lần lượt xác nhận, tải lại hồ sơ thấy trạng thái đóng theo đồng thuận và đủ hai vai trò.
2. Gia sư báo vắng. Học viên không đồng ý. Gia sư thu hồi. Trang học viên tải lại hiển thị buổi học theo lịch.
3. Quản trị viên tạo, sửa địa bàn, lưu trữ và tải lại danh mục. Trường được lưu trữ vẫn xuất hiện trong nhóm đã lưu trữ và không còn trong nhóm đang hoạt động.

Hai tình huống buổi học dùng lớp đặt trực tiếp. Đường dẫn chi tiết học viên tra tin lớp trước, nhận 404 và lấy đúng yêu cầu đã đặt qua đường dẫn thứ hai với mã 200. Nhật ký bên dưới giữ cả hai phản hồi. Chưa đánh giá toàn bộ các biến thể S5 và S6.

[Phản hồi HTTP, thời lượng và mã băm bản dựng](observations.json)
