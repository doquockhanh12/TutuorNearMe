# V4.3 · API gửi báo cáo hoàn thành

Ngày 11/12/2026, chủ sản phẩm duyệt giữ `POST /api/lessons/:lessonId/complete` cho client tương thích. Website gửi báo cáo của Gia sư qua `POST /api/lessons/:lessonId/completion-submit` theo mục 4.6. [Đặc tả API](https://docs.google.com/document/d/1h9N2kzxgzcoaf5Svmetw2VimmRqVKmqkC1hMeK1zu74/edit)

Với `API-251` và `T-API-251-WEB-SYNC`, trace Website ghi POST `/completion-submit` khi gửi báo cáo và ghi 0 lượt POST `/complete`. Kiểm CTA, lỗi và tải lại kết quả. Cả hai đường backend dùng chung thao tác và biên nhận khi chạy lại cùng yêu cầu. Các ca backend của `/complete` kiểm xác thực, CSRF, vai trò Gia sư, quyền với buổi, DTO, hạn gửi, xung đột và tính lặp lại. Bằng chứng frontend và backend dùng cùng bản dựng.

Các cổng phụ thuộc và `FLOW-DONE` áp dụng tiêu chí trên cho ca đồng bộ Website. ID trong checklist, manifest và workbook giữ nguyên để liên kết bằng chứng với baseline khóa SHA-256. [Manifest](integration-manifest.json) · [Checklist](checklist-v4.3.json)
