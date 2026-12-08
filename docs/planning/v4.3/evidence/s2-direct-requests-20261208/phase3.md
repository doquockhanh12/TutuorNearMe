# S2 · Nghiệm thu yêu cầu học trực tiếp

Run `s2-direct-requests-acceptance-288781b-20261208` dùng Website `288781b`, API `9078fc2`, Chromium desktop 1440×900 và PostgreSQL/GoTrue cô lập. [Định danh bản dựng](build.json)

| Checklist | Quan sát |
|---|---|
| `API-109`, `API-110` | Kết quả JSON private/no-store của Tutor và Learner chủ yêu cầu khớp ID, học phí VND, lịch đề xuất và trạng thái thanh toán. Tài khoản ngoài quan hệ nhận danh sách rỗng hoặc 404 khả dụng như mã lạ. Khách nhận 401, Admin/Super Admin nhận 403. Query hợp lệ được áp trước phân trang, tham số sai trả 400. Bốn màn danh sách và chi tiết trên hai vai trò hiện mã yêu cầu khi nguồn lỗi và thử lại tại chỗ. |
| `API-274`, `LRN-22` | Đúng Offering, slot, mục tiêu, hình thức và địa chỉ đã lưu khi học tại nhà. Thiếu phiên, CSRF, sai role, context khác, sai Offering và DTO sai bị từ chối. Hai thao tác đồng thời trả cùng định danh, đổi payload với cùng mã trả 409. Website mở chi tiết theo biên nhận pending và chưa hiện nút giữ phí khi chờ Tutor. |
| `API-275`, `TUT-10` | Tutor gọi đúng POST accept. Kiểm phạm vi phiên, CSRF, DTO và Tutor khác bị chặn. Hai lượt chấp thuận đồng thời trả 200 pending, một bản ghi đồng ý, hạn giữ phí tối đa 24 giờ và không có reservation, bút toán hay Lesson. Trạng thái sống qua tải lại cả Tutor và Learner. Nút giữ phí của Learner chỉ xuất hiện sau bước chấp thuận. |
| `API-276`, `API-278` | Chỉ đúng Learner được hủy và đúng Tutor được từ chối. Các ca ngoài quyền, sai vai trò, thiếu CSRF và payload thừa bị chặn. Hai thao tác ngược nhau có một kết quả cuối; replay giữ nguyên. Website đọc lại trạng thái terminal và bỏ nút thao tác. DB không tạo lịch hoặc giữ phí. |

Desktop đạt 8/8, hồi quy Learner 10/10, E04 liên quan 2/2, API 214/214, Website 25/25 và S0 12/12. Quyền đọc bổ sung đạt 2/2. Bộ truy vấn chọn 10 ca cho yêu cầu học và loại 16 ca chat hoặc ví theo phạm vi. `FLOW-REQUEST` còn chờ bốn API gia hạn có mục riêng. [Desktop](acceptance.txt) · [Learner](learner.txt) · [E04](e04.txt) · [API](api.txt) · [Query](query.txt) · [Quyền đọc](roles.txt) · [Website](web.txt) · [S0](s0.txt)
