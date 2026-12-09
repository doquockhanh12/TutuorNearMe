# S2 · Bổ sung kiểm bộ xử lý video thật

Run `s2-video-real-codec-1d2ebf8-20261209` dùng cùng cặp API và Web với FLOW-POST, GoTrue và PostgreSQL cô lập. Chromium desktop đạt 1/1 khi chạy ca video đã khóa với `S2_VIDEO_REAL_CODEC=1`. Nest xử lý bằng FFmpeg và FFprobe. Ca xác nhận cùng một job từ lúc API trả đang xử lý đến sau tải lại, đủ byte video WebM, trạng thái chờ duyệt và thu hồi khi xóa. Storage trong lượt này là fixture. [Bản dựng](../s2-post-flow-20261209/build.json) · [Native](real-codec-native.txt)

Lượt kiểm riêng trên cùng API gọi trực tiếp `prepareVideoFile` với MOV tổng hợp, 32×32, một giây. Bộ xử lý tạo và xác minh MP4 cùng thời lượng, với SHA-256 nguồn và kết quả khác nhau. Cơ chế giám sát tiến trình vẫn hoạt động. [Chuyển mã](real-codec-mov.jsonl)

Các ca này chưa kết hợp video đã chuyển mã với toàn bộ luồng duyệt mù, công bố và phát phía Học viên. `TUT-19` và `FLOW-MEDIA` tiếp tục giữ trạng thái mở.
