# S2 · Nghiệm thu hai API môn tương thích

Run `s2-legacy-subjects-3bb6e3f-20261209` đạt 2/2 ca sau khi khóa SDD. Bản API dùng Nest và PostgreSQL cô lập. Cặp bản dựng giữ nguyên so với baseline. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Kết quả desktop](desktop.txt)

- `API-007` kiểm khách 401, thiếu CSRF hoặc sai vai trò 403, lệch phạm vi phiên 409, DTO sai và môn thiếu trả 400. Gửi đồng thời chỉ tạo một liên kết cho đúng Gia sư.
- `API-291` kiểm quyền tương tự. Gia sư khác không xóa được liên kết đang kiểm, mã sai trả 400. Gửi xóa đồng thời trả 204 và 404, chỉ xóa liên kết thuộc người gọi. Liên kết của Gia sư khác và số liệu ledger giữ nguyên.
- Desktop tạo, sửa và tải lại Offering với đúng môn từ danh mục. Trace ghi 0 lượt POST và DELETE tới hai API môn cũ theo quyết định đã chốt. [Đính chính](../../tutor-subject-avatar-errata.md)
