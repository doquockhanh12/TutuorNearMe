# S2 · Pha 3 · Video giới thiệu qua duyệt mù và thu hồi

Chromium desktop 1440×900, Nest, PostgreSQL và GoTrue cô lập. Trên cùng cặp bản dựng, ba ca khóa đạt 3/3. Hồi quy trình duyệt đạt 19/19 và API đạt 87/87. Storage dùng fixture riêng tư. Bộ xử lý FFmpeg và FFprobe 9.1 đọc và chuyển mã tệp MOV tổng hợp bằng worker thật. [Bản dựng](build.json) · [Native](native.txt) · [Web](web.txt) · [API](api.txt)

- `TUT-19` xác nhận trạng thái chờ xử lý sau F5, một job chuyển mã tạo MP4 với số byte và SHA-256 đối soát. Gia sư phát và tua được bản riêng tư. Học viên chưa có quyền trước khi duyệt và công bố.
- Admin mở đúng tác vụ ẩn danh bằng phiên đã cấp quyền, đọc video có Range HTTP 206 và duyệt. Gia sư công bố từ Website. Học viên đủ điều kiện tải đúng byte, phát, tua, rồi nhận 404 khi Gia sư thu hồi.
- Dung lượng và MIME sai bị từ chối, nội dung không phải video và clip 301 giây thất bại khi xử lý, video thứ 11 bị chặn. Tải lại sau khi bỏ tải dở giữ đúng trạng thái với 0 job xác nhận. Ca chứng chỉ PNG, JPEG và PDF, lỗi nguồn 500 và thử lại của Admin cũng đạt.
- Bộ chứng chỉ native bổ sung đạt 5/5. Ba ca avatar trong lượt bổ sung gặp fixture lỗi một lần tranh lượt đọc giữa header và giao diện hồ sơ. `FLOW-MEDIA` chờ chạy lại avatar bằng fixture có thể kiểm soát cả hai lượt đọc trên cùng bản dựng.
