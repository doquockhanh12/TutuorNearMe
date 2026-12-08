# S2 · Pha 1 · Báo cáo Offering

Run `s2-offering-report-before-9078fc2-20261208` dùng bản dựng `9078fc2`, Chromium desktop 1440×900 và PostgreSQL/GoTrue cô lập. Fixture tạo hai Learner đã xác minh và một Tutor cùng ba Offering, gồm một bản nháp. Backend trả revision công khai từ dữ liệu tổng hợp. [Bản dựng baseline](../s2-application-mutations-20261208/build.json)

Hai ca API PASS. Khách, tác nhân sai vai trò, CSRF thiếu, payload sai, Offering không công khai và revision cũ đều bị từ chối. Báo cáo lặp của cùng tác nhân giữ biên nhận queued. Tác nhân thứ hai làm ẩn Offering và kết quả tìm kiếm loại đúng Offering đã ẩn.

Ca desktop FAIL sau khi trang đã tải đúng Offering vì thiếu nút Báo cáo lớp gia sư. Ca này dùng một lỗi nguồn 500 với mã yêu cầu cố định để kiểm khả năng thử lại với cùng operationId rồi nhận queued. Learner độc lập nhận hidden và trang bỏ nội dung Offering trên cùng document. [Kết quả baseline](baseline.txt)

Lượt chuẩn bị fixture bổ sung `level_scheme` của danh mục và chờ trang nghiệp vụ sẵn sàng trước khi lấy CSRF. Quy tắc một báo cáo mỗi tài khoản trên mỗi revision và hai báo cáo độc lập do nguồn nghiệp vụ quy định. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit) · [Vòng đời lớp học](https://docs.google.com/document/d/1ZbFDT1kEEf8WPzgW-lC01UrfUuuWkgfDES-TDqZovWk/edit)
