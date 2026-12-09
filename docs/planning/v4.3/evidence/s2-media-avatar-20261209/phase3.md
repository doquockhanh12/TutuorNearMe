# S2 · Pha 3 · Chứng chỉ, video và ảnh đại diện

Cùng cặp bản dựng Nest `1d2ebf8` và Web đã duyệt `7a48ce3`, Chromium desktop 1440×900 với DB, Auth và Storage cô lập. Bộ hợp đồng API đối chiếu 24/24 tuyến thuộc MEDIA. Bộ API và hồi quy liên quan đạt 87/87, Web đạt 19/19. Lượt native riêng đạt video và chứng chỉ 3/3, avatar 4/4 và ca HTTP giới hạn request 1/1. [Bản dựng](../s2-video-blind-20261209/build.json) · [API](api.txt) · [Web](web.txt) · [Video và chứng chỉ](video-credential.txt) · [Avatar](avatar.txt) · [Giới hạn HTTP](body.txt)

- `TF-MEDIA-01` kiểm MIME, byte, SHA-256 và thời lượng với tệp tổng hợp. MOV qua worker FFmpeg và FFprobe thật. Admin duyệt mù trong phiên hợp lệ. Gia sư công bố, Học viên phát và tua đúng byte, yêu cầu Range trả 206.
- `TF-MEDIA-02` JSON sai và khai báo sai trả 400. Vượt giới hạn body request trả 413 cấp HTTP. Vượt giới hạn số video hoặc xác nhận intent chưa tải trả 409. Nội dung không hợp lệ và thời lượng 301 giây trả 422. Các trường hợp này không tạo bản ghi xác nhận hợp lệ trước khi tệp được kiểm.
- `TF-MEDIA-03` tệp còn intent mồ côi không phát hoặc công bố sau F5. Media chờ duyệt bị chặn. Công bố và thu hồi cập nhật đúng cho Gia sư và Học viên. Avatar chỉ có một phiên bản đang hoạt động, có thể đọc đúng quyền và thu hồi nội dung phiên bản cũ.
- `TF-MEDIA-04` ba định dạng chứng chỉ tổng hợp được đọc theo quyền. Chứng chỉ chưa xác thực thật giả có trạng thái riêng với duyệt nội dung. Lỗi nguồn 500 của Admin và lỗi đọc avatar hiện đúng giao diện, thử lại thành công.
