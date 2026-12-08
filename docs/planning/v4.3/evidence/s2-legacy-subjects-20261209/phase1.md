# S2 · Pha 1 · Hai API môn tương thích

Run `s2-legacy-subjects-before-3bb6e3f-20261209` đạt 2/2 trên Chromium 1440×900 và Nest, PostgreSQL, GoTrue cô lập. Ca API kiểm phiên, quyền Tutor, CSRF, định danh phạm vi, lỗi DTO, quyền sở hữu và ghi đồng thời. Ca desktop tạo và sửa Offering, tải lại và ghi nhận 0 lượt gọi hai API thêm/xóa môn cũ. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Baseline](baseline.txt) · [Tiêu chí đã chốt](../../tutor-subject-avatar-errata.md)

Fixture lấy token CSRF sau khi xác lập phiên và sau khi đóng trang nghiệp vụ phía trình duyệt ở ca gọi API trực tiếp. Ca Website dùng trang nghiệp vụ bình thường. Hai hành vi đã đạt trước thay đổi triển khai.
