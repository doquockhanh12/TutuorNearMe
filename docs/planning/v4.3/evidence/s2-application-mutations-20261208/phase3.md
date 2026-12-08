# S2 · Nghiệm thu chọn, từ chối và rút đơn ứng tuyển

Run `s2-application-mutations-acceptance-9078fc2-20261208` dùng bản dựng API và Website `9078fc2`, Chromium desktop 1440×900, PostgreSQL và GoTrue cô lập. Các khoản VND trong phép thử được ghi bằng ledger simulator. [Định danh bản dựng](build.json)

| Checklist | Bằng chứng |
|---|---|
| `API-223` | Kiểm phiên, CSRF, vai trò và Learner cùng vai trò ngoài lớp. Consent thiếu hoặc false và trường ngoài DTO trả 400. Ví thiếu tiền trả 409 và giữ nguyên lựa chọn, request và ledger. Hai lựa chọn song song cho cùng lớp trả 200 và 409. Replay trả cùng mã request và chỉ có một bút toán giữ 720.000 VND cho bốn buổi. Trước BIND, Website hiện đang xếp lịch và DB chưa có Lesson. Sau BIND, Website báo xác nhận ngay trên trang đang mở và DB có đủ bốn Lesson 45 phút. |
| `API-224` | Khách nhận 401. CSRF thiếu và vai trò ngoài quyền nhận 403. Learner khác, sai liên kết lớp nhận 404. Body/query thừa nhận 400. Từ chối đồng thời giữ đúng một trạng thái `rejected`; ứng viên không thể rút đơn đã bị từ chối. Hộp thoại ứng viên và chi tiết lớp hiển thị cùng trạng thái. |
| `API-225` | Khách nhận 401. CSRF thiếu và vai trò ngoài quyền nhận 403. Tutor khác, sai liên kết lớp nhận 404. Body/query thừa nhận 400. Rút đồng thời nhận cùng biên nhận và một thời điểm rút; chọn hoặc từ chối lại đơn đã rút trả 409, không tạo lịch hay biến động ledger. Tab đơn Tutor và chi tiết lớp Learner đều cập nhật đúng. |
| `LRN-19` | Chi tiết tin lớp và hộp thoại ứng viên hiện hồ sơ của đúng tin. Đơn đã từ chối và đã rút giữ đúng trạng thái. Tin còn tuyển không có gia sư đã chọn hoặc buổi học. |
| `LRN-20` | Nút xác nhận chỉ bật sau đồng thuận. Hàng đợi và lịch đã chốt có trạng thái riêng. Sau khi lớp matched, đơn còn lại không thể tạo request khác; DB giữ một request cùng một hold đúng số VND. |

`API-222` còn thiếu lần gọi kiểm đúng phạm vi giữa hai Tutor theo `T-API-222-SCOPE-OWN`. `FLOW-APP` còn phụ thuộc mục đó và ca chọn một ứng viên đang bị hạn chế tại đúng route accept theo `TF-APP-02`. Hai mục giữ `false`.

Desktop 14/14, E04 thuộc S2 4/4, API 242/242, migration 10/10, OpenAPI 32/32, Website 25/25, hồi quy đăng tin 7/7 và S0 12/12. Lượt E04 ban đầu bị ngắt, bảng kết quả dùng lượt chạy lại đầy đủ trên cùng bản dựng. Các bộ API, OpenAPI và migration đã chạy riêng thành công sau khi bổ sung tệp SQL và tránh chạy nhiều bộ khởi tạo DB cùng lúc. [Desktop](locked-desktop.txt) · [E04](e04.txt) · [API](api.txt) · [Migration](migration.txt) · [OpenAPI](openapi.txt) · [Website](web.txt) · [Đăng tin](post-regression.txt) · [S0](s0.txt)
