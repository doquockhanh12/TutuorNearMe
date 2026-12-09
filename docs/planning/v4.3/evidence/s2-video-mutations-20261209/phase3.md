# S2 · Pha 3 · Tạo intent, xác nhận và xóa video

Chromium 1440×900 trên cặp API `1662a69`, Web `3bb6e3f` sử dụng GoTrue, PostgreSQL và Storage fixture cô lập. Bộ native đã khóa đạt 1/1. Guard Nest chạy riêng ba ca tương ứng, đạt 3/3. [Bản dựng](../s2-cross-avatar-20261208/build.json) · [Native](desktop.txt) · [Guard](guard.txt)

| API | Kết quả |
| --- | --- |
| `API-294` | Tạo một intent với đúng dữ liệu upload. Replay cùng mã thao tác nhận cùng ID. Thay payload trả 409. Tài khoản khác không thể thay video. |
| `API-292` | Thiếu đối tượng trả 409. Sau upload, 503 đang xử lý được thử lại cùng mã, giữ một job và chuyển sang chờ duyệt. F5 còn trạng thái ẩn và xem được WebM riêng của chính Gia sư. |
| `API-008` | Xóa có một lần hiệu lực. Replay trả cùng trạng thái. Nội dung bị thu hồi trả 404. Sau F5 chỉ còn trạng thái chờ xóa, cả nút Xem và Xóa đều ẩn. |

Ba API đều kiểm thiếu phiên 401, sai vai trò và thiếu CSRF 403, dữ liệu thừa hoặc sai 400, và phạm vi tài khoản. Lượt này dùng kết quả codec từ fixture. Việc chuyển mã thật và phát nội dung công bố vẫn cần bằng chứng ở `TUT-19` và `FLOW-MEDIA`.
