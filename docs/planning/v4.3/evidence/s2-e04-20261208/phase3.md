# S2 · Báo cáo tin lớp, ứng tuyển và Public trên desktop

Bản Website API lấy từ commit `9fa45acbc63b4ebdb28b4179e29891124ced641f`. Source API, OpenAPI và migration khớp commit dựng API `084a38e8b8dba8694a5e9a29c1cd38eea844f9ca`. Chromium dùng 1440×900. Ca xuyên tầng dùng Nest, GoTrue và PostgreSQL trên loopback với dữ liệu tổng hợp. [Bản dựng và SHA-256](build.json)

| Run ID | Kết quả |
|---|---|
| `s2-live-e03-e04-9fa45ac-20261208` | 3/3 ca desktop. E03 chạy lại thành công. Gia sư rút đơn qua Website và API trả `409` khi chủ tin thử nhận đơn đã rút. Gia sư bị hạn chế thấy hướng dẫn tiếng Việt và lối sang `/appeals`. Website gửi `operationId` và `expectedRevision` theo nội dung tin thật và nhận `queued`. [Log](live.txt) |
| `s2-public-desktop-9fa45ac-20261208` | 18/18. Danh mục, điều hướng, trợ giúp, chính sách và ba phạm vi phiên khi mở Quỹ. Hai trang vai trò đọc danh mục từ PostgreSQL và loại môn vừa lưu trữ sau khi tải lại. [Log](public.txt) |
| `s2-public-menu-9fa45ac-20261208` | 3/3. Khách, Learner và Tutor mở `/policies` trực tiếp, đi đến `/help` từ điều hướng của từng vai trò và quay lại được. Ca `PUB-02` cũng mở các nhóm chính sách và kiểm tra duy nhất một liên kết trong nội dung Quỹ. [Log menu](public-menu.txt) |
| `s2-public-chat-scope-9fa45ac-20261208` | 4/4. URL `/messages` đi đến đích an toàn của khách, Learner, Tutor và Admin. Không xuất hiện nút trò chuyện hoặc request Chat và AI trong điều hướng đã kiểm. Dùng kết quả hồi quy S0 để xác nhận bảng thông báo và thao tác hủy yêu cầu học. [Log](public-chat-scope.txt) |
| `s2-e04-api-9fa45ac-20261208` | 241/241. Hợp đồng lớp, báo cáo theo revision, vai trò, trạng thái lưu trữ, lịch cũ và danh mục. Chạy lại từ Git archive giữ LF để khớp cách đọc SQL của fixture PostgreSQL. [Log theo ca](api.txt) |
| `s2-e04-gates-9fa45ac-20261208` | 14/14 kiểm tra transport và pháp lý, gồm `LGC-06`. Hồi quy desktop S0 6/6 kiểm thêm route cũ, thông báo, yêu cầu có cấu trúc, lỗi nguồn và phục hồi. [Cổng](gates.txt) · [Desktop S0](s0-desktop.txt) |

Giữ `TE-E04-03` mở đến khi có trace bấm nút chọn ứng viên từ Website của Learner. Ca hiện tại chứng minh điều kiện `409` bằng HTTP từ phiên chủ tin. `API-226` còn cần kiểm CSRF thật, các biến thể DTO và đua báo cáo đồng thời trên cùng endpoint. `TF-PUBLIC-04` còn cần kiểm đồng bộ danh mục bị lưu trữ với Search đã đăng nhập.
