# S2 · Pha 1 bổ sung · Fixture hồi quy API

Lượt `s2-api-gates-initial-20261209` trên mã nguồn [396131f](../s2-lesson-actions-20261209/build.json) đạt 758/766. [Các ca đỏ và tóm tắt](baseline-exceptions.txt)

- Ca HTTP sửa bài đăng cần kỳ vọng revision tùy chọn ở đối số thứ tư. Bổ sung tại cùng vị trí kiểm từ chối revision sai trước khi vào service, và truyền nguyên revision hợp lệ.
- Hai ca đọc hồ sơ Gia sư dùng bản ghi tài khoản liên quan để kiểm chính xác địa chỉ nullable và dữ liệu hiển thị sau khi máy chủ lọc trường nội bộ.
- Ba ca migration được chạy lại bằng đúng blob LF đã commit tại `396131f`. Bản sao chạy đầu dùng CRLF trong SQL nhiều dòng, nên các chuỗi mẫu không khớp với định nghĩa đã bỏ CR. [Log chạy lại](canonical-sql.txt)
- Hai ca ảnh PNG/JPEG được chạy lại tuần tự để kiểm việc giải mã và cập nhật ngoài tải của suite lớn. [Log chạy lại](focused.txt)
