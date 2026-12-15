# Thời khóa biểu, thông báo và hiển thị nội dung

Đã chạy lại các bài kiểm tra trình duyệt với cấu hình thử cục bộ. Các ca kiểm tra thông báo dùng phản hồi mẫu và kiểm tra tải lại hoặc đổi phiên. Các ca kiểm tra lớp mở từng buổi trên lịch của cả hai vai trò và kiểm tra quyền xem, thao tác bàn phím, báo vắng và phản hồi điểm danh.

## Một ca chưa đạt

Bài kiểm tra đã khóa trong s2-output-encoding.api.test.js, dòng 147, giả định có GET /api/admin/appeals/:id để nhận phần giải trình. Máy chủ chỉ cung cấp danh sách /api/admin/appeals gồm thông tin tóm tắt. Trang dùng dữ liệu có trong danh sách và không tự gọi API chi tiết của người dùng. Bài kiểm tra cũ vẫn được giữ nguyên và kết quả thất bại được đính kèm.

Hai kiểm tra trình duyệt bổ sung dùng phản hồi theo hợp đồng đang triển khai. Một ca giới hạn thao tác xem trong dữ liệu quản trị được phép. Ca còn lại xác minh phần giải trình của tranh chấp tài chính được hiển thị nguyên văn, kể cả ký tự đánh dấu HTML. Xem [kết quả nhóm web](../desktop-web-20261214/verification.md).

## Bằng chứng

- [b8-clicks.tap](b8-clicks.tap) · 19/19 ca đạt
- [b8-encoding.tap](b8-encoding.tap) · 4/5 ca đạt

[Bản dựng, lệnh chạy và mã SHA-256](build.json)
