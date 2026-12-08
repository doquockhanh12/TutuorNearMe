# S1 V4.3 · quyền của phiên khi lặp yêu cầu

Bản dựng `4c0e397-web-3d47ce8ccd81da22-api-2218cb9b7c0f00ba-db-1c6034ea312b0673`, PostgreSQL loopback và Chromium desktop. Thử nghiệm `AV-50` đối chiếu ba đường vào cùng hệ thống grant.

- Role switch kiểm quyền của phương thức đang dùng trước khi cấp context mới. Cùng UID, hai yêu cầu chuyển đồng thời chỉ mở một context. Tab cũ ghi với context Learner nhận 409 và bản ghi chưa thay đổi.
- Refresh lặp giữ đúng tài khoản và context của lần đầu. Các đọc đồng thời trong trình duyệt dùng chung một lần refresh.
- Hai callback OAuth cùng proof chỉ gọi provider một lần. Lần lặp sau bị từ chối, kết quả hợp lệ chỉ mở trang chọn role và role chưa có grant vẫn bị từ chối khi chọn.

Bộ METHOD đạt 28/28. E02 desktop đạt 5/5 trên bản dựng này. [HTTP](http.txt) · [Desktop](e02.txt)
