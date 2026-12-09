# S2 · Pha 1 · Avatar khi hồ sơ và header cùng đọc

Lượt kiểm trên cùng cặp bản dựng phát hiện hai ca avatar không nhận lỗi giả lập và một ca phụ thuộc còn thấy ảnh chưa dọn. Web hiện đọc ảnh ở cả header và phần hồ sơ, trong khi fixture lỗi chỉ được dùng một lần. Chưa xác định lượt đọc nào nhận lỗi giả lập trong lần đầu. Bản khóa riêng giữ lỗi cho các lượt GET khớp đến khi hồ sơ hiển thị phản hồi, gỡ lỗi trước khi bấm thử lại và dọn ảnh tổng hợp sau ca. Bộ test khóa gốc được giữ nguyên. [Bản dựng](../s2-video-blind-20261209/build.json) · [Baseline và chạy thử](baseline.txt)
