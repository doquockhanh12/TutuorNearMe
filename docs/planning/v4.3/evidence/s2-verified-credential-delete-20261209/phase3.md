# TUT-17 · Pha 3 · Trạng thái khi tải lại và xác nhận xóa từ Storage

Ca desktop Chromium 1440×900 đã khóa tại `29bbdc7` đạt 1/1 trên Web `3bb6e3f`. Hủy gửi 0 DELETE. Khi mất phản hồi, lần thử lại dùng cùng `operationId`. F5 tải lại danh sách API và hiện đúng một hàng chờ xóa, ẩn cả Xem và Xóa. API local cùng bản dựng đã kiểm replay chỉ ghi một yêu cầu xóa. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Desktop](desktop.txt) · [Tích hợp xóa và replay](../s2-credential-upload-20261208/phase3.md)

Trên TutorNearMe-Staging, lượt `TUT-17-RESUME-f3af9904-c59f-42f9-b962-34dec9bccf45` chỉ tiếp tục tác vụ đã ghi với đúng tệp PNG tổng hợp. Khi chờ xóa, hai API đọc tệp trả 404. Sau thời hạn giữ, API Gia sư trả `deleted` và Storage API xác nhận đúng đối tượng vắng mặt. Phản hồi HTTP 400 của Storage có mã vắng mặt được runner kiểm từ body. Đọc lại lần cuối lúc 02:40:47 ngày 09/12/2026, giờ Việt Nam. [Log Staging](staging.jsonl)

Bước xác nhận PNG trên Staging trước lượt tiếp tục trả 422 vì trình giám sát tiến trình phân tích tệp trên Windows hết thời gian khởi động. Do đó, chứng chỉ đã xác minh và F5 được chứng minh bằng fixture desktop. Tình trạng xóa vật lý được chứng minh riêng bằng lần đọc đối tượng trên Storage thật. SHA-256 của runner tiếp tục là `5d2d17e507edb0dfccbdc96d4eb82bd106336d6d11e76357bece6594ccdbef55`.
