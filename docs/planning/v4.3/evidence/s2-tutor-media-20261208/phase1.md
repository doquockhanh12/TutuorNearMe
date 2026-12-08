# S2 · Pha 1 · Đọc chứng chỉ và video của Gia sư

Run `s2-tutor-media-before-288781b-20261208` dùng Chromium desktop 1440×900, PostgreSQL và GoTrue loopback cùng tệp PNG và WebM tổng hợp. Fixture chỉ giả lập Storage. Hai Gia sư và một Học viên đăng nhập và chọn vai trò trên Website. [Bản dựng](../s2-direct-requests-20261208/build.json)

- `API-130/131/132/137/138` kiểm chính xác bản ghi sở hữu, phân trang, quyền, hash và Range trả 206. API thật đạt.
- Đọc chứng chỉ trên Website qua `/access` và `/content` đạt. Video đỏ vì trình phát yêu cầu thẳng đường dẫn mà thiếu header ngữ cảnh của phiên. API trả 401, trong khi cùng bản ghi trả 206 khi gửi qua phiên đầy đủ.
- Hai danh sách trả lỗi nguồn 503 với mã yêu cầu cố định. Website hiện `HTTP 503` và trạng thái rỗng. Ca yêu cầu hiện đúng mã, phân biệt lỗi với danh sách rỗng và tải lại bằng nút hiện có.

[Log baseline 1 PASS, 2 FAIL, 0 SKIP](baseline.txt)
