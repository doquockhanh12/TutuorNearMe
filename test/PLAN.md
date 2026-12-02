# Kế hoạch triển khai Mạch

Mạch là bản web nhắn tin riêng giữa hai tài khoản, tìm người nhận bằng email chính xác. Tên này là tên làm việc. Ứng dụng chạy độc lập trong thư mục `test` bằng Python, Django và SQLite. Giao diện tiếng Việt dùng Django templates, CSS và JavaScript thuần để chạy cùng máy chủ Django.

## Backend

1. Tạo dự án Django, SQLite và migration đầu tiên. Tài khoản dùng email đã chuẩn hóa, mật khẩu được băm và form dùng CSRF. Đăng ký, đăng nhập, đăng xuất bằng phương thức POST và khôi phục mật khẩu qua token của Django. Môi trường local in thư đặt lại mật khẩu ra terminal. Có thể cấu hình SMTP khi cần gửi thư thật.
2. Lưu cuộc trò chuyện riêng theo cặp tài khoản, tin nhắn và metadata tệp. Chỉ thành viên được đọc lịch sử, gửi tin và tải tệp. Tin nhắn mới đến qua polling có con trỏ. Phân trang lịch sử theo mã tin nhắn.
3. `GET/POST /api/conversations/` đọc danh sách hoặc mở cuộc trò chuyện bằng `{recipient}`. `GET/POST /api/conversations/<id>/messages/` trả lịch sử hoặc nhận multipart với `body` và `files`. Tệp nhận qua endpoint có xác thực, ảnh raster được kiểm tra trước khi xem trực tiếp, tài liệu được tải dưới dạng attachment. Giới hạn tối đa 5 tệp, 10 MiB mỗi tệp và 25 MiB mỗi tin.

## Frontend

1. Tạo các màn hình tài khoản gồm đăng nhập, đăng ký, yêu cầu đặt lại, báo đã nhận yêu cầu, đổi mật khẩu và xác nhận hoàn tất. Dùng trường do Django cung cấp, báo lỗi có thể đọc bằng trình đọc màn hình, cho phép dùng password manager và dán mật khẩu.
2. Desktop có danh sách hội thoại bên trái và luồng tin nhắn ở giữa. Mobile mở danh sách bằng nút có nhãn. Khung nhập neo cuối màn hình, cho nhập nhiều dòng, chọn và gỡ từng tệp trước khi gửi. Hiển thị trạng thái trống, lỗi tải, đang gửi và lỗi gửi có thể thử lại. Render chữ bằng text node, ảnh qua URL preview đã cấp quyền và tệp qua liên kết tải.
3. Dùng khoảng trắng theo nhịp 4 px, bề mặt giấy ngà và điểm nhấn xanh sẫm. Nội dung cuộc trò chuyện tạo trọng tâm, với đường phân ngày có định dạng tiếng Việt và tệp hiện bằng tên, loại, kích thước. Giữ màu nền trung tính, icon nét đơn nhất quán, cỡ điều khiển phù hợp với thao tác chạm và focus rõ. Giảm chuyển động theo cài đặt thiết bị.

## Tích hợp và nghiệm thu

- Chạy migration trên SQLite dành riêng cho bản thử. Kiểm đăng ký, đăng nhập, luồng đổi mật khẩu, lưu và tải lại lịch sử, nhắn tin từ hai tài khoản, tải ảnh và tài liệu. Kiểm tài khoản ngoài cuộc trò chuyện không tải được tệp.
- Đọc ảnh chụp desktop và mobile theo checklist Unslop. Kiểm phân cấp, khoảng cách, màu, copy, các trạng thái và thao tác bàn phím. Kiểm lại sau một lượt sửa nếu phát hiện lỗi.
- Bàn giao lệnh chạy, kết quả đã kiểm và yêu cầu cấu hình SMTP cho môi trường gửi email thật.
