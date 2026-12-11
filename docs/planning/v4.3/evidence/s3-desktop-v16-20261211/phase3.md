# Nghiệm thu desktop S3 trên V16

Bản dựng từ `09125bd` gồm Website API, Website dùng thử và Backend đã áp migration đầy đủ trong PostgreSQL cô lập với dữ liệu tổng hợp. Provider thanh toán thật tắt. [Định danh bản dựng](build.json)

- `TF-DONE-04` đối chiếu thu nhập dự kiến giữa Chi tiết lớp và Dashboard của Gia sư. Bốn buổi có học phí 180.000 đồng mỗi buổi, snapshot phí 12,5% và dự kiến 630.000 đồng. Việc đổi cấu hình phí sang 25% không áp lại lớp. Học viên đọc đúng lớp nhưng không nhận trường dự kiến. Khi lớp đã quyết toán thì khoản này rời phần dự kiến, bản đọc không ghi thêm ledger. [Thu nhập và quyền](projection-desktop.txt)
- `LES-22` hai chế độ desktop kiểm chọn bốn buổi, lưu ghi chú của Gia sư và giữ ghi chú khi tải lại. Chế độ dùng thử nêu rõ giới hạn xác minh điểm danh, lưu minh chứng và học phí. Thời khóa biểu mở đúng bốn buổi trước và sau reload, loại yêu cầu chưa BIND và không phát sinh yêu cầu API. [Đối chiếu API và dùng thử](../s3-tests-20261211/tutor-preview-v16.txt)
- Trọn E03 đạt 5/5, Offering đạt 1/1 và hồi quy hợp đồng S0 đạt 16/16. [E03](e03.txt) · [Offering](offering.txt) · [S0](s0-contract-legal.txt)
