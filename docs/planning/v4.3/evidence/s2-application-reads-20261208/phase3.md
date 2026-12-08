# S2 · Nghiệm thu API-077 và API-128

Chromium desktop 1440×900 dùng Website `e6eccc7` và Nest `cb088c8` với PostgreSQL và GoTrue cô lập. Run `s2-application-reads-acceptance-cb088c8-20261208`. [Bản dựng và SHA-256](build.json)

| Ca bắt buộc | Quan sát |
|---|---|
| `T-API-077-CONTRACT`, `T-API-128-CONTRACT` | Danh sách HTTP 200 JSON, private/no-store, có đúng hồ sơ, mã lớp, trạng thái, số trang và học phí VND chính xác. Phản hồi theo mã lớp giữ địa chỉ riêng ngoài dữ liệu trả về. |
| `T-API-077-AUTH-RBAC`, `T-API-128-AUTH-RBAC`, `T-API-077-SCOPE-ID` | Khách và phiên hết hạn trả 401. Vai trò ngoài hợp đồng trả 403. Learner khác không đọc được danh sách theo mã lớp. Tutor không có đơn nhận cùng 404 cho lớp thật và mã lớp không tồn tại. Danh sách theo tài khoản chỉ chứa đơn của phiên Tutor. |
| `T-API-077-QUERY-EDGE`, `T-API-128-QUERY-EDGE` | Kiểm trạng thái, thứ tự, trang và kích thước trang ở cả hai API. Khoảng thời gian bằng đúng thời điểm tạo nhận một hồ sơ, kể cả khi biểu diễn theo múi giờ khác nhau. Sai định dạng, đảo hoặc vượt khoảng ngày trả 400. |
| `T-API-077-WEB-LIVE` | Chi tiết lớp và hộp thoại ứng viên hiện đúng mã yêu cầu khi nguồn trả 500. Thử lại tại chỗ khôi phục hồ sơ thật của đúng lớp. |
| `T-API-128-WEB-LIVE` | Tab ứng tuyển ở Tìm lớp và Lớp dạy hiện mã yêu cầu, ẩn số 0 do nguồn lỗi, thử lại giữ đúng tab và lọc đơn đang chờ. |

Hai lần kiểm desktop đạt 6/6 mỗi lần trên cùng bản dựng. Hồi quy đạt 97/97 API, 14/14 Website, 12/12 S0 và 2/2 E04 liên quan. Lần chạy OpenAPI đầu thiếu file nguồn trong thư mục dựng cô lập. Đã chép đúng tài liệu rồi chạy lại cả năm bộ API. [Nghiệm thu](acceptance.txt) · [Desktop](desktop.txt) · [API](api.txt) · [Website](web.txt) · [S0](s0.txt) · [E04](e04.txt)
