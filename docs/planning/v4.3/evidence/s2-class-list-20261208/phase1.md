# S2 · Khóa đề bộ lọc và lỗi nguồn Tìm lớp

Run `s2-class-list-before-42e64f6-20261208` dùng Chromium desktop 1440×900, GoTrue và PostgreSQL cô lập. Ba tin tổng hợp có giờ tạo cố định, giá khác nhau và hai cấp học. [Bản dựng](../s2-offering-profile-20261208/build.json)

`T-API-075-QUERY-EDGE` PASS cho tổ hợp môn, cấp học, hình thức, trạng thái, giá, bán kính, thứ tự, khoảng giờ và hai trang. `T-API-075-WEB-LIVE` FAIL vì màn Tutor nhận HTTP 500 nhưng thiếu mã yêu cầu và hiện dòng báo không có kết quả. Kỳ vọng sau khi nguồn phục hồi là thử lại chính bộ lọc, sau đó phân biệt được truy vấn hợp lệ có danh sách rỗng. [Log baseline](baseline.txt)

Fixture chờ màn hình nghiệp vụ sẵn sàng sau khi chọn vai trò để hoàn tất ngữ cảnh CSRF trước thao tác gieo tin.
