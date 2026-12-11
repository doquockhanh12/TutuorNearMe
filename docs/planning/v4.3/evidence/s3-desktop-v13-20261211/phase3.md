# Nghiệm thu desktop S3 · Bản V13

Bản dựng từ mã nguồn `40e3e9974ef521ca171f629f3cf72062434fd6a1`. Kiểm thử dùng hồ sơ tổng hợp và PostgreSQL cô lập. [Định danh bản dựng](build.json)

- `LES-05` mở đúng liên kết phòng học từ Thời khóa biểu và Chi tiết lớp của Học viên. Tài khoản ngoài lớp không đọc được chi tiết và địa chỉ riêng. Buổi đã hủy từ chối cập nhật liên kết. Hồi quy `API-160` qua. [Kiểm phòng học và lịch](meeting-keyboard.txt)
- `LES-17` kiểm hai actor theo cửa sổ của máy chủ. Báo cáo Gia sư tại đúng hạn và sau hạn 1 ms trả `409`, giữ nguyên bút toán và khoản giữ. Worker quá hạn và lượt gửi lại đồng thời giữ kết quả của buổi đã xác nhận, chốt một buổi chưa xử lý và không ghi thêm giao dịch. [Kiểm cửa sổ và worker](completion-windows.txt)
- `LES-25` dùng Tab, Enter và Escape trên desktop 1440 và 1024. Kiểm tên điều khiển tải/gửi, tương phản của nút đại diện, focus quay về lịch và nội dung ở CSS zoom 125%. [Kiểm phòng học và lịch](meeting-keyboard.txt)
- Hồi quy các tuyến lịch, hợp đồng và pháp lý qua 17/17 ca, gồm xác minh quy tắc S0 bị ảnh hưởng. [Hồi quy S0 và tuyến lịch](s0-and-routes.txt)
